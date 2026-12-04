// PDF-Zeichnungen (AP 2i): Textstücke einer Seite zu Zeilen zusammenfassen, Text unter dem Zeiger finden und
// Maßtexte („Ø12 H7“, „25 ±0,1“, „R5“, „45°“) in Maßzeilen übersetzen. Rein rechnend, ohne pdf.js – auch unter `node --test`.
// Welt = PDF-Punkte der Seite (1 pt = 1/72 Zoll), Ursprung links unten, y nach oben (wie die DXF-Ansicht).
import { apply, dist, dot, len, sub, type Mat, type Pt } from '../dxf/geom.ts';
import { dimToRow, type DimRow } from '../dxf/balloon.ts';
import type { DimKind, DxfDim } from '../dxf/parse.ts';

/** Textstück wie pdf.js es liefert: transform in PDF-Benutzerkoordinaten, width in denselben Einheiten */
export interface PdfTextItem { str: string; transform: number[]; width: number }
export interface PdfTextGroup {
  /** feste Kennung je Seite (Index des ersten Textstücks) */
  id: number;
  text: string;
  /** Mitte, Ecken (gegen den Uhrzeigersinn ab links unten) und Schrifthöhe in Welt-Punkten */
  at: Pt; corners: [Pt, Pt, Pt, Pt]; h: number;
}

const unit = (p: Pt): Pt => { const l = len(p); return l > 0 ? [p[0] / l, p[1] / l] : [1, 0]; };

/** Textstücke → Zeilen. m = PDF-Benutzerraum → Welt (Drehung der Seite eingerechnet) */
export function textGroups(items: PdfTextItem[], m: Mat): PdfTextGroup[] {
  interface G { id: number; s: string; o: Pt; u: Pt; v: Pt; h: number; end: number }
  const gs: G[] = [];
  items.forEach((it, idx) => {
    const s = it.str ?? '';
    if (!s.trim() || !Array.isArray(it.transform) || it.transform.length < 6) return;
    const [a, b, c, d, e, f] = it.transform;
    const o = apply(m, [e, f]);
    const ux = apply(m, [e + a, f + b]), vy = apply(m, [e + c, f + d]);
    const u = unit(sub(ux, o)), v = unit(sub(vy, o));
    const h = Math.max(len(sub(vy, o)), 0.1);
    const w = Math.max(it.width, 0) * len(sub(apply(m, [e + 1, f]), o));
    // an eine Zeile anhängen: gleiche Richtung, gleiche Grundlinie, kleiner Abstand
    for (let k = gs.length - 1; k >= Math.max(0, gs.length - 12); k--) {
      const g = gs[k];
      if (Math.abs(dot(g.u, u)) < 0.999 || dot(g.u, u) < 0) continue;
      const rel = sub(o, g.o);
      const off = Math.abs(dot(rel, g.v));
      const t = dot(rel, g.u);
      const gap = t - g.end;
      if (off > 0.35 * g.h || gap < -0.5 * g.h || gap > 0.9 * Math.max(g.h, h)) continue;
      const join = gap > 0.22 * g.h && !/\s$/.test(g.s) && !/^\s/.test(s) ? ' ' : '';
      g.s += join + s; g.end = Math.max(g.end, t + w); g.h = Math.max(g.h, h);
      return;
    }
    gs.push({ id: idx, s, o, u, v, h, end: w });
  });
  return gs.map((g) => {
    const p0 = g.o, p1: Pt = [g.o[0] + g.u[0] * g.end, g.o[1] + g.u[1] * g.end];
    const up: Pt = [g.v[0] * g.h, g.v[1] * g.h];
    const corners: [Pt, Pt, Pt, Pt] = [p0, p1, [p1[0] + up[0], p1[1] + up[1]], [p0[0] + up[0], p0[1] + up[1]]];
    const at: Pt = [(p0[0] + p1[0] + up[0]) / 2, (p0[1] + p1[1] + up[1]) / 2];
    return { id: g.id, text: g.s.replace(/\s+/g, ' ').trim(), at, corners, h: g.h };
  });
}

