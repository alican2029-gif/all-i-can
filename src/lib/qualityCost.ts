// Fehlerkosten & Einsparungen (AP 3f). Reine Rechnung – ohne Store und React, auch unter `node --test`.
//   Betrag      = Menge × Satz, auf Cent gerundet (Stunden: Stundensatz der Firma, Stück: Stückwert der Buchung, Betrag: 1)
//   Weiterbelastbar an Lieferant nur, wenn die Meldung einen Lieferanten hat; Forderung offen → belastet → erstattet | abgelehnt
//   Einsparung  = Betrag pro Jahr an einer Maßnahme; realisiert, sobald die Maßnahme erledigt ist; Amortisation = Aufwand ÷ Einsparung
// Gleiche Prüfungen wie cost_rules_error / quality_costs_guard in der Datenbank (supabase/migrations/*_kosten.sql).
import type { CostBasis, CostClaim, CostRules, CostType, Measure, QualityCost } from '../types.ts';
export type { CostBasis, CostClaim, CostRules, CostType, QualityCost };

export const DEFAULT_COST_TYPES: CostType[] = [
  { code: 'ausschuss', label: 'Ausschuss (Material)', basis: 'stueck', rate: 0, active: true },
  { code: 'nacharbeit', label: 'Nacharbeit', basis: 'stunden', rate: 55, active: true },
  { code: 'sortieren', label: 'Sortieraufwand', basis: 'stunden', rate: 45, active: true },
  { code: 'stillstand', label: 'Stillstand', basis: 'stunden', rate: 120, active: true },
  { code: 'pauschale', label: 'Pauschale', basis: 'betrag', rate: 1, active: true },
];
export const BASIS_LABEL: Record<CostBasis, string> = { stunden: 'Stunden × Stundensatz', stueck: 'Stück × Stückwert', betrag: 'Betrag in €' };
export const BASIS_UNIT: Record<CostBasis, string> = { stunden: 'h', stueck: 'Stk.', betrag: '€' };
export const CLAIM_LABEL: Record<Exclude<CostClaim, ''>, string> = { offen: 'offen', belastet: 'belastet', erstattet: 'erstattet', abgelehnt: 'abgelehnt' };
/** Erlaubte nächste Forderungsschritte (wie in der Datenbank) */
export const CLAIM_NEXT: Record<CostClaim, CostClaim[]> = { '': [], offen: ['belastet', 'abgelehnt'], belastet: ['erstattet', 'abgelehnt', 'offen'], erstattet: [], abgelehnt: ['offen'] };

export const costTypesOf = (r?: CostRules) => r?.types ?? DEFAULT_COST_TYPES;
const cents = (n: number) => Math.round(n * 100) / 100;
const hasMax2 = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-9;
export const costAmount = (qty: number, rate: number) => cents(qty * rate);

export function costTypesError(types: CostType[], before: CostType[] = DEFAULT_COST_TYPES): string | null {
  if (!types.length || types.length > 30) return 'Kostenarten: 1 bis 30.';
  for (const t of types) {
    if (!/^[a-z0-9_-]{1,30}$/.test(t.code)) return `Code „${t.code}“: nur a–z, 0–9, - und _.`;
    const l = t.label.trim().length;
    if (l < 2 || l > 60) return `${t.code}: Bezeichnung 2 bis 60 Zeichen.`;
    if (!Number.isFinite(t.rate) || t.rate < 0 || t.rate > 100000 || !hasMax2(t.rate)) return `${t.label}: Satz 0 bis 100 000 €, höchstens 2 Nachkommastellen.`;
    if (t.basis === 'betrag' && t.rate !== 1) return `${t.label}: bei „Betrag“ ist der Satz immer 1.`;
  }
  if (new Set(types.map((t) => t.code)).size !== types.length) return 'Kostenart: Code doppelt.';
  const act = types.filter((t) => t.active);
  if (!act.length) return 'Mindestens eine aktive Kostenart.';
  if (new Set(act.map((t) => t.label.trim().toLowerCase())).size !== act.length) return 'Kostenart: Bezeichnung doppelt.';
  const gone = before.filter((o) => !types.some((t) => t.code === o.code)).map((o) => o.code);
  if (gone.length) return `Kostenarten werden deaktiviert, nicht gelöscht (${gone.join(', ')}).`;
  const moved = before.find((o) => types.some((t) => t.code === o.code && t.basis !== o.basis));
  if (moved) return `${moved.label}: die Grundlage ist fest.`;
  return null;
}
/** Neue Kostenart bekommt einen Code aus der Bezeichnung */
export function codeFor(label: string, used: string[]): string {
  const base = label.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'kosten';
  let c = base, n = 2;
  while (used.includes(c)) c = `${base}-${n++}`;
  return c;
}

