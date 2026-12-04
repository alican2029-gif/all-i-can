// 2D-Skizze (AP 2k): einfache Einzelteil-Skizze auf einem mm-Raster – Elemente → DXF (mit echten Bemaßungen, damit Ballons
// darauf funktionieren) und SVG; Fang auf Endpunkte, Mitten, Kreismittelpunkte und Raster; Auswahl zum Löschen; Übernahme aus einer DXF.
// Rein rechnend, auch unter `node --test`. Koordinaten in mm, y nach oben.
import { dist, mid, nearestOnSeg, type Pt } from './geom.ts';
import { DxfWriter } from './write.ts';
import { fmtDim, type DxfDoc } from './parse.ts';

export type SketchEnt =
  | { t: 'line'; a: Pt; b: Pt }
  | { t: 'rect'; a: Pt; b: Pt }
  | { t: 'circle'; c: Pt; r: number }
  /** Längenmaß zwischen a und b; dir h = waagrecht, v = senkrecht, a = parallel; off = Abstand der Maßlinie (mm, Vorzeichen = Seite) */
  | { t: 'dim'; a: Pt; b: Pt; dir: 'h' | 'v' | 'a'; off: number; text?: string }
  | { t: 'text'; p: Pt; s: string; size: number };
export type SketchTool = SketchEnt['t'] | 'select';
export const SKETCH_TOOL_LABEL: Record<SketchTool, string> = { select: 'Auswählen / Löschen', line: 'Linie', rect: 'Rechteck', circle: 'Kreis', dim: 'Bemaßung', text: 'Text' };

/** Elemente → DXF (Einheit mm, Ebenen KONTUR / BEMASSUNG / TEXT) */
export function sketchToDxf(ents: SketchEnt[]): string {
  const w = new DxfWriter(4);
  for (const e of ents) {
    if (e.t === 'line') w.line(e.a, e.b, 'KONTUR');
    else if (e.t === 'rect') {
      const [x0, x1] = [Math.min(e.a[0], e.b[0]), Math.max(e.a[0], e.b[0])], [y0, y1] = [Math.min(e.a[1], e.b[1]), Math.max(e.a[1], e.b[1])];
      w.lwpoly([{ p: [x0, y0] }, { p: [x1, y0] }, { p: [x1, y1] }, { p: [x0, y1] }], true, 'KONTUR');
    } else if (e.t === 'circle') w.circle(e.c, e.r, 'KONTUR');
    else if (e.t === 'text') w.text(e.p, e.s, e.size, 'TEXT');
    else {
      const ang = e.dir === 'h' ? 0 : e.dir === 'v' ? 90 : undefined;
      w.dim({ kind: e.dir === 'a' ? 'aligned' : 'linear', pts: [e.a, e.b], offset: e.off, ...(ang != null ? { angle: ang } : {}), ...(e.text ? { text: e.text } : {}) });
    }
  }
  return w.toString();
}

