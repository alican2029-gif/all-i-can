// Lehrlingsplan (AP B10) – reine Logik, gleiche Regeln wie die Funktionen in der Datenbank. Keine Noten.
import type { ApprenticeMilestone, ApprenticeTalk, Apprenticeship } from '../types';

export const TALK_MONTHS = 3;

export function plusMonths(iso: string, months: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  if (d.getUTCDate() !== day) d.setUTCDate(0); // 30.11. + 3 Monate → Ende Februar
  return d.toISOString().slice(0, 10);
}
/** 1-basiertes Lehrjahr zum Stichtag (höchstens 5) */
export function apprenticeYear(start: string, today: string): number {
  let y = 1;
  while (y < 5 && plusMonths(start, 12 * y) <= today) y++;
  return y;
}
/** Nächstes Gespräch: 3 Monate nach dem letzten, sonst nach Lehrbeginn */
export function nextTalk(a: Pick<Apprenticeship, 'id' | 'start'>, talks: ApprenticeTalk[]): string {
  const last = talks.filter((t) => t.apprenticeshipId === a.id).map((t) => t.date).sort().pop();
  return plusMonths(last ?? a.start, TALK_MONTHS);
}
export type MilestoneState = 'erfuellt' | 'gestrichen' | 'ueberfaellig' | 'bald' | 'offen';
export function milestoneState(m: ApprenticeMilestone, today: string): MilestoneState {
  if (m.cancelled) return 'gestrichen';
  if (m.doneAt || m.skillDoneAt) return 'erfuellt';
  if (m.due < today) return 'ueberfaellig';
  return m.due <= plusMonths(today, 1) ? 'bald' : 'offen';
}
export interface PlanStatus { ampel: 'gruen' | 'gelb' | 'rot'; late: number; talkDue: boolean; next: string; done: number; total: number }
export function planStatus(a: Apprenticeship, ms: ApprenticeMilestone[], talks: ApprenticeTalk[], today: string): PlanStatus {
  const states = ms.filter((m) => m.apprenticeshipId === a.id).map((m) => milestoneState(m, today)).filter((s) => s !== 'gestrichen');
  const running = a.status === 'laufend';
  const next = nextTalk(a, talks);
  const late = running ? states.filter((s) => s === 'ueberfaellig').length : 0;
  const talkDue = running && next <= today;
  return { ampel: late ? 'rot' : talkDue || (running && states.includes('bald')) ? 'gelb' : 'gruen', late, talkDue, next, done: states.filter((s) => s === 'erfuellt').length, total: states.length };
}

export interface ApprenticeDraft { employeeId: string; occupation: string; start: string; end: string; trainerId: string }
export function apprenticeError(d: ApprenticeDraft, all: Apprenticeship[]): string | null {
  if (!d.employeeId) return 'Bitte eine Person aus dem Mitarbeiterstamm wählen.';
  if (d.occupation.trim().length < 2) return 'Lehrberuf angeben.';
  if (!d.start || !d.end || d.end <= d.start) return 'Beginn und geplantes Ende prüfen.';
  if (!d.trainerId) return 'Bitte die Ausbildungsperson wählen.';
  if (all.some((a) => a.employeeId === d.employeeId && a.status === 'laufend')) return 'Für diese Person läuft schon ein Lehrverhältnis.';
  return null;
}
export function talkError(d: { date: string; good: string; goals: string }, start: string, today: string): string | null {
  if (!d.date || d.date < start || d.date > today) return 'Gesprächsdatum zwischen Lehrbeginn und heute wählen.';
  if (d.good.trim().length < 3 || d.goals.trim().length < 3) return '„Was läuft gut“ und „Nächste Ziele“ ausfüllen.';
  return null;
}
