import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_TEMPLATES, cardsOf, cleanText, columnsError, isUuid, nextPhase, ranking } from './liveBoardLogic.ts';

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
