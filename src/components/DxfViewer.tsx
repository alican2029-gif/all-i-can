'use client';
// DXF-Ansicht (AP 2): eigener Canvas-2D-Renderer (Path2D je Ebene) + SVG-Ebene für Ballons, Messpunkte und Fang.
// Zoom mit Mausrad/Pinch am Zeiger, Verschieben durch Ziehen (Maus, Finger), Einpassen, Vollbild. Weltkoordinaten in mm, y nach oben.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LuExpand, LuMaximize2, LuMinimize2, LuMinus, LuPlus } from 'react-icons/lu';
import { IDENT, apply, boxOk, boxTransform, boxUnion, emptyBox, inv, mul, type Box, type Mat, type Pt } from '../lib/dxf/geom';
import type { DxfDoc, Shape } from '../lib/dxf/parse';
import { cx } from '../lib/util';

export interface ViewLayer {
  key: string;
  doc: DxfDoc;
  /** Farbe der Geometrie (Bemaßungen gleiche Farbe, halb durchsichtig) */
  color: string;
  /** Lage der Datei in der Ansicht (z. B. Ausrichtung Ist → Soll); Standard: unverändert */
  m?: Mat;
  /** ausgeblendete DXF-Ebenen */
  hidden?: Set<string>;
  /** Bemaßungen zeichnen (Standard ja) */
  dims?: boolean;
  /** Linienstärke in Bildschirmpunkten */
  width?: number;
}
/** Blick: Bildschirm = [s·x + tx, −s·y + ty] (CSS-Pixel) */
export interface View { s: number; tx: number; ty: number }
export interface ViewApi {
  view: View;
  toScreen: (p: Pt) => Pt;
  toWorld: (p: Pt) => Pt;
  /** Bildschirmpunkte → mm */
  px: (n: number) => number;
  width: number; height: number;
}
export interface ViewerPointer { world: Pt; screen: Pt; event: PointerEvent | React.PointerEvent }

interface Props {
  layers: ViewLayer[];
  /** SVG-Inhalt über der Zeichnung in Bildschirmkoordinaten */
  overlay?: (api: ViewApi) => ReactNode;
  onClick?: (p: ViewerPointer, api: ViewApi) => void;
  onMove?: (p: ViewerPointer | null, api: ViewApi) => void;
  /** ändert sich der Wert, wird neu eingepasst */
  fitKey?: string;
  height?: number;
  cursor?: string;
  toolbar?: ReactNode;
  className?: string;
  testId?: string;
  /** Hintergrund unter den Ebenen (z. B. PDF-Seite): V = Welt → Gerätepixel */
  under?: (ctx: CanvasRenderingContext2D, V: Mat) => void;
  /** zusätzlicher Bereich zum Einpassen (z. B. Seitenrahmen) */
  extraBox?: Box;
  /** meldet jede Änderung des Blicks (z. B. für die Auflösung der PDF-Seite) */
  onView?: (v: View, dpr: number) => void;
  /** Welteinheit: mm (DXF) oder PDF-Punkte (Maßstab dann als mm auf dem Papier) */
  unit?: 'mm' | 'pt';
  /** Zeichnen (Redlining, Skizze): ein Finger/Maus zeichnet statt zu verschieben; zwei Finger zoomen weiter */
  onDraw?: DrawHandlers;
  /** füllt den Elternbereich (flex) statt fester Höhe */
  fill?: boolean;
}
export interface DrawHandlers {
  down: (p: ViewerPointer, api: ViewApi) => void;
  move: (p: ViewerPointer, api: ViewApi) => void;
  up: (p: ViewerPointer, api: ViewApi) => void;
  cancel?: () => void;
}

