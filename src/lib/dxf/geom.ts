// Geometrie für DXF-Ansicht und Messung (AP 2) – ohne Abhängigkeiten, auch unter `node --test` lauffähig.
// Koordinaten in mm, y nach oben (wie im CAD). Matrizen als [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f.
export type Pt = [number, number];
export type Mat = [number, number, number, number, number, number];
export interface Box { min: Pt; max: Pt }

export const IDENT: Mat = [1, 0, 0, 1, 0, 0];
export const TAU = Math.PI * 2;
export const EPS = 1e-9;

export const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const scale = (a: Pt, s: number): Pt => [a[0] * s, a[1] * s];
export const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
export const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0];
export const len = (a: Pt) => Math.hypot(a[0], a[1]);
export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
export const polar = (c: Pt, r: number, a: number): Pt => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
export const normAngle = (a: number) => ((a % TAU) + TAU) % TAU;
export const deg = (rad: number) => (rad * 180) / Math.PI;
export const rad = (d: number) => (d * Math.PI) / 180;

// ---------- Matrizen ----------
export const apply = (m: Mat, p: Pt): Pt => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
/** Erst n, dann m (m ∘ n) */
export const mul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export const det = (m: Mat) => m[0] * m[3] - m[1] * m[2];
export function inv(m: Mat): Mat {
  const d = det(m);
  if (Math.abs(d) < 1e-15) throw new Error('Matrix nicht umkehrbar');
  const a = m[3] / d, b = -m[1] / d, c = -m[2] / d, e = m[0] / d;
  return [a, b, c, e, -(a * m[4] + c * m[5]), -(b * m[4] + e * m[5])];
}
export const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y];
export const rotate = (a: number): Mat => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
export const scaling = (sx: number, sy = sx): Mat => [sx, 0, 0, sy, 0, 0];
/** Drehwinkel und (mittlere) Skalierung einer Matrix */
export const matAngle = (m: Mat) => Math.atan2(m[1], m[0]);
export const matScale = (m: Mat) => Math.sqrt(Math.abs(det(m)));
/** gleichmäßig skaliert, ohne Scherung (Bögen bleiben Bögen) */
export const isSimilarity = (m: Mat) => Math.abs(Math.hypot(m[0], m[1]) - Math.hypot(m[2], m[3])) < 1e-9 * Math.max(1, Math.hypot(m[0], m[1])) && Math.abs(m[0] * m[2] + m[1] * m[3]) < 1e-9 * Math.max(1, m[0] * m[0] + m[1] * m[1]);

// ---------- Bögen ----------
/** Polylinien-Segment mit Wölbung (bulge = tan(Öffnungswinkel/4), positiv = gegen den Uhrzeigersinn) → Bogen */
export function bulgeArc(p1: Pt, p2: Pt, bulge: number): { c: Pt; r: number; a0: number; a1: number } {
  const theta = 4 * Math.atan(bulge);
  const chord = dist(p1, p2);
  const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
  const dir = scale(sub(p2, p1), 1 / chord);
  const n: Pt = [-dir[1], dir[0]];
  // Abstand Sehnenmitte → Mittelpunkt (vorzeichenbehaftet: links der Sehne bei bulge > 0 und Bogen < Halbkreis)
  const c = add(mid(p1, p2), scale(n, chord / 2 / Math.tan(theta / 2)));
  let a0 = Math.atan2(p1[1] - c[1], p1[0] - c[0]);
  let a1 = Math.atan2(p2[1] - c[1], p2[0] - c[0]);
  if (bulge < 0) [a0, a1] = [a1, a0];
  return { c, r, a0: normAngle(a0), a1: normAngle(a1) };
}
/** Öffnungswinkel eines Bogens gegen den Uhrzeigersinn von a0 nach a1 (0 < sweep ≤ 2π) */
export const sweep = (a0: number, a1: number) => { const s = normAngle(a1 - a0); return s < EPS ? TAU : s; };
export const angleOnArc = (a: number, a0: number, a1: number) => normAngle(a - a0) <= sweep(a0, a1) + 1e-12;
/** Punkte entlang eines Bogens, Sehnenfehler ≤ tol */
export function arcPoints(c: Pt, r: number, a0: number, a1: number, tol = 0.01): Pt[] {
  const sw = sweep(a0, a1);
  const step = r > tol ? 2 * Math.acos(Math.max(-1, Math.min(1, 1 - tol / r))) : sw;
  const n = Math.min(720, Math.max(2, Math.ceil(sw / Math.max(step, 1e-3))));
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) out.push(polar(c, r, a0 + (sw * i) / n));
  return out;
}

