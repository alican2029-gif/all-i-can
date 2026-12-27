'use client';
// Maßprotokoll · Redlining (AP 2k): Markierungen direkt auf der Zeichnung (DXF, PDF-Seite, Bild) – Freihand, Pfeil, Rechteck,
// Revisionswolke, Text in vier festen Farben. Jede Markierung ist nach dem Setzen unveränderlich (nur entfernen), steht im
// Audit-Trail und wird mit dem Protokoll versiegelt. Setzen ab „Bearbeiten“, bis zur Unterschrift.
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { LuArrowUpRight, LuCloud, LuEye, LuEyeOff, LuHighlighter, LuPenLine, LuSquare, LuTrash2, LuType } from 'react-icons/lu';
import { MARK_COLORS, MARK_KIND_LABEL, type MarkColor, type MarkKind, type MassMarkup, type MassProtokoll } from '../../types';
import { actP } from '../../lib/pruefStore';
import { markupText } from '../../lib/pruefLogic';
import { MARK_HINT, MARK_MAX_TEXT, arrowHead, cloudPath, roundPt, simplify } from '../../lib/markup';
import { toast } from '../../lib/toast';
import { cx } from '../../lib/util';
import { Btn } from '../../components/ui';
import type { DrawHandlers } from '../../components/DxfViewer';

type P = [number, number];
const KIND_ICON: Record<MarkKind, ReactNode> = { pen: <LuPenLine />, arrow: <LuArrowUpRight />, rect: <LuSquare />, cloud: <LuCloud />, text: <LuType /> };
const COLOR_NAME: Record<MarkColor, string> = { '#dc2626': 'Rot', '#2563eb': 'Blau', '#16a34a': 'Grün', '#0f172a': 'Schwarz' };

/** Markierungen in Bildschirmpunkten zeichnen (toScreen: Welt → Bildschirm) */
export function MarkupShapes({ marks, toScreen, hi, draft }: { marks: MassMarkup[]; toScreen: (p: P) => P; hi?: string | null; draft?: Pick<MassMarkup, 'kind' | 'pts' | 'color' | 'text'> | null }) {
  const one = (m: Pick<MassMarkup, 'kind' | 'pts' | 'color' | 'text'>, key: string, active = false, isDraft = false) => {
    const pts = m.pts.map(toScreen);
    const sw = active ? 3.5 : 2;
    const common = { stroke: m.color, strokeWidth: sw, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, opacity: isDraft ? 0.7 : 1 };
    if (m.kind === 'pen') return <polyline key={key} points={pts.map((q) => q.join(',')).join(' ')} {...common} />;
    if (m.kind === 'text') {
      const [x, y] = pts[0];
      return <text key={key} x={x} y={y} fontSize={14} fontWeight={700} fill={m.color} stroke="#fff" strokeWidth={4} paintOrder="stroke" style={{ whiteSpace: 'pre' }} opacity={isDraft ? 0.7 : 1}>{m.text || '…'}{active && <tspan> ◀</tspan>}</text>;
    }
    if (pts.length < 2) return null;
    const [a, b] = pts;
    if (m.kind === 'arrow') { const [w1, w2] = arrowHead(a, b, 13); return <g key={key}><line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} {...common} /><polygon points={`${b.join(',')} ${w1.join(',')} ${w2.join(',')}`} fill={m.color} stroke={m.color} strokeWidth={1} opacity={common.opacity} /></g>; }
    if (m.kind === 'rect') return <rect key={key} x={Math.min(a[0], b[0])} y={Math.min(a[1], b[1])} width={Math.abs(b[0] - a[0])} height={Math.abs(b[1] - a[1])} {...common} />;
    return <path key={key} d={cloudPath(a, b)} {...common} />;
  };
  return (
    <g data-markups={marks.length} style={{ pointerEvents: 'none' }}>
      {marks.map((m) => one(m, m.id, hi === m.id))}
      {draft && one(draft, 'draft', false, true)}
    </g>
  );
}

export interface MarkupStage {
  tools: ReactNode;
  /** Zeichnen aktiv (Ballon-Modus und Messen ruhen dann) */
  active: boolean;
  overlay: (toScreen: (p: P) => P) => ReactNode;
  /** Welt-Handler (DXF/PDF: mm bzw. Punkte; Bild: 0..1); tol = Ausdünnung in Weltmaß */
  draw?: { down: (w: P) => void; move: (w: P) => void; up: (w: P, tol: number) => void; cancel: () => void };
  /** für den Viewer (DXF/PDF) */
  viewerDraw?: DrawHandlers;
  panel: ReactNode;
}