/** Punkt in der (gedrehten) Textbox, um tol erweitert */
function inBox(g: PdfTextGroup, p: Pt, tol: number): boolean {
  const [a, b, , d] = g.corners;
  const u = sub(b, a), v = sub(d, a);
  const lu = len(u), lv = len(v);
  if (lu < 1e-9 || lv < 1e-9) return dist(p, a) <= tol;
  const r = sub(p, a);
  const x = dot(r, u) / lu, y = dot(r, v) / lv;
  return x >= -tol && x <= lu + tol && y >= -tol && y <= lv + tol;
}
/** Text unter dem Zeiger: zuerst die kleinste Box, die den Punkt enthält, sonst die nächste Mitte innerhalb tol */
export function groupAt(gs: PdfTextGroup[], p: Pt, tol: number, only?: (g: PdfTextGroup) => boolean): PdfTextGroup | null {
  let best: PdfTextGroup | null = null; let ba = Infinity;
  for (const g of gs) {
    if (only && !only(g)) continue;
    if (!inBox(g, p, tol * 0.4)) continue;
    const area = dist(g.corners[0], g.corners[1]) * g.h;
    if (area < ba) { ba = area; best = g; }
  }
  if (best) return best;
  let bd = tol;
  for (const g of gs) { if (only && !only(g)) continue; const x = dist(g.at, p); if (x <= bd) { bd = x; best = g; } }
  return best;
}

/** Schreibweisen aus PDFs vereinheitlichen (Durchmesser-Zeichen, Minus, geschützte Leerzeichen) */
export const normDimText = (s: string) => s.replace(/[⌀∅]/g, 'Ø').replace(/[−–]/g, '-').replace(/[   ]/g, ' ').replace(/\s+/g, ' ').trim();

const NUMS = String.raw`\d+(?:[.,]\d+)?`;
const DIM_RE = new RegExp(String.raw`^(?:\d+\s*[x×]\s*)?(?:Ø|SR|R|M)?\s*${NUMS}\s*°?(?:\s*[A-Za-z]{1,2}\d{1,2})?(?:\s*(?:±\s*${NUMS}|[+-]\s*${NUMS}(?:\s*/?\s*[+-]\s*${NUMS})?))?$`);
/** Sieht der Text wie ein Maß aus? (reine Zahlen höchstens 5 Stellen – Zeichnungs-/Artikelnummern, Datumsangaben fallen weg) */
export function isDimText(raw: string): boolean {
  const s = normDimText(raw);
  if (!s || s.length > 40 || !DIM_RE.test(s)) return false;
  if (/^\d+$/.test(s) && s.length > 5) return false;
  return true;
}
/** Maßtext → Vorschlag für eine Maßzeile (gleiche Regeln wie DXF-Bemaßungen); Fase „10 x 45°“ → Radius/Fase 10, Anzahl „4x Ø6“ → Ø6 */
export function pdfDimRow(raw: string): DimRow {
  let s = normDimText(raw);
  const ch = s.match(new RegExp(String.raw`^(${NUMS})\s*[x×]\s*(${NUMS})\s*°$`));
  if (ch) {
    const r = dimToRow({ h: '', kind: 'linear', layer: '', value: null, text: ch[1], at: [0, 0], defs: [] });
    return { ...r, kind: 'radius', feature: `Fase ${ch[1]} × ${ch[2]}°` };
  }
  const cnt = s.match(/^(\d+)\s*[x×]\s*(?=[ØRM]|SR)/);
  if (cnt) s = s.slice(cnt[0].length);
  const kind: DimKind = /°/.test(s) ? 'angular' : /^(SR|R)\s*\d/.test(s) ? 'radius' : /^Ø/.test(s) ? 'diameter' : 'linear';
  const r = dimToRow({ h: '', kind, layer: '', value: null, text: s, at: [0, 0], defs: [] });
  return cnt ? { ...r, feature: `${cnt[1]}× ${r.feature}`.slice(0, 200) } : r;
}
/** Ballon-Kennung eines Textes (Seite + Index) */
export const pdfHandle = (page: number, g: PdfTextGroup) => `pdf:${page}:${g.id}`;
