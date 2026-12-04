// Reklamationscontrolling, PPM und Wiederholfehler je Lieferant (AP 3b). Reine Rechnung – ohne Store und React,
// auch unter `node --test`. Zurechnung: Verweis supplierId, bei Altdaten/Freitext über Name/Alias (matchSupplier).
//   PPM            = n.i.O.-Teile (Menge der Fehlermeldungen des Lieferanten) / gelieferte Teile × 1 000 000 im Zeitraum.
//                    Nur Lieferungen in Stück zählen; andere Einheiten (m, kg …) werden gezählt, aber nicht in die PPM gerechnet.
//   Liefertreue    = termingerechte / erfasste Lieferungen im Zeitraum (Feld „termingerecht“ im Wareneingang).
//   Wiederholfehler: gleiche Fehlerart beim selben Lieferanten innerhalb der letzten `days` Tage (rollierend bis heute);
//                    Schwelle `count`, bei kritischen Fehlern `criticalCount`. Eskalationsstufe 1 bei erreichter Schwelle,
//                    2 bei weiteren Fehlern danach, 3 ab der doppelten Schwelle.
import type { Defect, MassProtokoll, PruefAuftrag, Report8D, RepeatRule, Supplier, SupplierRules } from '../types.ts';
export type { RepeatRule, SupplierRules };
import { matchSupplier } from './supplierMatch.ts';

export const DEFAULT_REPEAT: RepeatRule = { days: 90, count: 3, criticalCount: 2, criticalTypes: [], blockedCritical: true };
export const DEFAULT_RULES: SupplierRules = { repeat: DEFAULT_REPEAT };

/** Eingabe prüfen wie supplier_rules_error in der Datenbank; null = gültig */
export function repeatRuleError(r: RepeatRule): string | null {
  const int = (n: number) => Number.isInteger(n);
  if (!int(r.days) || r.days < 7 || r.days > 730) return 'Zeitraum: 7 bis 730 Tage.';
  if (!int(r.count) || r.count < 2 || r.count > 20) return 'Anzahl: 2 bis 20.';
  if (!int(r.criticalCount) || r.criticalCount < 1 || r.criticalCount > r.count) return 'Anzahl bei kritischen Fehlern: 1 bis zur normalen Anzahl.';
  if (r.criticalTypes.length > 50) return 'Kritische Fehlerarten: höchstens 50.';
  if (r.criticalTypes.some((t) => !t.trim() || t.length > 80)) return 'Kritische Fehlerart: 1 bis 80 Zeichen.';
  return null;
}
/** Zeile org_settings.supplier_rules ⇄ App (snake_case in der Datenbank) */
export function rulesFromRow(j: unknown): SupplierRules {
  const r = (j && typeof j === 'object' ? (j as Record<string, unknown>).repeat : null) as Record<string, unknown> | null;
  if (!r) return DEFAULT_RULES;
  return { repeat: {
    days: Number(r.days ?? DEFAULT_REPEAT.days), count: Number(r.count ?? DEFAULT_REPEAT.count), criticalCount: Number(r.critical_count ?? DEFAULT_REPEAT.criticalCount),
    criticalTypes: Array.isArray(r.critical_types) ? r.critical_types.map(String) : [], blockedCritical: r.blocked_critical === undefined ? true : !!r.blocked_critical,
  } };
}
export const repeatToRow = (r: RepeatRule) => ({ days: r.days, count: r.count, critical_count: r.criticalCount, critical_types: r.criticalTypes, blocked_critical: r.blockedCritical });

