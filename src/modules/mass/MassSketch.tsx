'use client';
// Maßprotokoll · 2D-Skizze (AP 2k): einfache Einzelteil-Skizze auf einem mm-Raster – Linie, Rechteck, Kreis, Bemaßung, Text mit Fang.
// Vorschau = genau die DXF, die gespeichert wird (sketchToDxf → parseDxf). Export als DXF und SVG; „Als Zeichnung übernehmen“
// legt die DXF wie ein Upload am Protokoll ab – Bemaßungen sind echte DXF-Bemaßungen, Ballons funktionieren direkt darauf.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LuCircle, LuDownload, LuMousePointer2, LuRuler, LuSave, LuSlash, LuSquare, LuTrash2, LuType, LuUndo2, LuX } from 'react-icons/lu';
import type { MassProtokoll } from '../../types';
import { inv, type Box, type Mat, type Pt } from '../../lib/dxf/geom';
import { parseDxf, type DxfDoc } from '../../lib/dxf/parse';
import { DXF_MIME } from '../../lib/dxf/load';
import { SKETCH_SNAP_LABEL, SKETCH_TOOL_LABEL, dimFrom, docToSvg, sketchHit, sketchSnap, sketchToDxf, type SketchEnt, type SketchSnapKind, type SketchTool } from '../../lib/dxf/sketch';
import { fmtNum } from '../../lib/pruefLogic';
import { toast } from '../../lib/toast';
import { cx } from '../../lib/util';
import { Btn } from '../../components/ui';
import { DxfViewer, type ViewApi, type ViewLayer } from '../../components/DxfViewer';
import { storeFile } from './MassDrawing';

const TOOL_ICON: Record<SketchTool, ReactNode> = { select: <LuMousePointer2 />, line: <LuSlash />, rect: <LuSquare />, circle: <LuCircle />, dim: <LuRuler />, text: <LuType /> };
const NEED: Record<SketchTool, number> = { select: 1, line: 2, rect: 2, circle: 2, dim: 3, text: 1 };
const STEP: Record<SketchTool, string[]> = {
  select: ['Element anklicken = auswählen, dann „Entfernen“'], line: ['Anfangspunkt', 'Endpunkt'], rect: ['erste Ecke', 'gegenüberliegende Ecke'],
  circle: ['Mittelpunkt', 'Punkt auf dem Kreis'], dim: ['erster Maßpunkt', 'zweiter Maßpunkt', 'Lage der Maßlinie'], text: ['Stelle des Texts (Text oben eingeben)'],
};
const START_BOX: Box = { min: [-10, -10], max: [110, 70] };
const safeName = (s: string) => s.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Skizze';

function download(name: string, blob: Blob) {
  const u = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 2000);
}

/** Raster unter der Skizze (fein = grid, kräftig alle 10 Raster, Achsen durch 0) */
function gridUnder(grid: number) {
  return (ctx: CanvasRenderingContext2D, V: Mat) => {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const iv = inv(V);
    const w0 = [iv[4], iv[5]], w1 = [iv[0] * W + iv[2] * H + iv[4], iv[1] * W + iv[3] * H + iv[5]];
    const x0 = Math.min(w0[0], w1[0]), x1 = Math.max(w0[0], w1[0]), y0 = Math.min(w0[1], w1[1]), y1 = Math.max(w0[1], w1[1]);
    const g = grid > 0 ? grid : 1;
    let step = g; while (step * Math.abs(V[0]) < 7) step *= 10;   // höchstens alle 7 Gerätepixel eine Linie
    const line = (ax: number, ay: number, bx: number, by: number) => { ctx.moveTo(V[0] * ax + V[2] * ay + V[4], V[1] * ax + V[3] * ay + V[5]); ctx.lineTo(V[0] * bx + V[2] * by + V[4], V[1] * bx + V[3] * by + V[5]); };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const [k, col] of [[1, '#eef2f7'], [10, '#d8e0ea']] as const) {
      const st = step * k;
      ctx.beginPath();
      for (let x = Math.ceil(x0 / st) * st; x <= x1; x += st) line(x, y0, x, y1);
      for (let y = Math.ceil(y0 / st) * st; y <= y1; y += st) line(x0, y, x1, y);
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.beginPath(); line(x0, 0, x1, 0); line(0, y0, 0, y1); ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1; ctx.stroke();
  };
}

