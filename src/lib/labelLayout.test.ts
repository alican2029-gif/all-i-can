// Logik-Test QR-Etiketten (Aufteilung und Schriftgrößen) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitPt, labelLayout, longestWordEm, textEm } from './labelLayout.ts';

const MM = 25.4 / 72;
const FORMATS: [number, number][] = [[50, 30], [62, 40], [70, 37], [105, 74]];

test('QR-Code höchstens halbe Inhaltsbreite, alles innerhalb des Etiketts', () => {
  for (const [w, h] of FORMATS) {
    const l = labelLayout(w, h, 'AN-001', 'Stanzpresse P3');
    assert.ok(l.qr <= l.text + 1e-9, `${w}x${h}`);
    assert.ok(l.qr + 2 * l.pad <= h + 1e-9);
    assert.ok(Math.abs(l.qr + l.text + 3 * l.pad - w) < 1e-9);
    assert.ok(l.qr >= 20, 'bleibt gut scannbar');
  }
});
test('Nummer und längstes Wort passen in jedem Format in die Textspalte', () => {
  for (const [w, h] of FORMATS) for (const name of ['Stanzpresse P3', 'Drehmomentschrauber DS-2', 'Drehmomentschlüssel']) {
    const l = labelLayout(w, h, 'AN-001', name);
    assert.ok(6 * 0.62 * l.nrPt * MM <= l.text + 1e-9);
    assert.ok(longestWordEm(name) * l.namePt * MM <= l.text + 1e-9, `${name} ${w}x${h}`);
  }
});
test('kurze Namen behalten die Grundgröße, Untergrenze 5 pt', () => {
  assert.ok(Math.abs(labelLayout(70, 37, 'AN-001', 'Presse').namePt - 6.4 * 37 / 30) < 1e-9);
  assert.equal(labelLayout(50, 30, 'AN-001', 'X'.repeat(60)).namePt, 5);
  assert.equal(fitPt(0, 10, 8, 5), 8);
});
test('Umbruchstellen: Leerzeichen und Bindestrich', () => {
  assert.equal(longestWordEm('CNC-Fräsmaschine 3'), textEm('Fräsmaschine'));
  assert.equal(longestWordEm(''), 0);
});
