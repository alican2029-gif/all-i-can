import test from 'node:test';
import assert from 'node:assert/strict';
import { listOrEmptyWithoutRight } from './noRightLogic.ts';

test('Daten werden durchgereicht, null wird zur leeren Liste', () => {
  assert.deepEqual(listOrEmptyWithoutRight({ data: [1, 2], error: null }), [1, 2]);
  assert.deepEqual(listOrEmptyWithoutRight({ data: null, error: null }), []);
});
test('fehlende Berechtigung (42501) ergibt eine leere Liste', () => {
  assert.deepEqual(listOrEmptyWithoutRight({ data: null, error: { code: '42501', message: 'Keine Berechtigung' } }), []);
});
test('echte Fehler werden nicht verschluckt', () => {
  for (const code of ['PGRST301', '500', '57014', 'AF001', undefined]) {
    assert.throws(() => listOrEmptyWithoutRight({ data: null, error: { code, message: 'x' } }));
  }
});

import { viewOrNullWithoutRight } from './noRightLogic.ts';
test('Ansicht: Daten durchgereicht, 42501 ergibt null (Modul aus), echte Fehler bleiben', () => {
  assert.deepEqual(viewOrNullWithoutRight({ data: { a: 1 }, error: null }), { a: 1 });
  assert.equal(viewOrNullWithoutRight({ data: null, error: { code: '42501', message: 'Live-Sitzung nicht gefunden oder keine Berechtigung' } }), null);
  for (const code of ['PGRST301', '500', undefined]) assert.throws(() => viewOrNullWithoutRight({ data: null, error: { code, message: 'x' } }));
});
