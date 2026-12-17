import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plural, pluralWord } from './plural.ts';

test('Einzahl nur bei genau 1', () => {
  assert.equal(plural(1, 'Maßnahme', 'Maßnahmen'), '1 Maßnahme');
  assert.equal(plural(0, 'Maßnahme', 'Maßnahmen'), '0 Maßnahmen');
  assert.equal(plural(2, 'Feststellung', 'Feststellungen'), '2 Feststellungen');
});
test('Adjektive: „1 offener Punkt“, „3 offene Punkte“', () => {
  assert.equal(plural(1, 'offener Punkt', 'offene Punkte'), '1 offener Punkt');
  assert.equal(plural(3, 'offener Punkt', 'offene Punkte'), '3 offene Punkte');
});
test('pluralWord ohne Zahl', () => {
  assert.equal(pluralWord(1, 'Bericht', 'Berichte'), 'Bericht');
  assert.equal(pluralWord(5, 'Bericht', 'Berichte'), 'Berichte');
});
