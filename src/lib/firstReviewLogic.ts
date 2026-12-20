// Paket 5.3a – Abteilungs-Erstprüfung interner Fehlermeldungen. Reine Regeln ohne Store, React und Server (Spiegel der Datenbank-Regeln
// in supabase/migrations/20261220100000_abteilungs_erstpruefung.sql; dort wird alles zusätzlich per RLS erzwungen).
// Grundsatz: nur Meldungen mit Richtung „intern“ und ohne Sofort-Sperre; Kunde/Lieferant und Sperre treten nie ein und verlassen die Erstprüfung sofort.
import type { Defect, Department, PersonDept } from '../types.ts';
import { featureOn } from './featureLogic.ts';

export const FIRST_REVIEW_FLAG = 'erstpruefung';
export const REASON_MIN = 15;
export const DAYS_MIN = 10;
export const DAYS_MAX = 14;
export const DAYS_DEFAULT = 14;
export const clampDays = (n: number | null | undefined): number => (Number.isFinite(n as number) ? Math.min(DAYS_MAX, Math.max(DAYS_MIN, Math.round(n as number))) : DAYS_DEFAULT);

export type ReviewAction = 'freigeben' | 'schliessen';
export const ACTION_LABEL: Record<ReviewAction, string> = { freigeben: 'Freigeben', schliessen: 'Begründet schließen' };
export const STATE_LABEL = { erstpruefung: 'Zur Erstprüfung', freigegeben: 'Freigegeben', geschlossen: 'Begründet geschlossen' } as const;

const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diffDays = (a: string, b: string) => Math.round((new Date(a + 'T00:00:00Z').getTime() - new Date(b + 'T00:00:00Z').getTime()) / 86400000);

/** Ist die Meldung gerade in der Erstprüfung? Bei ausgeschaltetem Firmenschalter nie (laufende Fälle sind dann wieder normal sichtbar). */
export const inFirstReview = (d: Pick<Defect, 'reviewState'>, flagOn: boolean): boolean => flagOn && d.reviewState === 'erstpruefung';

/** Tritt eine neue Meldung in die Erstprüfung ein? Nur intern, nicht gesperrt, Abteilung hat die Erstprüfung an, Firmenschalter an. */
export function enters(d: Pick<Defect, 'direction' | 'blocked'>, dept: Pick<Department, 'firstReview'> | undefined, flagOn: boolean): boolean {
  if (!flagOn || !dept?.firstReview) return false;
  return (d.direction ?? 'intern') === 'intern' && !d.blocked;
}

/** Verlässt die Meldung bei dieser Änderung die Erstprüfung sofort? (Richtung Kunde/Lieferant oder neue Sofort-Sperre) */
export function leavesOnChange(d: Pick<Defect, 'reviewState'>, next: { direction?: string | null; blocked?: boolean | null }): string | null {
  if (d.reviewState !== 'erstpruefung') return null;
  if (next.direction === 'kunde') return 'Richtung auf Kunde umgestellt';
  if (next.direction === 'lieferant') return 'Richtung auf Lieferant umgestellt';
  if (next.blocked === true) return 'Sofort-Sperre gesetzt';
  return null;
}

/**
 * Klärfall (kein stilles Durchrutschen): interne, nicht gesperrte Meldung einer Person ganz ohne Abteilung, obwohl mindestens eine Abteilung die Erstprüfung hat.
 * Sie geht ohne Abteilung in die Erstprüfung; nur das QM (und der Melder) sieht und entscheidet sie.
 */
export function entersClarify(d: Pick<Defect, 'direction' | 'blocked'>, reporterDepts: readonly string[], depts: readonly Pick<Department, 'firstReview' | 'active'>[], flagOn: boolean): boolean {
  if (!flagOn || reporterDepts.length > 0) return false;
  return (d.direction ?? 'intern') === 'intern' && !d.blocked && depts.some((x) => x.active && x.firstReview);
}
export const applyClarify = (d: Defect, today: string): Defect =>
  ({ ...d, reviewState: 'erstpruefung', reviewDept: undefined, reviewDue: addDays(today, DAYS_DEFAULT), reviewBy: '', reviewAt: undefined, reviewReason: '' });

/** Eintritt anwenden (Prototyp-Modus; mit Supabase setzt das der Server) */
export const applyEntry = (d: Defect, dept: Department, today: string): Defect =>
  ({ ...d, reviewState: 'erstpruefung', reviewDept: dept.code, reviewDue: addDays(today, clampDays(dept.firstReviewDays)), reviewBy: '', reviewAt: undefined, reviewReason: '' });

/** Austritt durch Richtungswechsel/Sperre: Freigabe durch „System“ mit Grund */
export const applyRelease = (d: Defect, reason: string, at: string): Defect => ({ ...d, reviewState: 'freigegeben', reviewBy: 'System', reviewAt: at, reviewReason: reason });

/** Prüfung der Entscheidung (null = in Ordnung) */
export function decideError(action: ReviewAction, reason: string): string | null {
  if (action === 'schliessen' && reason.trim().length < REASON_MIN) return `Bitte begründen (mindestens ${REASON_MIN} Zeichen).`;
  return null;
}