/** Buchung vorbereiten und prüfen (gleiche Regeln wie quality_costs_guard) – ergibt die Buchung ohne id/by/createdAt oder einen Fehler */
export function planCost(p: { type?: CostType; qty: number; rate?: number; chargeable: boolean; supplier: string; hasSupplierId?: boolean; note: string; date: string }):
  { ok: true; v: Pick<QualityCost, 'costType' | 'typeLabel' | 'basis' | 'qty' | 'rate' | 'amount' | 'chargeable' | 'claim' | 'note' | 'date'> } | { ok: false; msg: string } {
  const t = p.type;
  if (!t || !t.active) return { ok: false, msg: 'Kostenart wählen (aktiv).' };
  if (!Number.isFinite(p.qty) || p.qty <= 0 || p.qty >= 1e9 || !hasMax2(p.qty)) return { ok: false, msg: `${t.basis === 'betrag' ? 'Betrag' : 'Menge'} größer 0, höchstens 2 Nachkommastellen.` };
  const rate = t.basis === 'stunden' ? t.rate : t.basis === 'betrag' ? 1 : (p.rate ?? t.rate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 100000 || !hasMax2(rate)) return { ok: false, msg: 'Stückwert 0 bis 100 000 €, höchstens 2 Nachkommastellen.' };
  if (t.basis === 'stueck' && rate === 0) return { ok: false, msg: 'Stückwert eintragen.' };
  if (p.chargeable && !p.supplier.trim() && !p.hasSupplierId) return { ok: false, msg: 'Weiterbelasten geht nur mit Lieferant an der Meldung.' };
  if (p.note.length > 1000) return { ok: false, msg: 'Notiz: höchstens 1000 Zeichen.' };
  return { ok: true, v: { costType: t.code, typeLabel: t.label, basis: t.basis, qty: p.qty, rate, amount: costAmount(p.qty, rate), chargeable: p.chargeable, claim: p.chargeable ? 'offen' : '', note: p.note.trim(), date: p.date } };
}

// ---------- Auswertung ----------
export interface CostTotals {
  total: number; chargeable: number; open: number; charged: number; recovered: number; rejected: number;
  byType: { code: string; label: string; amount: number; n: number }[];
  byMonth: { month: string; amount: number }[];
  count: number;
}
const live = (c: QualityCost) => !c.removed;
/** Fehlerkosten im Zeitraum [from, to] (nach Kostendatum) */
export function costTotals(costs: QualityCost[], from: string, to: string): CostTotals {
  const xs = costs.filter((c) => live(c) && c.kind === 'fehler' && c.date >= from && c.date <= to);
  const sum = (f: (c: QualityCost) => boolean) => cents(xs.filter(f).reduce((s, c) => s + c.amount, 0));
  const byType = new Map<string, { code: string; label: string; amount: number; n: number }>();
  const byMonth = new Map<string, number>();
  for (const c of xs) {
    const t = byType.get(c.costType) ?? { code: c.costType, label: c.typeLabel, amount: 0, n: 0 };
    t.amount = cents(t.amount + c.amount); t.n++; byType.set(c.costType, t);
    byMonth.set(c.date.slice(0, 7), cents((byMonth.get(c.date.slice(0, 7)) ?? 0) + c.amount));
  }
  return {
    total: sum(() => true), chargeable: sum((c) => c.chargeable), open: sum((c) => c.claim === 'offen'), charged: sum((c) => c.claim === 'belastet'),
    recovered: sum((c) => c.claim === 'erstattet'), rejected: sum((c) => c.claim === 'abgelehnt'),
    byType: [...byType.values()].sort((a, b) => b.amount - a.amount), byMonth: [...byMonth.entries()].sort().map(([month, amount]) => ({ month, amount })), count: xs.length,
  };
}
/** Fehlerkosten einer Meldung (ohne Stornos) */
export const defectCost = (costs: QualityCost[], defectId: string) => cents(costs.filter((c) => live(c) && c.kind === 'fehler' && c.refId === defectId).reduce((s, c) => s + c.amount, 0));

export interface SavingRow { measure: Measure | undefined; measureId: string; perYear: number; invest: number; realized: boolean; paybackMonths: number | null; entries: QualityCost[] }
/** Einsparungen je Maßnahme; realisiert = Maßnahme erledigt */
export function savings(costs: QualityCost[], measures: Measure[]): { rows: SavingRow[]; realized: number; planned: number; invest: number } {
  const by = new Map<string, QualityCost[]>();
  costs.filter((c) => live(c) && c.kind === 'einsparung').forEach((c) => by.set(c.refId, [...(by.get(c.refId) ?? []), c]));
  const rows: SavingRow[] = [...by.entries()].map(([id, es]) => {
    const m = measures.find((x) => x.id === id);
    const perYear = cents(es.reduce((s, c) => s + c.amount, 0)), invest = cents(es.reduce((s, c) => s + c.invest, 0));
    return { measure: m, measureId: id, perYear, invest, realized: !!m?.done, paybackMonths: perYear > 0 ? Math.round((invest / perYear) * 12 * 10) / 10 : null, entries: es };
  }).sort((a, b) => b.perYear - a.perYear);
  return { rows, realized: cents(rows.filter((r) => r.realized).reduce((s, r) => s + r.perYear, 0)), planned: cents(rows.filter((r) => !r.realized).reduce((s, r) => s + r.perYear, 0)), invest: cents(rows.reduce((s, r) => s + r.invest, 0)) };
}
export const eur = (n: number) => n.toLocaleString('de-AT', { style: 'currency', currency: 'EUR' });
/** Kennzahl-Kachel: ab 1.000 € oder bei ganzen Beträgen ohne Cent („1.250.000 €“), sonst mit Cent; den exakten Wert zeigt der Tooltip (eur) */
export const eurKpi = (n: number) => n.toLocaleString('de-AT', { style: 'currency', currency: 'EUR', maximumFractionDigits: Math.abs(n) >= 1000 || Number.isInteger(n) ? 0 : 2, minimumFractionDigits: 0 });
