// Logik-Test Dokumentnummern-Vorschau – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kindNextNr, nextFreeNr, nrPreview } from './dokNrPreview.ts';

test('lokal: nächste Nummer, verbindlich', () => {
  assert.deepEqual(nrPreview(false, 'PA-', 'PA-005'), { text: 'PA-005', binding: true });
});
test('mit Datenbank: nur Präfix, nie eine geratene Nummer', () => {
  const p = nrPreview(true, 'PA-', 'PA-005');
  assert.equal(p.binding, false);
  assert.equal(p.text, 'PA-…');
  assert.ok(!p.text.includes('005'));
});
const AA = { prefix: 'AA-', digits: 3 };
test('Nächste Nr.: mit Datenbank zählt der Server-Zähler, nicht der lokale Startwert', () => {
  // Staging 02.01.2027: lokal AA = 15 (Startdaten), Server dok:AA = 2 → vergeben wurde AA-00003, angezeigt AA-00016
  const nrs = ['AA-001', 'AA-002'];
  assert.equal(kindNextNr({ prefix: 'AA-', digits: 5 }, 'AA', { AA: 15 }, { AA: 2 }, nrs), 'AA-00003');
  assert.equal(kindNextNr(AA, 'AA', { AA: 15 }, { AA: 2 }, nrs), 'AA-003');
});
test('Nächste Nr.: Zähler je Art getrennt, ohne Zähler beginnt die Art bei 1', () => {
  assert.equal(kindNextNr({ prefix: 'VA-', digits: 3 }, 'VA', { VA: 9 }, { AA: 7 }, []), 'VA-001');
});
test('Nächste Nr.: vergebene Nummern überspringen (Groß/Klein egal)', () => {
  assert.deepEqual(nextFreeNr(AA, 2, ['aa-003', 'AA-004 ', 'AA-006']), { nr: 'AA-005', n: 5 });
  assert.equal(nextFreeNr(AA, 999, []).nr, 'AA-1000');
});
test('Nächste Nr.: noch nicht geladen → nur Präfix; ohne Datenbank → lokaler Zähler', () => {
  assert.equal(kindNextNr(AA, 'AA', { AA: 15 }, null, []), 'AA-…');
  assert.equal(kindNextNr(AA, 'AA', { AA: 15 }, undefined, []), 'AA-016');
});
