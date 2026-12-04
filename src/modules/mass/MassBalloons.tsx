'use client';
// Maßprotokoll · Ballons (AP 2d): auf der DXF-Zeichnung Bemaßung anklicken → nummerierter Ballon + Maßzeile; auf Bildern Stelle anklicken.
// Ballon-Nummer = Nr. der Maßzeile (Neu-Nummerieren ändert die Ballons mit), entfernte Zeile = kein Ballon.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { MarkupStage } from './MassMarkup';
import type { MassBalloon, MassProtokoll, MassRow } from '../../types';
import type { ViewApi } from '../../components/DxfViewer';
import type { Pt } from '../../lib/dxf/geom';
import type { DxfDim, DxfDoc } from '../../lib/dxf/parse';
import { balloonFor, dimAt, dimToRow, type DimRow } from '../../lib/dxf/balloon';
import { groupAt, isDimText, pdfDimRow, pdfHandle, type PdfTextGroup } from '../../lib/pdf/text';
import { actP } from '../../lib/pruefStore';
import { toast } from '../../lib/toast';
import { cx } from '../../lib/util';

export const BALLOON = '#0e7490';
const R = 12;

/** Ziehen eines Ballon-Teils (Kreis oder Spitze) in Bildschirmpunkten; Klick ohne Bewegung = Auswahl */
export type BalloonPart = 'c' | 'tip';
const DRAG_MIN = 3;
function useBalloonDrag(onDrag: ((part: BalloonPart, delta: Pt) => void) | undefined, onPick: (() => void) | undefined) {
  const [live, setLive] = useState<{ part: BalloonPart; d: Pt } | null>(null);
  const ref = useRef<{ part: BalloonPart; start: Pt; moved: boolean; id: number } | null>(null);
  const handlers = (part: BalloonPart) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation();
      if (!onDrag || (e.button !== 0 && e.pointerType === 'mouse')) return;
      try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* synthetischer Zeiger */ }
      ref.current = { part, start: [e.clientX, e.clientY], moved: false, id: e.pointerId };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const r = ref.current; if (!r || r.id !== e.pointerId) return;
      e.stopPropagation();
      const d: Pt = [e.clientX - r.start[0], e.clientY - r.start[1]];
      if (!r.moved && Math.hypot(d[0], d[1]) > (e.pointerType === 'mouse' ? DRAG_MIN : DRAG_MIN * 2)) r.moved = true;
      if (r.moved) setLive({ part: r.part, d });
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.stopPropagation();
      const r = ref.current; ref.current = null; setLive(null);
      if (!r || r.id !== e.pointerId) return;
      if (r.moved) onDrag?.(r.part, [e.clientX - r.start[0], e.clientY - r.start[1]]);
      else if (r.part === 'c') onPick?.();
    },
    onPointerCancel: (e: React.PointerEvent) => { e.stopPropagation(); ref.current = null; setLive(null); },
    onClick: (e: React.MouseEvent) => { e.stopPropagation(); if (!onDrag && part === 'c') onPick?.(); },
  });
  return { live, handlers };
}

