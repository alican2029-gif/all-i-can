'use client';
// Maßprotokoll · Ballons (AP 2d): auf der DXF-Zeichnung Bemaßung anklicken → nummerierter Ballon + Maßzeile; auf Bildern Stelle anklicken.
// Ballon-Nummer = Nr. der Maßzeile (Neu-Nummerieren ändert die Ballons mit), entfernte Zeile = kein Ballon.
import type { ReactNode } from 'react';
import type { MassBalloon, MassProtokoll, MassRow } from '../../types';
import type { ViewApi } from '../../components/DxfViewer';
import type { Pt } from '../../lib/dxf/geom';
import type { DxfDim, DxfDoc } from '../../lib/dxf/parse';
import { balloonFor, dimAt, dimToRow } from '../../lib/dxf/balloon';
import { actP } from '../../lib/pruefStore';
import { toast } from '../../lib/toast';

export const BALLOON = '#0e7490';
const R = 12;

/** Ballon an einer Spitze (tip) mit Kreis (c) – Bildschirmkoordinaten */
export function BalloonMark({ nr, tip, c, active, draft, onPick, testId }: { nr: number; tip: Pt; c: Pt; active?: boolean; draft?: boolean; onPick?: () => void; testId?: string }) {
  const dx = tip[0] - c[0], dy = tip[1] - c[1], l = Math.hypot(dx, dy);
  const edge: Pt = l > R ? [c[0] + (dx / l) * R, c[1] + (dy / l) * R] : c;
  const col = draft ? '#b45309' : BALLOON;
  return (
    <g style={{ pointerEvents: onPick ? 'auto' : 'none', cursor: onPick ? 'pointer' : undefined }} data-balloon={nr} data-testid={testId}
      onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onPick?.(); }}>
      {l > R && <line x1={edge[0]} y1={edge[1]} x2={tip[0]} y2={tip[1]} stroke={col} strokeWidth={1.5} />}
      <circle cx={tip[0]} cy={tip[1]} r={2.2} fill={col} />
      {active && <circle cx={c[0]} cy={c[1]} r={R + 5} fill="none" stroke={col} strokeOpacity={0.35} strokeWidth={4} />}
      <circle cx={c[0]} cy={c[1]} r={R} fill={active ? col : '#fff'} stroke={col} strokeWidth={2} strokeDasharray={draft ? '3 2' : undefined} />
      <text x={c[0]} y={c[1] + 4.2} textAnchor="middle" fontSize={nr > 99 ? 10 : 12} fontWeight={700} fill={active ? '#fff' : col}>{nr}</text>
    </g>
  );
}

const isDraft = (r: MassRow) => r.ai && !r.confirmed;

/** SVG-Ebene: Ballons der Zeilen und (im Ballon-Modus) noch freie Bemaßungen */
export function dxfBalloonOverlay(api: ViewApi, p: MassProtokoll, doc: DxfDoc, sel: string | null, onSel: (id: string) => void, mode: boolean): ReactNode {
  const used = new Set(p.rows.map((r) => r.balloon?.handle).filter(Boolean));
  return (
    <g>
      {mode && doc.dims.filter((d) => !used.has(d.h)).map((d) => { const s = api.toScreen(d.at); return <circle key={d.h} cx={s[0]} cy={s[1]} r={15} fill="#0ea5e9" fillOpacity={0.08} stroke="#0284c7" strokeDasharray="4 3" strokeWidth={1.2} data-free-dim={d.h} />; })}
      {p.rows.filter((r) => r.balloon?.src === 'dxf').map((r) => {
        const b = r.balloon!;
        return <BalloonMark key={r.id} nr={r.nr} tip={api.toScreen([b.x, b.y])} c={api.toScreen([b.lx ?? b.x, b.ly ?? b.y])} active={sel === r.id} draft={isDraft(r)} onPick={() => onSel(r.id)} testId={`balloon-${r.nr}`} />;
      })}
    </g>
  );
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
function rowFromDim(d: DxfDim): Partial<MassRow> {
  const r = dimToRow(d);
  return { feature: r.feature, kind: r.kind, nominal: r.nominal, fit: r.fit, leg: r.leg, ...(r.fromDrawing ? { plus: r.plus, minus: r.minus } : {}), remark: '' };
}
const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** Bild-Zeichnung mit Ballons (Koordinaten 0..1 der Bildfläche) */
export function ImageBalloons({ url, p, sel, onSel, mode, alt }: { url: string; p: MassProtokoll; sel: string | null; onSel: (id: string) => void; mode: boolean; alt: string }) {
  const rows = p.rows.filter((r) => r.balloon?.src === 'bild');
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-1" data-testid="image-balloons">
      <div className="relative mx-auto max-w-[900px]">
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
          {rows.map((r) => <line key={r.id} x1={r.balloon!.x * 100} y1={r.balloon!.y * 100} x2={(r.balloon!.lx ?? r.balloon!.x) * 100} y2={(r.balloon!.ly ?? r.balloon!.y) * 100}
            stroke={isDraft(r) ? '#b45309' : BALLOON} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />)}
        </svg>
        {rows.map((r) => {
          const b = r.balloon!; const on = sel === r.id; const col = isDraft(r) ? '#b45309' : BALLOON;
          return (
            <span key={r.id}>
              <span className="pointer-events-none absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, background: col }} />
              <button type="button" data-balloon={r.nr} data-testid={`balloon-${r.nr}`} onClick={() => onSel(r.id)} aria-label={`Ballon ${r.nr}`}
                className="absolute grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 text-[12px] font-bold"
                style={{ left: `${(b.lx ?? b.x) * 100}%`, top: `${(b.ly ?? b.y) * 100}%`, borderColor: col, background: on ? col : '#fff', color: on ? '#fff' : col, boxShadow: on ? `0 0 0 4px ${col}55` : undefined }}>{r.nr}</button>
            </span>
          );
        })}
      </div>
    </div>
  );
}