const PIECES = /^(stk|stück|stueck|st|pcs|pc|pce|ea|teile?)\.?$/i;
export const isPieces = (unit: string) => PIECES.test(unit.trim()) || !unit.trim();
const day = (iso: string) => iso.slice(0, 10);
const inRange = (iso: string | undefined, from: string, to: string) => !!iso && day(iso) >= from && day(iso) <= to;
const addDays = (isoDay: string, n: number) => { const d = new Date(`${isoDay}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export interface RepeatHit { errorType: string; n: number; critical: boolean; threshold: number; level: 0 | 1 | 2 | 3; first: string; last: string; defectIds: string[] }
export interface SupplierKpi {
  supplier: Supplier;
  deliveries: number; deliveredQty: number; otherUnits: number;
  onTimeKnown: number; onTimeYes: number; onTimeRate: number | null;
  complaints: number; nioQty: number; withoutQty: number; openComplaints: number;
  /** Meldungen des Lieferanten im Zeitraum */
  defectIds: string[];
  reports: number; openReports: number;
  ppm: number | null;
  repeats: RepeatHit[]; level: 0 | 1 | 2 | 3;
}
export const LEVEL_TEXT: Record<1 | 2 | 3, string> = {
  1: 'Stufe 1 – 8D-Report vom Lieferanten anfordern',
  2: 'Stufe 2 – Eskalationsgespräch, Lieferantenaudit planen',
  3: 'Stufe 3 – Liefersperre bzw. Neuteile-Stopp prüfen (QM-Leitung)',
};
export const levelOf = (n: number, t: number): 0 | 1 | 2 | 3 => (n < t ? 0 : n === t ? 1 : n < 2 * t ? 2 : 3);

export interface KpiInput {
  suppliers: Supplier[]; orders: PruefAuftrag[]; defects: Defect[]; reports: Report8D[]; protocols?: MassProtokoll[];
  from: string; to: string; today: string; rules?: SupplierRules;
}
/** Kennzahlen je aktivem (oder im Zeitraum verwendetem) Lieferanten, sortiert nach Eskalationsstufe und PPM */
export function supplierKpis(inp: KpiInput): SupplierKpi[] {
  const rules = inp.rules ?? DEFAULT_RULES; const R = rules.repeat;
  const byId = new Map(inp.suppliers.map((x) => [x.id, x]));
  const who = (text?: string, id?: string) => (id && byId.get(id)) || matchSupplier(text, inp.suppliers);
  const out = new Map<string, SupplierKpi>();
  const get = (x: Supplier) => {
    let k = out.get(x.id);
    if (!k) { k = { supplier: x, deliveries: 0, deliveredQty: 0, otherUnits: 0, onTimeKnown: 0, onTimeYes: 0, onTimeRate: null, complaints: 0, nioQty: 0, withoutQty: 0, openComplaints: 0, defectIds: [], reports: 0, openReports: 0, ppm: null, repeats: [], level: 0 }; out.set(x.id, k); }
    return k;
  };
  for (const x of inp.suppliers) if (x.active) get(x);
  for (const o of inp.orders) {
    if (o.stage === 'bestellt') continue;
    const x = who(o.supplier, o.supplierId); if (!x || !inRange(o.receivedAt ?? o.createdAt, inp.from, inp.to)) continue;
    const k = get(x); k.deliveries++;
    if (o.qty !== null && isPieces(o.unit)) k.deliveredQty += o.qty; else k.otherUnits++;
    if (o.onTime !== undefined) { k.onTimeKnown++; if (o.onTime) k.onTimeYes++; }
  }
  const defOf = new Map<string, Supplier>();
  for (const d of inp.defects) {
    const x = who(d.supplier, d.supplierId); if (!x) continue;
    defOf.set(d.id, x);
    if (!inRange(d.createdAt, inp.from, inp.to)) continue;
    const k = get(x); k.complaints++; k.defectIds.push(d.id);
    if (d.qty !== null && d.qty > 0) k.nioQty += d.qty; else k.withoutQty++;
    if (d.status !== 'freigegeben') k.openComplaints++;
  }
  for (const r of inp.reports) {
    const x = who(r.supplier, r.supplierId) ?? defOf.get(r.defectId); if (!x || !inRange(r.createdAt, inp.from, inp.to)) continue;
    const k = get(x); k.reports++; if (r.status !== 'freigegeben') k.openReports++;
  }
  // Wiederholfehler: rollierendes Fenster bis heute
  const since = addDays(inp.today, -(R.days - 1));
  const crit = new Set(R.criticalTypes.map((t) => t.trim().toLowerCase()));
  const groups = new Map<string, { x: Supplier; type: string; ds: Defect[] }>();
  for (const d of inp.defects) {
    const x = defOf.get(d.id); if (!x || !inRange(d.createdAt, since, inp.today) || !d.errorType.trim()) continue;
    const key = `${x.id}|${d.errorType.trim().toLowerCase()}`;
    const g = groups.get(key) ?? { x, type: d.errorType.trim(), ds: [] }; g.ds.push(d); groups.set(key, g);
  }
  for (const g of groups.values()) {
    const critical = crit.has(g.type.toLowerCase()) || (R.blockedCritical && g.ds.some((d) => d.blocked === true));
    const t = critical ? R.criticalCount : R.count;
    const lvl = levelOf(g.ds.length, t); if (!lvl) continue;
    const ds = [...g.ds].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const k = get(g.x);
    k.repeats.push({ errorType: g.type, n: ds.length, critical, threshold: t, level: lvl, first: ds[0].createdAt, last: ds[ds.length - 1].createdAt, defectIds: ds.map((d) => d.id) });
    if (lvl > k.level) k.level = lvl;
  }
  for (const k of out.values()) {
    k.ppm = k.deliveredQty > 0 ? Math.round((k.nioQty / k.deliveredQty) * 1_000_000) : null;
    k.onTimeRate = k.onTimeKnown ? k.onTimeYes / k.onTimeKnown : null;
    k.repeats.sort((a, b) => b.level - a.level || b.n - a.n);
  }
  return [...out.values()].sort((a, b) => b.level - a.level || (b.ppm ?? -1) - (a.ppm ?? -1) || b.complaints - a.complaints || a.supplier.name.localeCompare(b.supplier.name, 'de'));
}
/** Summen über alle Lieferanten (Kopfzeile) */
export function kpiTotals(list: SupplierKpi[]) {
  const t = list.reduce((s, k) => ({ deliveredQty: s.deliveredQty + k.deliveredQty, nioQty: s.nioQty + k.nioQty, complaints: s.complaints + k.complaints, open: s.open + k.openComplaints, onTimeKnown: s.onTimeKnown + k.onTimeKnown, onTimeYes: s.onTimeYes + k.onTimeYes, escalated: s.escalated + (k.level ? 1 : 0) }),
    { deliveredQty: 0, nioQty: 0, complaints: 0, open: 0, onTimeKnown: 0, onTimeYes: 0, escalated: 0 });
  return { ...t, ppm: t.deliveredQty ? Math.round((t.nioQty / t.deliveredQty) * 1_000_000) : null, onTimeRate: t.onTimeKnown ? t.onTimeYes / t.onTimeKnown : null };
}
