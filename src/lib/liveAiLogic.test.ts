import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_MAX_CARDS, checkGroupAnswer, groupInputError, prepareGroupInput, redactPersonal, sameCards } from './liveAiLogic.ts';

test('E-Mail-Adressen und Telefonnummern werden entfernt', () => {
  for (const t of ['max.muster@firma.at', 'info (at) muster-gmbh.de', 'MÜLLER@beispiel.co.uk']) assert.equal(redactPersonal(`an ${t} schreiben`), 'an [E-Mail entfernt] schreiben', t);
  for (const t of ['+43 660 1234567', '0043 (660) 123-45-67', '0660/1234567', '06641234567', '(0732) 12 34 56']) assert.equal(redactPersonal(`ruf ${t} an`), 'ruf [Telefon entfernt] an', t);
  assert.equal(redactPersonal('Tel.: 4711 oder Durchwahl 215'), 'Tel.: [Telefon entfernt] oder Durchwahl [Telefon entfernt]');
});

test('Maße, Daten und Artikelnummern bleiben', () => {
  for (const t of ['am 01.12.2026 gesehen', 'Toleranz +0.25 -0.10', 'Teil 4711-0815 fehlt', 'Charge 20261201', '12 Stück pro 100', 'Linie 2, Station 05']) assert.equal(redactPersonal(t), t, t);
});

const cards = [{ id: 'a', column: 'Gut', text: 'x@y.at' }, { id: 'b', column: 'Gut', text: 'B' }, { id: 'c', column: 'Schlecht', text: 'C' }, { id: 'd', column: 'Schlecht', text: 'D' }];

test('gesendet werden nur Nummer, Spalte und gefilterter Text', () => {
  const { payload, ids } = prepareGroupInput(cards);
  assert.deepEqual(ids, ['a', 'b', 'c', 'd']);
  assert.deepEqual(payload.karten[0], { nr: 1, spalte: 'Gut', text: '[E-Mail entfernt]' });
  assert.ok(!JSON.stringify(payload).includes('"a"'));
});

test('Menge und Bestätigung', () => {
  assert.ok(groupInputError(cards.slice(0, 1)));
  assert.equal(groupInputError(cards), '');
  assert.ok(groupInputError(Array.from({ length: AI_MAX_CARDS + 1 }, () => ({ text: 'x' }))));
  assert.ok(groupInputError(Array.from({ length: 100 }, () => ({ text: 'x'.repeat(300) }))));
  assert.ok(sameCards(['b', 'a'], ['a', 'b']));
  for (const c of [['a'], ['a', 'a'], ['a', 'c'], ['a', 'b', 'c'], undefined]) assert.ok(!sameCards(c, ['a', 'b']));
});

test('Antwort: ungültige Nummern verwerfen, jede höchstens einmal, Gruppen ab 2', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const out = checkGroupAnswer({ groups: [
    { cards: [2, 1, 2, 9, 0, 1.5, 'x'], reason: 'gleich' },
    { cards: [1, 3] },               // 1 schon vergeben → nur noch eine
    { cards: ['3', 4], reason: 7 },
    { cards: 'kaputt' }, null,
  ] }, ids);
  assert.deepEqual(out, [{ cards: ['b', 'a'], source: 'ki', reason: 'gleich' }, { cards: ['c', 'd'], source: 'ki', reason: '' }]);
  assert.deepEqual(checkGroupAnswer({ data: { gruppen: [{ karten: [1, 2] }] } }, ids).length, 1);
  for (const bad of [null, {}, { groups: 'nein' }, 'text']) assert.deepEqual(checkGroupAnswer(bad, ids), []);
});
