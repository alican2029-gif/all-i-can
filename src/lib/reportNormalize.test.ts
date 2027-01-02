import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeReport } from './reportNormalize.ts';
import type { Report8D } from '../types.ts';

// So liegt der Demo-8D auf dem Server: is_not nur mit „was“, d7_checks leer, decision nur mit goal
const partial = {
  id: 'r1', nr: '8D-2027-001', createdAt: '2027-01-01T10:00:00Z',
  isNot: { was: { is: 'Lochabstand zu groß' } }, d7Checks: {}, decision: { goal: '' }, effort: undefined,
} as unknown as Partial<Report8D>;

test('unvollständiger 8D: alle vier IST/IST-NICHT-Zeilen und alle D7-Punkte vorhanden', () => {
  const r = normalizeReport(partial);
  for (const k of ['was', 'wo', 'wann', 'wieviel'] as const) assert.equal(typeof r.isNot[k].is, 'string');
  assert.equal(r.isNot.was.is, 'Lochabstand zu groß');
  assert.equal(r.isNot.was.not, '');
  for (const k of ['fmea', 'prozess', 'fehlermatrix', 'pruef', 'transfer'] as const) assert.equal(r.d7Checks[k].state, 'offen');
  assert.deepEqual(r.effort, []);
  assert.equal(r.decision.variants.length, 3);
  assert.equal(r.decision.soll.length, 4);
  assert.equal(r.startDate, '2027-01-01');
});
test('Teilangaben bleiben erhalten, fehlende Unterfelder werden je Schlüssel ergänzt', () => {
  const r = normalizeReport({ d7Checks: { fmea: { state: 'erledigt' } }, decision: { goal: 'Z', soll: [{ text: 'a', weight: 3, scores: [1] }] } } as unknown as Partial<Report8D>);
  assert.equal(r.d7Checks.fmea.state, 'erledigt');
  assert.equal(r.d7Checks.fmea.owner, '');
  assert.equal(r.d7Checks.prozess.state, 'offen');
  assert.deepEqual(r.decision.soll[0].scores, [1, 0, 0]);
});
test('kaputte Typen (null, Text, Array) stürzen nicht ab', () => {
  const r = normalizeReport({ isNot: null, d7Checks: 'x', decision: [], effort: 'y' } as unknown as Partial<Report8D>);
  assert.equal(r.isNot.wo.is, '');
  assert.equal(r.d7Checks.transfer.state, 'offen');
  assert.equal(r.decision.goal, '');
  assert.deepEqual(r.effort, []);
});
test('vollständiger 8D bleibt inhaltlich unverändert', () => {
  const full = normalizeReport({});
  assert.deepEqual(normalizeReport(full), full);
});

test('null-Werte in Unterfeldern verdrängen den Standardwert nicht', () => {
  const r = normalizeReport({ isNot: { was: { is: null, not: 'x' } }, d7Checks: { fmea: { state: null } } } as unknown as Partial<Report8D>);
  assert.equal(r.isNot.was.is, ''); assert.equal(r.isNot.was.not, 'x'); assert.equal(r.d7Checks.fmea.state, 'offen');
});
