// DXF-Leser (ASCII-DXF, R12 bis aktuelle Versionen) für Zeichnungen und Messmaschinen-Scans (AP 2) – ohne Fremd-Bibliothek.
// Ergebnis: flache Geometrie in mm und Weltkoordinaten (Blöcke aufgelöst), Bemaßungen mit Wert, Ebenen, Rahmen.
// Unterstützt: LINE, ARC, CIRCLE, LWPOLYLINE/POLYLINE (mit Wölbung), SPLINE (NURBS bzw. Fit-Punkte), ELLIPSE, POINT, TEXT, MTEXT,
// INSERT (auch verschachtelt, gespiegelt, ungleich skaliert), DIMENSION (Wert aus Gruppe 42, Text, Definitionspunkten).
// Nicht gezeichnet: HATCH, SOLID, 3D-Elemente, Bilder – sie werden gezählt und als Hinweis gemeldet.
import {
  EPS, IDENT, TAU, angleOnArc, apply, arcPoints, boxAdd, bulgeArc, deg, det, dist, emptyBox, isSimilarity, matAngle, matScale, mul, normAngle, polar, rotate,
  scaling, sweep, translate, type Box, type Mat, type Pt,
} from './geom.ts';

export type DxfUnits = 'mm' | 'cm' | 'm' | 'in' | 'ft' | 'um';
/** $INSUNITS → Einheit (0 = ohne Einheit) */
const INSUNITS: Record<number, DxfUnits> = { 1: 'in', 2: 'ft', 4: 'mm', 5: 'cm', 6: 'm', 13: 'um' };
export const UNIT_MM: Record<DxfUnits, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8, um: 0.001 };
export const UNIT_LABEL: Record<DxfUnits, string> = { mm: 'Millimeter', cm: 'Zentimeter', m: 'Meter', in: 'Zoll', ft: 'Fuß', um: 'Mikrometer' };

export type Shape =
  | { t: 'line'; a: Pt; b: Pt; layer: string; h?: string; dim?: string }
  | { t: 'arc'; c: Pt; r: number; a0: number; a1: number; layer: string; h?: string; dim?: string }
  | { t: 'circle'; c: Pt; r: number; layer: string; h?: string; dim?: string }
  | { t: 'poly'; pts: Pt[]; closed: boolean; layer: string; h?: string; dim?: string }
  | { t: 'text'; p: Pt; s: string; size: number; rot: number; layer: string; h?: string; dim?: string };
export type DimKind = 'linear' | 'aligned' | 'angular' | 'diameter' | 'radius' | 'ordinate';
export interface DxfDim {
  h: string; kind: DimKind; layer: string;
  /** Messwert in mm bzw. Grad (null, wenn weder Gruppe 42 noch Definitionspunkte reichen) */
  value: number | null;
  /** angezeigter Text (mit eingesetztem Messwert, Steuerzeichen bereinigt) */
  text: string;
  /** Lage des Bemaßungstexts (Weltkoordinaten, mm) */
  at: Pt;
  /** Definitionspunkte (mm): Hilfslinien-Ursprünge bzw. Kreis-/Bogenpunkte */
  defs: Pt[];
}
export interface DxfDoc {
  /** Einheit aus der Datei (null = nicht angegeben) und daraus der Faktor nach mm */
  units: DxfUnits | null; factor: number;
  shapes: Shape[]; dims: DxfDim[]; layers: string[]; box: Box; warnings: string[];
  counts: Record<string, number>;
}
export interface ParseOptions {
  /** Einheit, falls die Datei keine angibt (Standard mm) – oder ausdrücklich überschreiben */
  units?: DxfUnits; forceUnits?: boolean;
  /** Sehnenfehler für Bögen in Splines/Ellipsen/verzerrten Blöcken (mm) */
  tol?: number;
}

type Pair = [number, string];
interface RawEnt { type: string; g: Pair[] }
interface Block { name: string; base: Pt; ents: RawEnt[] }

