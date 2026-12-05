// Supabase-Typen für Fehlerkosten & Einsparungen (AP 3f, passend zu supabase/migrations/*_kosten.sql) + Umwandlung Zeile ⇄ App.
// Buchen per insert (Betrag, Satz bei Stunden, Bezeichnung, Lieferant, Name und Zeit setzt die Datenbank), danach nur Forderung,
// Notiz und Storno per update. Kostenarten über die RPC cost_rules_save. Audit-Einträge aus audit_trail_v (entity_type kosten).
import type { AuditEntry, CostRules, CostType, QualityCost } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { DEFAULT_COST_TYPES } from './qualityCost';

export interface QualityCostRow {
  id: string; org_id: string; kind: QualityCost['kind']; ref_type: QualityCost['refType']; ref_id: string; cost_type: string; type_label: string;
  basis: QualityCost['basis']; qty: number | string; rate: number | string; amount: number | string; invest: number | string; cost_date: string; note: string;
  supplier: string; supplier_id: string | null; chargeable: boolean; claim: QualityCost['claim']; removed: boolean; removed_reason: string;
  created_at: string; created_by: string; updated_at: string; updated_by: string;
}
const n = (v: number | string) => Number(v);
export const costFromRow = (r: QualityCostRow): QualityCost => ({
  id: r.id, kind: r.kind, refType: r.ref_type, refId: r.ref_id, costType: r.cost_type, typeLabel: r.type_label, basis: r.basis, qty: n(r.qty), rate: n(r.rate),
  amount: n(r.amount), invest: n(r.invest), date: r.cost_date, note: r.note, supplier: r.supplier, ...(r.supplier_id ? { supplierId: r.supplier_id } : {}),
  chargeable: r.chargeable, claim: r.claim, removed: r.removed, removedReason: r.removed_reason, by: r.created_by, createdAt: r.created_at,
});
/** Neue Buchung → Zeile (der Server rechnet Betrag, Satz bei Stunden, Lieferant und Forderung selbst) */
export const costToInsert = (c: QualityCost, orgId: string) => ({
  id: c.id, org_id: orgId, kind: c.kind, ref_type: c.refType, ref_id: c.refId, cost_type: c.costType, basis: c.basis, qty: c.qty, rate: c.rate,
  invest: c.invest, cost_date: c.date, note: c.note, chargeable: c.chargeable,
});
export function costRulesFromRow(j: unknown): CostRules | undefined {
  const t = j && typeof j === 'object' ? (j as Record<string, unknown>).types : undefined;
  if (!Array.isArray(t)) return undefined;
  return { types: t.map((x: Record<string, unknown>): CostType => ({ code: String(x.code), label: String(x.label), basis: x.basis as CostType['basis'], rate: Number(x.rate), active: x.active !== false })) };
}
export const costTypesToRow = (t: CostType[]) => t.map((x) => ({ code: x.code, label: x.label, basis: x.basis, rate: x.rate, active: x.active }));
export const DEFAULT_COST_RULES: CostRules = { types: DEFAULT_COST_TYPES };

const eurS = (v: unknown) => `${Number(v ?? 0).toLocaleString('de-AT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const CLAIM: Record<string, string> = { offen: 'offen', belastet: 'belastet', erstattet: 'erstattet', abgelehnt: 'abgelehnt' };
/** audit_trail_v-Zeile (entity_type kosten) → Eintrag der App (Werkzeug-Audit „kosten“) */
export function costAuditEntry(r: AuditTrailRow): AuditEntry | null {
  const ch = (r.changes ?? {}) as Record<string, { old?: unknown; new?: unknown }>;
  const ref = (r as unknown as { ref?: string }).ref ?? '';
  const base = { id: `srv-${r.source}-${r.id}`, ts: r.at, user: r.by_name, role: auditRoleOf(r.by_level), entityType: 'system' as const, entityId: 'kosten', ref: 'Kosten', hash: r.hash ?? '' };
  if (r.entity_id === 'regeln') return { ...base, text: r.text };
  if (r.action === 'insert') {
    const ein = ch.kind?.new === 'einsparung';
    return { ...base, text: ein ? `Einsparung erfasst: ${eurS(ch.amount?.new)} pro Jahr${Number(ch.invest?.new) ? `, Aufwand ${eurS(ch.invest?.new)}` : ''}`
      : `Fehlerkosten gebucht: ${ref} ${String(ch.qty?.new ?? '')} × ${eurS(ch.rate?.new)} = ${eurS(ch.amount?.new)}${ch.chargeable?.new ? ' (weiterbelastbar)' : ''}` };
  }
  if (ch.removed?.new === true) return { ...base, text: `Buchung ${ref} storniert – Grund: „${String(ch.removed_reason?.new ?? '')}“` };
  if (ch.claim) return { ...base, text: `Forderung ${ref}: ${CLAIM[String(ch.claim.old)] ?? '–'} → ${CLAIM[String(ch.claim.new)] ?? '–'}${ch.note ? ` · Notiz „${String(ch.note.new ?? '')}“` : ''}` };
  if (ch.note) return { ...base, text: `Buchung ${ref}: Notiz „${String(ch.note.new ?? '')}“` };
  return null;
}
