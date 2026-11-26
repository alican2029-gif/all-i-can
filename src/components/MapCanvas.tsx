// Renderer für die berechneten Graphen (Prozesslandkarte, Organigramm). Liest Knoten/Kanten im React-Flow-Format
// aus lib/mapLogic.ts und zeichnet sie als SVG – ohne Fremd-Bibliothek, nichts verschiebbar, alles per Klick/Tastatur bedienbar.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LuMaximize2, LuX, LuZoomIn, LuZoomOut } from 'react-icons/lu';
import type { Graph, OrgNodeData, ProcNodeData, RFNode } from '../lib/mapLogic';
import { MAP } from '../lib/mapLogic';

const INK = '#0f172a', SUB = '#334155', BRAND = '#00707d', ORANGE = '#ff7a1a';
const LANE: Record<string, { bg: string; head: string; stroke: string }> = {
  fuehrung: { bg: '#eaf6f7', head: '#00525b', stroke: BRAND },
  kern: { bg: '#fff4ea', head: '#9a3412', stroke: '#c2410c' },
  unterstuetzung: { bg: '#f1f5f9', head: '#334155', stroke: '#64748b' },
};
/** Farben je Abteilung (700er-Töne: Kontrast auf Weiß ≥ 4,5:1) */
export const UNIT_COLORS = ['#0e7490', '#7c3aed', '#c2410c', '#15803d', '#b91c1c', '#1d4ed8', '#a16207', '#be185d', '#4d7c0f', '#475569'];
export const unitColor = (i: number) => (i < 0 ? '#64748b' : UNIT_COLORS[i % UNIT_COLORS.length]);
const AMPEL = { rot: '#dc2626', gelb: '#f59e0b', gruen: '#16a34a' } as const;

const onKey = (fn: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };
const clipTxt = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t);
/** Zeilenumbruch für SVG; zu lange Wörter werden mit Bindestrich getrennt statt abgeschnitten */
export function wrapHy(text: string, max: number, lines: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (let w of text.trim().split(/\s+/).filter(Boolean)) {
    while (w.length > max) {
      const room = cur ? max - cur.length - 1 : max;
      if (room >= 4) { const cut = room - 1; out.push((cur ? cur + ' ' : '') + w.slice(0, cut) + '-'); cur = ''; w = w.slice(cut); }
      else { out.push(cur); cur = ''; }
    }
    if (!cur) cur = w; else if ((cur + ' ' + w).length <= max) cur += ' ' + w; else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  if (out.length > lines) { const cut = out.slice(0, lines); cut[lines - 1] = cut[lines - 1].replace(/-$/, '').slice(0, max - 1).replace(/[\s,.;:&]+$/, '') + '…'; return cut; }
  return out;
}

// ---------- Zoom-Rahmen ----------
export function Zoomable({ width, height, label, children, testId, minFit = 0.62 }: { width: number; height: number; label: string; children: (zoom: number) => ReactNode; testId?: string; minFit?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [full, setFull] = useState(false);
  const [touched, setTouched] = useState(false);
  // Beim ersten Anzeigen und bei Größenänderung einpassen – solange niemand selbst gezoomt hat
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || touched) return;
    const fit = () => setZoom(Math.max(minFit, Math.min(1, (el.clientWidth - 4) / width)));
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [width, touched, minFit]);
  const set = (z: number) => { setTouched(true); setZoom(Math.max(0.35, Math.min(1.6, Math.round(z * 100) / 100))); };
  const fitNow = () => { const el = box.current; if (el) { setTouched(false); setZoom(Math.max(minFit, Math.min(1, (el.clientWidth - 4) / width))); } };
  const btn = 'inline-flex h-8 min-w-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold text-slate-700 hover:bg-slate-50';
  return (
    <div className="space-y-2">
      <div className="no-print flex flex-wrap items-center gap-1.5" role="toolbar" aria-label={`Ansicht ${label}`}>
        <button type="button" className={btn} onClick={() => set(zoom - 0.1)} aria-label="Verkleinern" data-testid="zoom-out"><LuZoomOut aria-hidden /></button>
        <span className="w-12 text-center text-xs font-bold tabular-nums text-slate-700" aria-live="polite" data-testid="zoom-val">{Math.round(zoom * 100)} %</span>
        <button type="button" className={btn} onClick={() => set(zoom + 0.1)} aria-label="Vergrößern" data-testid="zoom-in"><LuZoomIn aria-hidden /></button>
        <button type="button" className={btn} onClick={fitNow}>Einpassen</button>
        <button type="button" className={btn} onClick={() => set(1)}>100 %</button>
        <button type="button" className={btn + ' gap-1.5'} onClick={() => setFull(true)} data-testid="zoom-full"><LuMaximize2 aria-hidden /> Vollbild</button>
      </div>
      <div ref={box} className="max-w-full overflow-auto rounded-2xl border border-slate-200 bg-white print:overflow-visible print:border-0" data-testid={testId} style={{ maxHeight: '78vh' }}>
        <div className="print:!w-full" style={{ width: width * zoom, height: height * zoom }}>{children(zoom)}</div>
      </div>
      {full && <FullView label={label} width={width} height={height} onClose={() => setFull(false)}>{children}</FullView>}
    </div>
  );
}

