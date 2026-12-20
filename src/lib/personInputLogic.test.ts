import test from 'node:test';
import assert from 'node:assert/strict';
import { commitValue, isSearchFragment } from './personInputLogic.ts';

const NAMES = ['K. Kahn (Qualität)', 'M. Beispiel (Produktion)', 'A. Muster'];

test('Suchfragment: „Kah“, „K.“ und „kahn“ sind unfertig', () => {
  for (const t of ['Kah', 'K.', 'kahn', 'Beisp', 'Muster']) assert.equal(isSearchFragment(t, NAMES), true, t);
});
test('Vollständiger Name, Freitext ohne Bezug und leer sind keine Fragmente', () => {
  assert.equal(isSearchFragment('K. Kahn (Qualität)', NAMES), false);
  assert.equal(isSearchFragment('a. muster', NAMES), false);
  assert.equal(isSearchFragment('Externer Auditor', NAMES), false);
  assert.equal(isSearchFragment('   ', NAMES), false);
  assert.equal(isSearchFragment('Kah', []), false);
});
test('commitValue: Fragment wird nicht gespeichert, sonst getrimmt', () => {
  assert.deepEqual(commitValue(' Kah ', NAMES), { save: false, value: 'Kah' });
  assert.deepEqual(commitValue(' K. Kahn (Qualität) ', NAMES), { save: true, value: 'K. Kahn (Qualität)' });
  assert.deepEqual(commitValue('', NAMES), { save: true, value: '' });
});
