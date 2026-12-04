// Logik-Tests PDF-Text (AP 2i) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Mat } from '../dxf/geom.ts';
import { groupAt, isDimText, normDimText, pdfDimRow, textGroups, type PdfTextItem } from './text.ts';

const I: Mat = [1, 0, 0, 1, 0, 0];
const it = (str: string, x: number, y: number, size = 10, width = str.length * size * 0.5, rot = 0): PdfTextItem => {
  const c = Math.cos(rot), s = Math.sin(rot);
  return { str, transform: [size * c, size * s, -size * s, size * c, x, y], width };
};

test('Textstücke einer Zeile werden zusammengefasst, andere Zeilen nicht', () => {
  const gs = textGroups([it('Ø12', 100, 200, 10, 15), it('H7', 119, 200, 10, 10), it('25 ±0,1', 100, 150), it('X', 300, 200)], I);
  assert.deepEqual(gs.map((g) => g.text), ['Ø12 H7', '25 ±0,1', 'X']);
  assert.equal(gs[0].id, 0); assert.equal(gs[1].id, 2);
});

test('Gedrehter Text (senkrechte Bemaßung) und Seitendrehung', () => {
  const gs = textGroups([it('40', 50, 50, 10, 10, Math.PI / 2), it('±0,2', 50, 64, 10, 20, Math.PI / 2)], I);
  assert.equal(gs.length, 1); assert.equal(gs[0].text, '40 ±0,2');
  assert.ok(groupAt(gs, [45, 70], 2), 'Klick in der gedrehten Box');
  // Seite um 90° gedreht: Welt = Drehung + Verschiebung
  const m: Mat = [0, 1, -1, 0, 600, 0];
  const r = textGroups([it('Ø8', 100, 100, 10, 10)], m);
  assert.deepEqual(r[0].corners[0], [500, 100]);
});

test('Text unter dem Zeiger: Box zuerst, sonst nächste Mitte', () => {
  const gs = textGroups([it('R5', 0, 0, 10, 10), it('Ø6,5', 100, 0, 10, 20)], I);
  assert.equal(groupAt(gs, [5, 5], 3)?.text, 'R5');
  assert.equal(groupAt(gs, [122, 5], 8)?.text, 'Ø6,5');
  assert.equal(groupAt(gs, [60, 60], 8), null);
});

test('Maßtexte erkennen und übersetzen', () => {
  for (const s of ['25', '25,5', 'Ø12 H7', '⌀ 6,5 ±0,05', 'R5', '45°', '60 ±0,1', '12 +0,1/-0,05', 'M8', '4x Ø6', '8 −0,1']) assert.ok(isDimText(s), s);
  for (const s of ['Z-200512', '200512', 'Werkstoff: S235', '04.12.2026', 'Maßstab 1:1', 'ISO 2768-m', '']) assert.ok(!isDimText(s), s);
  assert.equal(normDimText('⌀ 6,5'), 'Ø 6,5');
  const a = pdfDimRow('Ø12 H7');
  assert.equal(a.nominal, 12); assert.equal(a.fit, 'H7'); assert.equal(a.kind, 'linear'); assert.match(a.feature, /^Ø12 H7/);
  const b = pdfDimRow('60 ±0,1');
  assert.equal(b.nominal, 60); assert.equal(b.plus, 0.1); assert.equal(b.minus, -0.1); assert.ok(b.fromDrawing);
  const c = pdfDimRow('R5'); assert.equal(c.kind, 'radius'); assert.equal(c.nominal, 5);
  const d = pdfDimRow('45°'); assert.equal(d.kind, 'winkel'); assert.equal(d.nominal, 45);
  const fa = pdfDimRow('10 x 45°'); assert.equal(fa.kind, 'radius'); assert.equal(fa.nominal, 10); assert.equal(fa.feature, 'Fase 10 × 45°');
  const n4 = pdfDimRow('4x Ø6 H7'); assert.equal(n4.nominal, 6); assert.equal(n4.fit, 'H7'); assert.match(n4.feature, /^4× Ø6/);
  const e = pdfDimRow('8 −0,1/−0,3'); assert.equal(e.nominal, 8); assert.equal(e.plus, -0.1); assert.equal(e.minus, -0.3);
});

test('Demo-PDF: pdf.js liest beide Seiten, Maßtexte werden gefunden', async () => {
  const { demoPdf } = await import('./demo.ts');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: demoPdf(), useWorkerFetch: false, disableFontFace: true, verbosity: 0 }).promise;
  assert.equal(doc.numPages, 2);
  const texts: string[][] = [];
  for (let n = 1; n <= 2; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const t = vp.transform as Mat;
    const m: Mat = [t[0], -t[1], t[2], -t[3], t[4], vp.height - t[5]];
    const tc = await page.getTextContent();
    const items = tc.items.flatMap((x) => ('str' in x ? [{ str: x.str, transform: x.transform, width: x.width }] : []));
    texts.push(textGroups(items, m).filter((g) => isDimText(g.text)).map((g) => normDimText(g.text)));
  }
  assert.deepEqual(texts[0].sort(), ['10 x 45°', '50', '50 ±0,1', '80 ±0,2', 'R5', 'Ø12 ±0,05', 'Ø8 H7'].sort());
  assert.deepEqual(texts[1].sort(), ['30', '6 -0,1/-0,3', 'Ø8 H7'].sort());
  await doc.loadingTask.destroy();
});