function FullView({ label, width, height, onClose, children }: { label: string; width: number; height: number; onClose: () => void; children: (zoom: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [vw, setVw] = useState(() => (typeof window === 'undefined' ? 1200 : window.innerWidth));
  const [vh, setVh] = useState(() => (typeof window === 'undefined' ? 800 : window.innerHeight));
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const rs = () => { setVw(window.innerWidth); setVh(window.innerHeight); };
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && ![...document.querySelectorAll('[role=dialog]')].some((d) => d !== ref.current && !ref.current?.contains(d))) { e.stopPropagation(); onClose(); } };
    window.addEventListener('resize', rs);
    document.addEventListener('keydown', key);
    return () => { window.removeEventListener('resize', rs); document.removeEventListener('keydown', key); prev?.focus?.(); };
  }, [onClose]);
  const z = Math.max(0.4, Math.min(1.4, Math.min((vw - 32) / width, (vh - 80) / height)));
  return createPortal(
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${label} – Vollbild`} className="no-print fixed inset-0 z-[55] flex flex-col bg-white outline-none" data-testid="zoom-fullview">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2">
        <b className="text-slate-900">{label}</b>
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"><LuX aria-hidden /> Schließen</button>
      </div>
      <div className="flex-1 overflow-auto p-4"><div className="mx-auto" style={{ width: width * z, height: height * z }}>{children(z)}</div></div>
    </div>,
    document.body,
  );
}

// ---------- Prozesslandkarte ----------
export function MapSvg({ graph, zoom = 1, label, selected, dim, onOpen, onAdd, draft }: { graph: Graph; zoom?: number; label: string; selected?: string | null; dim?: Set<string> | null; onOpen?: (procId: string) => void; onAdd?: (type: string) => void; draft?: boolean }) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const lanes = graph.nodes.filter((n) => n.type === 'lane');
  const lane = (t: string) => byId.get(`lane-${t}`)!;
  return (
    <svg viewBox={`0 0 ${graph.width} ${graph.height}`} width={graph.width * zoom} height={graph.height * zoom} role="group" aria-label={label} data-testid="map-svg" className="block print:h-auto print:w-full" style={{ fontFamily: 'inherit' }}>
      <defs>
        <linearGradient id="map-kern" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#007a87" /><stop offset="1" stopColor="#005a64" /></linearGradient>
        <marker id="map-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#334155" /></marker>
        <marker id="map-arrow-o" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill={ORANGE} /></marker>
      </defs>
      {/* Bahnen */}
      {lanes.map((n) => { const t = String(n.data.procType); const c = LANE[t]; return (
        <g key={n.id}>
          <rect x={n.position.x} y={n.position.y} width={n.width} height={n.height} rx={16} fill={c.bg} stroke={draft ? '#a855f7' : 'none'} strokeDasharray={draft ? '6 5' : undefined} />
          <text x={n.position.x + 16} y={n.position.y + 21} fontSize={12} fontWeight={800} letterSpacing={0.6} fill={c.head}>{String(n.data.label).toUpperCase()}</text>
        </g>
      ); })}
      {/* Kunde links/rechts */}
      {graph.nodes.filter((n) => n.type === 'customer').map((n) => { const cx = n.position.x + n.width / 2, cy = n.position.y + n.height / 2; return (
        <g key={n.id} aria-hidden>
          <rect x={n.position.x} y={n.position.y} width={n.width} height={n.height} rx={16} fill="#1e293b" />
          <text transform={`translate(${cx - 8} ${cy}) rotate(-90)`} textAnchor="middle" fontSize={14} fontWeight={800} fill="#fff">{String(n.data.label)}</text>
          <text transform={`translate(${cx + 14} ${cy}) rotate(-90)`} textAnchor="middle" fontSize={13} fill="#e2e8f0">{n.data.side === 'in' ? '→ ' : ''}{String(n.data.sub)}{n.data.side === 'out' ? ' →' : ''}</text>
        </g>
      ); })}
      {/* Berechnete Pfeile */}
      {graph.edges.map((e) => {
        const kind = String(e.data?.kind);
        if (kind === 'chain') return null;
        if (kind === 'customer') {
          const s = byId.get(e.source)!, t = byId.get(e.target)!;
          const isIn = e.source === 'kunde-in';
          const proc = isIn ? t : s;
          const y = proc.position.y + proc.height / 2;
          const x1 = isIn ? s.position.x + s.width : s.position.x + s.width;
          const x2 = isIn ? t.position.x : t.position.x;
          const len = x2 - x1;
          return (
            <g key={e.id}>
              <line x1={x1 + 2} y1={y} x2={x2 - (isIn ? 4 : 2)} y2={y} stroke="#334155" strokeWidth={3} markerEnd="url(#map-arrow)" />
              {len > 120 && <text x={(x1 + x2) / 2} y={y - 9} textAnchor="middle" fontSize={11.5} fontWeight={700} fill={SUB}>{e.label}</text>}
            </g>
          );
        }
        if (kind === 'band') {
          const s = byId.get(e.source)!, k = lane('kern');
          const cx = k.position.x + k.width / 2;
          const down = e.source === 'lane-fuehrung';
          const y1 = down ? s.position.y + s.height + 6 : s.position.y - 6;
          const y2 = down ? k.position.y - 6 : k.position.y + k.height + 6;
          const dir = down ? 1 : -1, hw = 15, head = 13;
          const pts = [[cx - hw / 2, y1], [cx + hw / 2, y1], [cx + hw / 2, y2 - dir * head], [cx + hw, y2 - dir * head], [cx, y2], [cx - hw, y2 - dir * head], [cx - hw / 2, y2 - dir * head]];
          return (
            <g key={e.id}>
              <polygon points={pts.map((p) => p.join(',')).join(' ')} fill={down ? BRAND : '#64748b'} />
              <text x={cx + 24} y={(y1 + y2) / 2 + 4} fontSize={12} fontWeight={700} fill={SUB}>{e.label}</text>
            </g>
          );
        }
        if (kind === 'feedback') {
          const s = byId.get(e.source)!, f = lane('fuehrung');
          const y = f.position.y + f.height / 2;
          return <g key={e.id}><title>{e.label}</title><line x1={s.position.x - 2} y1={y} x2={f.position.x + f.width + 4} y2={y} stroke={ORANGE} strokeWidth={2.5} strokeDasharray="5 4" markerEnd="url(#map-arrow-o)" /></g>;
        }
        return null;
      })}
      {/* Prozesse */}
      {graph.nodes.filter((n) => n.type === 'chevron' || n.type === 'box').map((n) => <ProcShape key={n.id} n={n as RFNode<ProcNodeData>} sel={selected === n.id} dimmed={!!dim && !dim.has(n.id)} onOpen={onOpen} draft={draft} />)}
      {onAdd && graph.nodes.filter((n) => n.type === 'add').map((n) => { const t = String(n.data.procType); const fn = () => onAdd(t); return (
        <g key={n.id} role="button" tabIndex={0} aria-label={`Neuer ${t === 'kern' ? 'Kernprozess' : t === 'fuehrung' ? 'Führungsprozess' : 'Unterstützungsprozess'}`} onClick={fn} onKeyDown={onKey(fn)} className="no-print cursor-pointer focus:outline-none [&:focus-visible>rect]:stroke-[#ff7a1a]" data-testid="map-add" data-type={t}>
          <rect x={n.position.x} y={n.position.y} width={n.width} height={n.height} rx={11} fill="#fff" stroke={LANE[t].stroke} strokeWidth={1.4} />
          <text x={n.position.x + n.width / 2} y={n.position.y + 15.5} textAnchor="middle" fontSize={12} fontWeight={800} fill={LANE[t].head}>+ Prozess</text>
        </g>
      ); })}
    </svg>
  );
}

function ProcShape({ n, sel, dimmed, onOpen, draft }: { n: RFNode<ProcNodeData>; sel: boolean; dimmed: boolean; onOpen?: (id: string) => void; draft?: boolean }) {
  const d = n.data;
  const { x, y } = n.position;
  const w = n.width, h = n.height;
  const chev = n.type === 'chevron';
  const N = MAP.notch;
  const missing = d.role === 'Verantwortung fehlt';
  const vacant = d.holder === 'unbesetzt';
  const left = chev ? (d.first ? 14 : N + 6) : 14;
  const right = chev ? N + 4 : 12;
  const cw = w - left - right;
  const maxChars = Math.max(10, Math.floor(cw / 8.4));
  const name = wrapHy(d.name, maxChars, chev ? 3 : 2);
  const fill = chev ? 'url(#map-kern)' : '#fff';
  const ink = chev ? '#fff' : INK;
  const sub = chev ? '#e0f2f4' : SUB;
  const stroke = sel ? ORANGE : chev ? '#ffffff' : LANE[d.procType].stroke;
  const fn = () => onOpen?.(d.procId);
  const shape = chev
    ? <polygon points={[[0, 0], [w - N, 0], [w, h / 2], [w - N, h], [0, h], ...(d.first ? [] : [[N, h / 2]])].map((p) => `${x + p[0]},${y + p[1]}`).join(' ')} fill={fill} stroke={stroke} strokeWidth={sel ? 4 : 2} strokeLinejoin="round" />
    : <rect x={x} y={y} width={w} height={h} rx={12} fill={fill} stroke={stroke} strokeWidth={sel ? 3.5 : 1.6} />;
  const nameTop = y + 44;
  const roleY = Math.min(y + h - (chev ? 24 : 21), nameTop + name.length * 18 + 13);
  const aria = `${d.nr} ${d.name}. ${missing ? 'Prozessverantwortung fehlt' : `Verantwortlich: ${d.role}, ${d.holder}`}${d.badges ? `. ${d.badges.defects30} Fehlermeldungen in 30 Tagen, ${d.badges.docs} Dokumente${d.badges.overdue ? `, ${d.badges.overdue} überfällige Maßnahmen` : ''}${d.badges.assetsRed ? `, ${d.badges.assetsRed} Anlagen gesperrt` : ''}` : ''}`;
  return (
    <g role={onOpen ? 'button' : undefined} tabIndex={onOpen ? 0 : undefined} aria-label={aria} onClick={onOpen ? fn : undefined} onKeyDown={onOpen ? onKey(fn) : undefined}
      className={onOpen ? 'cursor-pointer focus:outline-none [&:focus-visible>*:first-child]:stroke-[#ff7a1a]' : undefined} opacity={dimmed ? 0.28 : 1} data-testid="map-proc" data-proc={d.procId} data-nr={d.nr}>
      <title>{aria}</title>
      {shape}
      {!chev && <rect x={x} y={y + 10} width={5} height={h - 20} rx={2.5} fill={LANE[d.procType].stroke} />}
      {/* Nummer */}
      <rect x={x + left} y={y + 10} width={d.nr.length * 8.5 + 12} height={18} rx={9} fill={chev ? '#ffffff' : LANE[d.procType].bg} />
      <text x={x + left + 6} y={y + 23.5} fontSize={12} fontWeight={800} fill={chev ? '#005a64' : LANE[d.procType].head}>{d.nr}</text>
      {draft && <text x={x + left + d.nr.length * 8 + 18} y={y + 22.5} fontSize={10.5} fontWeight={700} fill={chev ? '#f3e8ff' : '#7e22ce'}>KI-Entwurf</text>}
      {name.map((l, i) => <text key={i} x={x + left} y={nameTop + i * 18} fontSize={15} fontWeight={800} fill={ink}>{l}</text>)}
      <line x1={x + left} x2={x + w - right} y1={roleY - 13} y2={roleY - 13} stroke={chev ? '#ffffff55' : '#e2e8f0'} />
      <text x={x + left} y={roleY} fontSize={12} fontWeight={missing ? 800 : 600} fill={missing ? (chev ? '#fecaca' : '#b91c1c') : sub}>{clipTxt(d.role, maxChars + 3)}</text>
      {!missing && <text x={x + left} y={roleY + 14.5} fontSize={12} fontStyle={vacant ? 'italic' : undefined} fontWeight={vacant ? 700 : 400} fill={vacant ? (chev ? '#fde68a' : '#92400e') : sub}>{clipTxt(d.holder, maxChars + 3)}</text>}
      {d.badges && <Badges x={x + w - (chev ? N : 6)} y={y - 9} b={d.badges} ampel={d.ampel} />}
    </g>
  );
}

function Badges({ x, y, b, ampel }: { x: number; y: number; b: NonNullable<ProcNodeData['badges']>; ampel?: ProcNodeData['ampel'] }) {
  const parts = [`${b.defects30} Fehler`, ...(b.overdue ? [`${b.overdue} überf.`] : []), ...(b.assetsRed ? [`${b.assetsRed} Anlage rot`] : [])];
  const txt = parts.join(' · ');
  const w = txt.length * 6.1 + 26;
  return (
    <g aria-hidden data-testid="map-badge">
      <rect x={x - w} y={y} width={w} height={19} rx={9.5} fill="#fff" stroke="#cbd5e1" />
      <circle cx={x - w + 10} cy={y + 9.5} r={5} fill={AMPEL[ampel ?? 'gruen']} />
      <text x={x - w + 19} y={y + 13.5} fontSize={10.5} fontWeight={700} fill={INK}>{txt}</text>
    </g>
  );
}

// ---------- Organigramm ----------
export function OrgSvg({ graph, zoom = 1, label, selected, highlight, onOpen }: { graph: Graph; zoom?: number; label: string; selected?: string | null; highlight?: Set<string> | null; onOpen?: (roleId: string) => void }) {
  return (
    <svg viewBox={`0 0 ${graph.width} ${graph.height}`} width={graph.width * zoom} height={graph.height * zoom} role="group" aria-label={label} data-testid="org-svg" className="block print:h-auto print:w-full">
      <g fill="none" stroke="#94a3b8" strokeWidth={1.6}>
        {graph.edges.map((e) => { const pts = (e.data?.points as number[][]) ?? []; return <polyline key={e.id} points={pts.map((p) => p.join(',')).join(' ')} strokeDasharray={e.data?.staff ? '6 4' : undefined} strokeLinejoin="round" />; })}
      </g>
      {graph.nodes.map((n) => <RoleShape key={n.id} n={n as RFNode<OrgNodeData>} sel={selected === n.id} dimmed={!!highlight && !highlight.has(n.id)} hit={!!highlight?.has(n.id)} onOpen={onOpen} />)}
    </svg>
  );
}

function RoleShape({ n, sel, dimmed, hit, onOpen }: { n: RFNode<OrgNodeData>; sel: boolean; dimmed: boolean; hit: boolean; onOpen?: (id: string) => void }) {
  const d = n.data;
  const { x, y } = n.position;
  const w = n.width, h = n.height;
  const col = unitColor(d.unitIdx);
  const fn = () => onOpen?.(d.roleId);
  const chipW = d.unit ? d.unit.length * 7.4 + 12 : 0;
  const aria = `${d.title}${d.staff ? ' (Stabsstelle)' : ''}: ${d.vacant ? 'unbesetzt' : d.holder}${d.deputy ? `, Vertretung ${d.deputy}` : ''}${d.unit ? `, Abteilung ${d.unit}` : ''}${d.procs ? `, verantwortet ${d.procs} Prozess${d.procs === 1 ? '' : 'e'}` : ''}`;
  return (
    <g role={onOpen ? 'button' : undefined} tabIndex={onOpen ? 0 : undefined} aria-label={aria} onClick={onOpen ? fn : undefined} onKeyDown={onOpen ? onKey(fn) : undefined}
      className={onOpen ? 'cursor-pointer focus:outline-none [&:focus-visible>rect:first-of-type]:stroke-[#ff7a1a]' : undefined} opacity={dimmed ? 0.25 : 1} data-testid="org-role" data-role={d.roleId}>
      <title>{aria}</title>
      <rect x={x} y={y} width={w} height={h} rx={10} fill={d.vacant ? '#fffbeb' : '#fff'} stroke={sel || hit ? ORANGE : d.vacant ? '#f59e0b' : '#cbd5e1'} strokeWidth={sel || hit ? 3 : 1.4} strokeDasharray={d.staff ? '5 4' : undefined} />
      <rect x={x} y={y} width={6} height={h} rx={3} fill={col} />
      {d.unit && <g><rect x={x + w - chipW - 8} y={y + 8} width={chipW} height={17} rx={8.5} fill="#fff" stroke={col} /><text x={x + w - chipW / 2 - 8} y={y + 20.5} textAnchor="middle" fontSize={10.5} fontWeight={800} fill={col}>{d.unit}</text></g>}
      <text x={x + 16} y={y + 22} fontSize={13} fontWeight={800} fill={INK}>{clipTxt(d.title, Math.floor((w - 28 - chipW) / 7.3))}</text>
      <text x={x + 16} y={y + 42} fontSize={12.5} fontWeight={d.vacant ? 700 : 500} fontStyle={d.vacant ? 'italic' : undefined} fill={d.vacant ? '#92400e' : '#1e293b'}>{d.vacant ? 'unbesetzt' : clipTxt(d.holder, 27)}</text>
      <text x={x + 16} y={y + 60} fontSize={10.5} fill="#475569">{d.staff ? 'Stabsstelle' : ''}{d.staff && d.deputy ? ' · ' : ''}{d.deputy ? clipTxt(`Vertr.: ${d.deputy}`, d.staff ? 22 : 30) : !d.staff && !d.vacant ? 'keine Vertretung' : ''}</text>
      {d.procs > 0 && <g><rect x={x + w - 40} y={y + h - 24} width={32} height={17} rx={8.5} fill={BRAND} /><text x={x + w - 24} y={y + h - 11.5} textAnchor="middle" fontSize={10.5} fontWeight={800} fill="#fff">P {d.procs}</text></g>}
    </g>
  );
}
