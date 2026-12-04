// Fangpunkte und Treffer-Suche auf DXF-Geometrie (AP 2): End-, Mittel-, Mittelpunkt, Quadrant, Knoten.
// Raster-Index, damit auch Scans mit zehntausenden Segmenten bei jedem Mauszug schnell bleiben.
import { TAU, angleOnArc, dist, distPL, mid, nearestOnSeg, polar, sweep, type Pt } from './geom.ts';
import type { Shape } from './parse.ts';

export type SnapKind = 'end' | 'mid' | 'center' | 'quad' | 'node' | 'near';
export const SNAP_LABEL: Record<SnapKind, string> = { end: 'Endpunkt', mid: 'Mitte', center: 'Mittelpunkt', quad: 'Quadrant', node: 'Punkt', near: 'Nächster' };
export interface SnapPt { p: Pt; kind: SnapKind; shape: number }
/** bei gleichem Abstand gewinnt der wichtigere Fang (Mittelpunkt vor Endpunkt …) */
const RANK: Record<SnapKind, number> = { center: 0, end: 1, node: 2, mid: 3, quad: 4, near: 5 };

export function snapPoints(shapes: Shape[]): SnapPt[] {
  const out: SnapPt[] = [];
  shapes.forEach((s, i) => {
    if (s.dim) return;   // Bemaßungs-Geometrie nicht fangen
    if (s.t === 'line') out.push({ p: s.a, kind: 'end', shape: i }, { p: s.b, kind: 'end', shape: i }, { p: mid(s.a, s.b), kind: 'mid', shape: i });
    else if (s.t === 'circle') { out.push({ p: s.c, kind: 'center', shape: i }); for (let k = 0; k < 4; k++) out.push({ p: polar(s.c, s.r, (k * Math.PI) / 2), kind: 'quad', shape: i }); }
    else if (s.t === 'arc') {
      out.push({ p: s.c, kind: 'center', shape: i }, { p: polar(s.c, s.r, s.a0), kind: 'end', shape: i }, { p: polar(s.c, s.r, s.a1), kind: 'end', shape: i },
        { p: polar(s.c, s.r, s.a0 + sweep(s.a0, s.a1) / 2), kind: 'mid', shape: i });
    } else if (s.t === 'poly') {
      if (s.pts.length === 2 && dist(s.pts[0], s.pts[1]) < 1e-9) { out.push({ p: s.pts[0], kind: 'node', shape: i }); return; }
      // Polylinie aus vielen Messpunkten: jeder Punkt ist ein Knoten, die Enden sind Endpunkte
      const many = s.pts.length > 40;
      s.pts.forEach((p, k) => out.push({ p, kind: k === 0 || k === s.pts.length - 1 ? 'end' : many ? 'node' : 'end', shape: i }));
      if (!many) for (let k = 0; k + 1 < s.pts.length; k++) out.push({ p: mid(s.pts[k], s.pts[k + 1]), kind: 'mid', shape: i });
    }
  });
  return out;
}

export class SnapIndex {
  private cell: number;
  private grid = new Map<string, SnapPt[]>();
  readonly points: SnapPt[];
  constructor(points: SnapPt[], size = 1) {
    this.points = points;
    this.cell = Math.max(size, 1e-6);
    for (const sp of points) {
      const k = this.key(sp.p);
      const l = this.grid.get(k); if (l) l.push(sp); else this.grid.set(k, [sp]);
    }
  }
  private key(p: Pt, dx = 0, dy = 0) { return `${Math.floor(p[0] / this.cell) + dx}:${Math.floor(p[1] / this.cell) + dy}`; }
  /** nächster Fangpunkt innerhalb r (Weltmaß) */
  nearest(p: Pt, r: number, allow?: Set<SnapKind>): SnapPt | null {
    const n = Math.ceil(r / this.cell);
    let best: SnapPt | null = null; let bd = Infinity;
    for (let dx = -n; dx <= n; dx++) for (let dy = -n; dy <= n; dy++) {
      for (const sp of this.grid.get(this.key(p, dx, dy)) ?? []) {
        if (allow && !allow.has(sp.kind)) continue;
        const d = dist(p, sp.p);
        if (d > r) continue;
        if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && best && RANK[sp.kind] < RANK[best.kind])) { bd = d; best = sp; }
      }
    }
    return best;
  }
}
/** Rastergröße passend zur Zeichnung (etwa 1/200 der größeren Kante) */
export const gridSize = (w: number, h: number) => Math.max(w, h, 1) / 200;

