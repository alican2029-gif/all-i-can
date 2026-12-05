// Bereich „kosten“ (AP 3f): Fehlerkosten & Einsparungen aus Supabase.
// Tabelle quality_costs und RPC cost_rules_save aus supabase/migrations/*_kosten.sql, Mapper in ../costDb.ts.
//   Lesen:     ab Bearbeiter/Leser (Qualitätsdaten, RLS); Kostenarten aus org_settings.cost_rules; Audit aus audit_trail_v.
//   Schreiben: buchen, Forderung, Notiz, Storno ab Bearbeiter; Kostenarten Host/Administrator/QM-Leitung.
// Setzt fehler + massnahmen voraus (Verweise auf Meldungen und Maßnahmen prüft der Server).
import type { AppState } from '../../types';
import { registerKostenWriter } from '../cloudWrite';
import { costAuditEntry, costFromRow, costRulesFromRow, costToInsert, costTypesToRow, type QualityCostRow } from '../costDb';
import type { AuditTrailRow } from '../masterDataDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';

const AREA = 'kosten' as const;
const AUDIT_COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';

async function loadKosten(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [rows, audit, settings] = await Promise.all([
    c.from('quality_costs').select('*').eq('org_id', orgId).order('cost_date', { ascending: false }).order('created_at', { ascending: false }),
    c.from('audit_trail_v').select(AUDIT_COLS).eq('org_id', orgId).eq('entity_type', 'kosten').order('at', { ascending: false }).limit(500),
    c.from('org_settings').select('cost_rules').eq('org_id', orgId).maybeSingle(),
  ]);
  for (const r of [rows, audit, settings]) if (r.error) throw r.error;
  const rules = costRulesFromRow((settings.data as { cost_rules?: unknown } | null)?.cost_rules);
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map(costAuditEntry).filter((e): e is NonNullable<typeof e> => !!e).sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  return { qualityCosts: ((rows.data ?? []) as QualityCostRow[]).map(costFromRow), ...(rules ? { costRules: rules } : {}), serverAudit: { [AREA]: entries } };
}
registerAdapter({ area: AREA, slices: ['qualityCosts', 'costRules', 'serverAudit'], load: loadKosten });

const org = (): string => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.'); return o; };
registerKostenWriter({
  active: () => backendOf(AREA) === 'supabase',
  addCost: (x) => runQueued(AREA, async () => {
    const { data, error } = await sb().from('quality_costs').insert(costToInsert(x, org())).select('*').single();
    if (error) throw error;
    return costFromRow(data as QualityCostRow);
  }),
  patchCost: (id, p) => runQueued(AREA, async () => {
    const u: Record<string, unknown> = {};
    if (p.claim !== undefined) u.claim = p.claim;
    if (p.note !== undefined) u.note = p.note;
    if (p.removed !== undefined) { u.removed = p.removed; u.removed_reason = p.removedReason ?? ''; }
    const { data, error } = await sb().from('quality_costs').update(u).eq('org_id', org()).eq('id', id).select('*');
    if (error) throw error;
    if (!data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Buchung nicht gefunden).');
    return costFromRow(data[0] as QualityCostRow);
  }),
  saveTypes: (types, text) => runQueued(AREA, async () => { const { error } = await sb().rpc('cost_rules_save', { p_org: org(), p_value: costTypesToRow(types), p_text: text }); if (error) throw error; }),
});
