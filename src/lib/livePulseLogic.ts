// Stimmungsbild / Puls-Check (Phase C, 4e-2): reine Logik für Moderation, Gast-Seite und Server-Route.
import type { PulseQuestionDraft, PulseResult, PulseRound } from '../types';
import { cleanText } from './liveBoardLogic.ts';

export const PULSE_MIN_QUESTIONS = 1;
export const PULSE_MAX_QUESTIONS = 5;
export const PULSE_TEXT_MIN = 5;
export const PULSE_TEXT_MAX = 120;
export const PULSE_LABEL_MAX = 30;
/** Ab so vielen Antworten je Frage gibt es Verteilung und Mittelwert */
export const PULSE_MIN_N = 3;
export const SCALE = [1, 2, 3, 4, 5] as const;
export const DEFAULT_LOW = 'trifft gar nicht zu';
export const DEFAULT_HIGH = 'trifft voll zu';

/** Vorlagen: gleicher Wortlaut wie in der Datenbank (live_pulse_template). Höher = besser, damit Verläufe vergleichbar sind. */
export const PULSE_TEMPLATES: readonly { key: string; text: string }[] = [
  { key: 'teamklima', text: 'Ich arbeite gern in meinem Team.' },
  { key: 'information', text: 'Ich bekomme die Informationen, die ich für meine Arbeit brauche.' },
  { key: 'material', text: 'Material und Werkzeug stehen rechtzeitig bereit.' },
  { key: 'sicherheit', text: 'Ich fühle mich an meinem Arbeitsplatz sicher.' },
  { key: 'arbeitsmenge', text: 'Die Arbeitsmenge ist gut zu schaffen.' },
  { key: 'fehlerkultur', text: 'Probleme und Fehler kann ich offen ansprechen.' },
];

export const emptyPulseQuestion = (): PulseQuestionDraft => ({ text: '', low: DEFAULT_LOW, high: DEFAULT_HIGH, templateKey: '' });
export const fromTemplate = (key: string): PulseQuestionDraft => {
  const t = PULSE_TEMPLATES.find((x) => x.key === key);
  return t ? { text: t.text, low: DEFAULT_LOW, high: DEFAULT_HIGH, templateKey: t.key } : emptyPulseQuestion();
};
/** Wer den Wortlaut ändert, verliert den Vorlagen-Schlüssel – sonst würden verschiedene Fragen verglichen */
export function editQuestion(q: PulseQuestionDraft, patch: Partial<Pick<PulseQuestionDraft, 'text' | 'low' | 'high'>>): PulseQuestionDraft {
  return { ...q, ...patch, templateKey: '' };
}
export const cleanPulseQuestions = (list: readonly PulseQuestionDraft[]): PulseQuestionDraft[] =>
  list.map((q) => ({ text: cleanText(q.text), low: cleanText(q.low), high: cleanText(q.high), templateKey: q.templateKey }));

const len = (s: string) => [...cleanText(s)].length;
export function pulseError(list: readonly PulseQuestionDraft[]): string {
  if (list.length < PULSE_MIN_QUESTIONS || list.length > PULSE_MAX_QUESTIONS) return `${PULSE_MIN_QUESTIONS} bis ${PULSE_MAX_QUESTIONS} Fragen.`;
  for (const [i, q] of list.entries()) {
    if (len(q.text) < PULSE_TEXT_MIN || len(q.text) > PULSE_TEXT_MAX) return `Frage ${i + 1}: ${PULSE_TEXT_MIN} bis ${PULSE_TEXT_MAX} Zeichen.`;
    if ([q.low, q.high].some((x) => len(x) < 1 || len(x) > PULSE_LABEL_MAX)) return `Frage ${i + 1}: beide Endbeschriftungen ausfüllen (höchstens ${PULSE_LABEL_MAX} Zeichen).`;
  }
  const texts = list.map((q) => cleanText(q.text).toLowerCase());
  return new Set(texts).size === texts.length ? '' : 'Eine Frage kommt doppelt vor.';
}

/** Auswahl auf dem Handy: 1–5, null = „Keine Angabe“, fehlt = noch nichts gewählt */
export type PulseChoice = Record<string, number | null>;
export const unanswered = (ids: readonly string[], choice: PulseChoice) => ids.filter((id) => !(id in choice)).length;
/** Werte in Fragen-Reihenfolge für den Server */
export const toAnswers = (ids: readonly string[], choice: PulseChoice): (number | null)[] => ids.map((id) => choice[id] ?? null);
/** Prüfung der Server-Route: 1–5 Einträge, je 1–5 oder null */
export const answersOk = (a: unknown): a is (number | null)[] =>
  Array.isArray(a) && a.length >= PULSE_MIN_QUESTIONS && a.length <= PULSE_MAX_QUESTIONS
  && a.every((v) => v === null || (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5));

export const votedText = (voted: number, total: number) => `${voted} von ${total} haben abgestimmt`;
export const fmtMean = (mean: number) => mean.toFixed(2).replace('.', ',');
export const resultText = (r: PulseResult) => (r.shown && r.mean !== null ? `Ø ${fmtMean(r.mean)} (n = ${r.n})` : 'zu wenig Beteiligung');
export const LOW_ROUND_TEXT = `Weniger als ${PULSE_MIN_N} Teilnehmende – nicht in Trendvergleiche einbeziehen.`;
/** Trendfähig: nur Runden mit genug Teilnehmenden und Werte mit genug Antworten */
export const trendValues = (rounds: readonly PulseRound[], templateKey: string) => rounds
  .filter((r) => r.comparable)
  .flatMap((r) => r.results.filter((x) => x.templateKey === templateKey && x.shown).map((x) => ({ sessionId: r.sessionId, closedAt: r.closedAt, mean: x.mean as number })));

/** Antworten von live_pulse_submit an Gäste: HTTP-Status und Meldung */
export const PULSE_ERRORS: Record<string, [number, string]> = {
  beendet: [409, 'Die Sitzung ist beendet oder abgelaufen.'],
  phase: [409, 'In dieser Sitzung gibt es keine Abstimmung.'],
  schon: [409, 'Du hast schon abgestimmt.'],
  ungueltig: [400, 'Antworten nicht angenommen – bitte Seite neu laden.'],
};
