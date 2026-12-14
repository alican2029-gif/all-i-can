// Anonyme Q&A (Phase C, 4e-1): reine Logik für Moderation, Beamer, Gast-Seite und Server-Routen.
import type { QaOwn, QaQuestion } from '../types';
import { cleanText } from './liveBoardLogic.ts';

export const QUESTION_MIN = 5;
export const QUESTION_MAX = 350;
export const MAX_PER_PERSON = 5;
export const MAX_PER_SESSION = 100;
export const PAUSE_SECONDS = 10;
/** Gleicher Wortlaut wie in der Datenbank (live_question_redact) */
export const REDACTED_TEXT = '[Inhalt aus Datenschutz-/Moderationsgründen entfernt]';
export const PENDING_WARNING = 'Ungeprüfte Texte – nicht auf dem Beamer/gespiegelten Bildschirm öffnen.';

/** Länge wie in der Datenbank (Zeichen, nicht UTF-16-Einheiten) nach dem Bereinigen */
export const questionLength = (raw: string) => [...cleanText(raw)].length;
export const questionOk = (raw: string) => { const n = questionLength(raw); return n >= QUESTION_MIN && n <= QUESTION_MAX; };

/** Offene Fragen: meiste Stimmen zuerst; bei Gleichstand bleibt die Reihenfolge der Datenbank (älteste zuerst) */
export const openQuestions = (list: readonly QaQuestion[]) => list.filter((q) => q.status === 'offen').sort((a, b) => b.votes - a.votes);
export const answeredQuestions = (list: readonly QaQuestion[]) => list.filter((q) => q.status === 'beantwortet');
export const votesText = (n: number) => `${n} ${n === 1 ? 'Stimme' : 'Stimmen'}`;

export const OWN_LABEL: Record<QaOwn['status'], string> = { wartet: 'Wartet auf Freigabe', abgelehnt: 'Nicht freigegeben', ausgeblendet: 'Ausgeblendet' };

/** Entwurf für die Maßnahme: ohne Absender, mit „Q&A:“ davor, höchstens 400 Zeichen */
export const takeoverDraft = (text: string) => `Q&A: ${text}`.slice(0, 400);

/** Antworten der Q&A-Funktionen an Gäste: HTTP-Status und Meldung */
export const QA_ERRORS: Record<string, [number, string]> = {
  beendet: [409, 'Die Sitzung ist beendet oder abgelaufen.'],
  phase: [409, 'Das geht bei dieser Frage nicht mehr.'],
  zu: [409, 'Es werden gerade keine Fragen angenommen.'],
  limit: [409, `Du hast schon ${MAX_PER_PERSON} Fragen gestellt.`],
  voll: [409, `Es sind schon ${MAX_PER_SESSION} Fragen eingegangen.`],
  pause: [429, `Bitte ${PAUSE_SECONDS} Sekunden zwischen zwei Fragen warten.`],
  eigene: [409, 'Die eigene Frage lässt sich nicht hochwählen.'],
  ungueltig: [400, `Frage nicht angenommen (${QUESTION_MIN} bis ${QUESTION_MAX} Zeichen).`],
};
