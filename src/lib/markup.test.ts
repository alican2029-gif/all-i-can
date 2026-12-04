// Logik-Tests Redlining und Skizze (AP 2k) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cloudPath, markupProblem, simplify, MARK_MAX_PTS } from './markup.ts';
import { dimFrom, docToSvg, sketchFromDoc, sketchHit, sketchSnap, sketchToDxf, type SketchEnt } from './dxf/sketch.ts';
import { parseDxf } from './dxf/parse.ts';

test('Freihand ausdünnen: Gerade wird zu 2 Punkten, Ecken bleiben, höchstens 2000 Punkte', () => {
  const line = Array.from({ length: 100 }, (_, i) => [i, i * 0.5] as [number, number]);
  assert.equal(simplify(line, 0.01).length, 2);
  const corner = [...Array.from({ length: 50 }, (_, i) => [i, 0] as [number, number]), ...Array.from({ length: 50 }, (_, i) => [49, i + 1] as [number, number])];
  const s = simplify(corner, 0.01);
  assert.equal(s.length, 3); assert.deepEqual(s[1], [49, 0]);
  const zig = Array.from({ length: 6000 }, (_, i) => [i, i % 2] as [number, number]);
  assert.ok(simplify(zig, 0.01).length <= MARK_MAX_PTS);
});

test('Markierung prüfen wie am Server', () => {
  const ok = { src: 'dxf' as const, kind: 'arrow' as const, pts: [[0, 0], [10, 5]] as [number, number][], text: '', color: '#dc2626' as const };
  assert.equal(markupProblem(ok), null);
  assert.match(markupProblem({ ...ok, pts: [[0, 0]] })!, /Zwei/);
  assert.match(markupProblem({ ...ok, pts: [[1, 1], [1, 1]] })!, /zusammen/);
  assert.match(markupProblem({ ...ok, color: '#ff00ff' as never })!, /Farbe/);
  assert.match(markupProblem({ ...ok, src: 'pdf' })!, /Seite/);
  assert.equal(markupProblem({ ...ok, src: 'pdf', page: 2 }), null);
  assert.match(markupProblem({ ...ok, src: 'bild', pts: [[0, 0], [1.2, 0.5]] })!, /außerhalb/);
  assert.match(markupProblem({ ...ok, text: 'x' })!, /nur bei/);
  assert.equal(markupProblem({ ...ok, kind: 'text', pts: [[3, 3]], text: 'Fase prüfen' }), null);
  assert.match(markupProblem({ ...ok, kind: 'text', pts: [[3, 3]], text: '  ' })!, /Text/);
  assert.match(cloudPath([0, 0], [100, 40]), /^M0\.0,0\.0( A[\d.,]+ 0 0 1 [\d.,]+)+ Z$/);
});

test('Skizze → DXF: Kontur, Kreis, Text und echte Bemaßungen (Ballons möglich)', () => {
  const ents: SketchEnt[] = [
    { t: 'rect', a: [0, 0], b: [80, 50] },
    { t: 'circle', c: [20, 25], r: 4 },
    { t: 'line', a: [60, 0], b: [80, 20] },
    dimFrom([0, 0], [80, 0], [40, -10]),
    dimFrom([80, 0], [80, 50], [92, 25]),
    { t: 'dim', a: [0, 0], b: [0, 50], dir: 'v', off: 10, text: '<> ±0,1' },
    { t: 'text', p: [5, 55], s: 'Halteplatte (Skizze)', size: 3.5 },
  ];
  const doc = parseDxf(sketchToDxf(ents));
  assert.equal(doc.units, 'mm');
  assert.deepEqual(doc.dims.map((d) => Math.round(d.value! * 1000) / 1000), [80, 50, 50]);
  assert.equal(doc.dims[2].text, '50 ±0,1');
  assert.ok(doc.shapes.some((s) => s.t === 'circle' && s.r === 4));
  assert.ok(doc.shapes.some((s) => s.t === 'text' && s.s === 'Halteplatte (Skizze)'));
  // zurück in die Skizze: gleiche Elemente (Reihenfolge Kontur, dann Maße)
  const back = sketchFromDoc(doc);
  assert.equal(back.filter((e) => e.t === 'dim').length, 3);
  assert.ok(back.some((e) => e.t === 'rect'));
  assert.equal((back.find((e) => e.t === 'dim' && e.text) as Extract<SketchEnt, { t: 'dim' }>).text, '<> ±0,1');
  const svg = docToSvg(doc, 'Test');
  assert.match(svg, /^<\?xml/); assert.match(svg, /width="\d+(\.\d+)?mm"/); assert.ok(svg.includes('Halteplatte (Skizze)'));
});

test('Skizze: Fang, Auswahl, Richtung der Bemaßung', () => {
  const ents: SketchEnt[] = [{ t: 'line', a: [0, 0], b: [10, 0] }, { t: 'circle', c: [30, 0], r: 5 }];
  assert.deepEqual(sketchSnap([9.6, 0.3], ents, 1, 1), { p: [10, 0], kind: 'end' });
  assert.deepEqual(sketchSnap([5.2, 0.2], ents, 1, 1), { p: [5, 0], kind: 'mid' });
  assert.deepEqual(sketchSnap([29.7, 0.4], ents, 1, 1).kind, 'center');
  assert.deepEqual(sketchSnap([17.3, 6.6], ents, 0.5, 1), { p: [17.5, 6.5], kind: 'grid' });
  assert.equal(sketchHit(ents, [4, 0.3], 0.5), 0);
  assert.equal(sketchHit(ents, [35.2, 0], 0.5), 1);
  assert.equal(sketchHit(ents, [20, 10], 0.5), -1);
  assert.equal(dimFrom([0, 0], [40, 1], [20, -8]).dir, 'h');
  assert.equal(dimFrom([0, 0], [1, 40], [8, 20]).dir, 'v');
  assert.equal(dimFrom([0, 0], [30, 30], [0, 10]).dir, 'a');
});
