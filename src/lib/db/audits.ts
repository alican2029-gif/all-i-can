// Bereich „audits“ (AP 1h, Schritt 2): Audits, Bewertungen, Feststellungen und Termine aus Supabase. Tabellen und RPCs aus
// supabase/migrations/*_audits_projekte.sql, Mapper in ../qauditDb.ts.
//   Lesen:     audits (aktive), audit_answers, audit_findings (nicht entfernte), audit_events (aktive) – alle außer Meldern;
//              Audit-Einträge aus audit_trail_v (entity_type 'qaudit').
//   Schreiben: Bearbeiter+ (RLS) per insert/update über sync(); Start, Einreichen, Zurück und Freigabe nur per RPC.
// Setzt „massnahmen“ (Maßnahmen der Feststellungen im Bestand measures) und „struktur“ (Prozess der Landkarte) auf Supabase voraus.
import type { AppState } from '../../types';
import { registerAuditsWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import {
  auditFromRow, diffAudits, eventFromRow, qauditAuditEntry, setAuditTeam24,
  type AuditAnswerRow, type AuditEventRow, type AuditFindingRow, type AuditRow, type AuditTeamRow,
} from '../qauditDb';
import { uuid } from '../util';
import { backendOf, getActiveOrg, queueOf, registerAdapter, runQueued } from './adapter';
import { sb } from './client';

const AREA = 'audits' as const;
const AUDIT_LIMIT = 800;
const COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';

async function loadAudits(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [audits, answers, findings, events, audit, team] = await Promise.all([
    c.from('audits').select('*').eq('org_id', orgId).eq('active', true).order('audit_date', { ascending: false }),
    c.from('audit_answers').select('*').eq('org_id', orgId),
    c.from('audit_findings').select('*').eq('org_id', orgId).eq('removed', false),
    c.from('audit_events').select('*').eq('org_id', orgId).eq('active', true).order('event_date'),
    c.from('audit_trail_v').select(COLS).eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'qaudit').order('at', { ascending: false }).limit(AUDIT_LIMIT),
    // Paket 2.4a: vor dem Einspielen der Migration fehlt die Tabelle – dann bleibt das Auditteam leer (Altbestand), das Laden bricht nicht ab
    c.from('audit_team_members').select('*').eq('org_id', orgId),
  ]);
  for (const r of [audits, answers, findings, events, audit]) if (r.error) throw r.error;
  const byAudit = <T extends { audit_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    rows.forEach((x) => m.set(x.audit_id, [...(m.get(x.audit_id) ?? []), x]));
    return m;
  };
  const ans = byAudit((answers.data ?? []) as AuditAnswerRow[]);
  const fnd = byAudit((findings.data ?? []) as AuditFindingRow[]);
  setAuditTeam24(!team.error);
  const tm = byAudit((team.error ? [] : team.data ?? []) as AuditTeamRow[]);
  const rows = (audits.data ?? []) as AuditRow[];
  const qmap = new Map(rows.map((a) => [a.id, new Map((a.questions ?? []).map((x) => [x.id, x.ref]))]));
  const qref = (auditId: string, qid: string) => qmap.get(auditId)?.get(qid) ?? '';
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map((r) => qauditAuditEntry(r, qref)).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return {
    audits: rows.map((a) => auditFromRow(a, ans.get(a.id) ?? [], fnd.get(a.id) ?? [], tm.get(a.id) ?? [])),
    auditEvents: ((events.data ?? []) as AuditEventRow[]).map(eventFromRow),
    serverAudit: { [AREA]: entries },
  };
}

registerAdapter({ area: AREA, slices: ['audits', 'auditEvents', 'serverAudit'], load: loadAudits });

// ---------- Schreiben ----------
const rpc = (fn: string, args: Record<string, unknown>) => runQueued(AREA, async () => {
  const { error } = await sb().rpc(fn, args);
  if (error) throw error;
});

registerAuditsWriter({
  active: () => backendOf(AREA) === 'supabase',

  sync: (prev, next) => {
    const o = getActiveOrg();
    if (!o) return Promise.resolve();
    const ops = diffAudits(prev, next, o, uuid);
    if (!ops.length) return Promise.resolve();
    return runQueued(AREA, async () => {
      // Feststellungen verweisen auf Maßnahmen im Bestand measures: erst deren Speichern abwarten
      await queueOf('massnahmen').catch(() => undefined);
      for (const op of ops) {
        if (op.kind === 'insert') {
          const { error } = await sb().from(op.table).insert(op.rows);
          if (error) throw error;
        } else {
          let qb = sb().from(op.table).update(op.patch).eq('org_id', o);
          for (const [k, v] of Object.entries(op.match)) qb = qb.eq(k, v);
          const r = await qb.select('id');
          if (r.error) throw r.error;
          if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
        }
      }
    });
  },

  setStatus: (auditId, action, reason) => rpc('qaudit_set_status', { p_audit: auditId, p_action: action, p_reason: reason ?? '' }),
  release: (auditId, body, score) => rpc('qaudit_release', { p_audit: auditId, p_body: body, p_score: score }),
});