/** Ballon an einer Spitze (tip) mit Kreis (c) – Bildschirmkoordinaten. Mit onDrag: Kreis ziehen verschiebt den Ballon, Spitze (ausgewählt) die Spitze. */
export function BalloonMark({ nr, tip: tip0, c: c0, active, draft, onPick, onDrag, testId }: { nr: number; tip: Pt; c: Pt; active?: boolean; draft?: boolean; onPick?: () => void; onDrag?: (part: BalloonPart, to: Pt) => void; testId?: string }) {
  const { live, handlers } = useBalloonDrag(onDrag ? (part, d) => onDrag(part, part === 'c' ? [c0[0] + d[0], c0[1] + d[1]] : [tip0[0] + d[0], tip0[1] + d[1]]) : undefined, onPick);
  const c: Pt = live?.part === 'c' ? [c0[0] + live.d[0], c0[1] + live.d[1]] : c0;
  const tip: Pt = live?.part === 'tip' ? [tip0[0] + live.d[0], tip0[1] + live.d[1]] : tip0;
  const dx = tip[0] - c[0], dy = tip[1] - c[1], l = Math.hypot(dx, dy);
  const edge: Pt = l > R ? [c[0] + (dx / l) * R, c[1] + (dy / l) * R] : c;
  const col = draft ? '#b45309' : BALLOON;
  const interactive = !!(onPick || onDrag);
  return (
    <g style={{ pointerEvents: 'none' }} data-balloon={nr} data-testid={testId} data-dragging={live ? live.part : undefined}>
      {l > R && <line x1={edge[0]} y1={edge[1]} x2={tip[0]} y2={tip[1]} stroke={col} strokeWidth={1.5} />}
      <circle cx={tip[0]} cy={tip[1]} r={2.2} fill={col} />
      {onDrag && active && (
        <circle cx={tip[0]} cy={tip[1]} r={9} fill={col} fillOpacity={0.12} stroke={col} strokeDasharray="3 2" strokeWidth={1.2}
          style={{ pointerEvents: 'auto', cursor: 'move', touchAction: 'none' }} data-testid={testId ? `${testId}-tip` : undefined} {...handlers('tip')}>
          <title>Spitze ziehen</title>
        </circle>
      )}
      <g style={{ pointerEvents: interactive ? 'auto' : 'none', cursor: onDrag ? (live ? 'grabbing' : 'grab') : onPick ? 'pointer' : undefined, touchAction: 'none' }} {...handlers('c')}>
        {active && <circle cx={c[0]} cy={c[1]} r={R + 5} fill="none" stroke={col} strokeOpacity={0.35} strokeWidth={4} />}
        <circle cx={c[0]} cy={c[1]} r={R} fill={active ? col : '#fff'} stroke={col} strokeWidth={2} strokeDasharray={draft ? '3 2' : undefined} />
        <text x={c[0]} y={c[1] + 4.2} textAnchor="middle" fontSize={nr > 99 ? 10 : 12} fontWeight={700} fill={active ? '#fff' : col}>{nr}</text>
        {onDrag && <title>{`Ballon ${nr} – ziehen zum Verschieben`}</title>}
      </g>
    </g>
  );
}

const isDraft = (r: MassRow) => r.ai && !r.confirmed;

/** Ballon einer Zeile in der Ansicht (DXF/PDF: Weltkoordinaten), mit Ziehen wenn bearbeitbar */
function markFor(api: ViewApi, p: MassProtokoll, r: MassRow, sel: string | null, onSel: (id: string) => void, editable: boolean) {
  const b = r.balloon!;
  const onDrag = editable ? (part: BalloonPart, to: Pt) => {
    const w = api.toWorld(to);
    const nb: MassBalloon = part === 'c' ? { ...b, lx: round(w[0]), ly: round(w[1]) } : { ...b, x: round(w[0]), y: round(w[1]), lx: b.lx ?? b.x, ly: b.ly ?? b.y };
    actP.setBalloon(p.id, r.id, nb);
  } : undefined;
  return <BalloonMark key={r.id} nr={r.nr} tip={api.toScreen([b.x, b.y])} c={api.toScreen([b.lx ?? b.x, b.ly ?? b.y])} active={sel === r.id} draft={isDraft(r)} onPick={() => onSel(r.id)} onDrag={onDrag} testId={`balloon-${r.nr}`} />;
}

/** SVG-Ebene: Ballons der Zeilen und (im Ballon-Modus) noch freie Bemaßungen */
export function dxfBalloonOverlay(api: ViewApi, p: MassProtokoll, doc: DxfDoc, sel: string | null, onSel: (id: string) => void, mode: boolean, editable = false): ReactNode {
  const used = new Set(p.rows.map((r) => r.balloon?.handle).filter(Boolean));
  return (
    <g>
      {mode && doc.dims.filter((d) => !used.has(d.h)).map((d) => { const s = api.toScreen(d.at); return <circle key={d.h} cx={s[0]} cy={s[1]} r={15} fill="#0ea5e9" fillOpacity={0.08} stroke="#0284c7" strokeDasharray="4 3" strokeWidth={1.2} data-free-dim={d.h} />; })}
      {p.rows.filter((r) => r.balloon?.src === 'dxf').map((r) => markFor(api, p, r, sel, onSel, editable))}
    </g>
  );
}

