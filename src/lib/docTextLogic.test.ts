import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CHARS, MAX_PAGES_READ, buildDocText, canonNumber, compareDocTexts, compareHeadline, describeStatus, diffLines, lineSimilarity, markNumbers,
  normalizeLines, pageItems, pageLines, searchPagesLocal, type CompareSide, type RawItem,
} from './docTextLogic.ts';

const it = (str: string, x: number, y: number, w = str.length * 5, h = 10): RawItem => ({ str, x, y, w, h });

test('pageLines: Leserichtung oben→unten, links→rechts, unabhängig von der Reihenfolge der Textstücke', () => {
  const a = pageLines([it('Wert', 200, 100), it('Name', 20, 100), it('Titel', 20, 20), it('Zeile 2', 20, 60)]);
  assert.deepEqual(a, ['Titel', 'Zeile 2', 'Name Wert']);
  const b = pageLines([it('Wert', 200, 100), it('Titel', 20, 20), it('Name', 20, 100), it('Zeile 2', 20, 60)]);
  assert.deepEqual(a, b); // keine Schein-Unterschiede durch andere Reihenfolge der Ausgabe
});

test('pageLines: leicht versetzte Grundlinien gehören zu einer Zeile, Abstand ergibt Leerzeichen, Anschluss nicht', () => {
  assert.deepEqual(pageLines([it('Dicht', 20, 50.4, 25), it('ung', 45, 49.8, 15), it('M8', 100, 50.1, 10)]), ['Dichtung M8']);
});

test('normalizeLines: Trennstrich nur vor Kleinbuchstabe und nach Kleinbuchstabe', () => {
  assert.equal(normalizeLines(['Die Dich-', 'tung hält', 'ISO-', 'norm', 'Teil AB-', '123', 'Wert -', '5', 'Be-', 'und Entladen']), 'Die Dichtung hält\nISO-\nnorm\nTeil AB-\n123\nWert -\n5\nBe-\nund Entladen');
  assert.equal(normalizeLines(['Ø12-', 'x', 'ab-', 'cd']), 'Ø12-\nx\nabcd');
});

test('normalizeLines: Leerzeichen, Steuerzeichen, weiche Trennstriche', () => {
  assert.equal(normalizeLines(['  a   b\t c ', '', '\u0000', 'Ver­bindung']), 'a b c\nVerbindung');
});

test('buildDocText: ok, leer, Seiten ohne Text', () => {
  const ok = buildDocText(['Erste Seite mit Text', '', 'Dritte Seite hier'], 3);
  assert.equal(ok.status, 'ok'); assert.equal(ok.pagesRead, 3); assert.equal(ok.pagesEmpty, 1); assert.equal(ok.pages.length, 3);
  const leer = buildDocText(['', ' ', '--'], 3);
  assert.deepEqual([leer.status, leer.pagesEmpty, leer.pages.length, leer.chars], ['leer', 3, 0, 0]);
});

test('buildDocText: Seitenlimit → teilweise ab Seite n+1; Zeichenlimit → teilweise; erste Seite zu groß → zu_gross', () => {
  const many = Array.from({ length: MAX_PAGES_READ + 20 }, (_, i) => `Seite ${i + 1} Text`);
  const r = buildDocText(many, many.length);
  assert.equal(r.status, 'teilweise'); assert.equal(r.pagesRead, MAX_PAGES_READ); assert.equal(r.truncatedFrom, MAX_PAGES_READ + 1);
  const big = 'x'.repeat(MAX_CHARS / 2 + 1);
  const c = buildDocText([big, big, big], 3);
  assert.equal(c.status, 'teilweise'); assert.equal(c.pagesRead, 1); assert.equal(c.truncatedFrom, 2); assert.ok(c.chars <= MAX_CHARS);
  const z = buildDocText(['y'.repeat(MAX_CHARS + 1)], 1);
  assert.equal(z.status, 'zu_gross'); assert.equal(z.pages.length, 0);
});

test('buildDocText: mehr als 1000 Seiten → zu_gross; große Datei ohne Text in den ersten 300 Seiten behauptet nichts über den Rest', () => {
  assert.equal(buildDocText([], 1500).status, 'zu_gross');
  const blank = Array.from({ length: MAX_PAGES_READ + 5 }, () => '');
  assert.equal(buildDocText(blank, blank.length).status, 'zu_gross');
});

