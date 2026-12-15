import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REDACTED, redactScanAnswer, redactSignOffs } from './scanRedact.ts';

test('Prüf-, Freigabe- und Unterschriftsvermerke werden bis zum Zeilenende geschwärzt, Stichwort bleibt', () => {
  assert.equal(redactSignOffs('Geprüft: M. Beispiel, 14.03.2026 (Unterschrift)'), `Geprüft: ${REDACTED}`);
  assert.equal(redactSignOffs('Freigegeben von: Dr. A. Muster'), `Freigegeben von: ${REDACTED}`);
  assert.equal(redactSignOffs('Erstellt durch: AB, 01.02.2026'), `Erstellt durch: ${REDACTED}`);
  assert.equal(redactSignOffs('- Bearbeiter: K. Test'), `- Bearbeiter: ${REDACTED}`);
  assert.equal(redactSignOffs('Unterschrift: ________'), `Unterschrift: ${REDACTED}`);
  assert.equal(redactSignOffs('Datum / Unterschrift: 12.12.2026 M. M.'), `Datum / Unterschrift: ${REDACTED}`);
  assert.equal(redactSignOffs('Approved by: J. Doe'), `Approved by: ${REDACTED}`);
});

test('Tabellenzeilen und mehrere Zeilen: nur die Vermerkszeilen, Inhalt bleibt', () => {
  const t = 'Prüfplan Wareneingang\n| Geprüft | M. Beispiel | 14.03.2026 |\n1 | Länge | 250 mm\nBemerkung: Ware sperren.\nFreigegeben: H. Muster';
  assert.equal(redactSignOffs(t), `Prüfplan Wareneingang\n| Geprüft | ${REDACTED}\n1 | Länge | 250 mm\nBemerkung: Ware sperren.\nFreigegeben: ${REDACTED}`);
});

test('kein Treffer ohne Trenner: Sätze und Fachbegriffe bleiben unverändert', () => {
  for (const s of ['Die Anlage ist freigegeben für Serie 2.', 'Geprüft wird alle 8 Stunden.', 'Unterschriften sind nicht nötig.', 'Erstellte Teile sperren', 'Freigabe nur durch die QM-Leitung.']) assert.equal(redactSignOffs(s), s, s);
});

test('Antwort formen: roh oder in data, getrimmt, geschwärzt, gekürzt, ohne Text leer', () => {
  assert.deepEqual(redactScanAnswer({ text: ' Titel\nGeprüft: M. B. ' }), { text: `Titel\nGeprüft: ${REDACTED}` });
  assert.deepEqual(redactScanAnswer({ data: { text: 'A\nErstellt: X' } }), { text: `A\nErstellt: ${REDACTED}` });
  assert.equal(redactScanAnswer({ text: 'x'.repeat(13_000) }).text.length, 12_000);
  assert.deepEqual(redactScanAnswer(null), { text: '' });
  assert.deepEqual(redactScanAnswer({ text: 5 }), { text: '' });
});