// ---------- PDF (AP 2i): Welt = PDF-Punkte der Seite ----------
const pdfUsed = (p: MassProtokoll) => new Set(p.rows.map((r) => r.balloon?.handle).filter(Boolean));
/** Maßtexte der Seite, die noch keinen Ballon haben */
export const freePdfDims = (p: MassProtokoll, page: number, groups: PdfTextGroup[]) => { const used = pdfUsed(p); return groups.filter((g) => isDimText(g.text) && !used.has(pdfHandle(page, g))); };
export function pdfBalloonOverlay(api: ViewApi, p: MassProtokoll, page: number, groups: PdfTextGroup[], sel: string | null, onSel: (id: string) => void, mode: boolean, editable = false): ReactNode {
  return (
    <g>
      {mode && freePdfDims(p, page, groups).map((g) => <polygon key={g.id} points={g.corners.map((c) => api.toScreen(c).join(',')).join(' ')} fill="#0ea5e9" fillOpacity={0.1} stroke="#0284c7" strokeDasharray="4 3" strokeWidth={1.2} data-free-dim={g.id} />)}
      {p.rows.filter((r) => r.balloon?.src === 'pdf' && (r.balloon.page ?? 1) === page).map((r) => markFor(api, p, r, sel, onSel, editable))}
    </g>
  );
}
const pdfBalloon = (at: Pt, page: number, diag: number, handle?: string): MassBalloon => {
  const k = Math.max(diag * 0.03, 6);
  return { x: round(at[0]), y: round(at[1]), lx: round(at[0] + k), ly: round(at[1] + k), src: 'pdf', page, ...(handle ? { handle } : {}) };
};
/** Klick im Ballon-Modus auf der PDF-Seite: Maßtext → Zeile mit SOLL/Toleranz, anderer Text → Merkmal, freie Stelle → leere Zeile */
export function pdfBalloonClick(p: MassProtokoll, page: number, groups: PdfTextGroup[], diag: number, world: Pt, api: ViewApi, onSel: (id: string) => void) {
  const g = groupAt(groups, world, api.px(10));
  if (g) {
    const h = pdfHandle(page, g);
    const have = p.rows.find((r) => r.balloon?.handle === h);
    if (have) { onSel(have.id); toast(`Text hat schon Ballon ${have.nr}.`); return; }
    const row: Partial<MassRow> = isDimText(g.text) ? rowFromDimRow(pdfDimRow(g.text)) : { feature: g.text.slice(0, 200) };
    const [r] = actP.addBalloonRows(p.id, [{ row, balloon: pdfBalloon(g.at, page, diag, h) }]);
    if (r) { onSel(r.id); if (!isDimText(g.text)) toast(`Ballon ${r.nr} gesetzt – „${g.text.slice(0, 30)}“ ist kein Maß, SOLL in der Tabelle eintragen.`); }
    return;
  }
  const [r] = actP.addBalloonRows(p.id, [{ row: { feature: '' }, balloon: pdfBalloon(world, page, diag) }]);
  if (r) { onSel(r.id); toast(`Ballon ${r.nr} gesetzt – Merkmal und SOLL in der Tabelle eintragen.`); }
}
export function addAllPdfDims(p: MassProtokoll, page: number, groups: PdfTextGroup[], diag: number) {
  const list = freePdfDims(p, page, groups);
  const add = actP.addBalloonRows(p.id, list.map((g) => ({ row: rowFromDimRow(pdfDimRow(g.text)), balloon: pdfBalloon(g.at, page, diag, pdfHandle(page, g)) })), true);
  toast(`${add.length} Maßtexte von Seite ${page} als Entwurf eingefügt – jede Zeile mit der Zeichnung vergleichen und übernehmen (Schriftfeld-Zahlen löschen).`);
}

const diagOf = (doc: DxfDoc) => Math.hypot(doc.box.max[0] - doc.box.min[0], doc.box.max[1] - doc.box.min[1]);

