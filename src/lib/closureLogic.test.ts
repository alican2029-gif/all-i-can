import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ClosureFeedback } from '../types';
import { closureAverages, closureError, feedbackFor, levelOf } from './closureLogic.ts';

const f = (p: Partial<ClosureFeedback>): ClosureFeedback => ({ id: 'x', refType: '8d', refId: 'r', userId: 'u', byName: 'M. Muster', goal: 4, teamwork: 4, effort: 4, knowledge: 4, wentWell: '', improve: '', createdAt: '2026-01-01', ...p });
const input = { goal: 4, teamwork: 5, effort: 3, knowledge: 1, wentWell: '', improve: '' };

test('alle vier Bewertungen 1 bis 5 sind Pflicht', () => {
  assert.equal(closureError(input), null);
  assert.match(closureError({ ...input, effort: 0 })!, /vier Fragen/);
  assert.match(closureError({ ...input, goal: 6 })!, /vier Fragen/);
  assert.match(closureError({ ...input, improve: 'x'.repeat(2001) })!, /2000/);
});

test('Mittelwerte und Ampel je Vorgang', () => {
  const list = [f({ id: 'a', goal: 5 }), f({ id: 'b', goal: 4 }), f({ id: 'c', goal: 4 }), f({ id: 'd', refType: 'projekt' })];
  const own = feedbackFor(list, '8d', 'r');
  assert.equal(own.length, 3);
  assert.equal(closureAverages(own)!.goal, 4.3);
  assert.equal(closureAverages([]), null);
  assert.deepEqual([4, 3, 2.9].map(levelOf), ['gruen', 'gelb', 'rot']);
});
