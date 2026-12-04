// Logik-Tests 3D (AP 2l) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoStl, dist3, extent, fromOcct, modelFormat, parseStl, snapVertex } from './mesh.ts';

test('STL binär: Demo-Halteplatte mit Rahmen und Dreiecken', () => {
  const m = parseStl(demoStl());
  assert.equal(m.triangles, 24);
  assert.deepEqual(extent(m), [80, 50, 26]);
  assert.deepEqual(m.min, [0, 0, 0]);
});

test('STL ASCII und Fehlerfälle', () => {
  const ascii = `solid t\n facet normal 0 0 1\n  outer loop\n   vertex 0 0 0\n   vertex 10 0 0\n   vertex 0 5 2.5e0\n  endloop\n endfacet\nendsolid t\n`;
  const m = parseStl(new TextEncoder().encode(ascii).buffer as ArrayBuffer);
  assert.equal(m.triangles, 1); assert.deepEqual(extent(m), [10, 5, 2.5]);
  assert.throws(() => parseStl(new TextEncoder().encode('kein Modell, nur Text …').buffer as ArrayBuffer), /Keine gültige STL/);
  const cut = demoStl().slice(0, 84 + 50 * 3);
  assert.throws(() => parseStl(cut), /unvollständig/);
  assert.throws(() => parseStl(new TextEncoder().encode('solid x\nendsolid x\n').buffer as ArrayBuffer), /ASCII/);
});

test('STEP-Ergebnis übernehmen, Messen, Fang', () => {
  const m = fromOcct({ success: true, meshes: [{ name: 'Platte', color: [0.5, 0.6, 0.7], attributes: { position: { array: [0, 0, 0, 10, 0, 0, 0, 20, 0, 0, 0, 5] } }, index: { array: [0, 1, 2, 0, 2, 3] } }] });
  assert.equal(m.triangles, 2); assert.deepEqual(extent(m), [10, 20, 5]); assert.deepEqual(m.parts[0].color, [0.5, 0.6, 0.7]);
  assert.throws(() => fromOcct({ success: false }), /STEP/);
  const black = fromOcct({ success: true, meshes: [{ color: [0, 0, 0], attributes: { position: { array: [0, 0, 0, 1, 0, 0, 0, 1, 0] } } }] });
  assert.equal(black.parts[0].color, undefined, 'Schwarz = keine Farbe');
  assert.equal(dist3([0, 0, 0], [3, 4, 12]).d, 13);
  assert.deepEqual(snapVertex([9.7, 0.2, 0], [[0, 0, 0], [10, 0, 0], [0, 20, 0]], 0.5), { p: [10, 0, 0], vertex: true });
  assert.equal(snapVertex([5, 5, 0], [[0, 0, 0], [10, 0, 0], [0, 20, 0]], 0.5).vertex, false);
  assert.equal(modelFormat('Teil.STP'), 'step'); assert.equal(modelFormat('a.stl'), 'stl'); assert.equal(modelFormat('a.obj'), null);
});

test('STEP: OpenCascade (occt-import-js) liest einen Würfel 10 mm', async (t) => {
  const { existsSync, readFileSync } = await import('node:fs');
  const { createRequire } = await import('node:module');
  const file = 'node_modules/occt-import-js/test/testfiles/cube-10x10mm/Cube 10x10.stp';
  if (!existsSync(file)) { t.skip('Testdatei aus occt-import-js fehlt'); return; }
  const require = createRequire(import.meta.url);
  const occt = await require('occt-import-js')();
  const r = occt.ReadStepFile(new Uint8Array(readFileSync(file)), { linearUnit: 'millimeter' });
  const m = fromOcct(r);
  assert.equal(m.format, 'step');
  extent(m).forEach((v) => assert.ok(Math.abs(v - 10) < 1e-6, `Kante ${v}`));
  assert.ok(m.triangles >= 12);
});
