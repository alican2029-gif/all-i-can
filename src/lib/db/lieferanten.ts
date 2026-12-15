// Bereich „lieferanten“ (AP 3a): Lieferantenstamm aus Supabase.
// Tabelle und RPCs aus supabase/migrations/*_lieferanten.sql, Mapper in ../supplierDb.ts.
//   Lesen:     suppliers (alle Mitglieder, RLS); Audit-Einträge aus audit_trail_v (entity_type lieferant).
//   Schreiben: Host, Administrator, QM-Leitung (can_approve) – Einzeländerungen direkt (insert/update, RLS),
//              CSV-Import (suppliers_import, ganz oder gar nicht), Zuordnungshilfe (supplier_assign) und Zusammenführen
//              (supplier_merge) als RPC in einer Transaktion. Dubletten, feste Nummer und Löschsperre prüft die Datenbank.
// Der Verweis supplier_id an Prüfaufträgen, Maßprotokollen, 8D, Risiken und Meldungen wird nur geschrieben, solange
// dieser Bereich über Supabase läuft (setSupplierCloud) – sonst zeigte er auf lokale Lieferanten.
import type { AppState } from '../../types';
import { registerLieferantenWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import { scorecardFromRow, setSupplierCloud, type ScorecardRow, supplierAuditEntry, supplierFromRow, supplierToInsert, supplierToRow, type SupplierRow } from '../supplierDb';
import { rulesFromRow } from '../supplierKpi';
import { ratingFromRow } from '../supplierRating';
import { checklistFromRow } from '../supplierAudit';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { loadBulkAuditCloud } from './massenbearbeitung';

const byOldest = (a: { ts: string }, b: { ts: string }) => a.ts.localeCompare(b.ts);
const AREA = 'lieferanten' as const;
const AUDIT_LIMIT = 500;
const AUDIT_COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';

async function loadLieferanten(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [rows, audit, settings, cards] = await Promise.all([
    c.from('suppliers').select('*').eq('org_id', orgId).order('name'),
    c.from('audit_trail_v').select(AUDIT_COLS).eq('org_id', orgId).eq('entity_type', 'lieferant').order('at', { ascending: false }).limit(AUDIT_LIMIT),
    c.from('org_settings').select('supplier_rules').eq('org_id', orgId).maybeSingle(),
    c.from('supplier_scorecards').select('*').eq('org_id', orgId).order('year').order('version'),
  ]);
  for (const r of [rows, audit, settings, cards]) if (r.error) throw r.error;
  const sr = (settings.data as { supplier_rules?: unknown } | null)?.supplier_rules;
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map(supplierAuditEntry)
    .filter((e): e is NonNullable<typeof e> => !!e).sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  return { suppliers: ((rows.data ?? []) as SupplierRow[]).map(supplierFromRow), supplierRules: { ...rulesFromRow(sr), rating: ratingFromRow(sr), ...(checklistFromRow(sr) ? { checklist: checklistFromRow(sr) } : {}) }, supplierScorecards: ((cards.data ?? []) as ScorecardRow[]).map(scorecardFromRow), serverAudit: { [AREA]: [...entries, ...(await loadBulkAuditCloud(orgId, ['lieferanten']))].sort(byOldest) } };
}

registerAdapter({ area: AREA, slices: ['suppliers', 'supplierRules', 'supplierScorecards', 'serverAudit'], load: loadLieferanten });
setSupplierCloud(() => backendOf(AREA) === 'supabase');

const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
const changed = (r: { data: unknown[] | null; error: unknown }) => {
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
};
const rpc = async (fn: string, args: Record<string, unknown>) => { const { error } = await sb().rpc(fn, args); if (error) throw error; };

registerLieferantenWriter({
  active: () => backendOf(AREA) === 'supabase',
  saveSupplier: (x, isNew, patch) => runQueued(AREA, async () => {
    const o = org();
    if (isNew) { const { error } = await sb().from('suppliers').insert(supplierToInsert(x, o)); if (error) throw error; }
    else changed(await sb().from('suppliers').update(supplierToRow(patch ?? x)).eq('org_id', o).eq('id', x.id).select('id'));
  }),
  importSuppliers: (rows, summary) => runQueued(AREA, () => rpc('suppliers_import', { p_org: org(), p_rows: rows, p_summary: summary })),
  assign: (text, supplierId) => runQueued(AREA, () => rpc('supplier_assign', { p_org: org(), p_text: text, p_supplier: supplierId })),
  merge: (fromId, intoId) => runQueued(AREA, () => rpc('supplier_merge', { p_org: org(), p_from: fromId, p_into: intoId })),
  saveRules: (key, value, text) => runQueued(AREA, () => rpc('supplier_rules_save', { p_org: org(), p_key: key, p_value: value, p_text: text })),
  releaseScorecard: (supplierId, year, reason, snap) => runQueued(AREA, async () => {
    const { data, error } = await sb().rpc('supplier_scorecard_release', { p_org: org(), p_supplier: supplierId, p_year: year, p_reason: reason, p_snap: snap });
    if (error) throw error;
    return scorecardFromRow(data as ScorecardRow);
  }),
});
