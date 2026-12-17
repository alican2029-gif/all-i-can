import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createActionLock } from './actionLock.ts';

test('Doppelklick-Schutz: zweiter Klick innerhalb der Sperrzeit wird ignoriert', () => {
  let t = 1000; let n = 0;
  const lock = createActionLock(1200, () => t);
  assert.equal(lock.run(() => ++n).ran, true);
  t += 50;
  assert.equal(lock.locked(), true);
  assert.equal(lock.run(() => ++n).ran, false);
  assert.equal(n, 1);
});
test('Doppelklick-Schutz: nach Ablauf der Sperrzeit geht die nächste Aktion', () => {
  let t = 0; let n = 0;
  const lock = createActionLock(1200, () => t);
  lock.run(() => ++n);
  t = 1200;
  assert.equal(lock.locked(), false);
  assert.deepEqual(lock.run(() => ++n), { ran: true, value: 2 });
});
test('Doppelklick-Schutz: Fehler in der Aktion hält die Sperre trotzdem (kein zweiter Versuch im Sekundentakt)', () => {
  let t = 0;
  const lock = createActionLock(1000, () => t);
  assert.throws(() => lock.run(() => { throw new Error('x'); }), /x/);
  assert.equal(lock.locked(), true);
});