/** Werkzeug für eine Zeichnungsart (und PDF-Seite) */
export function useMarkup(p: MassProtokoll, src: MassMarkup['src'], page: number | undefined, editable: boolean): MarkupStage {
  const [on, setOn] = useState(false);
  const [show, setShow] = useState(true);
  const [kind, setKind] = useState<MarkKind>('cloud');
  const [color, setColor] = useState<MarkColor>('#dc2626');
  const [text, setText] = useState('');
  const [hi, setHi] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ kind: MarkKind; pts: P[] } | null>(null);
  const live = useRef<P[] | null>(null);
  const active = on && editable;
  const all = p.markups ?? [];
  const here = useMemo(() => all.filter((m) => m.src === src && (src !== 'pdf' || (m.page ?? 1) === page)), [all, src, page]);

  const commit = (pts: P[], tol: number) => {
    let q = pts;
    if (kind === 'pen') q = simplify(pts, tol);
    else if (kind !== 'text') q = [pts[0], pts[pts.length - 1]];
    else q = [pts[0]];
    if (kind !== 'text' && kind !== 'pen' && Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) < tol * 4) return;   // nur angetippt
    if (kind === 'pen' && q.length < 2) return;
    if (kind === 'text' && !text.trim()) { toast('Zuerst den Text oben eingeben, dann die Stelle anklicken.', 'warn'); return; }
    const r = actP.addMarkup(p.id, { src, ...(src === 'pdf' ? { page: page ?? 1 } : {}), kind, pts: q.map((x) => roundPt(x, src)), text: kind === 'text' ? text.trim().slice(0, MARK_MAX_TEXT) : '', color });
    if (!r.ok) toast(r.msg, 'err');
    else if (kind === 'text') setText('');
  };
  const draw = active ? {
    down: (w: P) => { live.current = [w]; setDraft({ kind, pts: [w] }); },
    move: (w: P) => { if (!live.current) return; live.current = kind === 'pen' ? [...live.current, w] : [live.current[0], w]; setDraft({ kind, pts: live.current }); },
    up: (w: P, tol: number) => { const pts = live.current; live.current = null; setDraft(null); if (pts) commit(kind === 'pen' ? [...pts, w] : [pts[0], w], tol); },
    cancel: () => { live.current = null; setDraft(null); },
  } : undefined;
  const viewerDraw: DrawHandlers | undefined = draw ? {
    down: (e) => draw.down(e.world), move: (e) => draw.move(e.world), up: (e, api) => draw.up(e.world, api.px(0.8)), cancel: draw.cancel,
  } : undefined;

  const tools = (editable || all.length > 0) ? (
    <>
      {editable && <Btn small variant={active ? 'primary' : 'secondary'} icon={<LuHighlighter />} onClick={() => { setOn(!on); setShow(true); }} aria-pressed={active} data-testid="markup-mode">{active ? 'Markieren: an' : 'Markieren'}{all.length ? ` (${all.length})` : ''}</Btn>}
      {!editable && all.length > 0 && <span className="text-xs font-semibold text-slate-600">{all.length} Markierungen</span>}
      {all.length > 0 && !active && <Btn small variant="secondary" icon={show ? <LuEye /> : <LuEyeOff />} onClick={() => setShow(!show)} aria-pressed={show} data-testid="markup-show">{show ? 'Markierungen ausblenden' : 'Markierungen zeigen'}</Btn>}
      {active && (
        <span className="flex flex-wrap items-center gap-1.5 rounded-xl bg-rose-50 px-2 py-1 ring-1 ring-rose-200" data-testid="markup-tools">
          {(Object.keys(MARK_KIND_LABEL) as MarkKind[]).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} title={`${MARK_KIND_LABEL[k]} – ${MARK_HINT[k]}`} aria-label={MARK_KIND_LABEL[k]} data-testid={`markup-${k}`} onClick={() => setKind(k)}
              className={cx('grid h-9 w-9 place-items-center rounded-lg text-base', kind === k ? 'bg-rose-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50')}>{KIND_ICON[k]}</button>
          ))}
          <span className="mx-1 h-6 w-px bg-rose-200" />
          {MARK_COLORS.map((c) => (
            <button key={c} type="button" aria-pressed={color === c} aria-label={`Farbe ${COLOR_NAME[c]}`} onClick={() => setColor(c)} data-testid={`markup-color-${COLOR_NAME[c]}`}
              className={cx('h-7 w-7 rounded-full ring-2 ring-offset-1', color === c ? 'ring-slate-800' : 'ring-transparent')} style={{ background: c }} />
          ))}
          {kind === 'text' && <input aria-label="Text der Markierung" placeholder="Text, dann Stelle anklicken" value={text} maxLength={MARK_MAX_TEXT} onChange={(e) => setText(e.target.value)}
            className="w-56 rounded-lg border border-rose-200 bg-white px-2 py-1.5 text-xs" data-testid="markup-text-input" />}
          <span className="text-[11px] text-rose-900">{MARK_HINT[kind]}</span>
        </span>
      )}
    </>
  ) : null;

  const overlay = (toScreen: (q: P) => P) => (show || active) ? <MarkupShapes marks={here} toScreen={toScreen} hi={hi} draft={draft ? { ...draft, color, text } : null} /> : null;

  const panel = all.length > 0 && (show || active) ? (
    <div className="no-print mt-2 rounded-xl border border-rose-100 bg-rose-50/40 px-2.5 py-2" data-testid="markup-list">
      <div className="mb-1 text-xs font-bold text-rose-900">Markierungen ({all.length}) <span className="font-normal text-rose-800/80">– werden mit dem Protokoll versiegelt; ändern = entfernen und neu setzen</span></div>
      <ul className="flex flex-wrap gap-1.5">
        {all.map((m) => (
          <li key={m.id} onMouseEnter={() => setHi(m.id)} onMouseLeave={() => setHi(null)} data-markup={m.kind}
            className={cx('flex items-center gap-1.5 rounded-full bg-white px-2 py-0.5 text-[11px] ring-1', hi === m.id ? 'ring-slate-500' : 'ring-slate-200', m.src !== src && 'opacity-60')}
            title={`${m.createdBy} · ${new Date(m.createdAt).toLocaleString('de-AT')}${m.src !== src ? ' · auf einer anderen Zeichnungsart' : ''}`}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: m.color }} />{markupText(m)}<span className="text-slate-400">· {m.createdBy}</span>
            {editable && <button type="button" aria-label={`Markierung entfernen: ${markupText(m)}`} onClick={() => { const r = actP.removeMarkup(p.id, m.id); toast(r.msg, r.ok ? 'ok' : 'err'); }} className="rounded-full p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"><LuTrash2 /></button>}
          </li>
        ))}
      </ul>
    </div>
  ) : null;

  return { tools, active, overlay, draw, viewerDraw, panel };
}
