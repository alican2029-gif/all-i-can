// Abschluss-Feedback zu 8D-Reports und Projekten (AP B7) – reine Logik, gleiche Regeln wie closure_feedback_submit.
import type { ClosureFeedback, ClosureRef } from '../types';

export const CLOSURE_QUESTIONS = [
  { key: 'goal', label: 'Ziel erreicht' },
  { key: 'teamwork', label: 'Zusammenarbeit' },
  { key: 'effort', label: 'Aufwand angemessen' },
  { key: 'knowledge', label: 'Wissen gesichert' },
] as const;
export type ClosureKey = (typeof CLOSURE_QUESTIONS)[number]['key'];
export const CLOSURE_TEXT_MAX = 2000;
export const SCALE_LABEL = ['', 'gar nicht', 'eher nicht', 'teils', 'eher ja', 'voll'];

export type ClosureInput = Record<ClosureKey, number> & { wentWell: string; improve: string };

export function closureError(x: ClosureInput): string | null {
  if (CLOSURE_QUESTIONS.some((q) => !Number.isInteger(x[q.key]) || x[q.key] < 1 || x[q.key] > 5)) return 'Bitte alle vier Fragen von 1 bis 5 bewerten.';
  if (x.wentWell.trim().length > CLOSURE_TEXT_MAX || x.improve.trim().length > CLOSURE_TEXT_MAX) return `Texte höchstens ${CLOSURE_TEXT_MAX} Zeichen.`;
  return null;
}

export const feedbackFor = (list: ClosureFeedback[], refType: ClosureRef, refId: string) =>
  list.filter((f) => f.refType === refType && f.refId === refId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export type Level = 'gruen' | 'gelb' | 'rot';
/** ≥ 4 grün, ≥ 3 gelb, darunter rot */
export const levelOf = (avg: number): Level => (avg >= 4 ? 'gruen' : avg >= 3 ? 'gelb' : 'rot');
/** Mittelwert je Frage (eine Nachkommastelle); null ohne Rückmeldungen */
export function closureAverages(list: ClosureFeedback[]): Record<ClosureKey, number> | null {
  if (!list.length) return null;
  return Object.fromEntries(CLOSURE_QUESTIONS.map((q) => [q.key, Math.round((list.reduce((n, f) => n + f[q.key], 0) / list.length) * 10) / 10])) as Record<ClosureKey, number>;
}
