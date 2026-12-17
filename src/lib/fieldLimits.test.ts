import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_LONG, FIELD_SHORT, fieldLimit, showCounter } from './fieldLimits.ts';

test('Feldgrenzen: Kurztext 200, Langtext 4000, Datum/Zahl ohne Grenze', () => {
  assert.equal(fieldLimit({}), FIELD_SHORT);
  assert.equal(fieldLimit({ type: 'text' }), FIELD_SHORT);
  assert.equal(fieldLimit({ multiline: true }), FIELD_LONG);
  assert.equal(fieldLimit({ type: 'date' }), undefined);
  assert.equal(fieldLimit({ type: 'number' }), undefined);
});
test('Feldgrenzen: Zähler erst ab 80 %', () => {
  assert.equal(showCounter(100, FIELD_SHORT), false);
  assert.equal(showCounter(160, FIELD_SHORT), true);
  assert.equal(showCounter(5000, undefined), false);
});
