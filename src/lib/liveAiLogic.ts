// KI-Gruppenvorschläge für Workshop-Boards (Phase D, D5): reine Regeln für Server und Oberfläche.
// Datensparsamkeit: an die KI gehen nur laufende Nummer, Spaltenname und gefilterter Text – nie UUIDs, Spitznamen,
// Teilnehmende, Punkte oder Zeiten. Der Filter ist ein Zusatzschutz, keine Garantie.
import type { GroupSuggestion } from './liveBoardLogic';

export const AI_MIN_CARDS = 2;
export const AI_MAX_CARDS = 150;
/** Gesamtlänge aller Texte – darüber passt die Anfrage nicht mehr sicher in ein lokales Modell */
export const AI_MAX_CHARS = 20_000;

const EMAIL = /[\p{L}\p{N}._%+-]+\s?(?:@|\(at\)|\[at\])\s?[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/giu;
const PHONE_LABELLED = /(?<![\p{L}])((?:Telefon|Tel|Handy|Mobil|Durchwahl|Whats ?App)\.?\s*(?:Nr\.?|Nummer)?\s*:?\s*)[+(]?\d(?:[\s()\/.–-]{0,2}\d){2,}/giu;
/** beginnt mit + oder 0 und hat mindestens 7 Ziffern */
const PHONE = /(?<![\p{L}\p{N}.,])(?:\+|\(?0)(?:[\s()\/.–-]{0,3}\d){6,}/gu;
const NOT_PHONE = /^(?:\d{1,2}\.\d{1,2}\.\d{2,4}|\+?0\.\d)/;   // Datum, Toleranz

export const redactPersonal = (text: string): string => text
  .replace(EMAIL, '[E-Mail entfernt]')
  .replace(PHONE_LABELLED, '$1[Telefon entfernt]')
  .replace(PHONE, (m) => (NOT_PHONE.test(m) ? m : '[Telefon entfernt]'));

export interface AiCard { id: string; column: string; text: string }
export interface AiPayload { karten: { nr: number; spalte: string; text: string }[] }

/** Fehlertext, wenn so viele Karten nicht gesendet werden können; leer = in Ordnung */
export function groupInputError(cards: readonly { text: string }[]): string {
  if (cards.length < AI_MIN_CARDS) return `Für Vorschläge braucht es mindestens ${AI_MIN_CARDS} ungruppierte, sichtbare Karten.`;
  if (cards.length > AI_MAX_CARDS || cards.reduce((n, c) => n + c.text.length, 0) > AI_MAX_CHARS) {
    return `Zu viele Karten für einen Durchlauf (höchstens ${AI_MAX_CARDS} Karten bzw. ${AI_MAX_CHARS} Zeichen). Bitte zuerst von Hand zusammenlegen oder ausblenden.`;
  }
  return '';
}

export const prepareGroupInput = (cards: readonly AiCard[]): { payload: AiPayload; ids: string[] } => ({
  ids: cards.map((c) => c.id),
  payload: { karten: cards.map((c, i) => ({ nr: i + 1, spalte: redactPersonal(c.column), text: redactPersonal(c.text) })) },
});

/** Wurde genau das bestätigt, was jetzt gesendet würde? (Reihenfolge egal) */
export const sameCards = (confirmed: unknown, ids: readonly string[]): boolean =>
  Array.isArray(confirmed) && confirmed.length === ids.length && new Set(confirmed).size === ids.length && ids.every((id) => confirmed.includes(id));

/** Antwort der KI prüfen: nur bekannte Nummern, jede höchstens einmal, Gruppen erst ab 2 Karten */
export function checkGroupAnswer(answer: unknown, ids: readonly string[]): GroupSuggestion[] {
  const a = (answer ?? {}) as Record<string, unknown>;
  const d = (a.groups || a.gruppen ? a : (a.data ?? a)) as Record<string, unknown>;
  const list = d.groups ?? d.gruppen;
  if (!Array.isArray(list)) return [];
  const used = new Set<number>();
  const out: GroupSuggestion[] = [];
  for (const g of list as Record<string, unknown>[]) {
    const raw = g?.cards ?? g?.karten;
    if (!Array.isArray(raw)) continue;
    const numbers: number[] = [];
    for (const v of raw) {
      const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
      if (Number.isInteger(n) && n >= 1 && n <= ids.length && !used.has(n) && !numbers.includes(n)) numbers.push(n);
    }
    if (numbers.length < 2) continue;
    numbers.forEach((n) => used.add(n));
    const reason = typeof g.reason === 'string' ? redactPersonal(g.reason.trim()).slice(0, 160) : '';
    out.push({ cards: numbers.map((n) => ids[n - 1]), source: 'ki', reason });
  }
  return out;
}
