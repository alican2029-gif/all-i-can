// Logik-Test Dokumentnummern-Vorschau – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nrPreview } from './dokNrPreview.ts';

test('lokal: nächste Nummer, verbindlich', () => {
  assert.deepEqual(nrPreview(false, 'PA-', 'PA-005'), { text: 'PA-005', binding: true });
});
test('mit Datenbank: nur Präfix, nie eine geratene Nummer', () => {
  const p = nrPreview(true, 'PA-', 'PA-005');
  assert.equal(p.binding, false);
  assert.equal(p.text, 'PA-…');
  assert.ok(!p.text.includes('005'));
});
