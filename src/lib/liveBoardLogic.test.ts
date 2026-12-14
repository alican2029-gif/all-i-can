import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_TEMPLATES, cardsOf, cleanText, columnsError, isUuid, nextPhase, ranking, suggestGroups, wordCloud, words } from './liveBoardLogic.ts';

test('Vorlagen sind gültig', () => {
  for (const t of BOARD_TEMPLATES) assert.equal(columnsError(t.columns), '', t.key);
});
test('Spalten: Anzahl, Länge, doppelt', () => {
  assert.match(columnsError(['A']), /2 bis 5/);
  assert.match(columnsError(['A', 'B', 'C', 'D', 'E', 'F']), /2 bis 5/);
  assert.match(columnsError(['A', '  ']), /Titel/);
  assert.match(columnsError(['A', 'x'.repeat(41)]), /Titel/);
  assert.match(columnsError(['Gut', ' gut ']), /denselben/);
});
test('Phasen nur vorwärts', () => {
  assert.equal(nextPhase('sammeln'), 'aufgedeckt');
  assert.equal(nextPhase('aufgedeckt'), 'punkte');
  assert.equal(nextPhase('punkte'), 'ergebnis');
  assert.equal(nextPhase('ergebnis'), null);
});
test('Text, Spaltenfilter, Rangfolge', () => {
  assert.equal(cleanText('  Gute\n\tÜbergabe  '), 'Gute Übergabe');
  const cards = [{ id: 'a', column: 1, text: 'a', points: 1 }, { id: 'b', column: 2, text: 'b', points: 3 }, { id: 'c', column: 1, text: 'c', points: 9, hidden: true }];
  assert.deepEqual(cardsOf(cards, 1).map((c) => c.id), ['a', 'c']);
  assert.deepEqual(ranking(cards).map((c) => c.id), ['b', 'a']);
  assert.ok(isUuid('00000000-0000-0000-0000-0000000000a5'));
  assert.ok(!isUuid('x'));
});
test('Füllwörter und Zahlen zählen nicht', () => {
  assert.deepEqual(words('Das Material hat bei der Station 3 gefehlt!'), ['Material', 'Station', 'gefehlt']);
});
test('Wortwolke: häufigste Wörter, Mitglieder zählen, Ausgeblendetes nicht', () => {
  const cloud = wordCloud([{ id: 'a', column: 1, text: 'Material fehlt', members: [{ id: 'b', column: 1, text: 'material zu spät' }] }, { id: 'c', column: 1, text: 'Licht und Material', hidden: true }]);
  assert.equal(cloud[0].word.toLowerCase(), 'material');
  assert.equal(cloud[0].count, 2);
  assert.equal(cloud[0].size, 5);
  assert.ok(!cloud.some((w) => w.word === 'Licht' || w.word === 'und'));
});
test('Vorschläge: ähnliche Wörter ja, Synonyme nein', () => {
  const c = (id: string, text: string) => ({ id, column: 1, text });
  const s = suggestGroups([c('a', 'Material fehlt'), c('b', 'Material hat gefehlt'), c('c', 'Licht schlecht'), c('d', 'Teile nicht da')]);
  assert.equal(s.length, 1);
  assert.deepEqual(s[0].cards, ['a', 'b']);
  assert.equal(s[0].source, 'regel');
  assert.deepEqual(suggestGroups([c('a', 'Kaffee gut'), c('b', 'Kanban gut')]), []);
});