// ---------- Gruppen-Paare ----------
function pairs(text: string): Pair[] {
  const lines = text.replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const out: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) throw new Error(`Keine gültige DXF-Datei (Zeile ${i + 1}: Gruppencode erwartet)`);
    out.push([code, lines[i + 1].replace(/\s+$/, '')]);
  }
  return out;
}
const fl = (s: string | undefined, d = 0) => { if (s === undefined) return d; const v = parseFloat(s); return Number.isFinite(v) ? v : d; };
const first = (g: Pair[], code: number) => { for (const [c, v] of g) if (c === code) return v; return undefined; };
const all = (g: Pair[], code: number) => g.filter(([c]) => c === code).map(([, v]) => v);
const pt = (g: Pair[], cx: number) => [fl(first(g, cx)), fl(first(g, cx + 10))] as Pt;
const hasPt = (g: Pair[], cx: number) => first(g, cx) !== undefined;

/** Abschnitte und Elemente; Blöcke mit ihren Elementen */
function structure(ps: Pair[]) {
  const header: Pair[] = []; const ents: RawEnt[] = []; const blocks = new Map<string, Block>(); const layers = new Set<string>();
  let section = ''; let cur: RawEnt | null = null; let block: Block | null = null; let blockHead: Pair[] | null = null;
  let tableEntry: Pair[] | null = null; let tableType = '';
  const flush = () => {
    if (!cur) return;
    if (section === 'ENTITIES') ents.push(cur);
    else if (section === 'BLOCKS' && block) block.ents.push(cur);
    cur = null;
  };
  for (let i = 0; i < ps.length; i++) {
    const [c, v] = ps[i];
    if (c === 0) {
      if (tableEntry && tableType === 'LAYER') { const n = first(tableEntry, 2); if (n) layers.add(n); }
      tableEntry = null;
      flush();
      if (v === 'SECTION') { section = (ps[i + 1]?.[0] === 2 ? ps[i + 1][1] : '').toUpperCase(); i++; continue; }
      if (v === 'ENDSEC') { section = ''; continue; }
      if (v === 'EOF') break;
      if (section === 'TABLES') { if (v === 'TABLE') { tableType = ps[i + 1]?.[0] === 2 ? ps[i + 1][1] : ''; continue; } if (v !== 'ENDTAB') tableEntry = []; continue; }
      if (section === 'BLOCKS') {
        if (v === 'BLOCK') { blockHead = []; block = null; continue; }
        if (v === 'ENDBLK') { block = null; blockHead = null; continue; }
        if (blockHead) { const name = first(blockHead, 2) ?? ''; block = { name, base: pt(blockHead, 10), ents: [] }; blocks.set(name, block); blockHead = null; }
      }
      if (section === 'ENTITIES' || (section === 'BLOCKS' && block)) cur = { type: v.toUpperCase(), g: [] };
      continue;
    }
    if (section === 'HEADER') header.push([c, v]);
    else if (tableEntry) tableEntry.push([c, v]);
    else if (blockHead) blockHead.push([c, v]);
    else if (cur) cur.g.push([c, v]);
  }
  flush();
  return { header, ents, blocks, layers };
}

function headerUnits(h: Pair[]): DxfUnits | null {
  for (let i = 0; i < h.length; i++) if (h[i][0] === 9 && h[i][1] === '$INSUNITS') { const v = parseInt(h[i + 1]?.[1] ?? '0', 10); return INSUNITS[v] ?? null; }
  return null;
}

