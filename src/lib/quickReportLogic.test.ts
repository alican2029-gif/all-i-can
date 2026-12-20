import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveErrorType, errorTypeRequired, hiddenHasError, needsCompletion, quickGaps, skippedRequired } from './quickReportLogic.ts';

test('Schnellmeldung: Artikel, Charge, Menge entfallen – aber nur ohne aktivierte Firmen-Pflichtfelder', () => {
  assert.deepEqual(skippedRequired({ quick: true, formActive: false }), ['article', 'batch', 'qty']);
  assert.deepEqual(skippedRequired({ quick: true, formActive: true }), []);   // Firma hat Pflichten aktiviert → gelten
  assert.deepEqual(skippedRequired({ quick: false, formActive: false }), []); // Büro: unverändert streng
});

test('Schnellmeldung: Ort, Sperre, Foto, Satz bleiben Pflicht (nicht in der Lockerungsliste)', () => {
  const skipped = skippedRequired({ quick: true, formActive: false });
  for (const f of ['location', 'blocked', 'photos', 'description']) assert.equal(skipped.includes(f), false);
});

test('Schnellmeldung: leere Fehlerart wird zum Sammelposten, eine gewählte bleibt, im Büro bleibt leer leer', () => {
  assert.equal(effectiveErrorType('', { quick: true, formActive: false }, 'Sonstiges'), 'Sonstiges');
  assert.equal(effectiveErrorType('  ', { quick: true, formActive: false }, 'Sonstiges'), 'Sonstiges');
  assert.equal(effectiveErrorType('Kratzer', { quick: true, formActive: false }, 'Sonstiges'), 'Kratzer');
  assert.equal(effectiveErrorType('', { quick: false, formActive: false }, 'Sonstiges'), '');
  assert.equal(effectiveErrorType('', { quick: true, formActive: true }, 'Sonstiges'), '');
  assert.equal(errorTypeRequired({ quick: true, formActive: false }), false);
  assert.equal(errorTypeRequired({ quick: true, formActive: true }), true);
  assert.equal(errorTypeRequired({ quick: false, formActive: false }), true);
});

test('Schnellmeldung: ein Fehler in einem versteckten Feld klappt „Weitere Angaben“ auf', () => {
  assert.equal(hiddenHasError(['article']), true);
  assert.equal(hiddenHasError(['location', 'blocked', 'photos', 'description']), false);
  assert.equal(hiddenHasError([]), false);
});

test('Nachpflegen: Meldung ohne Artikel/Charge fällt auf, vollständige und abgeschlossene nicht', () => {
  const base = { article: 'Welle 12', batch: 'A-1', status: 'offen' as const };
  assert.equal(needsCompletion(base), false);
  assert.equal(needsCompletion({ ...base, article: '' }), true);
  assert.equal(needsCompletion({ ...base, batch: '  ' }), true);
  assert.equal(needsCompletion({ ...base, article: '', status: 'freigegeben' }), false);
  assert.deepEqual(quickGaps({ ...base, article: '', batch: '' }, true).labels, ['Artikel / Bauteil', 'Charge / Auftrag', 'Fehlerart (steht auf Sammelposten)']);
  assert.deepEqual(quickGaps(base, true).labels, []); // „Sonstiges“ allein ist kein Mangel
});
