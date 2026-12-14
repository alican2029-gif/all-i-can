// Workshop-Board (Phase C, 4c-1): reine Logik für Moderation, Gast-Seite und Server-Routen.
import type { BoardPhase, LiveCard, Quadrant } from '../types';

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

/** 2×2-Matrix, in der Reihenfolge des Rasters: oben hoher Nutzen, links wenig Aufwand */
export const QUADRANTS: readonly { key: Quadrant; label: string; hint: string }[] = [
  { key: 'schnell', label: 'Schnell gewinnen', hint: 'hoher Nutzen, wenig Aufwand' },
  { key: 'gross', label: 'Großes Vorhaben', hint: 'hoher Nutzen, viel Aufwand' },
  { key: 'neben', label: 'Nebenbei', hint: 'wenig Nutzen, wenig Aufwand' },
  { key: 'vermeiden', label: 'Zurückstellen', hint: 'wenig Nutzen, viel Aufwand' },
];
export const quadrantLabel = (q: Quadrant) => QUADRANTS.find((x) => x.key === q)?.label ?? '';

// ---------- Wörter ----------
/** Deutsche Füllwörter: zählen weder für die Wortwolke noch für die Ähnlichkeit */
export const STOPWORDS: ReadonlySet<string> = new Set(('aber alle allem allen aller alles als also am an ander andere anderem anderen anderer anderes auch auf aus bei beim bereits bin bis bist bitte ' +
  'da dabei dadurch dafür damit danach dann daran darauf darf darum das dass davon dazu dein deine dem den denn der des deshalb dessen dich die dies diese diesem diesen dieser dieses dir doch dort du durch dürfen ' +
  'eben ein eine einem einen einer eines einfach einige einmal er erst es etwa etwas euch euer für ganz gar gegen gehabt geht gemacht gewesen geworden gibt ging gut habe haben habt hat hatte hatten hätte hätten hier hin hinter ' +
  'ich ihm ihn ihnen ihr ihre ihrem ihren ihrer ihres im immer in indem ins ist ja jede jedem jeden jeder jedes jetzt kann kein keine keinem keinen keiner keines können könnte könnten ' +
  'machen macht man manche mehr mein meine mich mir mit möchte muss musste müssen nach nicht nichts noch nun nur ob oder oft ohne schon sehr sei seid sein seine seinem seinen seiner seines seit selbst sich sie sind so solche soll sollen sollte sollten sondern sonst ' +
  'über um und uns unser unsere unter viel viele vom von vor während war waren warum was weg weil weiter welche welchem welchen welcher welches wenn wer werde werden wie wieder will wir wird wirklich wo wollen wurde wurden würde würden zu zum zur zwar zwischen').split(' '));

/** Bedeutungstragende Wörter eines Textes in Originalschreibung */
export const words = (text: string): string[] => (text.match(/[\p{L}\p{N}-]+/gu) ?? [])
  .map((w) => w.replace(/^-+|-+$/g, '')).filter((w) => w.length >= 3 && !STOPWORDS.has(w.toLocaleLowerCase('de')) && !/^\d+$/.test(w));

const textsOf = (c: LiveCard) => [c.text, ...(c.members ?? []).map((m) => m.text)];

/** Häufigste Wörter aller sichtbaren Karten; size 1–5 für die Schriftgröße */
export function wordCloud(cards: readonly LiveCard[], max = 40): { word: string; count: number; size: number }[] {
  const seen = new Map<string, { count: number; forms: Map<string, number> }>();
  for (const c of cards.filter((x) => !x.hidden)) for (const t of textsOf(c)) for (const w of words(t)) {
    const key = w.toLocaleLowerCase('de');
    const e = seen.get(key) ?? { count: 0, forms: new Map<string, number>() };
    e.count += 1; e.forms.set(w, (e.forms.get(w) ?? 0) + 1); seen.set(key, e);
  }
  const list = [...seen.values()].map((e) => ({ word: [...e.forms].sort((a, b) => b[1] - a[1])[0][0], count: e.count }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word, 'de')).slice(0, max);
  const top = list[0]?.count ?? 1;
  return list.map((x) => ({ ...x, size: top === 1 ? 2 : 1 + Math.round(((x.count - 1) / (top - 1)) * 4) }));
}

// ---------- Vorschläge für Gruppen ----------
/** Gleiche Schnittstelle für die Regel (hier) und später die KI (Phase D): erste Karte = Titel */
export interface GroupSuggestion { cards: string[]; source: 'regel' | 'ki'; reason: string }

const stem = (w: string) => w.toLocaleLowerCase('de').replace(/^ge(?=.{4,})/, '');
/** Gleiches Wort trotz anderer Endung (fehlt / fehlte / gefehlt); Synonyme erkennt das nicht */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const short = Math.min(a.length, b.length);
  let p = 0;
  while (p < short && a[p] === b[p]) p++;
  return short >= 4 && p >= Math.max(4, short - 1) && Math.abs(a.length - b.length) <= 3;
}

export function suggestGroups(cards: readonly LiveCard[]): GroupSuggestion[] {
  const list = cards.filter((c) => !c.hidden).map((c) => ({ id: c.id, sets: textsOf(c).map((t) => [...new Set(words(t).map(stem))]) }));
  const root = list.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  const shared: string[][] = list.map(() => []);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    for (const a of list[i].sets) for (const b of list[j].sets) {
      const hit = a.filter((x) => b.some((y) => sameWord(x, y)));
      if (hit.length && (2 * hit.length) / (a.length + b.length) >= 0.6) { root[find(j)] = find(i); shared[j].push(...hit); }
    }
  }
  const groups = new Map<number, { cards: string[]; hits: Set<string> }>();
  list.forEach((c, i) => {
    const g = groups.get(find(i)) ?? { cards: [], hits: new Set<string>() };
    g.cards.push(c.id); shared[i].forEach((w) => g.hits.add(w)); groups.set(find(i), g);
  });
  return [...groups.values()].filter((g) => g.cards.length > 1)
    .map((g) => ({ cards: g.cards, source: 'regel' as const, reason: `Gemeinsame Wörter: ${[...g.hits].slice(0, 4).join(', ')}` }));
}