/** Entscheidung anwenden (Prototyp-Modus): freigegeben bzw. begründet geschlossen (Status „freigegeben“ + Abschluss, nichts wird gelöscht) */
export function applyDecision(d: Defect, action: ReviewAction, reason: string, by: string, at: string): Defect {
  if (action === 'freigeben') return { ...d, reviewState: 'freigegeben', reviewBy: by, reviewAt: at, reviewReason: reason.trim() };
  return { ...d, reviewState: 'geschlossen', reviewBy: by, reviewAt: at, reviewReason: reason.trim(), status: 'freigegeben',
    closure: { kind: 'sofort', action: 'Erstprüfung: begründet geschlossen', reason: reason.trim(), by, at } };
}

// ---------- Zählung: eine Regel für alle (auch QM) ----------
/** Meldungen für offizielle Zahlen (Pareto, Freigabe, Kennzahlen): Erstprüfung ist für ALLE ausgeschlossen */
export const officialDefects = <T extends Pick<Defect, 'reviewState'>>(list: T[], flagOn: boolean): T[] => (flagOn ? list.filter((d) => d.reviewState !== 'erstpruefung') : list);
/** Anzahl in der Erstprüfung; mit `depts` nur diese Abteilungen (QM: alle) */
export const countInFirstReview = (list: Pick<Defect, 'reviewState' | 'reviewDept'>[], flagOn: boolean, depts?: readonly string[]): number =>
  flagOn ? list.filter((d) => d.reviewState === 'erstpruefung' && (!depts || depts.includes(d.reviewDept ?? ''))).length : 0;
export const reviewNote = (n: number): string => (n > 0 ? `zzgl. ${n} in Erstprüfung` : '');

// ---------- Personen und Abteilungen ----------
const isActiveOn = (a: PersonDept, today: string) => a.active && a.validFrom <= today && (!a.validTo || a.validTo >= today);
/** Abteilungen einer Person: Hauptabteilung (memberships.dept_code) plus aktive, gültige Zuordnungen; Entzogenes (active=false oder validTo vorbei) zählt nicht */
export function personDepts(userId: string, main: string | null | undefined, list: readonly PersonDept[] | undefined, today: string): string[] {
  const out = new Set<string>();
  if (main) out.add(main);
  (list ?? []).filter((a) => a.userId === userId && isActiveOn(a, today)).forEach((a) => out.add(a.dept));
  return [...out];
}
export interface Viewer { qm: boolean; depts: readonly string[]; canEdit: boolean }
/** Darf die Person über diese Erstprüfung entscheiden? QM oder (Bearbeitung und Abteilung der Meldung). Der Server prüft zusätzlich (inkl. E3-Vertretung). */
export const canDecide = (d: Pick<Defect, 'reviewState' | 'reviewDept'>, v: Viewer, flagOn: boolean): boolean =>
  inFirstReview(d, flagOn) && v.canEdit && (v.qm || v.depts.includes(d.reviewDept ?? ''));

// ---------- Fristen, Aufgaben, Eskalation ----------
export const overdueDays = (d: Pick<Defect, 'reviewDue'>, today: string): number => (d.reviewDue && d.reviewDue < today ? diffDays(today, d.reviewDue) : 0);
export interface ReviewTask { defectId: string; nr: string; title: string; due: string; overdue: boolean; escalated: boolean; to: string }
/**
 * Offene Erstprüfungen als Aufgaben: Abteilung (und Vertretung) bekommt jede offene, QM zusätzlich die überfälligen (Eskalation).
 * Die Frist ist `reviewDue`; Sortierung nach Frist.
 */
export function reviewTasks(defects: Defect[], v: Viewer, flagOn: boolean, today: string): ReviewTask[] {
  if (!flagOn) return [];
  const out: ReviewTask[] = [];
  for (const d of defects) {
    if (d.reviewState !== 'erstpruefung') continue;
    const mine = d.reviewDept ? v.depts.includes(d.reviewDept) : v.qm;   // Klärfall ohne Abteilung gehört dem QM
    const late = overdueDays(d, today) > 0;
    if (!(mine || (v.qm && late))) continue;
    out.push({ defectId: d.id, nr: d.nr, title: `${d.article || 'Meldung'} · ${d.errorType}`, due: d.reviewDue ?? '', overdue: late, escalated: v.qm && !mine && late, to: `/fehler/${d.id}` });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

/**
 * Zählwerte aus Nebenansichten (Akte, Gedächtnis, Auditdichte, Karte, Risiko-Hinweise, Fehlersammelkarte): Meldungen in der Erstprüfung zählen für ALLE gleich nicht mit
 * (auch für das QM). Die Suche bleibt bewusst außen vor: das QM darf Entwürfe in der Erstprüfung dort finden.
 */
export function officialState<T extends { defects: Defect[]; features?: Parameters<typeof featureOn>[0] }>(s: T): T {
  if (!featureOn(s.features, FIRST_REVIEW_FLAG)) return s;
  const defects = officialDefects(s.defects, true);
  return defects.length === s.defects.length ? s : { ...s, defects };
}
