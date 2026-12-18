// Paket 2.4b – risikobasierte Auditdichte: deterministisch aus eigenen Daten, jede Empfehlung mit „Basis: …“.
// Keine KI, keine fremden Normtexte. Der Server speichert nur das Ergebnis (recommended_interval, density_basis, Übersteuerung mit Grund).
//
// Punkte (Fenster 12 Monate, offene Fälle zählen):
//   offene Hauptabweichung aus früheren Audits des Umfangs   3 je Stück
//   offene Nebenabweichung                                   1 je Stück
//   offener 8D zu Fehlermeldungen des Umfangs                2 je Stück
//   Fehlermeldungen des Umfangs in 12 Monaten                ab 4: 1 Punkt, ab 10: 2 Punkte
//   FMEA-Zeilen mit Aufgabenpriorität „hoch“ (Regel je Dokument)  1 je Zeile, höchstens 4
// Stufen: ab 8 Punkten 2× pro Jahr · ab 3 Punkten 1× pro Jahr · darunter 1× pro Jahr, außer die Absenkung ist belegt.
// Absenkung (18 Monate / 3 Jahre) nie allein wegen „keine Fehler“: sie verlangt abgeschlossene Audits des Umfangs ohne offene
// Hauptabweichung (18 Monate: eines in den letzten 18 Monaten; 3 Jahre: zwei in den letzten 36 Monaten, davon keine Hauptabweichung).
// Dünne Basis (weniger als 3 Datenpunkte und kein abgeschlossenes Audit) und Systemaudits ohne Prozess/Produktgruppe: Standard 1× pro Jahr.
import type { AuditInterval, AuditKind, AuditPlanItem, DensityBasis, Defect, FmeaDoc, FmeaRow, MapProcess, QAudit, Report8D } from '../types.ts';
import { AUDIT_INTERVAL_LABEL, AUDIT_INTERVAL_MONTHS } from '../types.ts';
import { rowAp, withRule } from './fmeaLogic.ts';
import { norm } from './auditTeamLogic.ts';

export const DEFAULT_INTERVAL: AuditInterval = 'jaehrlich';
export const THIN_MIN = 3;
export const SCORE_HALF = 8;
export const SCORE_YEAR = 3;
export const MIN_OVERRIDE_REASON = 15;
export const INTERVALS: AuditInterval[] = ['halbjaehrlich', 'jaehrlich', '18_monate', '3_jahre'];

export interface DensityScope { kind: AuditKind; processId?: string | null; productGroup?: string }
export interface DensityCtx {
  audits: QAudit[]; defects: Pick<Defect, 'id' | 'createdAt' | 'location' | 'productGroup' | 'status'>[];
  reports: Pick<Report8D, 'id' | 'defectId' | 'status'>[];
  fmeaRows: (Pick<FmeaRow, 'docId' | 'step' | 'b' | 'a' | 'e'> & { ruleVersion?: 1 | 2 })[]; fmeaDocs: Pick<FmeaDoc, 'id' | 'scope'>[];
  procs: Pick<MapProcess, 'id' | 'name' | 'teams'>[]; today: string;
}
export interface Density { interval: AuditInterval; thin: boolean; score: number; basis: DensityBasis; due?: string; lastDone?: string }

const monthsAgo = (today: string, n: number) => { const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - n, +today.slice(8, 10))); return d.toISOString().slice(0, 10); };
export const addMonths = (d: string, n: number) => { const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 + n, +d.slice(8, 10))); return t.toISOString().slice(0, 10); };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const openFinding = (f: QAudit['findings'][number]) => !f.closedAt && (f.kind === 'haupt' || f.kind === 'neben');

const inScope = (a: QAudit, s: DensityScope) =>
  s.kind === 'prozess' ? !!s.processId && a.processId === s.processId : s.kind === 'produkt' ? !!s.productGroup && a.productGroup === s.productGroup : false;

function tokens(s: DensityScope, procs: DensityCtx['procs']): string[] {
  if (s.kind !== 'prozess') return [];
  const p = procs.find((x) => x.id === s.processId);
  return p ? Array.from(new Set([...p.name.split('/'), ...p.teams].map(norm).filter((t) => t.length >= 3))) : [];
}