/** Gelesene DXF → SVG (mm, y nach oben → SVG y nach unten), Linien 0,35 mm, Bemaßungen dünner */
export function docToSvg(doc: DxfDoc, title = 'Skizze'): string {
  const b = doc.box;
  const pad = 5;
  const x0 = (isFinite(b.min[0]) ? b.min[0] : 0) - pad, y1 = (isFinite(b.max[1]) ? b.max[1] : 0) + pad;
  const W = Math.max((isFinite(b.max[0]) ? b.max[0] : 10) + pad - x0, 10), H = Math.max(y1 - ((isFinite(b.min[1]) ? b.min[1] : 0) - pad), 10);
  const X = (x: number) => +(x - x0).toFixed(4), Y = (y: number) => +(y1 - y).toFixed(4);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const parts: string[] = [];
  for (const s of doc.shapes) {
    const st = s.dim ? 'stroke-width="0.18" opacity="0.8"' : 'stroke-width="0.35"';
    if (s.t === 'line') parts.push(`<line x1="${X(s.a[0])}" y1="${Y(s.a[1])}" x2="${X(s.b[0])}" y2="${Y(s.b[1])}" ${st}/>`);
    else if (s.t === 'circle') parts.push(`<circle cx="${X(s.c[0])}" cy="${Y(s.c[1])}" r="${+s.r.toFixed(4)}" ${st}/>`);
    else if (s.t === 'arc') {
      const p0: Pt = [s.c[0] + s.r * Math.cos(s.a0), s.c[1] + s.r * Math.sin(s.a0)], p1: Pt = [s.c[0] + s.r * Math.cos(s.a1), s.c[1] + s.r * Math.sin(s.a1)];
      let sw = s.a1 - s.a0; if (sw <= 0) sw += Math.PI * 2;
      parts.push(`<path d="M${X(p0[0])},${Y(p0[1])} A${+s.r.toFixed(4)},${+s.r.toFixed(4)} 0 ${sw > Math.PI ? 1 : 0} 0 ${X(p1[0])},${Y(p1[1])}" ${st}/>`);
    } else if (s.t === 'poly') parts.push(`<${s.closed ? 'polygon' : 'polyline'} points="${s.pts.map((p) => `${X(p[0])},${Y(p[1])}`).join(' ')}" ${st}/>`);
    else parts.push(`<text x="${X(s.p[0])}" y="${Y(s.p[1])}" font-size="${+s.size.toFixed(3)}" transform="rotate(${+(-(s.rot * 180) / Math.PI).toFixed(3)} ${X(s.p[0])} ${Y(s.p[1])})" fill="#0f172a" stroke="none">${esc(s.s)}</text>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${+W.toFixed(3)}mm" height="${+H.toFixed(3)}mm" viewBox="0 0 ${+W.toFixed(3)} ${+H.toFixed(3)}" font-family="Arial, Helvetica, sans-serif">\n<title>${esc(title)}</title>\n<g fill="none" stroke="#0f172a" stroke-linecap="round" stroke-linejoin="round">\n${parts.join('\n')}\n</g>\n</svg>\n`;
}

export type SketchSnapKind = 'end' | 'mid' | 'center' | 'grid' | 'frei';
export const SKETCH_SNAP_LABEL: Record<SketchSnapKind, string> = { end: 'Endpunkt', mid: 'Mitte', center: 'Mittelpunkt', grid: 'Raster', frei: '' };
/** Fangpunkte der Elemente (Bemaßungen und Texte ausgenommen) */
export function sketchSnapPoints(ents: SketchEnt[]): { p: Pt; kind: SketchSnapKind }[] {
  const out: { p: Pt; kind: SketchSnapKind }[] = [];
  for (const e of ents) {
    if (e.t === 'line') out.push({ p: e.a, kind: 'end' }, { p: e.b, kind: 'end' }, { p: mid(e.a, e.b), kind: 'mid' });
    else if (e.t === 'rect') {
      const c: Pt[] = [e.a, [e.b[0], e.a[1]], e.b, [e.a[0], e.b[1]]];
      c.forEach((p, i) => out.push({ p, kind: 'end' }, { p: mid(p, c[(i + 1) % 4]), kind: 'mid' }));
      out.push({ p: mid(e.a, e.b), kind: 'center' });
    } else if (e.t === 'circle') {
      out.push({ p: e.c, kind: 'center' });
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) out.push({ p: [e.c[0] + dx * e.r, e.c[1] + dy * e.r], kind: 'end' });
    }
  }
  return out;
}
/** Fang: Elementpunkt innerhalb tol (mm), sonst Raster (grid mm, 0 = aus) */
export function sketchSnap(p: Pt, ents: SketchEnt[], grid: number, tol: number): { p: Pt; kind: SketchSnapKind } {
  let best: { p: Pt; kind: SketchSnapKind } | null = null; let bd = tol;
  for (const s of sketchSnapPoints(ents)) { const d = dist(s.p, p); if (d <= bd) { bd = d; best = s; } }
  if (best) return best;
  if (grid > 0) return { p: [Math.round(p[0] / grid) * grid, Math.round(p[1] / grid) * grid].map((v) => Math.round(v * 1e6) / 1e6) as Pt, kind: 'grid' };
  return { p, kind: 'frei' };
}
/** Element unter dem Zeiger (Abstand ≤ tol), sonst -1 */
export function sketchHit(ents: SketchEnt[], p: Pt, tol: number): number {
  let bi = -1, bd = tol;
  const seg = (a: Pt, b: Pt) => dist(nearestOnSeg(p, a, b), p);
  ents.forEach((e, i) => {
    let d = Infinity;
    if (e.t === 'line') d = seg(e.a, e.b);
    else if (e.t === 'rect') { const c: Pt[] = [e.a, [e.b[0], e.a[1]], e.b, [e.a[0], e.b[1]]]; d = Math.min(...c.map((q, k) => seg(q, c[(k + 1) % 4]))); }
    else if (e.t === 'circle') d = Math.abs(dist(p, e.c) - e.r);
    else if (e.t === 'dim') d = Math.min(seg(e.a, e.b), dist(p, mid(e.a, e.b)));
    else d = dist(p, e.p) - e.size;
    if (d <= bd) { bd = d; bi = i; }
  });
  return bi;
}
/** Bemaßung aus zwei Punkten und dem dritten Klick (Lage der Maßlinie): Richtung nach der größeren Ausdehnung */
export function dimFrom(a: Pt, b: Pt, at: Pt): Extract<SketchEnt, { t: 'dim' }> {
  const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
  if (dx > 1e-9 && dy > 1e-9 && Math.min(dx, dy) / Math.max(dx, dy) > 0.15) {
    const u: Pt = [(b[0] - a[0]) / Math.hypot(b[0] - a[0], b[1] - a[1]), (b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1])];
    const off = (at[0] - a[0]) * -u[1] + (at[1] - a[1]) * u[0];
    return { t: 'dim', a, b, dir: 'a', off: Math.round(off * 100) / 100 || 5 };
  }
  if (dx >= dy) return { t: 'dim', a, b, dir: 'h', off: Math.round((at[1] - a[1]) * 100) / 100 || 5 };
  return { t: 'dim', a, b, dir: 'v', off: Math.round((a[0] - at[0]) * 100) / 100 || 5 };
}
/** Elemente aus einer gelesenen DXF übernehmen (Linien, achsparallele Rechtecke, Kreise, Texte, Längenmaße) – für „Skizze bearbeiten“ */
export function sketchFromDoc(doc: DxfDoc): SketchEnt[] {
  const out: SketchEnt[] = [];
  for (const s of doc.shapes) {
    if (s.dim) continue;
    if (s.t === 'line') out.push({ t: 'line', a: s.a, b: s.b });
    else if (s.t === 'circle') out.push({ t: 'circle', c: s.c, r: s.r });
    else if (s.t === 'text') out.push({ t: 'text', p: s.p, s: s.s, size: s.size });
    else if (s.t === 'poly') {
      const q = s.pts;
      const rect = s.closed && q.length === 4 && q.every((p, i) => { const n = q[(i + 1) % 4]; return Math.abs(p[0] - n[0]) < 1e-9 || Math.abs(p[1] - n[1]) < 1e-9; });
      if (rect) out.push({ t: 'rect', a: q[0], b: q[2] });
      else for (let i = 0; i + 1 < q.length + (s.closed ? 1 : 0); i++) out.push({ t: 'line', a: q[i], b: q[(i + 1) % q.length] });
    }
  }
  for (const d of doc.dims) {
    if ((d.kind !== 'linear' && d.kind !== 'aligned') || d.defs.length < 2) continue;
    const [a, b] = d.defs;
    // eingesetzten Messwert wieder durch „<>“ ersetzen, damit der Text beim Ändern mitwächst
    const shown = d.value != null ? fmtDim(d.value) : '';
    const t = d.text.trim();
    const custom = t && !/^[\d.,]+$/.test(t) ? (shown && t.includes(shown) ? t.replace(shown, '<>') : t) : undefined;
    const e = dimFrom(a, b, d.at);
    out.push(custom ? { ...e, text: custom } : e);
  }
  return out;
}