// ---------- Messen ----------
export const distPP = dist;
/** Abstand Punkt → Gerade durch a, b (senkrecht) */
export function distPL(p: Pt, a: Pt, b: Pt): number {
  const d = sub(b, a);
  const l = len(d);
  if (l < EPS) return dist(p, a);
  return Math.abs(cross(d, sub(p, a))) / l;
}
/** Fußpunkt des Lots von p auf die Gerade durch a, b */
export function foot(p: Pt, a: Pt, b: Pt): Pt {
  const d = sub(b, a);
  const l2 = dot(d, d);
  if (l2 < EPS) return a;
  return add(a, scale(d, dot(sub(p, a), d) / l2));
}
/** Nächster Punkt auf der Strecke a–b */
export function nearestOnSeg(p: Pt, a: Pt, b: Pt): Pt {
  const d = sub(b, a);
  const l2 = dot(d, d);
  if (l2 < EPS) return a;
  const t = Math.max(0, Math.min(1, dot(sub(p, a), d) / l2));
  return add(a, scale(d, t));
}
/** Kreis durch drei Punkte (null, wenn sie auf einer Geraden liegen) */
export function circle3(p1: Pt, p2: Pt, p3: Pt): { c: Pt; r: number } | null {
  const ax = p1[0], ay = p1[1], bx = p2[0], by = p2[1], cx = p3[0], cy = p3[1];
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  const s = Math.max(dist(p1, p2), dist(p2, p3), dist(p1, p3));
  if (Math.abs(d) < 1e-12 * Math.max(1, s * s)) return null;
  const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
  const c: Pt = [(a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d];
  return { c, r: dist(c, p1) };
}
/** Winkel zwischen zwei Geraden in Grad: spitz (0…90) und stumpf (180 − spitz) */
export function lineAngle(a1: Pt, b1: Pt, a2: Pt, b2: Pt): { acute: number; obtuse: number } {
  const u = sub(b1, a1), v = sub(b2, a2);
  const lu = len(u), lv = len(v);
  if (lu < EPS || lv < EPS) return { acute: 0, obtuse: 180 };
  const c = Math.min(1, Math.abs(dot(u, v)) / (lu * lv));
  const acute = deg(Math.acos(c));
  return { acute, obtuse: 180 - acute };
}

// ---------- 2-Punkt-Ausrichtung ----------
/**
 * Starre Ausrichtung Ist → Soll aus zwei Punktpaaren: istA ↦ sollA (Nullpunkt), Richtung istA→istB ↦ sollA→sollB (Kante).
 * Nur Drehung und Verschiebung (optional gespiegelt), nie skaliert. dl = Längenabweichung der Bezugsstrecke in % (Ist gegen Soll).
 */
export function align2(sollA: Pt, sollB: Pt, istA: Pt, istB: Pt, mirror = false): { m: Mat; dl: number } {
  const ls = dist(sollA, sollB), li = dist(istA, istB);
  if (ls < EPS || li < EPS) throw new Error('Bezugspunkte fallen zusammen – zwei verschiedene Punkte wählen');
  const pre: Mat = mirror ? scaling(-1, 1) : IDENT;
  const ia = apply(pre, istA), ib = apply(pre, istB);
  const th = Math.atan2(sollB[1] - sollA[1], sollB[0] - sollA[0]) - Math.atan2(ib[1] - ia[1], ib[0] - ia[0]);
  const m = mul(translate(sollA[0], sollA[1]), mul(rotate(th), mul(translate(-ia[0], -ia[1]), pre)));
  return { m: m.map((x) => (Math.abs(x) < 1e-12 ? 0 : x)) as Mat, dl: ((li - ls) / ls) * 100 };
}

// ---------- Rahmen ----------
export const emptyBox = (): Box => ({ min: [Infinity, Infinity], max: [-Infinity, -Infinity] });
export function boxAdd(b: Box, p: Pt): void {
  if (p[0] < b.min[0]) b.min[0] = p[0];
  if (p[1] < b.min[1]) b.min[1] = p[1];
  if (p[0] > b.max[0]) b.max[0] = p[0];
  if (p[1] > b.max[1]) b.max[1] = p[1];
}
export const boxOk = (b: Box) => isFinite(b.min[0]) && isFinite(b.max[0]);
export function boxOfPts(pts: Pt[]): Box { const b = emptyBox(); for (const p of pts) boxAdd(b, p); return b; }
export function boxUnion(a: Box, b: Box): Box { const r = emptyBox(); if (boxOk(a)) { boxAdd(r, a.min); boxAdd(r, a.max); } if (boxOk(b)) { boxAdd(r, b.min); boxAdd(r, b.max); } return r; }
export function boxTransform(b: Box, m: Mat): Box {
  if (!boxOk(b)) return emptyBox();
  return boxOfPts([apply(m, b.min), apply(m, b.max), apply(m, [b.min[0], b.max[1]]), apply(m, [b.max[0], b.min[1]])]);
}

// ---------- Best-Fit-Ausrichtung (AP 2j) ----------
export interface FitResult { m: Mat; res: number[]; rms: number; max: number }
/**
 * Starre Ausrichtung Ist → Soll aus n ≥ 2 Punktpaaren nach kleinsten Fehlerquadraten (Kabsch, 2D): nur Drehung und Verschiebung,
 * optional gespiegelt, nie skaliert. res = Restabstand je Paar in mm, rms = quadratisches Mittel, max = größter Rest.
 */
export function alignFit(soll: Pt[], ist: Pt[], mirror = false): FitResult {
  const n = Math.min(soll.length, ist.length);
  if (n < 2 || soll.length !== ist.length) throw new Error('Gleich viele SOLL- und IST-Punkte nötig (mindestens 2 Paare)');
  const pre: Mat = mirror ? scaling(-1, 1) : IDENT;
  const ia = ist.map((p) => apply(pre, p));
  const cs: Pt = [0, 0], ci: Pt = [0, 0];
  for (let i = 0; i < n; i++) { cs[0] += soll[i][0] / n; cs[1] += soll[i][1] / n; ci[0] += ia[i][0] / n; ci[1] += ia[i][1] / n; }
  let sxx = 0, sxy = 0, spread = 0;
  for (let i = 0; i < n; i++) {
    const a = sub(ia[i], ci), b = sub(soll[i], cs);
    sxx += dot(a, b); sxy += cross(a, b);
    spread += dot(a, a) + dot(b, b);
  }
  if (spread < 1e-12) throw new Error('Punkte fallen zusammen – verschiedene Punkte wählen');
  const th = Math.atan2(sxy, sxx);
  const m = mul(translate(cs[0], cs[1]), mul(rotate(th), mul(translate(-ci[0], -ci[1]), pre))).map((x) => (Math.abs(x) < 1e-12 ? 0 : x)) as Mat;
  const res = soll.slice(0, n).map((s, i) => dist(apply(m, ist[i]), s));
  const rms = Math.sqrt(res.reduce((a, r) => a + r * r, 0) / n);
  return { m, res, rms, max: Math.max(...res) };
}
/**
 * Auffällige Paare (Klick daneben, falsches Gegenstück): jedes Paar wird gegen die Ausrichtung aus den übrigen Paaren geprüft
 * (Leave-one-out) – ein einzelner Fehler verteilt sich so nicht auf alle Reste. Ab 4 Paaren; Index der Paare.
 */
export function fitOutliers(soll: Pt[], ist: Pt[], mirror = false, minMm = 0.02): number[] {
  const n = Math.min(soll.length, ist.length);
  if (n < 4) return [];
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = soll.filter((_, j) => j !== i), t = ist.filter((_, j) => j !== i);
    try {
      const f = alignFit(s, t, mirror);
      const r = dist(apply(f.m, ist[i]), soll[i]);
      if (r > Math.max(3.5 * f.rms, minMm)) out.push(i);
    } catch { /* Rest fällt zusammen */ }
  }
  return out;
}
