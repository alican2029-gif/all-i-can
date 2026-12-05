// Bereich „uebergabe“ (AP 5e): Schichtübergabe / Logbuch aus Supabase.
// Tabellen shift_handovers, shift_handover_items und RPCs aus supabase/migrations/*_schichtuebergabe.sql, Mapper in ../handoverDb.ts.
//   Lesen:     alle Mitglieder mit Bereich „uebergabe“ (RLS); Audit aus audit_trail_v (entity_type uebergabe).
//   Schreiben: ab Melder – Übergabe öffnen/übergeben/übernehmen und Punkte schließen nur per RPC; Punkte per insert/update, solange in Arbeit.
// Setzt stammdaten (Schichten), auswahllisten (Shopfloor-Bereiche) und pruefkarten (Arbeitsplätze) voraus.
import type { AppState } from '../../types';
import { registerUebergabeWriter } from '../cloudWrite';
import { handoverAuditEntry, handoverFromRow, itemFromRow, itemPatchToRow, itemToInsert, type HandoverItemRow, type ShiftHandoverRow } from '../handoverDb';
import type { AuditTrailRow } from '../masterDataDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';

const AREA = 'uebergabe' as const;
const AUDIT_COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';
const SINCE_DAYS = 120;

async function loadUebergabe(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const since = new Date(Date.now() - SINCE_DAYS * 864e5).toISOString().slice(0, 10);
  const ho = await c.from('shift_handovers').select('*').eq('org_id', orgId).gte('shift_day', since).order('shift_day', { ascending: false }).order('created_at', { ascending: false });
  if (ho.error) throw ho.error;
  const [items, open, audit] = await Promise.all([
    c.from('shift_handover_items').select('*, shift_handovers!inner(shift_day)').eq('org_id', orgId).gte('shift_handovers.shift_day', since).order('created_at'),
    // offene Punkte älterer Übergaben (älter als der Ladezeitraum) samt ihrer Übergaben – sie gehen weiter an jede neue Schicht
    c.from('shift_handover_items').select('*, shift_handovers!inner(*)').eq('org_id', orgId).eq('open', true).is('closed_at', null).eq('removed', false).lt('shift_handovers.shift_day', since),
    c.from('audit_trail_v').select(AUDIT_COLS).eq('org_id', orgId).eq('entity_type', 'uebergabe').order('at', { ascending: false }).limit(1000),
  ]);
  for (const r of [items, open, audit]) if (r.error) throw r.error;
  type Joined = HandoverItemRow & { shift_handovers: ShiftHandoverRow };
  const olds = (open.data ?? []) as Joined[];
  const hos = [...((ho.data ?? []) as ShiftHandoverRow[]), ...olds.map((x) => x.shift_handovers)];
  const seen = new Set<string>();
  return {
    shiftHandovers: hos.filter((h) => (seen.has(h.id) ? false : (seen.add(h.id), true))).map(handoverFromRow),
    handoverItems: [...((items.data ?? []) as HandoverItemRow[]), ...olds].map(itemFromRow),
    serverAudit: { [AREA]: ((audit.data ?? []) as AuditTrailRow[]).map(handoverAuditEntry).sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0)) },
  };
}
registerAdapter({ area: AREA, slices: ['shiftHandovers', 'handoverItems', 'serverAudit'], load: loadUebergabe });

const org = (): string => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.'); return o; };
const one = <T>(r: { data: unknown; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };
registerUebergabeWriter({
  active: () => backendOf(AREA) === 'supabase',
  open: (scope, refId) => runQueued(AREA, async () => handoverFromRow(one<ShiftHandoverRow>(await sb().rpc('handover_open', {
    p_org: org(), p_scope: scope, p_workplace: scope === 'arbeitsplatz' ? refId : null, p_area: scope === 'bereich' ? refId : null })))),
  submit: (id, traffic, summary) => runQueued(AREA, async () => handoverFromRow(one<ShiftHandoverRow>(await sb().rpc('handover_submit', { p_id: id, p_traffic: traffic, p_summary: summary })))),
  take: (id, note, alone, reason) => runQueued(AREA, async () => handoverFromRow(one<ShiftHandoverRow>(await sb().rpc('handover_take', { p_id: id, p_note: note, p_alone: alone, p_alone_reason: reason })))),
  addItem: (i) => runQueued(AREA, async () => itemFromRow(one<HandoverItemRow>(await sb().from('shift_handover_items').insert(itemToInsert(i, org())).select('*').single()))),
  patchItem: (id, p) => runQueued(AREA, async () => {
    const rows = one<HandoverItemRow[]>(await sb().from('shift_handover_items').update(itemPatchToRow(p)).eq('org_id', org()).eq('id', id).select('*'));
    if (!rows?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Punkt nicht gefunden).');
    return itemFromRow(rows[0]);
  }),
  closeItem: (id, note) => runQueued(AREA, async () => itemFromRow(one<HandoverItemRow>(await sb().rpc('handover_item_close', { p_item: id, p_note: note })))),
});