/** Abstand eines Punkts zu einer Form (für Auswahl von Kreis, Bogen oder Linie) */
export function shapeDistance(s: Shape, p: Pt): number {
  switch (s.t) {
    case 'line': return dist(p, nearestOnSeg(p, s.a, s.b));
    case 'circle': return Math.abs(dist(p, s.c) - s.r);
    case 'arc': {
      const a = Math.atan2(p[1] - s.c[1], p[0] - s.c[0]);
      if (angleOnArc(a, s.a0, s.a1)) return Math.abs(dist(p, s.c) - s.r);
      return Math.min(dist(p, polar(s.c, s.r, s.a0)), dist(p, polar(s.c, s.r, s.a1)));
    }
    case 'poly': {
      let d = Infinity;
      for (let k = 0; k + 1 < s.pts.length; k++) d = Math.min(d, dist(p, nearestOnSeg(p, s.pts[k], s.pts[k + 1])));
      if (s.closed && s.pts.length > 2) d = Math.min(d, dist(p, nearestOnSeg(p, s.pts[s.pts.length - 1], s.pts[0])));
      return d;
    }
    case 'text': return dist(p, s.p);
  }
}
/** Nächster Punkt auf der Kontur (Linie, Polylinie, Kreis, Bogen) innerhalb r – Fang „Nächster“, wenn kein Fangpunkt in der Nähe ist */
export function nearestOnShapes(shapes: Shape[], p: Pt, r: number): SnapPt | null {
  let best: SnapPt | null = null; let bd = r;
  const take = (q: Pt, i: number) => { const d = dist(p, q); if (d <= bd) { bd = d; best = { p: q, kind: 'near', shape: i }; } };
  shapes.forEach((s, i) => {
    if (s.dim || s.t === 'text') return;
    if (s.t === 'line') take(nearestOnSeg(p, s.a, s.b), i);
    else if (s.t === 'poly') {
      const n = s.closed ? s.pts.length : s.pts.length - 1;
      for (let k = 0; k < n; k++) take(nearestOnSeg(p, s.pts[k], s.pts[(k + 1) % s.pts.length]), i);
    } else {
      const a = Math.atan2(p[1] - s.c[1], p[0] - s.c[0]);
      if (s.t === 'circle' || angleOnArc(a, s.a0, s.a1)) take(polar(s.c, s.r, a), i);
    }
  });
  return best;
}
/** Gerade Kante unter dem Zeiger: Linie oder Polylinien-Abschnitt → [a, b] */
export function pickEdge(shapes: Shape[], p: Pt, r: number): { a: Pt; b: Pt; shape: number } | null {
  let best: { a: Pt; b: Pt; shape: number } | null = null; let bd = r;
  shapes.forEach((s, i) => {
    if (s.dim) return;
    if (s.t === 'line') { const d = dist(p, nearestOnSeg(p, s.a, s.b)); if (d <= bd) { bd = d; best = { a: s.a, b: s.b, shape: i }; } }
    else if (s.t === 'poly') {
      const n = s.closed ? s.pts.length : s.pts.length - 1;
      for (let k = 0; k < n; k++) {
        const a = s.pts[k], b = s.pts[(k + 1) % s.pts.length];
        const d = dist(p, nearestOnSeg(p, a, b));
        if (d <= bd && dist(a, b) > 1e-9) { bd = d; best = { a, b, shape: i }; }
      }
    }
  });
  return best;
}
/** Kreis oder Bogen unter dem Zeiger → Mittelpunkt und Radius */
export function pickCircle(shapes: Shape[], p: Pt, r: number): { c: Pt; r: number; shape: number } | null {
  let best: { c: Pt; r: number; shape: number } | null = null; let bd = r;
  shapes.forEach((s, i) => {
    if (s.dim || (s.t !== 'circle' && s.t !== 'arc')) return;
    const d = shapeDistance(s, p);
    if (d <= bd) { bd = d; best = { c: s.c, r: s.r, shape: i }; }
  });
  return best;
}
export { distPL, TAU };