/** Path2D je DXF-Ebene (einmal je Datei), Texte gesondert */
interface Built { paths: Map<string, { geo: Path2D; dim: Path2D }>; texts: Extract<Shape, { t: 'text' }>[] }
const built = new WeakMap<DxfDoc, Built>();
function build(doc: DxfDoc): Built {
  let b = built.get(doc);
  if (b) return b;
  b = { paths: new Map(), texts: [] };
  for (const s of doc.shapes) {
    if (s.t === 'text') { b.texts.push(s); continue; }
    let e = b.paths.get(s.layer);
    if (!e) { e = { geo: new Path2D(), dim: new Path2D() }; b.paths.set(s.layer, e); }
    const p = s.dim ? e.dim : e.geo;
    if (s.t === 'line') { p.moveTo(s.a[0], s.a[1]); p.lineTo(s.b[0], s.b[1]); }
    else if (s.t === 'circle') { p.moveTo(s.c[0] + s.r, s.c[1]); p.arc(s.c[0], s.c[1], s.r, 0, Math.PI * 2); }
    else if (s.t === 'arc') { p.moveTo(s.c[0] + s.r * Math.cos(s.a0), s.c[1] + s.r * Math.sin(s.a0)); p.arc(s.c[0], s.c[1], s.r, s.a0, s.a1 <= s.a0 ? s.a1 + Math.PI * 2 : s.a1); }
    else if (s.t === 'poly') {
      p.moveTo(s.pts[0][0], s.pts[0][1]);
      if (s.pts.length === 2 && s.pts[0][0] === s.pts[1][0] && s.pts[0][1] === s.pts[1][1]) { p.arc(s.pts[0][0], s.pts[0][1], 0.05, 0, Math.PI * 2); continue; }
      for (let k = 1; k < s.pts.length; k++) p.lineTo(s.pts[k][0], s.pts[k][1]);
      if (s.closed) p.closePath();
    }
  }
  built.set(doc, b);
  return b;
}

export const layerBox = (l: ViewLayer): Box => boxTransform(l.doc.box, l.m ?? IDENT);