test('describeStatus: ehrliche Meldungen, nie „0 Änderungen“-Ersatz', () => {
  assert.match(describeStatus(null).title, /Noch nicht/);
  const leer = describeStatus({ status: 'leer', pagesTotal: 4, pagesRead: 0, pagesEmpty: 4, chars: 0, truncatedFrom: null });
  assert.match(leer.detail, /Vermutlich Scan oder Schrift als Pfade/); assert.equal(leer.tone, 'warn');
  assert.match(describeStatus({ status: 'teilweise', pagesTotal: 500, pagesRead: 300, pagesEmpty: 0, chars: 1000, truncatedFrom: 301 }).detail, /ab Seite 301/);
  assert.match(describeStatus({ status: 'geschuetzt', pagesTotal: 0, pagesRead: 0, pagesEmpty: 0, chars: 0, truncatedFrom: null }).title, /Kennwort/);
});

test('canonNumber: deutsches Dezimalkomma, Tausenderpunkt, gleiche Werte in anderer Schreibweise', () => {
  assert.equal(canonNumber('12,50'), '12.5'); assert.equal(canonNumber('12.5'), '12.5'); assert.equal(canonNumber('1.250,5'), '1250.5');
  assert.equal(canonNumber('−3,2'), '-3.2'); assert.equal(canonNumber('007'), '007'); assert.equal(canonNumber('±0,1'), '±0.1');
});

test('markNumbers: nur geänderte Zahlen, Komma/Punkt-Schreibweise zählt nicht', () => {
  const m = markNumbers('Länge 25 ±0,1 mm, Ø12 H7', 'Länge 25 ±0,2 mm, Ø12,0 H7');
  assert.equal(m.changed, true);
  assert.deepEqual(m.newSegs.filter((s) => s.n).map((s) => s.t), ['±0,2']);
  assert.equal(markNumbers('Maß 12,5', 'Maß 12.50').changed, false);
  const d = markNumbers('A 10 und 20', 'A 10');
  assert.deepEqual(d.oldSegs.filter((s) => s.n).map((s) => s.t), ['20']);
});

test('lineSimilarity: nur Zahlen anders = 1, ähnlicher Satz ≥ 0,5, fremde Zeile < 0,5', () => {
  assert.equal(lineSimilarity('Maß 12 mm', 'Maß 14 mm'), 1);
  assert.ok(lineSimilarity('Die Dichtung wird montiert', 'Die Dichtung wird sorgfältig montiert') >= 0.5);
  assert.ok(lineSimilarity('Lagerung trocken', 'Prüfung der Passung') < 0.5);
});

test('diffLines: einfache Fälle und grober Modus bei sehr großen Seiten', () => {
  const r = diffLines(['a', 'b', 'c'], ['a', 'x', 'c']);
  assert.deepEqual(r.ops.map((o) => o.t + o.s), ['=a', '-b', '+x', '=c']);
  const a = Array.from({ length: 2000 }, (_, i) => `alt ${i}`), b = Array.from({ length: 2000 }, (_, i) => (i === 1000 ? 'neu' : `neu ${i}`));
  const g = diffLines(a, b);
  assert.equal(g.coarse, true);
});

test('pageItems: geändert/neu/entfernt, Wert geändert wird als Zahl markiert', () => {
  const { items } = pageItems('Titel\nBreite 25,0 mm\nAlte Zeile ganz anders\nSchluss', 'Titel\nBreite 26,0 mm\nNeue Zusatzinfo hier\nSchluss');
  const g = items.find((x) => x.kind === 'geaendert')!;
  assert.equal(g.numbersChanged, true); assert.equal(g.old, 'Breite 25,0 mm');
  assert.ok(items.some((x) => x.kind === 'entfernt' && x.text.startsWith('Alte')));
  assert.ok(items.some((x) => x.kind === 'neu' && x.text.startsWith('Neue')));
});

const side = (label: string, sha: string, pages: string[] | null, over: Partial<NonNullable<CompareSide['data']>> = {}): CompareSide =>
  ({ label, sha, data: pages ? { status: 'ok', pagesTotal: pages.length, pages, truncatedFrom: null, ...over } : null });

