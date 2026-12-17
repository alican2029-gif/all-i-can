// Logik-Tests DXF (AP 2b) – Start: npm run test:logic (node --test, Typen entfernt Node selbst)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { align2, apply, bulgeArc, circle3, dist, distPL, inv, lineAngle, mul, polar, rad, rotate, translate, type Mat, type Pt } from './geom.ts';
import { cleanText, parseDimText, parseDxf, type Shape } from './parse.ts';
import { SnapIndex, gridSize, pickCircle, pickEdge, snapPoints } from './snap.ts';
import { DxfWriter } from './write.ts';
import { SCAN_DEV, SCAN_POSE, SOLL, demoScanDxf, demoSollDxf } from './demo.ts';

const near = (a: number, b: number, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} ≠ ${b} (±${eps})`);
const nearPt = (a: Pt, b: Pt, eps = 1e-6, msg = '') => assert.ok(dist(a, b) <= eps, `${msg} [${a}] ≠ [${b}]`);
const circles = (shapes: Shape[]) => shapes.filter((s): s is Extract<Shape, { t: 'circle' }> => s.t === 'circle');

test('Geometrie: Wölbung, Kreis aus 3 Punkten, Abstände, Winkel, Matrizen', () => {
  const q = bulgeArc([1, 0], [0, 1], Math.tan(Math.PI / 8));
  nearPt(q.c, [0, 0], 1e-9, 'Viertelkreis-Mittelpunkt'); near(q.r, 1, 1e-9); near(q.a0, 0, 1e-9); near(q.a1, Math.PI / 2, 1e-9);
  const cw = bulgeArc([0, 1], [1, 0], -Math.tan(Math.PI / 8));
  nearPt(cw.c, [0, 0], 1e-9, 'im Uhrzeigersinn'); near(cw.a0, 0, 1e-9); near(cw.a1, Math.PI / 2, 1e-9);
  const big = bulgeArc([1, 0], [-1, 0], Math.tan((1.5 * Math.PI) / 4));   // 270°-Bogen
  near(big.r, Math.SQRT2, 1e-9); nearPt(big.c, [0, 1], 1e-9, '270°-Bogen');
  const c = circle3([5, 0], [0, 5], [-5, 0])!;
  nearPt(c.c, [0, 0], 1e-9); near(c.r, 5, 1e-9);
  assert.equal(circle3([0, 0], [1, 1], [2, 2]), null);
  near(distPL([3, 4], [0, 0], [10, 0]), 4);
  near(lineAngle([0, 0], [1, 0], [0, 0], [1, 1]).acute, 45, 1e-9);
  near(lineAngle([0, 0], [1, 0], [0, 0], [-1, 1]).obtuse, 135, 1e-9);
  const m: Mat = mul(translate(5, -3), rotate(0.7));
  nearPt(apply(inv(m), apply(m, [2, 9])), [2, 9], 1e-9, 'Umkehrmatrix');
});

test('2-Punkt-Ausrichtung findet Drehung und Verschiebung wieder, ohne zu skalieren', () => {
  const pose: Mat = mul(translate(120, -40), rotate(rad(17)));
  const sA: Pt = [10, 10], sB: Pt = [70, 10];
  const r = align2(sA, sB, apply(pose, sA), apply(pose, sB));
  near(r.dl, 0, 1e-9);
  for (const p of [[0, 0], [33, 44], [-5, 80]] as Pt[]) nearPt(apply(r.m, apply(pose, p)), p, 1e-9, 'zurückgerechnet');
  // Ist-Strecke 0,1 % länger: Abweichung wird gemeldet, nicht wegskaliert
  const r2 = align2([0, 0], [100, 0], [0, 0], [100.1, 0]);
  near(r2.dl, 0.1, 1e-9);
  nearPt(apply(r2.m, [100.1, 0]), [100.1, 0], 1e-9);
  // gespiegelt
  const mir = align2([0, 0], [10, 0], [0, 0], [-10, 0], true);
  nearPt(apply(mir.m, [-10, 0]), [10, 0], 1e-9);
  nearPt(apply(mir.m, [0, 5]), [0, 5], 1e-9);
  assert.throws(() => align2([0, 0], [0, 0], [1, 1], [2, 2]), /zusammen/);
});

test('Bemaßungstexte: Ø, ±, Passung, gestapelte Toleranz, Winkel', () => {
  assert.equal(cleanText('%%c8 H7'), 'Ø8 H7');
  assert.equal(cleanText('{\\fArial|b0;60\\S+0,1^-0,05;}'), '60 +0,1/-0,05');
  assert.deepEqual(parseDimText('%%c8 H7'), { nominal: 8, plus: null, minus: null, fit: 'H7', dia: true, radius: false, angle: false });
  const a = parseDimText('50 %%p0,1'); assert.equal(a.nominal, 50); assert.equal(a.plus, 0.1); assert.equal(a.minus, -0.1);
  const b = parseDimText('60 +0,1/-0,05'); assert.equal(b.plus, 0.1); assert.equal(b.minus, -0.05);
  const c = parseDimText('R5'); assert.equal(c.radius, true); assert.equal(c.nominal, 5);
  const d = parseDimText('45°'); assert.equal(d.angle, true); assert.equal(d.nominal, 45);
});

test('Demo-Zeichnung (Soll): Einheit, Kontur, Bohrungen, alle Bemaßungen mit Wert und Text', () => {
  const doc = parseDxf(demoSollDxf());
  assert.equal(doc.units, 'mm'); assert.equal(doc.factor, 1);
  assert.deepEqual(doc.warnings, []);
  const geo = doc.shapes.filter((s) => !s.dim);
  assert.equal(circles(geo).length, 3);
  assert.equal(geo.filter((s) => s.t === 'arc').length, 3, 'drei R5-Ecken als Bögen');
  assert.ok(doc.box.min[0] < 0 && doc.box.max[0] >= 80, 'Rahmen umfasst Kontur und Bemaßung');
  const byText = Object.fromEntries(doc.dims.map((d) => [d.text, d]));
  assert.deepEqual(doc.dims.map((d) => d.text), ['80', '50', '50 ±0,1', 'Ø8 H7', 'Ø12', 'R5', '45°']);
  near(byText['80'].value!, 80); near(byText['50 ±0,1'].value!, 50); near(byText['Ø8 H7'].value!, 8); near(byText['R5'].value!, 5); near(byText['45°'].value!, 45, 1e-4);
  assert.equal(byText['Ø8 H7'].kind, 'diameter'); assert.equal(byText['45°'].kind, 'angular');
  assert.ok(doc.dims.every((d) => d.h && doc.shapes.some((s) => s.dim === d.h)), 'jede Bemaßung hat Geometrie aus ihrem Block');
  assert.ok(doc.layers.includes('BEMASSUNG') && doc.layers.includes('KONTUR'));
});

// Dateien speichern 6 Nachkommastellen – Messwerte daher auf 1e-5 genau
const F = 1e-5;
test('Ist-Scan 1: Ausrichtung über zwei Bohrungen, Messwerte gegen die bekannten Abweichungen', () => {
  const soll = parseDxf(demoSollDxf());
  const ist = parseDxf(demoScanDxf(0));
  const dev = SCAN_DEV[0];
  const hs = circles(soll.shapes.filter((s) => !s.dim)).sort((a, b) => a.c[0] - b.c[0] || a.c[1] - b.c[1]);
  const hi = circles(ist.shapes);
  const pose = SCAN_POSE[0];
  const find = (p: Pt) => hi.find((c) => dist(c.c, apply(pose, p)) < F)!;
  const h1 = find([15, 15]), h2 = find([15 + dev.holeDist, 15]), h3 = find([40, 32]);
  near(h1.r * 2, dev.d1, F, 'Ø Bohrung 1'); near(h3.r * 2, dev.d3, F, 'Ø Bohrung 3');
  near(dist(h1.c, h2.c), dev.holeDist, F, 'Lochabstand');
  const al = align2(hs[0].c, hs[2].c, h1.c, h2.c);
  near(al.dl, (dev.holeDist - 50) / 50 * 100, F);
  nearPt(apply(al.m, h3.c), [40, 32], F, 'Bohrung 3 nach Ausrichtung');
  // Gesamtlänge: Abstand rechte Kante zur linken Kante (Kanten über pickEdge an der ausgerichteten Lage gesucht)
  const left = pickEdge(ist.shapes, apply(pose, [0, 25]), 0.5)!;
  const right = pickEdge(ist.shapes, apply(pose, [dev.length, 25]), 0.5)!;
  near(distPL(right.a, left.a, left.b), dev.length, F, 'Gesamtlänge');
  // Fang: Mittelpunkt der Bohrung schlägt den Quadranten
  const pts = snapPoints(ist.shapes);
  const idx = new SnapIndex(pts, gridSize(ist.box.max[0] - ist.box.min[0], ist.box.max[1] - ist.box.min[1]));
  const sp = idx.nearest(apply(pose, [15.2, 15.1]), 1)!;
  assert.equal(sp.kind, 'center'); nearPt(sp.p, h1.c, 1e-12);
  assert.equal(pickCircle(ist.shapes, polar(h3.c, h3.r + 0.05, 1), 0.2)?.r, h3.r);
});

test('Ist-Scan 2: Messmaschine mit gespiegeltem Objekt-Koordinatensystem (Extrusion 0,0,-1)', () => {
  const ist = parseDxf(demoScanDxf(1));
  const pose = SCAN_POSE[1];
  for (const p of [[15, 15], [15 + SCAN_DEV[1].holeDist, 15], [40, 32]] as Pt[]) assert.ok(circles(ist.shapes).some((c) => dist(c.c, apply(pose, p)) < 1e-6), `Bohrung bei ${p}`);
});

test('Einheiten: Zoll-Datei wird in mm umgerechnet, fehlende Einheit gemeldet', () => {
  const w = new DxfWriter(1); w.line([0, 0], [1, 0]); w.circle([2, 0], 0.5);
  const doc = parseDxf(w.toString());
  assert.equal(doc.units, 'in'); const l = doc.shapes[0] as Extract<Shape, { t: 'line' }>;
  near(l.b[0], 25.4); near(circles(doc.shapes)[0].r, 12.7);
  const w0 = new DxfWriter(0); w0.line([0, 0], [1, 0]);
  const d0 = parseDxf(w0.toString());
  assert.equal(d0.units, null); assert.match(d0.warnings.join(), /ohne Einheit/);
  const dIn = parseDxf(w0.toString(), { units: 'in' });
  near((dIn.shapes[0] as Extract<Shape, { t: 'line' }>).b[0], 25.4);
});

const RAW = (ents: string, blocks = '') => ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'BLOCKS', blocks, '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', ents, '0', 'ENDSEC', '0', 'EOF'].filter((x) => x !== '').join('\n');

test('Blöcke: verschachtelt, gespiegelt eingefügt, Bogen bleibt Bogen', () => {
  const blocks = ['0', 'BLOCK', '2', 'B1', '10', '0', '20', '0', '0', 'ARC', '8', 'K', '10', '10', '20', '0', '40', '5', '50', '0', '51', '90', '0', 'LINE', '8', 'K', '10', '0', '20', '0', '11', '10', '21', '0', '0', 'ENDBLK'].join('\n');
  const ents = ['0', 'INSERT', '2', 'B1', '10', '100', '20', '0', '41', '-1', '42', '1', '50', '0'].join('\n');
  const doc = parseDxf(RAW(ents, blocks));
  const arc = doc.shapes.find((s) => s.t === 'arc') as Extract<Shape, { t: 'arc' }>;
  nearPt(arc.c, [90, 0], 1e-9);
  // Endpunkte des Bogens: (15,0) → (85,0) und (10,5) → (90,5)
  const ends = [polar(arc.c, arc.r, arc.a0), polar(arc.c, arc.r, arc.a1)];
  assert.ok(ends.some((p) => dist(p, [85, 0]) < 1e-9) && ends.some((p) => dist(p, [90, 5]) < 1e-9), `Bogen-Enden ${JSON.stringify(ends)}`);
  // Mitte des gespiegelten Bogens liegt oben links vom Mittelpunkt
  const m = polar(arc.c, arc.r, arc.a0 + ((arc.a1 - arc.a0 + 2 * Math.PI) % (2 * Math.PI)) / 2);
  assert.ok(m[0] < 90 && m[1] > 0, 'Laufrichtung nach Spiegelung');
  // ungleich skaliert: Kreis wird Polylinie (Ellipse)
  const ents2 = ['0', 'INSERT', '2', 'B1', '10', '0', '20', '0', '41', '2', '42', '1'].join('\n');
  assert.ok(parseDxf(RAW(ents2, blocks)).shapes.some((s) => s.t === 'poly'));
});

test('Spline (rationaler Viertelkreis) und Ellipse', () => {
  const w = Math.SQRT1_2;
  const ents = ['0', 'SPLINE', '8', 'S', '70', '8', '71', '2', '72', '6', '73', '3', '40', '0', '40', '0', '40', '0', '40', '1', '40', '1', '40', '1',
    '10', '1', '20', '0', '10', '1', '20', '1', '10', '0', '20', '1', '41', '1', '41', String(w), '41', '1',
    '0', 'ELLIPSE', '8', 'E', '10', '0', '20', '0', '11', '10', '21', '0', '40', '0.5', '41', '0', '42', String(2 * Math.PI)].join('\n');
  const doc = parseDxf(RAW(ents));
  const [sp, el] = doc.shapes as Extract<Shape, { t: 'poly' }>[];
  for (const p of sp.pts) near(Math.hypot(p[0], p[1]), 1, 1e-9, 'Spline auf dem Einheitskreis');
  nearPt(sp.pts[0], [1, 0], 1e-9); nearPt(sp.pts[sp.pts.length - 1], [0, 1], 1e-9);
  assert.equal(el.closed, true);
  for (const p of el.pts) near((p[0] / 10) ** 2 + (p[1] / 5) ** 2, 1, 1e-9, 'Ellipse');
});

test('Fehlerhafte Datei wird klar abgelehnt', () => {
  assert.throws(() => parseDxf('kein dxf\nzeile'), /Keine gültige DXF-Datei/);
  const doc = parseDxf(RAW(['0', 'HATCH', '8', 'H', '0', 'LINE', '8', 'L', '10', '0', '20', '0', '11', '1', '21', '1'].join('\n')));
  assert.match(doc.warnings.join(), /1× HATCH/);
  assert.equal(doc.shapes.length, 1);
});

test('Große Scans: 50 000 Segmente lesen und Fang-Index bauen in unter 3 s', () => {
  const w = new DxfWriter();
  const pts: { p: Pt }[] = [];
  for (let i = 0; i < 25000; i++) pts.push({ p: polar([0, 0], 40 + Math.sin(i / 50) * 0.02, (i / 25000) * 2 * Math.PI) });
  w.lwpoly(pts, true, 'SCAN');
  for (let i = 0; i < 25000; i++) w.line([i * 0.01, 0], [i * 0.01 + 0.01, 0.001], 'SCAN');
  const t0 = performance.now();
  const doc = parseDxf(w.toString());
  const idx = new SnapIndex(snapPoints(doc.shapes), gridSize(100, 100));
  const ms = performance.now() - t0;
  assert.ok(doc.shapes.length === 25001 && idx.points.length > 50000, `${doc.shapes.length} Formen`);
  assert.ok(ms < 3000, `${Math.round(ms)} ms`);
});

test('Ballons: Bemaßungen der Demo-Zeichnung → Maßzeilen', async () => {
  const { dimToRow, balloonFor, dimAt } = await import('./balloon.ts');
  const doc = parseDxf(demoSollDxf());
  const rows = doc.dims.map(dimToRow);
  assert.deepEqual(rows.map((r) => r.feature), ['Längenmaß 80', 'Längenmaß 50', 'Längenmaß 50', 'Ø8 H7', 'Ø12', 'R5', 'Winkel 45°']);
  assert.deepEqual(rows.map((r) => r.kind), ['linear', 'linear', 'linear', 'linear', 'linear', 'radius', 'winkel']);
  assert.equal(rows[2].plus, 0.1); assert.equal(rows[2].minus, -0.1); assert.equal(rows[2].fromDrawing, true);
  assert.equal(rows[0].plus, null, 'ohne Toleranz am Maß → Allgemeintoleranz aus den Toleranztabellen');
  assert.equal(rows[3].fit, 'H7'); assert.equal(rows[3].nominal, 8);
  near(rows[6].nominal!, 45, 1e-3); near(rows[6].leg!, 10, 1e-6, 'kürzerer Schenkel der Fase');
  const b = balloonFor(doc.dims[3], 100);
  assert.equal(b.handle, doc.dims[3].h); assert.ok(b.lx > b.x && b.ly > b.y);
  assert.equal(dimAt(doc.dims, [doc.dims[5].at[0] + 0.5, doc.dims[5].at[1]], 2)?.h, doc.dims[5].h);
  assert.equal(dimAt(doc.dims, [500, 500], 2), null);
});

test('Messen auf den Demo-Scans: Ø, Abstand, Punkt–Kante, Winkel gegen die eingebauten Abweichungen', async () => {
  const { measureAngle, measureCircle, measureCircle3, measureDist, measurePerp, toIstMeta } = await import('./measure.ts');
  for (const i of [0, 1] as const) {
    const ist = parseDxf(demoScanDxf(i)); const dev = SCAN_DEV[i]; const pose = SCAN_POSE[i];
    const at = (x: number, y: number) => apply(pose, [x, y]);
    const h3 = pickCircle(ist.shapes, polar(at(40, 32), dev.d3 / 2, 0.3), 0.3)!;
    near(measureCircle('dia', h3.c, h3.r, 'kreis').value, dev.d3, 1e-4, `Ø Bohrung 3, Scan ${i + 1}`);
    const idx = new SnapIndex(snapPoints(ist.shapes), 1);
    const c1 = idx.nearest(at(15.3, 15.2), 1)!, c2 = idx.nearest(at(15 + dev.holeDist + 0.2, 14.8), 1)!;
    near(measureDist(c1.p, c2.p, [c1.kind, c2.kind]).value, dev.holeDist, 1e-4, 'Lochabstand über Mittelpunkt-Fang');
    const left = pickEdge(ist.shapes, at(0, 25), 0.5)!, right = pickEdge(ist.shapes, at(dev.length, 25), 0.5)!;
    near(measurePerp(right.a, left.a, left.b).value, dev.length, 1e-4, 'Gesamtlänge Punkt–Kante');
    const top = pickEdge(ist.shapes, at(30, dev.width), 0.5)!;
    const ch = pickEdge(ist.shapes, at(dev.length - dev.chamfer / 2, dev.width - dev.chamfer / 2), 0.5)!;
    const a = measureAngle(top.a, top.b, ch.a, ch.b);
    near(a.value, 45, 1e-3, 'Fasenwinkel'); near(measureAngle(top.a, top.b, ch.a, ch.b, true).value, 135, 1e-3);
    const k = measureCircle3('rad', polar(h3.c, h3.r, 0.1), polar(h3.c, h3.r, 2), polar(h3.c, h3.r, 4))!;
    near(k.value, dev.d3 / 2, 1e-4, 'Radius aus 3 Punkten');
    const meta = toIstMeta(a, '00000000-0000-4000-8000-000000000001');
    assert.equal(meta.value, a.value); assert.equal(meta.pts.length, 4); assert.ok(meta.snaps.length <= 8);
  }
});

test('Fang „Nächster“: Punkt neben der Kante landet genau auf der Kontur', async () => {
  const { nearestOnShapes } = await import('./snap.ts');
  const ist = parseDxf(demoScanDxf(0)); const pose = SCAN_POSE[0];
  const onTop = apply(pose, [30, SCAN_DEV[0].width]);
  const sp = nearestOnShapes(ist.shapes, [onTop[0] + 0.3, onTop[1] + 0.4], 2)!;
  assert.equal(sp.kind, 'near');
  const bottom = pickEdge(ist.shapes, apply(pose, [30, 0]), 0.5)!;
  near(distPL(sp.p, bottom.a, bottom.b), SCAN_DEV[0].width, 1e-4, 'Breite über Nächster-Fang');
  const h3 = apply(pose, [40, 32]);
  near(dist(nearestOnShapes(ist.shapes, [h3[0] + 6.5, h3[1]], 1)!.p, h3), SCAN_DEV[0].d3 / 2, 1e-4, 'auf dem Kreis');
});

test('Best-Fit-Ausrichtung (2j): exakte Lage, Rauschen, Spiegelung, Ausreißer', async () => {
  const { alignFit, fitOutliers } = await import('./geom.ts');
  const soll: Pt[] = [[0, 0], [80, 0], [80, 40], [70, 50], [5, 50], [15, 15], [65, 15]];
  const pose: Mat = mul(translate(120, -40), rotate(rad(17)));
  const ist = soll.map((p) => apply(pose, p));
  const f = alignFit(soll, ist);
  near(f.rms, 0, 1e-9); near(f.max, 0, 1e-9);
  for (const p of [[3, 4], [50, 25]] as Pt[]) nearPt(apply(f.m, apply(pose, p)), p, 1e-9, 'zurückgerechnet');
  near(Math.hypot(f.m[0], f.m[1]), 1, 1e-12, 'nicht skaliert');
  // gleiches Ergebnis wie 2-Punkt-Ausrichtung bei 2 Paaren
  const two = alignFit(soll.slice(0, 2), ist.slice(0, 2));
  const a2 = align2(soll[0], soll[1], ist[0], ist[1]);
  for (let i = 0; i < 6; i++) near(two.m[i], a2.m[i], 1e-9, `Matrix ${i}`);
  // Rauschen ±0,01 mm: Rest klein, Lage besser als jedes einzelne Paar
  const noise = [[0.01, -0.004], [-0.006, 0.01], [0.003, 0.008], [-0.01, -0.002], [0.004, -0.009], [0.007, 0.005], [-0.003, -0.01]];
  const ist2 = ist.map((p, i) => [p[0] + noise[i][0], p[1] + noise[i][1]] as Pt);
  const g = alignFit(soll, ist2);
  assert.ok(g.rms < 0.012 && g.max < 0.02, `Rest ${g.rms} / ${g.max}`);
  assert.deepEqual(fitOutliers(soll, ist2), []);
  // ein falsch geklickter Punkt fällt auf
  const ist3 = ist.slice(); ist3[4] = apply(pose, [5.6, 50]);
  assert.deepEqual(fitOutliers(soll, ist3), [4]);
  assert.deepEqual(fitOutliers(soll.slice(0, 3), ist3.slice(0, 3)), [], 'unter 4 Paaren keine Aussage');
  // gespiegelter Scan (Rückseite)
  const ist4 = soll.map((p) => apply(pose, [-p[0], p[1]]));   // Messmaschine sieht die Rückseite (gespiegelt)
  near(alignFit(soll, ist4, true).max, 0, 1e-9, 'gespiegelt');
  assert.ok(alignFit(soll, ist4, false).max > 10, 'ohne Spiegelung passt es nicht');
  assert.throws(() => alignFit([[1, 1], [1, 1]], [[2, 2], [2, 2]]), /zusammen/);
  assert.throws(() => alignFit([[0, 0], [1, 0], [2, 0]], [[0, 0], [1, 0]]), /Gleich viele/);
});