/** Klick im Ballon-Modus auf der DXF: Bemaßung → Zeile mit SOLL/Toleranz; sonst freier Ballon mit leerer Zeile */
export function dxfBalloonClick(p: MassProtokoll, doc: DxfDoc, world: Pt, api: ViewApi, onSel: (id: string) => void) {
  const d = dimAt(doc.dims, world, api.px(28));
  if (d) {
    const have = p.rows.find((r) => r.balloon?.handle === d.h);
    if (have) { onSel(have.id); toast(`Bemaßung hat schon Ballon ${have.nr}.`); return; }
    const [row] = actP.addBalloonRows(p.id, [{ row: rowFromDim(d), balloon: balloonFor(d, diagOf(doc)) }]);
    if (row) onSel(row.id);
    return;
  }
  const k = Math.max(diagOf(doc) * 0.035, 2);
  const b: MassBalloon = { x: round(world[0]), y: round(world[1]), lx: round(world[0] + k), ly: round(world[1] + k), src: 'dxf' };
  const [row] = actP.addBalloonRows(p.id, [{ row: { feature: '' }, balloon: b }]);
  if (row) { onSel(row.id); toast(`Ballon ${row.nr} gesetzt – Merkmal und SOLL in der Tabelle eintragen.`); }
}
export const freeDims = (p: MassProtokoll, doc: DxfDoc) => { const used = new Set(p.rows.map((r) => r.balloon?.handle).filter(Boolean)); return doc.dims.filter((d) => !used.has(d.h) && d.value != null); };
export function addAllDims(p: MassProtokoll, doc: DxfDoc) {
  const list = freeDims(p, doc);
  const add = actP.addBalloonRows(p.id, list.map((d) => ({ row: rowFromDim(d), balloon: balloonFor(d, diagOf(doc)) })), true);
  toast(`${add.length} Bemaßungen als Entwurf eingefügt – jede Zeile mit der Zeichnung vergleichen und übernehmen.`);
}
const rowFromDim = (d: DxfDim): Partial<MassRow> => rowFromDimRow(dimToRow(d));
function rowFromDimRow(r: DimRow): Partial<MassRow> {
  return { feature: r.feature, kind: r.kind, nominal: r.nominal, fit: r.fit, leg: r.leg, ...(r.fromDrawing ? { plus: r.plus, minus: r.minus } : {}), remark: '' };
}
const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** Bild-Zeichnung mit Ballons (Koordinaten 0..1 der Bildfläche); editable: Ballon und (ausgewählt) Spitze ziehen */
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export function ImageBalloons({ url, p, sel, onSel, mode, alt, editable = false, marks }: { url: string; p: MassProtokoll; sel: string | null; onSel: (id: string) => void; mode: boolean; alt: string; editable?: boolean; marks?: MarkupStage }) {
  const rows = p.rows.filter((r) => r.balloon?.src === 'bild');
  const box = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<{ id: string; b: MassBalloon } | null>(null);
  const drag = useRef<{ id: string; part: BalloonPart; start: Pt; b: MassBalloon; moved: boolean; pid: number } | null>(null);
  const moved = (e: React.PointerEvent, d: NonNullable<typeof drag.current>): MassBalloon => {
    const r = box.current!.getBoundingClientRect();
    const fx = (e.clientX - d.start[0]) / r.width, fy = (e.clientY - d.start[1]) / r.height;
    const b = d.b;
    return d.part === 'c'
      ? { ...b, lx: round(clamp01((b.lx ?? b.x) + fx)), ly: round(clamp01((b.ly ?? b.y) + fy)) }
      : { ...b, x: round(clamp01(b.x + fx)), y: round(clamp01(b.y + fy)), lx: b.lx ?? b.x, ly: b.ly ?? b.y };
  };
  const h = (r: MassRow, part: BalloonPart) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (!editable || (e.button !== 0 && e.pointerType === 'mouse')) return;
      e.stopPropagation();
      try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* synthetischer Zeiger */ }
      drag.current = { id: r.id, part, start: [e.clientX, e.clientY], b: r.balloon!, moved: false, pid: e.pointerId };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current; if (!d || d.pid !== e.pointerId) return;
      if (!d.moved && Math.hypot(e.clientX - d.start[0], e.clientY - d.start[1]) > (e.pointerType === 'mouse' ? DRAG_MIN : DRAG_MIN * 2)) d.moved = true;
      if (d.moved) setLive({ id: d.id, b: moved(e, d) });
    },
    onPointerUp: (e: React.PointerEvent) => {
      const d = drag.current; drag.current = null; setLive(null);
      if (!d || d.pid !== e.pointerId) return;
      if (d.moved) actP.setBalloon(p.id, d.id, moved(e, d));
      else if (part === 'c') onSel(r.id);
    },
    onPointerCancel: () => { drag.current = null; setLive(null); },
  });
  const bOf = (r: MassRow) => (live?.id === r.id ? live.b : r.balloon!);
  // Markierungen (AP 2k): Bildschirmpunkte aus 0..1
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const frac = (e: React.PointerEvent): [number, number] => { const r = box.current!.getBoundingClientRect(); return [clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height)]; };
  const md = marks?.draw;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-1" data-testid="image-balloons">
      <div ref={box} className="relative mx-auto max-w-[900px] select-none">
        <img src={url} alt={alt} className="block h-auto w-full" draggable={false} style={{ cursor: mode ? 'crosshair' : undefined }}
          onClick={(e) => {
            if (!mode) return;
            const box = e.currentTarget.getBoundingClientRect();
            const x = (e.clientX - box.left) / box.width, y = (e.clientY - box.top) / box.height;
            if (x < 0 || x > 1 || y < 0 || y > 1) return;
            const b: MassBalloon = { x: round(x), y: round(y), lx: round(Math.min(0.98, x + 0.04)), ly: round(Math.max(0.02, y - 0.06)), src: 'bild' };
            const [row] = actP.addBalloonRows(p.id, [{ row: { feature: '' }, balloon: b }]);
            if (row) { onSel(row.id); toast(`Ballon ${row.nr} gesetzt – Merkmal und SOLL in der Tabelle eintragen.`); }
          }} />
        <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {rows.map((r) => { const b = bOf(r); return <line key={r.id} x1={b.x * 100} y1={b.y * 100} x2={(b.lx ?? b.x) * 100} y2={(b.ly ?? b.y) * 100}
            stroke={isDraft(r) ? '#b45309' : BALLOON} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />; })}
        </svg>
        {marks && size.w > 0 && (
          <svg className="pointer-events-none absolute inset-0" width={size.w} height={size.h} aria-hidden>{marks.overlay((q) => [q[0] * size.w, q[1] * size.h])}</svg>
        )}
        {md && (
          <div className="absolute inset-0 z-10 cursor-crosshair touch-none" data-testid="markup-surface"
            onPointerDown={(e) => { if (e.button !== 0 && e.pointerType === 'mouse') return; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetisch */ } md.down(frac(e)); }}
            onPointerMove={(e) => { if (e.buttons || e.pointerType !== 'mouse') md.move(frac(e)); }}
            onPointerUp={(e) => md.up(frac(e), 1 / Math.max(size.w, 1))}
            onPointerCancel={() => md.cancel()} />
        )}
        {rows.map((r) => {
          const b = bOf(r); const on = sel === r.id; const col = isDraft(r) ? '#b45309' : BALLOON;
          return (
            <span key={r.id}>
              {editable && on
                ? <span role="button" aria-label={`Spitze von Ballon ${r.nr} ziehen`} data-testid={`balloon-${r.nr}-tip`} {...h(r, 'tip')}
                    className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none rounded-full border border-dashed" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, borderColor: col, background: `${col}22` }} />
                : <span className="pointer-events-none absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, background: col }} />}
              <button type="button" data-balloon={r.nr} data-testid={`balloon-${r.nr}`} onClick={() => { if (!editable) onSel(r.id); }} aria-label={`Ballon ${r.nr}`} {...h(r, 'c')}
                title={editable ? `Ballon ${r.nr} – ziehen zum Verschieben` : undefined}
                className={cx('absolute grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 text-[12px] font-bold', editable && 'cursor-grab touch-none')}
                style={{ left: `${(b.lx ?? b.x) * 100}%`, top: `${(b.ly ?? b.y) * 100}%`, borderColor: col, background: on ? col : '#fff', color: on ? '#fff' : col, boxShadow: on ? `0 0 0 4px ${col}55` : undefined }}>{r.nr}</button>
            </span>
          );
        })}
      </div>
    </div>
  );
}
