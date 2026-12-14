// Workshop-Board (Phase C, 4c-1): reine Logik für Moderation, Gast-Seite und Server-Routen.
import type { BoardPhase, LiveCard } from '../types';

export const CARD_MAX = 300;
export const COLUMN_MAX = 40;
export const MIN_COLUMNS = 2;
export const MAX_COLUMNS = 5;
export const DEFAULT_POINTS = 3;
export const MAX_POINTS = 10;

export const BOARD_TEMPLATES: readonly { key: string; label: string; columns: readonly string[] }[] = [
  { key: 'retro', label: 'Rückblick', columns: ['Lief gut', 'Lief nicht gut', 'Ideen'] },
  { key: 'kvp', label: 'KVP-Ideenbox', columns: ['Problem', 'Idee', 'Sofort umsetzbar'] },
  { key: '5m', label: 'Ursachen (5M, 8D)', columns: ['Mensch', 'Maschine', 'Material', 'Methode', 'Mitwelt'] },
  { key: 'ssc', label: 'Anfangen / Aufhören', columns: ['Anfangen', 'Aufhören', 'Beibehalten'] },
];

export const PHASES: readonly { key: BoardPhase; label: string; action: string; hint: string }[] = [
  { key: 'sammeln', label: 'Sammeln (verdeckt)', action: 'Sammeln', hint: 'Alle schreiben für sich. Hier ist nur die Anzahl der Karten zu sehen.' },
  { key: 'aufgedeckt', label: 'Aufgedeckt', action: 'Karten aufdecken', hint: 'Gemeinsam lesen. Doppelte oder unpassende Karten vor der Punktevergabe ausblenden.' },
  { key: 'punkte', label: 'Punkte vergeben', action: 'Punktevergabe starten', hint: 'Alle verteilen Punkte am Handy, höchstens einen je Karte.' },
  { key: 'ergebnis', label: 'Ergebnis', action: 'Ergebnis zeigen', hint: 'Nach Punkten sortiert.' },
];
export const phaseInfo = (p: BoardPhase) => PHASES.find((x) => x.key === p) ?? PHASES[0];
export const nextPhase = (p: BoardPhase): BoardPhase | null => PHASES[PHASES.findIndex((x) => x.key === p) + 1]?.key ?? null;

/** Steuerzeichen und Zeilenumbrüche zu einem Leerzeichen – gleich wie in der Datenbank */
export const cleanText = (raw: string) => raw.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();

/** Fehlertext zu den Spaltentiteln, leer = in Ordnung (gleiche Regeln wie live_board_create) */
export function columnsError(columns: readonly string[]): string {
  const c = columns.map(cleanText);
  if (c.length < MIN_COLUMNS || c.length > MAX_COLUMNS) return `Ein Board hat ${MIN_COLUMNS} bis ${MAX_COLUMNS} Spalten.`;
  if (c.some((x) => !x || x.length > COLUMN_MAX)) return `Jede Spalte braucht einen Titel mit höchstens ${COLUMN_MAX} Zeichen.`;
  if (new Set(c.map((x) => x.toLocaleLowerCase('de'))).size !== c.length) return 'Zwei Spalten haben denselben Titel.';
  return '';
}

/** Karten einer Spalte (1-basiert); die Reihenfolge kommt vom Server */
export const cardsOf = (cards: readonly LiveCard[], column: number) => cards.filter((c) => c.column === column);
/** Ergebnisliste über alle Spalten, meiste Punkte zuerst; ausgeblendete zählen nicht */
export const ranking = (cards: readonly LiveCard[]) => cards.filter((c) => !c.hidden).slice().sort((a, b) => (b.points ?? 0) - (a.points ?? 0));

/** Antworten der Board-Funktionen an Gäste: HTTP-Status und Meldung */
export const BOARD_ERRORS: Record<string, [number, string]> = {
  beendet: [409, 'Die Sitzung ist beendet oder abgelaufen.'],
  phase: [409, 'Das geht in dieser Phase nicht mehr.'],
  limit: [409, 'Du hast die Höchstzahl erreicht.'],
  voll: [409, 'Das Board ist voll.'],
  punkte: [409, 'Alle Punkte sind vergeben – nimm zuerst einen zurück.'],
  ungueltig: [400, `Eingabe nicht angenommen (1 bis ${CARD_MAX} Zeichen).`],
};
export const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