export function DxfViewer({ layers, overlay, onClick, onMove, fitKey, height = 520, cursor, toolbar, className, testId, under, extraBox, onView, unit = 'mm', onDraw, fill }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: height });
  const [view, setView] = useState<View>({ s: 1, tx: 0, ty: 0 });
  const [full, setFull] = useState(false);
  const fitted = useRef<string | null>(null);

  // Größe des Bereichs verfolgen
  useLayoutEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [full]);

  const box = useMemo(() => layers.reduce<Box>((b, l) => boxUnion(b, layerBox(l)), extraBox ? boxUnion(emptyBox(), extraBox) : emptyBox()), [layers, extraBox]);
  const fit = useCallback(() => {
    if (!boxOk(box) || !size.w || !size.h) return;
    const w = Math.max(box.max[0] - box.min[0], 1e-6), h = Math.max(box.max[1] - box.min[1], 1e-6);
    const s = Math.min((size.w * 0.92) / w, (size.h * 0.9) / h);
    const cxw = (box.min[0] + box.max[0]) / 2, cyw = (box.min[1] + box.max[1]) / 2;
    setView({ s, tx: size.w / 2 - s * cxw, ty: size.h / 2 + s * cyw });
  }, [box, size.w, size.h]);
  useEffect(() => {
    const k = `${fitKey ?? ''}|${size.w > 0}|${boxOk(box)}|${full}`;
    if (fitted.current !== k && size.w > 0 && boxOk(box)) { fitted.current = k; fit(); }
  }, [fitKey, fit, size.w, box, full]);

  const api = useMemo<ViewApi>(() => ({
    view, width: size.w, height: size.h,
    toScreen: (p) => [view.s * p[0] + view.tx, -view.s * p[1] + view.ty],
    toWorld: (p) => [(p[0] - view.tx) / view.s, -(p[1] - view.ty) / view.s],
    px: (n) => n / view.s,
  }), [view, size.w, size.h]);

  // Zeichnen
  useEffect(() => {
    const c = canvas.current; if (!c || !size.w) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (c.width !== Math.round(size.w * dpr) || c.height !== Math.round(size.h * dpr)) { c.width = Math.round(size.w * dpr); c.height = Math.round(size.h * dpr); }
    const ctx = c.getContext('2d'); if (!ctx) return;
    const raf = requestAnimationFrame(() => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height);
      const V: Mat = [view.s * dpr, 0, 0, -view.s * dpr, view.tx * dpr, view.ty * dpr];
      if (under) { ctx.save(); under(ctx, V); ctx.restore(); ctx.setTransform(1, 0, 0, 1, 0, 0); }
      for (const l of layers) {
        const b = build(l.doc);
        const M = mul(V, l.m ?? IDENT);
        const sc = Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2]));
        ctx.setTransform(M[0], M[1], M[2], M[3], M[4], M[5]);
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        for (const [name, p] of b.paths) {
          if (l.hidden?.has(name)) continue;
          ctx.strokeStyle = l.color;
          ctx.globalAlpha = 1; ctx.lineWidth = ((l.width ?? 1.25) * dpr) / sc; ctx.stroke(p.geo);
          if (l.dims !== false) { ctx.globalAlpha = 0.55; ctx.lineWidth = (0.9 * dpr) / sc; ctx.stroke(p.dim); }
        }
        // Texte aufrecht in Bildschirmkoordinaten (y nicht gespiegelt)
        ctx.globalAlpha = 1;
        for (const t of b.texts) {
          if (l.hidden?.has(t.layer) || (t.dim && l.dims === false)) continue;
          const px = t.size * sc;
          if (px < 4) continue;
          const sp = apply(M, t.p);
          ctx.setTransform(1, 0, 0, 1, sp[0], sp[1]);
          ctx.rotate(-t.rot + Math.atan2(M[1], M[0]));
          ctx.fillStyle = l.color; ctx.globalAlpha = t.dim ? 0.75 : 0.9;
          ctx.font = `${Math.round(px)}px ui-sans-serif, system-ui, sans-serif`;
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(t.s, 0, 0);
        }
        ctx.globalAlpha = 1;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [layers, view, size, under]);
  useEffect(() => { onView?.(view, Math.min(3, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)); }, [view, onView]);

  // Zeigen, Ziehen, Pinch
  const ptrs = useRef(new Map<number, Pt>());
  const drag = useRef<{ start: Pt; view: View; moved: boolean; pinch?: { d: number; mid: Pt; view: View }; draw?: boolean } | null>(null);
  const local = (e: { clientX: number; clientY: number }): Pt => { const r = wrap.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* synthetischer Zeiger (Tests) */ }
    const p = local(e);
    ptrs.current.set(e.pointerId, p);
    if (ptrs.current.size === 2) {
      if (drag.current?.draw) onDraw?.cancel?.();
      const [a, b] = Array.from(ptrs.current.values());
      drag.current = { start: p, view, moved: true, pinch: { d: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], view } };
    } else if (onDraw && ptrs.current.size === 1) {
      drag.current = { start: p, view, moved: true, draw: true };
      onDraw.down({ world: api.toWorld(p), screen: p, event: e }, api);
    } else drag.current = { start: p, view, moved: false };
  };
  const onMoveEv = (e: React.PointerEvent) => {
    const p = local(e);
    if (ptrs.current.has(e.pointerId)) ptrs.current.set(e.pointerId, p);
    const d = drag.current;
    if (d?.pinch && ptrs.current.size >= 2) {
      const [a, b] = Array.from(ptrs.current.values());
      const dd = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const k = dd / Math.max(d.pinch.d, 1);
      const m0 = d.pinch.mid, m1: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const v = d.pinch.view;
      const s = Math.min(Math.max(v.s * k, 1e-4), 1e5);
      setView({ s, tx: m1[0] - (m0[0] - v.tx) * (s / v.s), ty: m1[1] - (m0[1] - v.ty) * (s / v.s) });
      return;
    }
    if (d?.draw && ptrs.current.has(e.pointerId)) { onDraw?.move({ world: api.toWorld(p), screen: p, event: e }, api); return; }
    if (d && ptrs.current.has(e.pointerId)) {
      const dx = p[0] - d.start[0], dy = p[1] - d.start[1];
      if (!d.moved && Math.hypot(dx, dy) > (e.pointerType === 'mouse' ? 4 : 10)) d.moved = true;
      if (d.moved) { setView({ ...d.view, tx: d.view.tx + dx, ty: d.view.ty + dy }); return; }
    }
    onMove?.({ world: api.toWorld(p), screen: p, event: e }, api);
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    const p = local(e);
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size === 0) {
      drag.current = null;
      if (d?.draw) { if (e.type === 'pointercancel') onDraw?.cancel?.(); else onDraw?.up({ world: api.toWorld(p), screen: p, event: e }, api); return; }
      if (d && !d.moved && !d.pinch) onClick?.({ world: api.toWorld(p), screen: p, event: e }, api);
    }
  };
  const zoomAt = useCallback((p: Pt, k: number) => setView((v) => {
    const s = Math.min(Math.max(v.s * k, 1e-4), 1e5);
    return { s, tx: p[0] - (p[0] - v.tx) * (s / v.s), ty: p[1] - (p[1] - v.ty) * (s / v.s) };
  }), []);
  // Mausrad (nicht passiv, damit die Seite nicht mitscrollt)
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const h = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt([e.clientX - r.left, e.clientY - r.top], Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015))); };
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }, [zoomAt, full]);
  useEffect(() => {
    if (!full) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [full]);

  const btn = 'grid h-11 w-11 place-items-center rounded-xl bg-white/95 text-slate-700 shadow ring-1 ring-slate-200 hover:bg-slate-50 active:bg-slate-100';
  const body = (
    <div className={cx(full ? 'fixed inset-0 z-[100] flex flex-col bg-slate-100 p-2' : fill ? 'relative flex min-h-0 flex-1 flex-col' : 'relative', className)} data-testid={testId}>
      {toolbar && <div className={cx('no-print mb-2 flex flex-wrap items-center gap-2', full && 'shrink-0')}>{toolbar}</div>}
      <div ref={wrap} className={cx('relative touch-none select-none overflow-hidden rounded-2xl border border-slate-200 bg-white', (full || fill) && 'min-h-0 flex-1')}
        style={full || fill ? undefined : { height }} data-view={JSON.stringify(view)} data-layers={JSON.stringify(layers.map((l) => ({ key: l.key, m: l.m ?? IDENT })))} onPointerDown={onDown} onPointerMove={onMoveEv} onPointerUp={onUp} onPointerCancel={onUp}
        onPointerLeave={() => onMove?.(null, api)}>
        <canvas ref={canvas} className="absolute inset-0 h-full w-full" style={{ cursor: cursor ?? 'grab' }} aria-hidden />
        <svg className="pointer-events-none absolute inset-0 h-full w-full" width={size.w} height={size.h} role="img" aria-label="Zeichnung">
          {size.w > 0 && overlay?.(api)}
        </svg>
        <div className="no-print absolute bottom-2 right-2 flex flex-col gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" className={btn} aria-label="Vergrößern" onClick={() => zoomAt([size.w / 2, size.h / 2], 1.4)}><LuPlus /></button>
          <button type="button" className={btn} aria-label="Verkleinern" onClick={() => zoomAt([size.w / 2, size.h / 2], 1 / 1.4)}><LuMinus /></button>
          <button type="button" className={btn} aria-label="Einpassen" data-testid="dxf-fit" onClick={fit}><LuExpand /></button>
          <button type="button" className={btn} aria-label={full ? 'Vollbild beenden' : 'Vollbild'} data-testid="dxf-full" onClick={() => setFull(!full)}>{full ? <LuMinimize2 /> : <LuMaximize2 />}</button>
        </div>
        <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-white/85 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">{scaleBar(unit === 'pt' ? (view.s * 72) / 25.4 : view.s)}{unit === 'pt' ? ' (Papier)' : ''}</div>
      </div>
    </div>
  );
  // Vollbild über allem (ein übergeordnetes transform/overflow würde „fixed“ sonst einfangen)
  return full && typeof document !== 'undefined' ? createPortal(body, document.body) : body;
}

/** Maßstabsangabe: wie viele mm sind 100 Bildschirmpunkte */
function scaleBar(s: number) {
  const mm = 100 / s;
  return `100 px ≈ ${mm >= 10 ? Math.round(mm) : String(Math.round(mm * 1000) / 1000).replace('.', ',')} mm`;
}
export { inv };
