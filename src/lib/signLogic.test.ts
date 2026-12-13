// B4: Unterschrift am Tablet
import assert from 'node:assert/strict';
import test from 'node:test';
import { canSignSession, inkLength, MIN_INK, pinOk, signProgress } from './signLogic.ts';

test('unterschreiben ab dem Schulungstag, nicht bei Absage', () => {
  assert.equal(canSignSession({ date: '2026-12-13', status: 'geplant' }, '2026-12-13'), true);
  assert.equal(canSignSession({ date: '2026-12-12', status: 'durchgefuehrt' }, '2026-12-13'), true);
  assert.equal(canSignSession({ date: '2026-12-14', status: 'geplant' }, '2026-12-13'), false);
  assert.equal(canSignSession({ date: '2026-12-12', status: 'abgesagt' }, '2026-12-13'), false);
});

test('PIN-Format, Mindest-Strichlänge und Fortschritt', () => {
  assert.equal(pinOk('4829'), true);
  assert.equal(pinOk('48a9'), false);
  assert.ok(inkLength([[{ x: 0, y: 0 }]]) < MIN_INK);
  assert.ok(inkLength([[{ x: 0, y: 0 }, { x: 90, y: 0 }], [{ x: 0, y: 0 }, { x: 0, y: 50 }]]) >= MIN_INK);
  const row = { employeeId: 'e', name: 'n', hasPin: true, method: null };
  assert.deepEqual(signProgress([{ ...row, signedAt: null }, { ...row, signedAt: '2026-12-13T10:00:00Z' }]), { done: 1, total: 2 });
});
