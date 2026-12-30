// Offizielle Zahlen (Stufe B2b): alles, was Kennzahlen, eingefrorene Stände oder Nachweise aus Meldungen ableitet, sieht dieselben Meldungen
// wie QM und Abteilungen – Meldungen in der Erstprüfung zählen für niemanden mit. Rein, ohne Store und React (Tests laufen direkt).
import type { AppState, Defect, Supplier, QualityCost } from '../types.ts';
import { officialState } from './firstReviewLogic.ts';
import { DEFAULT_RULES, supplierKpis } from './supplierKpi.ts';
import { buildScorecardSnap, DEFAULT_RATING, rate } from './supplierRating.ts';
import { supplierAuditResult } from './supplierAudit.ts';

type Feat = Pick<AppState, 'features'>;
type WithDefects = Feat & { defects: Defect[] };

/** Live-Stand einer Jahres-Scorecard: nur offizielle Meldungen, damit nie ungefilterte Zahlen eingefroren werden */
export function scorecardSnapOf(s: Pick<AppState, 'suppliers' | 'orders' | 'defects' | 'reports' | 'audits' | 'supplierRules' | 'features'>, x: Supplier, year: number, today: string) {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const rule = s.supplierRules?.rating ?? DEFAULT_RATING;
  const official = officialState(s);
  const k = supplierKpis({ suppliers: (s.suppliers ?? []).map((y) => (y.id === x.id ? { ...y, active: true } : y)), orders: s.orders, defects: official.defects, reports: s.reports, from, to, today: today < to ? today : to, rules: s.supplierRules ?? DEFAULT_RULES }).find((y) => y.supplier.id === x.id)!;
  const audit = supplierAuditResult(s.audits ?? [], x, s.suppliers ?? [], to);
  return buildScorecardSnap(x, year, k, rate(k, audit?.pct ?? null, rule), rule, official.defects, from, to, audit);
}

/** Kundenreklamationen für Audit-Programm und -Vorbereitung (Produktgruppen-Abdeckung) */
export const reklamationDefects = (s: WithDefects): Defect[] => officialState(s).defects.filter((d) => d.origin === 'reklamation');

/** Meldungen der letzten 90 Tage zu einem Artikel (Hinweis in der Prüfkarte) */
export const recentArticleDefects = (s: Partial<WithDefects>, art: string, today: string, days = 90): Defect[] => {
  const a = art.trim().toLowerCase(); if (!a) return [];
  const diff = (x: string, y: string) => Math.round((new Date(y + 'T00:00:00Z').getTime() - new Date(x + 'T00:00:00Z').getTime()) / 86400000);
  return officialState({ defects: s.defects ?? [], features: s.features }).defects.filter((x) => x.article.trim().toLowerCase().includes(a) && diff(x.createdAt.slice(0, 10), today) <= days);
};

/** Lieferantenmeldungen des Jahres ohne erfasste Fehlerkosten (Hinweis in Kosten) */
export const supplierDefectsWithoutCost = (s: WithDefects, year: string, costs: Pick<QualityCost, 'refId' | 'removed'>[]): number =>
  officialState(s).defects.filter((d) => (d.supplier || d.supplierId) && d.createdAt.slice(0, 4) === year && !costs.some((c) => c.refId === d.id && !c.removed)).length;

/** Nachweiszeilen aus Meldungen (Audit-Vorbereitung): Sperren, offene Meldungen, Reklamationen, Qualitätskultur */
export function defectEvidence(ref: string, state: WithDefects, yearStart: string): string[] {
  const s = officialState(state); const out: string[] = [];
  if (ref.startsWith('8.7') || ref === 'P10') out.push(`${s.defects.filter((d) => d.blocked).length} Meldungen mit Sofort-Sperre, ${s.defects.filter((d) => d.status === 'offen').length} noch ohne Analyse`);
  if (ref.startsWith('9.1.2') || ref.startsWith('5.1.2') || ref.startsWith('8.5.5')) {
    const rk = s.defects.filter((d) => d.origin === 'reklamation');
    out.push(`${rk.length} Kundenreklamationen erfasst (${rk.filter((d) => d.createdAt.slice(0, 10) >= yearStart).length} im laufenden Jahr)`);
  }
  return out;
}

/** Meldungen direkt aus der Produktion (Qualitätskultur-Indikator) */
export const producerDefectCount = (s: WithDefects): number => officialState(s).defects.filter((d) => d.reporterRole === 'melder').length;