// ---------- Text bereinigen ----------
/** DXF-Steuerzeichen und MTEXT-Formatierung → lesbarer Text (Ø, ±, °; Stapel \S+0,1^-0,05; → +0,1/-0,05) */
export function cleanText(s: string): string {
  return s
    .replace(/%%[cC]/g, 'Ø').replace(/%%[pP]/g, '±').replace(/%%[dD]/g, '°').replace(/%%%/g, '%')
    .replace(/\\U\+00D8/gi, 'Ø').replace(/\\U\+00B1/gi, '±').replace(/\\U\+00B0/gi, '°').replace(/\\U\+2205/gi, 'Ø')
    .replace(/\\S([^^/#;]*)[\^/#]([^;]*);/g, (_m, a: string, b: string) => ` ${a.trim()}/${b.trim()}`)
    .replace(/\\P/g, ' ').replace(/\\[ACcFfHhQTWp][^;]*;/g, '').replace(/\\[LlOoKk]/g, '').replace(/\\~/g, ' ')
    .replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

// ---------- NURBS ----------
function nurbs(ctrl: Pt[], knots: number[], weights: number[], degree: number, n: number): Pt[] {
  const k = degree;
  if (ctrl.length <= k || knots.length !== ctrl.length + k + 1) return ctrl.slice();
  const w = weights.length === ctrl.length ? weights : ctrl.map(() => 1);
  const t0 = knots[k], t1 = knots[knots.length - k - 1];
  const out: Pt[] = [];
  for (let s = 0; s <= n; s++) {
    const t = s === n ? t1 : t0 + ((t1 - t0) * s) / n;
    let span = k;
    while (span < ctrl.length - 1 && t >= knots[span + 1]) span++;
    // de Boor in homogenen Koordinaten
    const d: [number, number, number][] = [];
    for (let j = 0; j <= k; j++) { const i = span - k + j; d.push([ctrl[i][0] * w[i], ctrl[i][1] * w[i], w[i]]); }
    for (let r = 1; r <= k; r++) {
      for (let j = k; j >= r; j--) {
        const i = span - k + j;
        const den = knots[i + k - r + 1] - knots[i];
        const a = den < EPS ? 0 : (t - knots[i]) / den;
        d[j] = [(1 - a) * d[j - 1][0] + a * d[j][0], (1 - a) * d[j - 1][1] + a * d[j][1], (1 - a) * d[j - 1][2] + a * d[j][2]];
      }
    }
    const q = d[k];
    out.push([q[0] / q[2], q[1] / q[2]]);
  }
  return out;
}

// ---------- Bemaßungs-Text ----------
export interface DimTextInfo { nominal: number | null; plus: number | null; minus: number | null; fit: string; dia: boolean; radius: boolean; angle: boolean }
const NUM = '[+-]?\\d+(?:[.,]\\d+)?';
const toNum = (s: string) => parseFloat(s.replace(',', '.'));
/** Liest Nennmaß, Toleranz und Passung aus einem Bemaßungstext, z. B. „Ø8 H7“, „80 ±0,1“, „R2“, „60 +0,1/-0,05“, „90°“ */
export function parseDimText(raw: string): DimTextInfo {
  const s = cleanText(raw);
  const out: DimTextInfo = { nominal: null, plus: null, minus: null, fit: '', dia: /Ø/.test(s), radius: /(^|\s)R\s*\d/.test(s), angle: /°/.test(s) };
  const nom = s.match(new RegExp(`(?:Ø|R)?\\s*(${NUM})`));
  if (nom) out.nominal = Math.abs(toNum(nom[1]));
  const rest = nom ? s.slice((nom.index ?? 0) + nom[0].length) : s;
  const pm = rest.match(new RegExp(`±\\s*(${NUM})`));
  if (pm) { const v = Math.abs(toNum(pm[1])); out.plus = v; out.minus = -v; }
  else {
    const two = rest.match(new RegExp(`(${NUM})\\s*/\\s*(${NUM})`));
    if (two && /^[+-]/.test(two[1].trim())) { const a = toNum(two[1]), b = toNum(two[2]); out.plus = Math.max(a, b); out.minus = Math.min(a, b); }
  }
  const fit = rest.match(/\b([A-Za-z]{1,2}\d{1,2})\b/);
  if (fit) out.fit = fit[1];
  return out;
}

// ---------- Hauptfunktion ----------
export function parseDxf(text: string, opt: ParseOptions = {}): DxfDoc {
  const ps = pairs(text);
  const { header, ents, blocks, layers } = structure(ps);
  const fileUnits = headerUnits(header);
  const units: DxfUnits | null = opt.forceUnits && opt.units ? opt.units : fileUnits;
  const factor = UNIT_MM[units ?? opt.units ?? 'mm'];
  const tol = opt.tol ?? 0.01;
  const shapes: Shape[] = []; const dims: DxfDim[] = []; const warnings: string[] = []; const counts: Record<string, number> = {};
  const skipped: Record<string, number> = {};
  const box = emptyBox();
  const usedLayers = new Set<string>();
  const root: Mat = scaling(factor);

  const push = (s: Shape) => {
    shapes.push(s); usedLayers.add(s.layer);
    if (s.t === 'line') { boxAdd(box, s.a); boxAdd(box, s.b); }
    else if (s.t === 'circle') { boxAdd(box, [s.c[0] - s.r, s.c[1] - s.r]); boxAdd(box, [s.c[0] + s.r, s.c[1] + s.r]); }
    else if (s.t === 'arc') { for (const p of arcPoints(s.c, s.r, s.a0, s.a1, Math.max(s.r / 50, 0.01))) boxAdd(box, p); }
    else if (s.t === 'poly') for (const p of s.pts) boxAdd(box, p);
    else { boxAdd(box, s.p); boxAdd(box, [s.p[0] + Math.cos(s.rot) * s.s.length * s.size * 0.6, s.p[1] + Math.sin(s.rot) * s.s.length * s.size * 0.6 + s.size]); }   // Text etwa 0,6 × Höhe je Zeichen
  };
  /** Bogen unter Matrix m: bleibt Bogen bei Ähnlichkeitsabbildung, sonst Polylinie */
  const arcOut = (c: Pt, r: number, a0: number, a1: number, m: Mat, layer: string, h?: string, dim?: string, full = false) => {
    if (isSimilarity(m)) {
      const s = matScale(m), rot = matAngle(m), mirrored = det(m) < 0;
      const cc = apply(m, c);
      if (full) { push({ t: 'circle', c: cc, r: r * s, layer, h, dim }); return; }
      // gespiegelt: Laufrichtung kehrt sich um
      const b0 = mirrored ? normAngle(rot - a1) : normAngle(a0 + rot), b1 = mirrored ? normAngle(rot - a0) : normAngle(a1 + rot);
      push({ t: 'arc', c: cc, r: r * s, a0: b0, a1: b1, layer, h, dim });
      return;
    }
    const pts = (full ? arcPoints(c, r, 0, TAU, tol / matScale(m)) : arcPoints(c, r, a0, a1, tol / matScale(m))).map((p) => apply(m, p));
    push({ t: 'poly', pts, closed: full, layer, h, dim });
  };
  const ocs = (g: Pair[]): Mat => (fl(first(g, 230), 1) < 0 ? scaling(-1, 1) : IDENT);   // Extrusion (0,0,-1): x gespiegelt

  const walk = (list: RawEnt[], m: Mat, depth: number, dim?: string) => {
    if (depth > 12) { warnings.push('Blöcke zu tief verschachtelt – Rest ausgelassen'); return; }
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      const g = e.g;
      const layer = first(g, 8) ?? '0';
      const h = first(g, 5);
      counts[e.type] = (counts[e.type] ?? 0) + 1;
      const mo = mul(m, ocs(g));
      switch (e.type) {
        case 'LINE': push({ t: 'line', a: apply(m, pt(g, 10)), b: apply(m, pt(g, 11)), layer, h, dim }); break;
        case 'POINT': { const p = apply(m, pt(g, 10)); push({ t: 'poly', pts: [p, p], closed: false, layer, h, dim }); break; }
        case 'CIRCLE': arcOut(pt(g, 10), fl(first(g, 40)), 0, TAU, mo, layer, h, dim, true); break;
        case 'ARC': arcOut(pt(g, 10), fl(first(g, 40)), normAngle(fl(first(g, 50)) * Math.PI / 180), normAngle(fl(first(g, 51)) * Math.PI / 180), mo, layer, h, dim); break;
        case 'LWPOLYLINE': {
          const verts: { p: Pt; b: number }[] = [];
          for (const [c, v] of g) {
            if (c === 10) verts.push({ p: [fl(v), 0], b: 0 });
            else if (c === 20 && verts.length) verts[verts.length - 1].p[1] = fl(v);
            else if (c === 42 && verts.length) verts[verts.length - 1].b = fl(v);
          }
          polyOut(verts, (parseInt(first(g, 70) ?? '0', 10) & 1) === 1, mo, layer, h, dim);
          break;
        }
        case 'POLYLINE': {
          const flags = parseInt(first(g, 70) ?? '0', 10);
          const verts: { p: Pt; b: number }[] = [];
          let j = i + 1;
          for (; j < list.length && list[j].type !== 'SEQEND'; j++) if (list[j].type === 'VERTEX') {
            const vf = parseInt(first(list[j].g, 70) ?? '0', 10);
            if (!(vf & 16)) verts.push({ p: pt(list[j].g, 10), b: fl(first(list[j].g, 42)) });   // Spline-Rahmenpunkte überspringen
          }
          i = j;
          if (flags & (16 | 64)) { skipped['POLYLINE (Netz)'] = (skipped['POLYLINE (Netz)'] ?? 0) + 1; break; }
          polyOut(verts, (flags & 1) === 1, mo, layer, h, dim);
          break;
        }
        case 'SPLINE': {
          const deg_ = parseInt(first(g, 71) ?? '3', 10);
          const knots = all(g, 40).map((v) => fl(v));
          const weights = all(g, 41).map((v) => fl(v));
          const ctrl: Pt[] = []; const fit: Pt[] = [];
          for (const [c, v] of g) {
            if (c === 10) ctrl.push([fl(v), 0]); else if (c === 20 && ctrl.length) ctrl[ctrl.length - 1][1] = fl(v);
            else if (c === 11) fit.push([fl(v), 0]); else if (c === 21 && fit.length) fit[fit.length - 1][1] = fl(v);
          }
          const closed = (parseInt(first(g, 70) ?? '0', 10) & 1) === 1;
          const n = Math.min(400, Math.max(16, ctrl.length * 8));
          const pts = ctrl.length > deg_ ? nurbs(ctrl, knots, weights, deg_, n) : fit;
          if (pts.length >= 2) push({ t: 'poly', pts: pts.map((p) => apply(m, p)), closed, layer, h, dim });
          break;
        }
        case 'ELLIPSE': {
          const c = pt(g, 10), maj = pt(g, 11), ratio = fl(first(g, 40), 1);
          let t0 = fl(first(g, 41), 0), t1 = fl(first(g, 42), TAU);
          const full = Math.abs(normAngle(t1 - t0)) < 1e-6 || Math.abs(t1 - t0 - TAU) < 1e-6;
          if (full) { t0 = 0; t1 = TAU; }
          const minor: Pt = [-maj[1] * ratio, maj[0] * ratio];
          const sw = full ? TAU : sweep(normAngle(t0), normAngle(t1));
          const rmax = Math.hypot(maj[0], maj[1]);
          const nSeg = Math.min(720, Math.max(24, Math.ceil(sw / (2 * Math.acos(Math.max(-1, 1 - tol / Math.max(rmax * factor, tol)))))));
          const pts: Pt[] = [];
          for (let k = 0; k <= nSeg; k++) { const t = t0 + (sw * k) / nSeg; pts.push(apply(mo, [c[0] + maj[0] * Math.cos(t) + minor[0] * Math.sin(t), c[1] + maj[1] * Math.cos(t) + minor[1] * Math.sin(t)])); }
          push({ t: 'poly', pts, closed: full, layer, h, dim });
          break;
        }
        case 'TEXT': case 'MTEXT': {
          const raw = e.type === 'MTEXT' ? [...all(g, 3), ...all(g, 1)].join('') : (first(g, 1) ?? '');
          const s = cleanText(raw);
          if (!s) break;
          const p = apply(m, e.type === 'TEXT' && hasPt(g, 11) && (parseInt(first(g, 72) ?? '0', 10) || parseInt(first(g, 73) ?? '0', 10)) ? pt(g, 11) : pt(g, 10));
          push({ t: 'text', p, s, size: fl(first(g, 40), 2.5) * matScale(m), rot: normAngle(fl(first(g, 50)) * Math.PI / 180 + matAngle(m)), layer, h, dim });
          break;
        }
        case 'INSERT': {
          const name = first(g, 2) ?? '';
          const b = blocks.get(name);
          if (!b) { warnings.push(`Block „${name}“ fehlt`); break; }
          const sx = fl(first(g, 41), 1), sy = fl(first(g, 42), 1), r = fl(first(g, 50)) * Math.PI / 180;
          const cols = Math.max(1, parseInt(first(g, 70) ?? '1', 10)), rows = Math.max(1, parseInt(first(g, 71) ?? '1', 10));
          const dc = fl(first(g, 44)), dr = fl(first(g, 45));
          for (let rr = 0; rr < rows; rr++) for (let cc = 0; cc < cols; cc++) {
            const ins = pt(g, 10);
            const off = apply(rotate(r), [cc * dc, rr * dr]);
            const bm = mul(mo, mul(translate(ins[0] + off[0], ins[1] + off[1]), mul(rotate(r), mul(scaling(sx, sy), translate(-b.base[0], -b.base[1])))));
            walk(b.ents, bm, depth + 1, dim);
          }
          break;
        }
        case 'DIMENSION': {
          const dh = h ?? `dim${dims.length + 1}`;
          const name = first(g, 2);
          const b = name ? blocks.get(name) : undefined;
          if (b) walk(b.ents, mul(m, translate(...pt(g, 12))), depth + 1, dh);
          dims.push(readDim(g, m, dh, layer));
          usedLayers.add(layer);
          break;
        }
        case 'VERTEX': case 'SEQEND': case 'ATTRIB': case 'ATTDEF': break;
        default: skipped[e.type] = (skipped[e.type] ?? 0) + 1;
      }
    }
  };
  const polyOut = (verts: { p: Pt; b: number }[], closed: boolean, m: Mat, layer: string, h?: string, dim?: string) => {
    if (verts.length < 2) { if (verts.length === 1) push({ t: 'poly', pts: [apply(m, verts[0].p), apply(m, verts[0].p)], closed: false, layer, h, dim }); return; }
    const n = closed ? verts.length : verts.length - 1;
    let run: Pt[] = [apply(m, verts[0].p)];
    const flush = () => { if (run.length >= 2) push({ t: 'poly', pts: run, closed: false, layer, h, dim }); };
    for (let k = 0; k < n; k++) {
      const a = verts[k], b = verts[(k + 1) % verts.length];
      if (Math.abs(a.b) > 1e-12 && dist(a.p, b.p) > EPS) {
        flush();
        const arc = bulgeArc(a.p, b.p, a.b);
        arcOut(arc.c, arc.r, arc.a0, arc.a1, m, layer, h, dim);
        run = [apply(m, b.p)];
      } else run.push(apply(m, b.p));
    }
    // ganz ohne Wölbung: eine geschlossene Polylinie bleibt ein Stück
    if (closed && run.length === verts.length + 1) { run.pop(); if (run.length >= 2) push({ t: 'poly', pts: run, closed: true, layer, h, dim }); return; }
    flush();
  };
  /** Bemaßung: Art, Wert (mm bzw. Grad), Text, Definitionspunkte */
  const readDim = (g: Pair[], m: Mat, dh: string, layer: string): DxfDim => {
    const type = parseInt(first(g, 70) ?? '0', 10) & 7;
    const kind: DimKind = (['linear', 'aligned', 'angular', 'diameter', 'radius', 'angular', 'ordinate', 'linear'] as const)[type];
    const p10 = pt(g, 10), p13 = pt(g, 13), p14 = pt(g, 14), p15 = pt(g, 15), p16 = pt(g, 16);
    const at = apply(m, hasPt(g, 11) ? pt(g, 11) : p10);
    const s = matScale(m);   // Zeichnungseinheiten → mm (inkl. Blockskalierung)
    let value: number | null = null;
    const m42 = first(g, 42);
    if (m42 !== undefined && Number.isFinite(parseFloat(m42))) {
      const v = parseFloat(m42);
      value = kind === 'angular' ? (v <= TAU + 1e-9 ? deg(v) : v) : v * s;
    } else if (kind === 'linear') {
      const r = fl(first(g, 50)) * Math.PI / 180;
      const d: Pt = [p14[0] - p13[0], p14[1] - p13[1]];
      value = Math.abs(d[0] * Math.cos(r) + d[1] * Math.sin(r)) * s;
    } else if (kind === 'aligned') value = dist(p13, p14) * s;
    else if (kind === 'diameter' || kind === 'radius') value = dist(p10, p15) * s;
    else if (kind === 'angular' && hasPt(g, 13)) {
      const t = parseInt(first(g, 70) ?? '0', 10) & 7;
      const u: Pt = t === 5 ? [p13[0] - p15[0], p13[1] - p15[1]] : [p14[0] - p13[0], p14[1] - p13[1]];
      const v: Pt = t === 5 ? [p14[0] - p15[0], p14[1] - p15[1]] : [p10[0] - p15[0], p10[1] - p15[1]];
      const c = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
      value = deg(Math.acos(Math.max(-1, Math.min(1, c))));
    }
    if (value != null) value = Math.round(value * 1e6) / 1e6;
    const raw = first(g, 1) ?? '';
    const shown = value == null ? '' : fmtDim(value, kind);
    const text = cleanText(raw === '' || raw === '<>' ? shown : raw.replace('<>', shown));
    const defs = (kind === 'diameter' || kind === 'radius' ? [p10, p15] : kind === 'angular' ? [p13, p14, p15, p10, p16] : [p13, p14]).map((p) => apply(m, p));
    return { h: dh, kind, layer, value, text: kind === 'diameter' && value != null && !/Ø/.test(text) && (raw === '' || raw.includes('<>')) ? `Ø${text}` : kind === 'radius' && value != null && !/R/.test(text) && (raw === '' || raw.includes('<>')) ? `R${text}` : text, at, defs };
  };

  walk(ents, root, 0);
  const skippedList = Object.entries(skipped);
  if (skippedList.length) warnings.push(`Nicht dargestellt: ${skippedList.map(([k, n]) => `${n}× ${k}`).join(', ')}`);
  if (!units && !opt.units) warnings.push('Datei ohne Einheit ($INSUNITS) – als Millimeter gelesen');
  return { units: units ?? null, factor, shapes, dims, layers: Array.from(new Set([...layers, ...usedLayers])).sort(), box, warnings, counts };
}

/** Bemaßungswert für die Anzeige (Komma, ohne überflüssige Nullen) */
export const fmtDim = (v: number, kind: DimKind = 'linear') => `${String(Math.round(v * 1000) / 1000).replace('.', ',')}${kind === 'angular' ? '°' : ''}`;

/** Bogen-/Kreis-Hilfe für Fang und Treffer */
export const shapeOnArc = (s: Extract<Shape, { t: 'arc' }>, a: number) => angleOnArc(a, s.a0, s.a1);
export { polar };
