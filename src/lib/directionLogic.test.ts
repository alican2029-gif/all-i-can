// Logik-Tests Paket 5.1a: Richtung, Backfill-Grenzfälle, Abschlussregeln, triage je Richtung – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backfillDirection, closeReasonMin, deriveDirection, directionError, directionLabel, directionReasons, needsReview, originOf, suggestDirection, withDirectionPatch, shortReasonRequired } from './directionLogic.ts';

test('origin ist nur der Spiegel der Richtung', () => {
  assert.equal(originOf('kunde'), 'reklamation');
  assert.equal(originOf('lieferant'), 'intern');
  assert.equal(originOf('intern'), 'intern');
  assert.equal(originOf(undefined), 'intern');
  assert.deepEqual(withDirectionPatch({ direction: 'kunde' }), { direction: 'kunde', origin: 'reklamation' });
  assert.deepEqual(withDirectionPatch({ direction: 'lieferant', supplierId: 's' }), { direction: 'lieferant', supplierId: 's', origin: 'intern' });
  assert.deepEqual(withDirectionPatch({ article: 'x' }), { article: 'x' });
});
test('Vorbelegung bei Neuanlage wie am Server', () => {
  assert.equal(deriveDirection({ origin: 'reklamation' }), 'kunde');
  assert.equal(deriveDirection({ origin: 'reklamation', supplierId: 's1' }), 'kunde');
  assert.equal(deriveDirection({ origin: 'intern', supplierId: 's1' }), 'lieferant');
  assert.equal(deriveDirection({}), 'intern');
});
test('Backfill: nur Reklamation ohne Lieferant ist eindeutig', () => {
  assert.equal(backfillDirection({ origin: 'reklamation' }), 'kunde');
  assert.equal(backfillDirection({ origin: 'reklamation', supplierId: 's1' }), null);
  assert.equal(backfillDirection({ origin: 'intern', supplierId: 's1' }), null);
  assert.equal(backfillDirection({ origin: 'intern' }), null);
  assert.equal(backfillDirection({}), null);
  assert.equal(backfillDirection({ direction: 'intern', origin: 'reklamation' }), null, 'vorhandene Richtung wird nie überschrieben');
});
test('Vorschlag „Einstufung prüfen“: nie automatisch, immer mit Begründung', () => {
  assert.deepEqual(suggestDirection({ origin: 'reklamation', supplierId: 's' }).direction, 'kunde');
  assert.match(suggestDirection({ origin: 'reklamation', supplierId: 's' }).why, /Verursacher/);
  assert.equal(suggestDirection({ origin: 'intern', supplierId: 's' }).direction, 'lieferant');
  assert.equal(suggestDirection({ origin: 'intern' }).direction, 'intern');
  assert.equal(needsReview({}), true);
  assert.equal(needsReview({ direction: 'intern' }), false);
  assert.equal(directionLabel(undefined), 'Nicht eingestuft');
});
test('Lieferant braucht den Lieferanten (nur Neufälle); kunde + Lieferant gleichzeitig ist erlaubt', () => {
  assert.match(directionError('lieferant', undefined) ?? '', /Lieferanten/);
  assert.match(directionError('lieferant', '') ?? '', /Lieferanten/);
  assert.equal(directionError('lieferant', 's1'), null);
  assert.equal(directionError('kunde', 's1'), null);
  assert.equal(directionError('kunde', undefined), null);
  assert.equal(directionError(undefined, undefined), null, 'Altbestand ohne Richtung: kein Fehler');
});
test('Abschluss ohne 8D: Kunde nur mit Pflichtgrund ab 15 Zeichen', () => {
  assert.equal(closeReasonMin('kunde'), 15);
  assert.equal(closeReasonMin('intern'), 10);
  assert.equal(closeReasonMin('lieferant'), 10);
  assert.equal(closeReasonMin(undefined), 10);
  assert.equal(shortReasonRequired('kunde'), true);
  assert.equal(shortReasonRequired('lieferant'), false);
});
test('Empfehlung je Richtung: Kunde 8D, Lieferant nach Menge/Wiederholer, intern bei FMEA-Risiko', () => {
  assert.equal(directionReasons({ direction: 'kunde' }, 0, false).r8.length, 1);
  assert.deepEqual(directionReasons({ direction: 'lieferant', qty: 5, blocked: false }, 0, false), { r8: [], rk: [] });
  assert.equal(directionReasons({ direction: 'lieferant', qty: 5, blocked: true }, 0, false).rk.length, 1, 'kleiner Einzelfall: kurzer Weg reicht');
  assert.equal(directionReasons({ direction: 'lieferant', qty: 80, blocked: false }, 0, false).r8.length, 1, 'größere Menge → 8D');
  assert.equal(directionReasons({ direction: 'lieferant', qty: 5, blocked: false }, 2, false).r8.length, 1, 'Wiederholer → 8D');
  assert.equal(directionReasons({ direction: 'intern', qty: 5 }, 0, true).r8.length, 1, 'FMEA-Risiko → 8D empfohlen');
  assert.deepEqual(directionReasons({ direction: 'intern', qty: 5 }, 0, false), { r8: [], rk: [] });
  assert.deepEqual(directionReasons({ direction: undefined }, 0, false), { r8: [], rk: [] });
});
