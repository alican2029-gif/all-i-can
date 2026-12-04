// A/B/C-Lieferantenbewertung (AP 3c). Reine Rechnung – ohne Store und React, auch unter `node --test`.
//   Qualität   = Punkte aus der PPM: bis ppmGood 100, ab ppmBad 0, dazwischen linear (keine Stück-Lieferung → fehlt)
//   Audit      = Erfüllungsgrad des letzten freigegebenen Lieferantenaudits bis Zeitraumende in %, höchstens 3 Jahre alt
//                (supplierAudit.ts, AP 3e; fehlt sonst)
//   Liefertreue= termingerechte ÷ erfasste Lieferungen × 100 (keine Angabe → fehlt)
//   Gesamt     = gewichteter Mittelwert der vorhandenen Kriterien; die Gewichte fehlender Kriterien verteilen sich anteilig.
//   Klasse     = A ab aMin, B ab bMin, sonst C; ohne jedes Kriterium „nicht bewertbar“.
import type { Defect, RatingResult, RatingRule, ScorecardSnap, Supplier, SupplierAuditResult } from '../types.ts';
import type { SupplierKpi } from './supplierKpi.ts';
export type { RatingResult, RatingRule };

export const DEFAULT_RATING: RatingRule = { wQuality: 60, wAudit: 25, wDelivery: 15, ppmGood: 100, ppmBad: 5000, aMin: 80, bMin: 60 };

export function ratingRuleError(r: RatingRule): string | null {
  const vals = [r.wQuality, r.wAudit, r.wDelivery, r.ppmGood, r.ppmBad, r.aMin, r.bMin];
  if (vals.some((v) => !Number.isInteger(v) || v < 0)) return 'Bewertung: bitte ganze Zahlen ab 0.';
  if (r.wQuality + r.wAudit + r.wDelivery !== 100) return 'Gewichtung: Summe muss 100 % sein.';
  if (r.ppmBad <= r.ppmGood || r.ppmBad > 1_000_000) return 'PPM-Grenzen: „0 Punkte ab“ muss größer als „100 Punkte bis“ sein.';
  if (r.aMin > 100 || r.bMin < 1 || r.aMin <= r.bMin) return 'Klassengrenzen: A über B, beide 1 bis 100.';
  return null;
}
export const ratingFromRow = (j: unknown): RatingRule => {
  const g = (j && typeof j === 'object' ? (j as Record<string, unknown>).rating : null) as Record<string, unknown> | null;
  if (!g) return DEFAULT_RATING;
  const n = (k: string, d: number) => (typeof g[k] === 'number' ? (g[k] as number) : d);
  return { wQuality: n('w_quality', 60), wAudit: n('w_audit', 25), wDelivery: n('w_delivery', 15), ppmGood: n('ppm_good', 100), ppmBad: n('ppm_bad', 5000), aMin: n('a_min', 80), bMin: n('b_min', 60) };
};
export const ratingToRow = (r: RatingRule) => ({ w_quality: r.wQuality, w_audit: r.wAudit, w_delivery: r.wDelivery, ppm_good: r.ppmGood, ppm_bad: r.ppmBad, a_min: r.aMin, b_min: r.bMin });

const r1 = (n: number) => Math.round(n * 10) / 10;
export function qualityScore(ppm: number | null, r: RatingRule): number | null {
  if (ppm === null) return null;
  if (ppm <= r.ppmGood) return 100;
  if (ppm >= r.ppmBad) return 0;
  return r1(100 * (r.ppmBad - ppm) / (r.ppmBad - r.ppmGood));
}
export const classOf = (total: number | null, r: RatingRule): 'A' | 'B' | 'C' | null => (total === null ? null : total >= r.aMin ? 'A' : total >= r.bMin ? 'B' : 'C');

/** Bewertung aus den Kennzahlen; audit = Ergebnis in % oder null */
export function rate(k: Pick<SupplierKpi, 'ppm' | 'onTimeRate'>, audit: number | null, r: RatingRule): RatingResult {
  const quality = qualityScore(k.ppm, r);
  const delivery = k.onTimeRate === null ? null : r1(k.onTimeRate * 100);
  const a = audit === null ? null : r1(Math.max(0, Math.min(100, audit)));
  const parts = [['quality', quality, r.wQuality], ['audit', a, r.wAudit], ['delivery', delivery, r.wDelivery]] as const;
  const used = parts.filter(([, v, w]) => v !== null && w > 0);
  const sumW = used.reduce((s, [, , w]) => s + w, 0);
  const weights = { quality: 0, audit: 0, delivery: 0 };
  for (const [key, , w] of used) weights[key] = r1((w / sumW) * 100);
  const total = sumW ? r1(used.reduce((s, [, v, w]) => s + (v as number) * w, 0) / sumW) : null;
  return { quality, audit: a, delivery, weights, total, class: classOf(total, r), missing: parts.filter(([, v]) => v === null).map(([key]) => key) };
}

/** Stand der Jahres-Scorecard (wird versiegelt) – nur Zahlen und Verweise, keine Personendaten außer Lieferant */
export function buildScorecardSnap(x: Supplier, year: number, k: SupplierKpi, rating: RatingResult, rule: RatingRule, defects: Defect[], from: string, to: string, audit: SupplierAuditResult | null = null): ScorecardSnap {
  const ids = new Set(k.defectIds);
  const mine = defects.filter((d) => ids.has(d.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return {
    supplier: { id: x.id, nr: x.nr, name: x.name }, year, from, to, rule,
    kpi: { deliveries: k.deliveries, deliveredQty: k.deliveredQty, otherUnits: k.otherUnits, nioQty: k.nioQty, ppm: k.ppm, complaints: k.complaints, openComplaints: k.openComplaints,
      reports: k.reports, openReports: k.openReports, onTimeKnown: k.onTimeKnown, onTimeYes: k.onTimeYes, onTimeRate: k.onTimeRate, level: k.level,
      repeats: k.repeats.map((h) => ({ errorType: h.errorType, n: h.n, level: h.level })) },
    rating,
    audit,
    defects: mine.map((d) => ({ id: d.id, nr: d.nr, date: d.createdAt.slice(0, 10), errorType: d.errorType, qty: d.qty, status: d.status })),
  };
}
/** Daten für das Siegel – gleiche Reihenfolge wie supplier_scorecard_digest in der Datenbank */
export const scorecardSealInput = (c: { supplierId: string; year: number; version: number; snap: ScorecardSnap; by: string; releasedAt: string; reason: string }) =>
  JSON.stringify({ supplier: c.supplierId, year: c.year, v: c.version, snap: c.snap, by: c.by, at: c.releasedAt, reason: c.reason });