test('compareDocTexts: gleiche Datei, geänderter Wert, neue und entfernte Seite, Kopfzeile', () => {
  const same = compareDocTexts(side('Rev. 1', 'a', ['x']), side('Rev. 2', 'a', ['x']));
  assert.equal(same.sameFile, true); assert.match(same.reason, /dieselbe Datei/);
  const c = compareDocTexts(side('Rev. 1', 'a', ['Titel\nBreite 25 mm', 'Seite zwei\nbleibt']), side('Rev. 2', 'b', ['Titel\nBreite 26 mm', 'Seite zwei\nbleibt', 'Neue dritte Seite']));
  assert.equal(c.comparable, true);
  assert.equal(c.counts.geaendert, 1); assert.equal(c.counts.zahlen, 1); assert.equal(c.counts.neu, 1);
  assert.equal(c.changes.find((x) => x.kind === 'neu')!.page, 3);
  assert.equal(compareHeadline(c), '1 neu, 1 geändert');
  assert.ok(c.notes.some((n) => /Seitenanzahl: 2 → 3/.test(n)));
});

test('compareDocTexts: Seite verschoben (gleicher Text, andere Nummer)', () => {
  const c = compareDocTexts(side('Rev. 1', 'a', ['Alpha Alpha', 'Beta Beta', 'Gamma Gamma']), side('Rev. 2', 'b', ['Beta Beta', 'Alpha Alpha', 'Gamma Gamma']));
  assert.equal(c.counts.verschoben, 2); assert.equal(c.counts.neu + c.counts.entfernt + c.counts.geaendert, 0);
});

test('compareDocTexts: ohne Textschicht keine „0 Änderungen“, sondern klare Meldung mit Seitenanzahl', () => {
  const scan = { status: 'leer' as const, pagesTotal: 3, pages: [], truncatedFrom: null };
  const c = compareDocTexts({ label: 'Rev. 1', sha: 'a', data: scan }, side('Rev. 2', 'b', ['Text hier drin', 'mehr', 'noch']));
  assert.equal(c.comparable, false);
  assert.match(c.reason, /Kein Textvergleich möglich/); assert.match(c.reason, /Rev\. 1/); assert.match(c.reason, /nicht identisch/); assert.match(c.reason, /Beide haben 3 Seiten/);
  const n = compareDocTexts(side('Rev. 1', 'a', null), side('Rev. 2', 'b', ['x text hier']));
  assert.equal(n.comparable, false); assert.match(n.reason, /Noch nicht ausgelesen/);
});

test('compareDocTexts: gekürzt gelesene Fassung wird mit Hinweis nur im gelesenen Teil verglichen', () => {
  const c = compareDocTexts(side('Rev. 1', 'a', ['Eins eins', 'Zwei zwei'], { pagesTotal: 9, truncatedFrom: 3, status: 'teilweise' }), side('Rev. 2', 'b', ['Eins eins', 'Zwei zwei geändert', 'Drei drei'], { pagesTotal: 9 }));
  assert.ok(c.notes.some((n) => /Gekürzt gelesen/.test(n)));
  assert.equal(c.counts.geaendert, 1);
});

test('compareDocTexts: großer Text bleibt schnell (300 Seiten à 600 Zeichen)', () => {
  const mk = (tag: string) => Array.from({ length: 300 }, (_, p) => Array.from({ length: 20 }, (_, l) => `Seite ${p} Zeile ${l} ${tag === 'b' && p === 150 && l === 5 ? 'geändert 12,5' : 'gleich'} Text Text`).join('\n'));
  const t = Date.now();
  const c = compareDocTexts(side('Rev. 1', 'a', mk('a')), side('Rev. 2', 'b', mk('b')));
  assert.equal(c.counts.geaendert, 1); assert.ok(Date.now() - t < 3000);
});

test('searchPagesLocal: Wörter (UND), Satz, Ausschluss, Wortanfang, Seite und Ausschnitt', () => {
  const pages = ['Montage der Dichtung am Gehäuse', 'Härte 70 Shore, Silikon', 'Ende'];
  assert.deepEqual(searchPagesLocal(pages, 'Dichtungen').map((h) => h.page), [1]);
  assert.equal(searchPagesLocal(pages, 'Dichtung Silikon')[0].page, 1);
  assert.deepEqual(searchPagesLocal(pages, 'Dichtung -Silikon'), []);
  assert.deepEqual(searchPagesLocal(pages, '"Härte 70"').map((h) => h.page), [2]);
  assert.match(searchPagesLocal(pages, 'Silikon')[0].snippet, /«Silikon»/);
  assert.deepEqual(searchPagesLocal(pages, 'gibtsnicht'), []);
  assert.deepEqual(searchPagesLocal(pages, 'x'), []);
});