/** Empfohlene Auditdichte für einen Umfang (Prozess, Produktgruppe, sonst System/extern → Standard) */
export function densityFor(s: DensityScope, ctx: DensityCtx): Density {
  const standard = (why: string, extra: Partial<DensityBasis> = {}): Density => ({
    interval: DEFAULT_INTERVAL, thin: true, score: 0,
    basis: { score: 0, thin: true, lines: [why], text: `Basis: ${why} → Standardwert ${AUDIT_INTERVAL_LABEL[DEFAULT_INTERVAL]}.`, ...extra },
  });
  const scoped = (s.kind === 'prozess' && !!s.processId) || (s.kind === 'produkt' && !!s.productGroup);
  if (!scoped) return standard(s.kind === 'prozess' || s.kind === 'produkt' ? 'kein Prozess bzw. keine Produktgruppe gewählt' : 'Systemaudit und externe Audits haben keinen einzelnen Prozess');

  const since12 = monthsAgo(ctx.today, 12);
  const mine = ctx.audits.filter((a) => inScope(a, s));
  const done = mine.filter((a) => a.status === 'abgeschlossen').sort((a, b) => b.date.localeCompare(a.date));
  const openMain = mine.reduce((n, a) => n + a.findings.filter((f) => openFinding(f) && f.kind === 'haupt').length, 0);
  const openMinor = mine.reduce((n, a) => n + a.findings.filter((f) => openFinding(f) && f.kind === 'neben').length, 0);

  const toks = tokens(s, ctx.procs);
  const defects = ctx.defects.filter((d) => d.createdAt.slice(0, 10) >= since12 && (s.kind === 'produkt' ? d.productGroup === s.productGroup : toks.some((t) => norm(d.location) === t || norm(d.location).includes(t))));
  const ids = new Set(defects.map((d) => d.id));
  const open8d = ctx.reports.filter((r) => ids.has(r.defectId) && r.status !== 'freigegeben').length;

  const docs = ctx.fmeaDocs.map((d) => ({ id: d.id, scope: d.scope }));
  const rows = withRule(ctx.fmeaRows.map((r) => ({ ...r })), docs);
  const grp = norm(s.productGroup);
  const hiRows = rows.filter((r) => {
    if (rowAp({ b: r.b, a: r.a, e: r.e, ruleVersion: r.ruleVersion }) !== 'H') return false;
    if (s.kind === 'produkt') { const d = ctx.fmeaDocs.find((x) => x.id === r.docId); return !!grp && norm(d?.scope?.product).includes(grp); }
    return toks.some((t) => norm(r.step).includes(t));
  });
  const hi = hiRows.length;
  const defectPts = defects.length >= 10 ? 2 : defects.length >= 4 ? 1 : 0;
  const score = openMain * 3 + openMinor + open8d * 2 + defectPts + Math.min(hi, 4);
  const points = openMain + openMinor + open8d + defects.length + hi;

  const lines: string[] = [];
  if (openMain) lines.push(plural(openMain, 'offene Hauptabweichung', 'offene Hauptabweichungen'));
  if (openMinor) lines.push(plural(openMinor, 'offene Nebenabweichung', 'offene Nebenabweichungen'));
  if (open8d) lines.push(plural(open8d, 'offener 8D', 'offene 8D'));
  if (defects.length) lines.push(`${plural(defects.length, 'Fehlermeldung', 'Fehlermeldungen')} in 12 Monaten`);
  if (hi) lines.push(`${plural(hi, 'FMEA-Zeile', 'FMEA-Zeilen')} mit Priorität hoch`);
  lines.push(done.length ? `letztes abgeschlossenes Audit ${done[0].date}` : 'noch kein abgeschlossenes Audit');
  const lastDone = done[0]?.date;

  const mk = (interval: AuditInterval, thin: boolean, blocked?: string): Density => {
    const text = `Basis: ${lines.join(', ')} (${score} Punkt${score === 1 ? '' : 'e'}) → ${AUDIT_INTERVAL_LABEL[interval]}${thin ? ' (Standardwert, Datenbasis zu dünn)' : ''}${blocked ? `. ${blocked}` : ''}`;
    return { interval, thin, score, lastDone, due: lastDone ? addMonths(lastDone, AUDIT_INTERVAL_MONTHS[interval]) : undefined, basis: { score, thin, lines, text, ...(blocked ? { blocked } : {}) } };
  };
  if (score >= SCORE_HALF) return mk('halbjaehrlich', false);
  if (score >= SCORE_YEAR) return mk('jaehrlich', false);
  if (points < THIN_MIN && !done.length) return mk(DEFAULT_INTERVAL, true);

  // Absenkung nur mit Audit-Nachweis
  const clean = (a: QAudit) => !a.findings.some((f) => f.kind === 'haupt');
  const in18 = done.filter((a) => a.date >= monthsAgo(ctx.today, 18));
  const in36 = done.filter((a) => a.date >= monthsAgo(ctx.today, 36));
  if (!openMain && score === 0 && in36.length >= 2 && in36.every(clean)) return mk('3_jahre', false);
  if (!openMain && score <= 2 && in18.length >= 1 && clean(in18[0])) return mk('18_monate', false);
  return mk(DEFAULT_INTERVAL, false, 'Absenkung nicht möglich: dafür braucht es abgeschlossene Audits dieses Umfangs ohne Hauptabweichung im jüngeren Zeitraum');
}

/** Gilt für den Plan-Eintrag: übersteuert (mit Grund) oder empfohlen */
export const effectiveInterval = (p: Pick<AuditPlanItem, 'override' | 'recommended'>): AuditInterval | undefined => p.override ?? p.recommended;
export const overrideError = (override: AuditInterval | '' | undefined, reason: string): string | null =>
  override && reason.trim().length < MIN_OVERRIDE_REASON ? `Eigene Häufigkeit: Begründung mit mindestens ${MIN_OVERRIDE_REASON} Zeichen nötig (z. B. Kunden- oder Managementvorgabe).` : null;

/** Wie viele Plan-Einträge sollte ein Umfang im Planjahr haben? 2× pro Jahr = 2, sonst 1 (bei 18 Monaten/3 Jahren nur, wenn fällig) */
export function expectedInYear(interval: AuditInterval, lastDone: string | undefined, year: number): number {
  if (interval === 'halbjaehrlich') return 2;
  if (interval === 'jaehrlich' || !lastDone) return 1;
  const due = addMonths(lastDone, AUDIT_INTERVAL_MONTHS[interval]);
  return +due.slice(0, 4) <= year ? 1 : 0;
}