export function SketchEditor({ p, start, editable, onClose }: { p: MassProtokoll; start: SketchEnt[]; editable: boolean; onClose: () => void }) {
  const [ents, setEnts] = useState<SketchEnt[]>(start);
  const [hist, setHist] = useState<SketchEnt[][]>([]);
  const [tool, setTool] = useState<SketchTool>('line');
  const [grid, setGrid] = useState(1);
  const [pend, setPend] = useState<Pt[]>([]);
  const [hover, setHover] = useState<{ p: Pt; kind: SketchSnapKind } | null>(null);
  const [selIdx, setSelIdx] = useState(-1);
  const [text, setText] = useState('');
  const [textSize, setTextSize] = useState(3.5);
  const [dimText, setDimText] = useState('');
  const [name, setName] = useState(safeName(`Skizze ${p.artNr || p.artBez || p.nr}`));
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);

  const dxf = useMemo(() => sketchToDxf(ents), [ents]);
  const doc = useMemo<DxfDoc>(() => parseDxf(dxf), [dxf]);
  const layers = useMemo<ViewLayer[]>(() => [{ key: 'sketch', doc, color: '#0f172a', width: 1.6 }], [doc]);
  const under = useMemo(() => gridUnder(grid), [grid]);

  const push = (next: SketchEnt[]) => { setHist((h) => [...h.slice(-99), ents]); setEnts(next); };
  const undo = useCallback(() => { setHist((h) => { if (!h.length) return h; setEnts(h[h.length - 1]); return h.slice(0, -1); }); setPend([]); setSelIdx(-1); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'Escape') { if (pend.length) setPend([]); else onClose(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selIdx >= 0) { push(ents.filter((_, i) => i !== selIdx)); setSelIdx(-1); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const snapAt = (w: Pt, api: ViewApi) => sketchSnap(w, ents, grid, api.px(10));
  const onClick = (e: { world: Pt }, api: ViewApi) => {
    if (tool === 'select') { setSelIdx(sketchHit(ents, e.world, api.px(8))); return; }
    const s = snapAt(e.world, api).p;
    const pts = [...pend, s];
    if (pts.length < NEED[tool]) { setPend(pts); return; }
    setPend([]);
    const [a, b, c] = pts;
    if (tool === 'line') { if (a[0] !== b[0] || a[1] !== b[1]) push([...ents, { t: 'line', a, b }]); }
    else if (tool === 'rect') { if (a[0] !== b[0] && a[1] !== b[1]) push([...ents, { t: 'rect', a, b }]); }
    else if (tool === 'circle') { const r = Math.hypot(b[0] - a[0], b[1] - a[1]); if (r > 0) push([...ents, { t: 'circle', c: a, r: Math.round(r * 1e4) / 1e4 }]); }
    else if (tool === 'dim') { if (a[0] !== b[0] || a[1] !== b[1]) { const d = dimFrom(a, b, c); push([...ents, dimText.trim() ? { ...d, text: dimText.trim() } : d]); } }
    else if (tool === 'text') { if (!text.trim()) { toast('Zuerst den Text eingeben.', 'warn'); return; } push([...ents, { t: 'text', p: a, s: text.trim().slice(0, 200), size: textSize }]); setText(''); }
  };
  const onMove = (e: { world: Pt } | null, api: ViewApi) => setHover(e && tool !== 'select' ? snapAt(e.world, api) : null);

  // Vorschau des laufenden Elements in Bildschirmpunkten
  const preview = (api: ViewApi) => {
    const S = api.toScreen;
    const out: ReactNode[] = [];
    if (pend.length && hover) {
      const a = S(pend[0]), h = S(hover.p);
      const st = { stroke: '#7c3aed', strokeWidth: 1.5, strokeDasharray: '5 4', fill: 'none' };
      if (tool === 'line' || (tool === 'dim' && pend.length === 1)) out.push(<line key="l" x1={a[0]} y1={a[1]} x2={h[0]} y2={h[1]} {...st} />);
      if (tool === 'rect') out.push(<rect key="r" x={Math.min(a[0], h[0])} y={Math.min(a[1], h[1])} width={Math.abs(h[0] - a[0])} height={Math.abs(h[1] - a[1])} {...st} />);
      if (tool === 'circle') out.push(<circle key="c" cx={a[0]} cy={a[1]} r={Math.hypot(h[0] - a[0], h[1] - a[1])} {...st} />);
      if (tool === 'dim' && pend.length === 2) { const b = S(pend[1]); out.push(<polyline key="d" points={`${a.join(',')} ${h.join(',')} ${b.join(',')}`} {...st} />); }
      const len = Math.hypot(hover.p[0] - pend[pend.length - 1][0], hover.p[1] - pend[pend.length - 1][1]);
      out.push(<text key="t" x={h[0] + 12} y={h[1] - 10} fontSize={12} fontWeight={700} fill="#5b21b6" stroke="#fff" strokeWidth={3} paintOrder="stroke">{tool === 'circle' ? `R ${fmtNum(len, 2)}` : `${fmtNum(len, 2)} mm`}</text>);
    }
    for (const q of pend) { const s = S(q); out.push(<circle key={`p${q.join()}`} cx={s[0]} cy={s[1]} r={4} fill="#7c3aed" />); }
    if (hover) {
      const s = S(hover.p);
      out.push(<g key="h"><circle cx={s[0]} cy={s[1]} r={hover.kind === 'grid' ? 3 : 6} fill="none" stroke={hover.kind === 'grid' ? '#64748b' : '#16a34a'} strokeWidth={2} />
        {hover.kind !== 'grid' && hover.kind !== 'frei' && <text x={s[0] + 9} y={s[1] + 16} fontSize={11} fill="#15803d" fontWeight={700}>{SKETCH_SNAP_LABEL[hover.kind]}</text>}
        <text x={s[0] + 9} y={s[1] - 6} fontSize={10} fill="#334155">{fmtNum(hover.p[0], 2)} | {fmtNum(hover.p[1], 2)}</text></g>);
    }
    if (selIdx >= 0 && ents[selIdx]) {
      const e = ents[selIdx];
      const pts: Pt[] = e.t === 'line' || e.t === 'rect' || e.t === 'dim' ? [e.a, e.b] : e.t === 'circle' ? [[e.c[0] - e.r, e.c[1] - e.r], [e.c[0] + e.r, e.c[1] + e.r]] : [e.p, [e.p[0] + e.s.length * e.size * 0.6, e.p[1] + e.size]];
      const [a, b] = pts.map(S);
      out.push(<rect key="sel" x={Math.min(a[0], b[0]) - 6} y={Math.min(a[1], b[1]) - 6} width={Math.abs(b[0] - a[0]) + 12} height={Math.abs(b[1] - a[1]) + 12} fill="#f59e0b22" stroke="#d97706" strokeDasharray="4 3" />);
    }
    return <g>{out}</g>;
  };

  const save = async () => {
    if (!ents.length) { toast('Die Skizze ist leer.', 'warn'); return; }
    if (p.file && !confirmReplace) { setConfirmReplace(true); return; }
    setBusy(true);
    try { await storeFile(p, new Blob([dxf], { type: DXF_MIME }), `${safeName(name)}.dxf`); toast('Skizze als Zeichnung übernommen – Bemaßungen lassen sich jetzt als Ballons anklicken.'); onClose(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Skizze nicht gespeichert.', 'err'); }
    finally { setBusy(false); setConfirmReplace(false); }
  };

  const body = (
    <div className="fixed inset-0 z-[110] flex flex-col bg-slate-100 p-2" role="dialog" aria-modal="true" aria-label="2D-Skizze" data-testid="sketch">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-slate-900">2D-Skizze (mm)</span>
        <input aria-label="Dateiname der Skizze" value={name} onChange={(e) => setName(e.target.value)} className="w-56 rounded-lg border border-slate-300 px-2 py-1.5 text-xs" data-testid="sketch-name" />
        <span className="ml-auto flex flex-wrap gap-2">
          <Btn small variant="secondary" icon={<LuDownload />} disabled={!ents.length} onClick={() => download(`${safeName(name)}.dxf`, new Blob([dxf], { type: DXF_MIME }))} data-testid="sketch-dxf">DXF</Btn>
          <Btn small variant="secondary" icon={<LuDownload />} disabled={!ents.length} onClick={() => download(`${safeName(name)}.svg`, new Blob([docToSvg(doc, name)], { type: 'image/svg+xml' }))} data-testid="sketch-svg">SVG</Btn>
          {editable && <Btn small variant={confirmReplace ? 'danger' : 'success'} icon={<LuSave />} disabled={busy || !ents.length} onClick={() => void save()} data-testid="sketch-save">
            {confirmReplace ? `Ersetzt „${p.file?.name.slice(0, 30)}“ – nochmal klicken` : 'Als Zeichnung übernehmen'}</Btn>}
          <Btn small variant="secondary" icon={<LuX />} onClick={onClose} data-testid="sketch-close">Schließen</Btn>
        </span>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {(Object.keys(SKETCH_TOOL_LABEL) as SketchTool[]).map((t) => (
          <button key={t} type="button" aria-pressed={tool === t} onClick={() => { setTool(t); setPend([]); setSelIdx(-1); }} data-testid={`sketch-${t}`}
            className={cx('flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold', tool === t ? 'bg-violet-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50')}>{TOOL_ICON[t]}{SKETCH_TOOL_LABEL[t]}</button>
        ))}
        <span className="mx-1 h-7 w-px bg-slate-300" />
        <label className="flex items-center gap-1 text-xs">Raster
          <select value={grid} onChange={(e) => setGrid(Number(e.target.value))} className="rounded-lg border border-slate-200 px-1.5 py-1 text-xs" data-testid="sketch-grid">
            {[0.5, 1, 5, 10, 0].map((g) => <option key={g} value={g}>{g ? `${fmtNum(g, 1)} mm` : 'aus'}</option>)}
          </select></label>
        {tool === 'text' && <>
          <input aria-label="Text" placeholder="Text" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} className="w-48 rounded-lg border border-slate-200 px-2 py-1.5 text-xs" data-testid="sketch-text-input" />
          <label className="flex items-center gap-1 text-xs">Höhe<select value={textSize} onChange={(e) => setTextSize(Number(e.target.value))} className="rounded-lg border border-slate-200 px-1 py-1 text-xs">{[2.5, 3.5, 5, 7].map((s) => <option key={s} value={s}>{fmtNum(s, 1)} mm</option>)}</select></label>
        </>}
        {tool === 'dim' && <input aria-label="Maßtext" placeholder="Maßtext optional, z. B. <> ±0,1 oder Ø<> H7" value={dimText} onChange={(e) => setDimText(e.target.value)} className="w-64 rounded-lg border border-slate-200 px-2 py-1.5 text-xs" data-testid="sketch-dimtext" />}
        {tool === 'select' && <Btn small variant="secondary" icon={<LuTrash2 />} disabled={selIdx < 0} onClick={() => { push(ents.filter((_, i) => i !== selIdx)); setSelIdx(-1); }} data-testid="sketch-delete">Entfernen</Btn>}
        <Btn small variant="secondary" icon={<LuUndo2 />} disabled={!hist.length} onClick={undo} data-testid="sketch-undo">Rückgängig</Btn>
        <span className="text-[11px] text-slate-600" data-testid="sketch-step">{tool === 'select' ? STEP.select[0] : `${STEP[tool][pend.length]} anklicken`} · Esc bricht ab · Ziehen verschiebt, Mausrad/zwei Finger zoomen</span>
      </div>
      <DxfViewer layers={layers} under={under} extraBox={START_BOX} fitKey="sketch" fill testId="sketch-view"
        onClick={onClick} onMove={onMove} cursor={tool === 'select' ? 'pointer' : 'crosshair'} overlay={preview} />
      <p className="mt-1 text-[11px] text-slate-500" data-testid="sketch-count">{ents.length} Elemente · {doc.dims.length} Bemaßungen · Einheit mm</p>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(body, document.body) : body;
}
