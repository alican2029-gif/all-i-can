import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_SLUG_RE, createSlugKeeper, dayStamp, demoFormError, demoName, hostNamesFromEmail, isValidSlug, nextDemoSlug } from './demoOrgLogic.ts';

const D = new Date(2026, 11, 16, 12);

test('Name trägt immer „(Demo)“, Zusatz wird bereinigt und gekürzt', () => {
  assert.equal(demoName(''), 'Muster Fertigung GmbH (Demo)');
  assert.equal(demoName('  Test   7c '), 'Muster Fertigung GmbH (Demo) Test 7c');
  assert.ok(demoName('x'.repeat(200)).length <= 80);
  assert.ok(demoName('x'.repeat(200)).includes('(Demo)'));
});

test('Kürzel: demo-JJMMTT-n, nächstes freies, auch bei Lücken und anderer Schreibweise', () => {
  assert.equal(dayStamp(D), '261216');
  assert.equal(nextDemoSlug([], D), 'demo-261216-1');
  assert.equal(nextDemoSlug(['demo-261216-1', 'alka'], D), 'demo-261216-2');
  assert.equal(nextDemoSlug(['DEMO-261216-1', 'demo-261216-3'], D), 'demo-261216-2');
  assert.equal(nextDemoSlug(['demo-261215-1'], D), 'demo-261216-1');
  assert.ok(DEMO_SLUG_RE.test('demo-261216-12') && isValidSlug('demo-261216-12'));
});

test('Kürzel-Halter: Doppelklick/Wiederholung gleich, nach Erfolg n+1', () => {
  const k = createSlugKeeper();
  const a = k.get([], D);
  assert.equal(k.get([], D), a);                      // Doppelklick
  assert.equal(k.get([a], D), a);                     // Wiederholung nach Abbruch (Firma schon da) setzt fort
  k.release();                                        // Erfolg
  assert.equal(k.current(), null);
  assert.equal(k.get([a], D), 'demo-261216-2');       // nächster Lauf am selben Tag
});

test('Host-Namen aus der Adresse und Formularprüfung', () => {
  assert.deepEqual(hostNamesFromEmail('anna.muster@x.de'), { firstName: 'Anna', lastName: 'Muster' });
  assert.deepEqual(hostNamesFromEmail('betrieb@x.de'), { firstName: 'Betrieb', lastName: 'Demo' });
  assert.deepEqual(hostNamesFromEmail('123@x.de'), { firstName: 'Betreiber', lastName: 'Demo' });
  assert.equal(demoFormError({ extra: '', email: 'a@b.de', firstName: 'A', lastName: 'B' }), null);
  assert.ok(demoFormError({ extra: '', email: 'a', firstName: 'A', lastName: 'B' }));
  assert.ok(demoFormError({ extra: '', email: 'a@b.de', firstName: '', lastName: 'B' }));
  assert.ok(demoFormError({ extra: 'x'.repeat(41), email: 'a@b.de', firstName: 'A', lastName: 'B' }));
});
