// Logik-Tests PIN-Login (AP 5h) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceHome, idleLeft, normCode, pinProblems, pinTrivial } from './pinLogic.ts';

test('einfache PINs wie in der Datenbank (pin_trivial)', () => {
  for (const p of ['111111', '0000', '123456', '654321', '3456', '98765432']) assert.equal(pinTrivial(p), true, p);
  for (const p of ['482915', '135790', '1122', '908172']) assert.equal(pinTrivial(p), false, p);
  assert.equal(pinTrivial('5501', '5501'), true);
  assert.equal(pinTrivial('5501', 'P-5501'), true);
  assert.equal(pinTrivial('5501', ''), false);
});

test('neue PIN: Länge, Ziffern, Wiederholung', () => {
  assert.deepEqual(pinProblems('482915', 6), []);
  assert.match(pinProblems('48291', 6)[0], /genau 6 Ziffern/);
  assert.match(pinProblems('48a915', 6)[0], /genau 6 Ziffern/);
  assert.match(pinProblems('123456', 6)[0], /zu einfach/);
  assert.match(pinProblems('482915', 6, '', '482915')[0], /unterscheiden/);
  assert.deepEqual(pinProblems('4829', 4), []);
});

test('Koppel-Code vereinheitlichen', () => {
  assert.equal(normCode('abcd efgh'), 'ABCD-EFGH');
  assert.equal(normCode('ABCD-EF2H'), 'ABCD-EF2H');
  assert.equal(normCode('ABCD-EFG'), null);
  assert.equal(normCode('ABCD-EFG1'), null, '1 kommt nicht vor (verwechselbar)');
  assert.equal(normCode('OBCD-EFGH'), null, 'O kommt nicht vor');
});

test('Inaktivität und Startseite des Tablets', () => {
  assert.equal(idleLeft(0, 10, 9 * 60000), 60);
  assert.ok(idleLeft(0, 10, 11 * 60000) < 0);
  assert.equal(deviceHome({ scope: 'arbeitsplatz', place_name: 'Biegestation 1', area_key: null }), '/karten/Biegestation%201');
  assert.equal(deviceHome({ scope: 'bereich', place_name: 'Montage', area_key: 'sfmBereiche:montage' }), '/uebergabe/b/sfmBereiche%3Amontage');
  assert.equal(deviceHome({ scope: 'frei', place_name: '', area_key: null }), '/karten');
});
