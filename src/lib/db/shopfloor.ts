// Bereich „shopfloor“ (AP 1e, Schritt 4): offene Punkteliste (OPL) und Shopfloor-Meetings aus Supabase.
// Tabellen und RPCs aus supabase/migrations/*_qualitaet.sql, Mapper in ../sfmDb.ts.
//   Lesen:     sfm_points, sfm_meetings (alle Mitglieder), Audit-Einträge aus audit_trail_v (entity_type 'sfm').
//   Schreiben: Feldänderungen über sync() (store.commit vergleicht vorher/nachher, diffShopfloor); Abläufe über RPCs:
//              sfm_close / sfm_reopen, sfm_discuss, sfm_meeting_close. Eskalation und Langfristmaßnahme laufen über die Bereiche
//              „fehler“ und „massnahmen“ (Meldung, Analyse, Maßnahme) – der Punkt speichert nur den Verweis.
// Setzt die Bereiche „fehler“ und „massnahmen“ auf Supabase voraus (backends.ts), damit Verweise nie auf lokale Datensätze zeigen.
import type { AppState } from '../../types';
import { registerShopfloorWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import { diffShopfloor, meetingFromRow, meetingToInsert, pointFromRow, pointToInsert, sfmAuditEntries, type SfmMeetingRow, type SfmPointRow } from '../sfmDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { insertOnce } from './insertOnce';
import { pageAll } from './paging';

const AREA = 'shopfloor' as const;
/** So viele Protokolleinträge werden für die Anzeige geladen (neueste zuerst) */
const AUDIT_LIMIT = 800;

async function loadShopfloor(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [points, meetings, defects, analyses, audit] = await Promise.all([
    pageAll(() => c.from('sfm_points').select('*').eq('org_id', orgId).order('created_at', { ascending: false })),
    c.from('sfm_meetings').select('*').eq('org_id', orgId).order('started_at', { ascending: false }),
    // Nummern für den Audit-Trail (der Bereich „fehler“ lädt parallel – sein Bestand ist hier noch nicht da)
    c.from('defects').select('id, nr').eq('org_id', orgId),
    c.from('analyses').select('id, nr').eq('org_id', orgId),
    c.from('audit_trail_v').select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash')
      .eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'sfm').order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [points, meetings, defects, analyses, audit]) if (r.error) throw r.error;
  const pointList = ((points.data ?? []) as SfmPointRow[]).map(pointFromRow);
  const meetingList = ((meetings.data ?? []) as SfmMeetingRow[]).map(meetingFromRow);
  const pById = new Map(pointList.map((p) => [p.id, p]));
  const mById = new Map(meetingList.map((m) => [m.id, m]));
  const nr = (rows: { id: string; nr: string }[] | null) => { const m = new Map((rows ?? []).map((x) => [x.id, x.nr])); return (id: string) => m.get(id) ?? ''; };
  const look = { point: (id: string) => pById.get(id), meeting: (id: string) => mById.get(id), defectNr: nr(defects.data), analysisNr: nr(analyses.data) };
  const entries = ((audit.data ?? []) as AuditTrailRow[]).flatMap((r) => sfmAuditEntries(r, look)).reverse();
  return { sfmPoints: pointList, sfmMeetings: meetingList, serverAudit: { [AREA]: entries } };
}

registerAdapter({ area: AREA, slices: ['sfmPoints', 'sfmMeetings', 'serverAudit'], load: loadShopfloor });

// ---------- Schreiben ----------
const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
/** Update ohne Treffer: Supabase meldet bei fehlendem Recht (RLS) keinen Fehler, sondern ändert einfach nichts */
const changed = (r: { data: unknown[] | null; error: unknown }) => {
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
};
const update = async (table: string, id: string, patch: Record<string, unknown>) => changed(await sb().from(table).update(patch).eq('org_id', org()).eq('id', id).select('id'));
const insert = (table: string, row: Record<string, unknown>) => insertOnce(table, row);
const rpc = async (fn: string, args: Record<string, unknown>) => { const { error } = await sb().rpc(fn, args); if (error) throw error; };

registerShopfloorWriter({
  active: () => backendOf(AREA) === 'supabase',

  sync: (prev, next) => {
    const ops = diffShopfloor(prev, next);
    if (!ops.length) return Promise.resolve();
    return runQueued(AREA, async () => {
      const o = org();
      for (const op of ops) {
        if (op.kind === 'meeting_insert') await insert('sfm_meetings', meetingToInsert(op.m, o));
        else if (op.kind === 'meeting_update') await update('sfm_meetings', op.id, op.patch);
        else if (op.kind === 'point_insert') await insert('sfm_points', pointToInsert(op.p, o));
        else await update('sfm_points', op.id, op.patch);
      }
    }, { resendable: true, label: 'Shopfloor-Änderung' });
  },

  close: (id, note) => runQueued(AREA, () => rpc('sfm_close', { p_point: id, p_note: note.trim() })),
  reopen: (id, reason) => runQueued(AREA, () => rpc('sfm_reopen', { p_point: id, p_reason: reason.trim() })),
  discuss: (meetingId, pointId, decision) => runQueued(AREA, () => rpc('sfm_discuss', { p_meeting: meetingId, p_point: pointId, p_decision: decision.trim() })),
  closeMeeting: (meetingId, summary) => runQueued(AREA, () => rpc('sfm_meeting_close', { p_meeting: meetingId, p_summary: summary })),
});
