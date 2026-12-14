// Live-Quiz (Phase C, 4d-1): reine Logik für Moderation, Gast-Seite und Server-Route.
import type { QuizQuestionDraft } from '../types';
import { cleanText } from './liveBoardLogic.ts';

export const MAX_QUESTIONS = 20;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 4;
export const QUESTION_MIN = 5;
export const QUESTION_MAX = 300;
export const OPTION_MAX = 120;
export const DEFAULT_THRESHOLD = 80;
export const MIN_THRESHOLD = 50;
export const MAX_THRESHOLD = 100;
/** Darunter wäre die Auswertung nicht anonym – gleich wie live_quiz_start */
export const MIN_PARTICIPANTS = 3;

export const optionLetter = (i: number) => 'ABCD'[i] ?? '?';
export const emptyQuestion = (): QuizQuestionDraft => ({ text: '', options: ['', ''], correct: 0 });
const isBlank = (q: QuizQuestionDraft) => !cleanText(q.text) && q.options.every((o) => !cleanText(o));

/** Leere Zeilen am Ende zählen nicht; Texte bereinigt wie in der Datenbank */
export function cleanQuestions(list: readonly QuizQuestionDraft[]): QuizQuestionDraft[] {
  return list.filter((q) => !isBlank(q)).map((q) => ({ text: cleanText(q.text), options: q.options.map(cleanText), correct: q.correct }));
}

/** Fehlertext zum Entwurf, leer = in Ordnung (gleiche Regeln wie live_quiz_create) */
export function quizError(list: readonly QuizQuestionDraft[]): string {
  const qs = cleanQuestions(list);
  if (!qs.length) return 'Mindestens eine Frage eingeben.';
  if (qs.length > MAX_QUESTIONS) return `Höchstens ${MAX_QUESTIONS} Fragen.`;
  for (const [i, q] of qs.entries()) {
    const at = `Frage ${i + 1}`;
    if (q.text.length < QUESTION_MIN || q.text.length > QUESTION_MAX) return `${at}: ${QUESTION_MIN} bis ${QUESTION_MAX} Zeichen.`;
    if (q.options.length < MIN_OPTIONS || q.options.length > MAX_OPTIONS || q.options.some((o) => !o || o.length > OPTION_MAX)) {
      return `${at}: ${MIN_OPTIONS} bis ${MAX_OPTIONS} Antworten ausfüllen (je höchstens ${OPTION_MAX} Zeichen).`;
    }
    if (new Set(q.options.map((o) => o.toLocaleLowerCase('de'))).size !== q.options.length) return `${at}: eine Antwort steht doppelt da.`;
    if (!Number.isInteger(q.correct) || q.correct < 1 || q.correct > q.options.length) return `${at}: die richtige Antwort anklicken.`;
  }
  return '';
}

export const thresholdOk = (v: number) => Number.isInteger(v) && v >= MIN_THRESHOLD && v <= MAX_THRESHOLD;
/** „66,6 %“ */
export const percent = (v: number) => `${String(v).replace('.', ',')} %`;
/** Kurzfassung einer Auswertung, z. B. für die Liste beendeter Sitzungen */
export const resultLine = (r: { rate: number; threshold: number; passed: boolean; personsPassed: number; participants: number }) =>
  `${percent(r.rate)} – Ziel ${r.threshold} % ${r.passed ? 'erreicht' : 'verfehlt'}, ${r.personsPassed} von ${r.participants} einzeln ≥ ${r.threshold} %`;

/** Antworten der Quiz-Funktion an Gäste: HTTP-Status und Meldung */
export const QUIZ_ERRORS: Record<string, [number, string]> = {
  beendet: [409, 'Die Sitzung ist beendet oder abgelaufen.'],
  phase: [409, 'Die Frage ist schon geschlossen.'],
  schon: [409, 'Deine Antwort steht schon fest.'],
  ungueltig: [400, 'Diese Antwort gibt es nicht.'],
};
