// Reine Logik für LPA-Plan und Auswertung (AP B3). Gerechnet wird nur mit Kalendertagen „JJJJ-MM-TT“ der Firma.
import type { LpaDone, LpaFinding, LpaPlan, LpaRhythm } from '../types';

export const RHYTHMS: LpaRhythm[] = ['tag', 'woche', 'monat', 'quartal', 'jahr'];
export const RHYTHM_LABEL: Record<LpaRhythm, string> = { tag: 'Arbeitstag', woche: 'Woche', monat: 'Monat', quartal: 'Quartal', jahr: 'Jahr' };
export const LPA_TARGET_MAX = 31;

export interface Period { start: string; end: string; label: string }
export interface PeriodResult extends Period { target: number; done: number; met: boolean }
export type LpaLight = 'gruen' | 'gelb' | 'rot' | 'aus';
export interface PlanState { light: LpaLight; text: string; current: PeriodResult; previous: PeriodResult | null }

const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
const toDay = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => { const d = toDate(day); d.setUTCDate(d.getUTCDate() + n); return toDay(d); };
const de = (day: string) => `${day.slice(8)}.${day.slice(5, 7)}.`;
const weekday = (day: string) => (toDate(day).getUTCDay() + 6) % 7; // 0 = Montag
const MONTHS = ['Jän', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

/** ISO-Kalenderwoche: die Woche des Donnerstags zählt */
export function isoWeek(day: string): number {
  const thu = toDate(addDays(day, 3 - weekday(day)));
  return 1 + Math.floor((thu.getTime() - Date.UTC(thu.getUTCFullYear(), 0, 1)) / (7 * 86_400_000));
}

const monthSpan = (year: number, month0: number, count: number) => ({
  start: toDay(new Date(Date.UTC(year, month0, 1))), end: toDay(new Date(Date.UTC(year, month0 + count, 0))),
});

/** Zeitraum, in dem der Tag liegt */
export function periodOf(rhythm: LpaRhythm, day: string): Period {
  const y = Number(day.slice(0, 4)); const m = Number(day.slice(5, 7)) - 1;
  if (rhythm === 'tag') return { start: day, end: day, label: de(day) };
  if (rhythm === 'woche') { const start = addDays(day, -weekday(day)); return { start, end: addDays(start, 6), label: `KW ${isoWeek(day)}` }; }
  if (rhythm === 'monat') return { ...monthSpan(y, m, 1), label: `${MONTHS[m]} ${y}` };
  if (rhythm === 'quartal') return { ...monthSpan(y, m - (m % 3), 3), label: `Q${Math.floor(m / 3) + 1} ${y}` };
  return { ...monthSpan(y, 0, 12), label: String(y) };
}

/** Der Zeitraum davor; beim Tages-Rhythmus der letzte Arbeitstag (Montag–Freitag) */
export function previousPeriod(rhythm: LpaRhythm, p: Period): Period {
  let day = addDays(p.start, -1);
  if (rhythm === 'tag') while (weekday(day) > 4) day = addDays(day, -1);
  return periodOf(rhythm, day);
}

/** Zählt der Durchgang für diesen Plan? Ohne Arbeitsplatz im Plan zählt jeder Arbeitsplatz. */
export const countsFor = (plan: LpaPlan, r: LpaDone) =>
  r.checklistId === plan.checklistId && r.layer === plan.layer && (plan.workplaceId === null || r.workplaceId === plan.workplaceId);

export function periodResult(plan: LpaPlan, runs: LpaDone[], p: Period): PeriodResult {
  // Am Wochenende gibt es beim Tages-Rhythmus kein Soll
  const target = plan.rhythm === 'tag' && weekday(p.start) > 4 ? 0 : plan.target;
  const done = runs.filter((r) => countsFor(plan, r) && r.day >= p.start && r.day <= p.end).length;
  return { ...p, target, done, met: done >= target };
}

/** Die letzten n Zeiträume ab „gültig ab“, ältester zuerst; der laufende steht am Ende */
export function planHistory(plan: LpaPlan, runs: LpaDone[], today: string, n = 6): PeriodResult[] {
  const out: PeriodResult[] = [];
  let p = periodOf(plan.rhythm, today);
  while (out.length < n && p.end >= plan.validFrom) {
    out.unshift(periodResult(plan, runs, p));
    p = previousPeriod(plan.rhythm, p);
  }
  return out;
}

/**
 * Ampel eines Plans:
 * grün = Soll im laufenden Zeitraum erfüllt · rot = Soll im letzten ganzen Zeitraum verfehlt und noch nicht aufgeholt ·
 * gelb = laufender Zeitraum noch offen · aus = Plan beginnt erst oder ist deaktiviert.
 */
export function planState(plan: LpaPlan, runs: LpaDone[], today: string): PlanState {
  const current = periodResult(plan, runs, periodOf(plan.rhythm, today));
  const before = previousPeriod(plan.rhythm, current);
  // Ein angebrochener erster Zeitraum zählt nie als verfehlt
  const previous = before.start >= plan.validFrom ? periodResult(plan, runs, before) : null;
  if (!plan.active) return { light: 'aus', text: 'Deaktiviert', current, previous };
  if (plan.validFrom > today) return { light: 'aus', text: `Beginnt am ${de(plan.validFrom)}`, current, previous: null };
  if (current.target > 0 && current.met) return { light: 'gruen', text: 'Soll erfüllt', current, previous };
  if (previous && !previous.met) return { light: 'rot', text: `${previous.label}: nur ${previous.done} von ${previous.target}`, current, previous };
  if (current.target === 0) return { light: 'gruen', text: 'Heute kein Soll', current, previous };
  return { light: 'gelb', text: `Noch ${current.target - current.done} offen`, current, previous };
}

/** Gesamtampel über alle aktiven Pläne */
export function overallLight(states: PlanState[]): LpaLight {
  const l = states.map((s) => s.light);
  return l.includes('rot') ? 'rot' : l.includes('gelb') ? 'gelb' : l.includes('gruen') ? 'gruen' : 'aus';
}

export interface Summary { audits: number; ok: number; nok: number; rate: number | null }
/** Erfüllungsgrad der Prüfpunkte (i. O. / bewertet) ab einem Tag, gesamt oder je Layer */
export function summarize(runs: LpaDone[], from: string, layer?: number): Summary {
  const l = runs.filter((r) => r.day >= from && (layer === undefined || r.layer === layer));
  const ok = l.reduce((n, r) => n + r.ok, 0); const nok = l.reduce((n, r) => n + r.nok, 0);
  return { audits: l.length, ok, nok, rate: ok + nok === 0 ? null : Math.round((ok / (ok + nok)) * 100) };
}

/** Häufigste Abweichungen ab einem Tag; Text aus der neuesten Version */
export function topFindings(findings: LpaFinding[], from: string, max = 5) {
  const by = new Map<string, { checklistId: string; itemId: string; text: string; count: number; last: string }>();
  for (const f of findings) {
    if (f.day < from) continue;
    const k = `${f.checklistId}|${f.itemId}`;
    const e = by.get(k);
    if (!e) by.set(k, { checklistId: f.checklistId, itemId: f.itemId, text: f.text, count: 1, last: f.day });
    else { e.count++; if (f.day >= e.last) { e.last = f.day; e.text = f.text; } }
  }
  return [...by.values()].sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : -1)).slice(0, max);
}
