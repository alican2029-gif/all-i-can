// Ansichten des Prozessmodells: Flussdiagramm (SVG, automatisch angeordnet) und Ablauftabelle fürs Dokument. Beide lesen dieselbe Struktur.
import type { ReactNode } from 'react';
import type { ProcEdge, ProcFlow, ProcKind } from '../types';
import { NODE_W, RACI_ROWS, RACI_ROW_LABEL, inRow, isActivity, layoutFlow, outEdges, routeEdge, sopRows, type Layout, type RaciRow } from '../lib/procLogic';
import { cx } from '../lib/util';

const INK = '#1e293b', LINE = '#475569', BRAND = '#00707d', TINT = '#e6f4f5', BAD = '#dc2626';

/** Normiertes Symbol je Elementart, um (0,0) zentriert */
export function symbol(kind: ProcKind, w: number, h: number, p: { fill: string; stroke: string; sw: number; dash?: string }): ReactNode {
  const a = { fill: p.fill, stroke: p.stroke, strokeWidth: p.sw, strokeDasharray: p.dash, strokeLinejoin: 'round' as const };
  const x = -w / 2, y = -h / 2;
  if (kind === 'start' || kind === 'end') return <rect x={x} y={y} width={w} height={h} rx={h / 2} {...a} strokeWidth={kind === 'end' ? p.sw + 1.2 : p.sw} />;
  if (kind === 'decision') return <polygon points={`0,${y} ${w / 2},0 0,${h / 2} ${x},0`} {...a} />;
  if (kind === 'doc') { const b = h / 2 - h * 0.14; return <path d={`M${x} ${y}H${w / 2}V${b}Q${w / 4} ${b - h * 0.26} 0 ${b}T${x} ${b}Z`} {...a} />; }
  if (kind === 'data') { const k = Math.min(18, w * 0.1); return <polygon points={`${x + k},${y} ${w / 2},${y} ${w / 2 - k},${h / 2} ${x},${h / 2}`} {...a} />; }
  if (kind === 'sub') { const k = Math.min(12, w * 0.07); return <><rect x={x} y={y} width={w} height={h} rx={3} {...a} /><path d={`M${x + k} ${y}V${h / 2}M${w / 2 - k} ${y}V${h / 2}`} stroke={p.stroke} strokeWidth={p.sw} fill="none" /></>; }
  return <rect x={x} y={y} width={w} height={h} rx={4} {...a} />;
}

/** Text auf Zeilen verteilen (SVG bricht nicht selbst um) */
export function wrap(text: string, max: number, lines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length <= max) cur = (cur + ' ' + w).trim();
    else { if (cur) out.push(cur); cur = w.length > max ? w.slice(0, max - 1) + '…' : w; }
  }
  if (cur) out.push(cur);
  if (out.length > lines) { const cut = out.slice(0, lines); cut[lines - 1] = cut[lines - 1].slice(0, max - 1).replace(/[\s,.;:]+$/, '') + '…'; return cut; }
  return out;
}

/** Dezente Hintergrundfarbe je Rolle – in Diagramm, Legende und Auswahl gleich */
export const ROLE_TINTS = ['#cfe8ff', '#d7f5dd', '#ffe3c2', '#eadcff', '#ffd6e0', '#d0f0ee', '#fff3b0', '#e2e8f0'];
export const roleTint = (flow: ProcFlow, roleId: string) => ROLE_TINTS[Math.max(0, flow.roles.findIndex((r) => r.id === roleId)) % ROLE_TINTS.length];
const KIND_TAG: Partial<Record<ProcKind, string>> = { step: 'PROZESS', sub: 'TEILPROZESS', decision: 'ENTSCHEIDUNG' };

export interface FlowHandlers { /** Klick auf eines der vier RACI-Felder: Auswahl direkt an der Mausposition */ onRaci?: (nodeId: string, row: RaciRow, at: { x: number; y: number }) => void; onSelect?: (id: string) => void; onPlusEdge?: (edgeId: string) => void; onPlusNode?: (nodeId: string, label: ProcEdge['label']) => void }

export function FlowDiagram({ flow, layout, selected, marked, pending, handlers, label, fit }: { flow: ProcFlow; layout?: Layout; selected?: string | null; marked?: Set<string>; pending?: string | null; handlers?: FlowHandlers; label: string; /** ganz in die verfügbare Breite einpassen (kleine Vorschau) */ fit?: boolean }) {
  const L = layout ?? layoutFlow(flow);
  const h = handlers ?? {};
  const edit = !!(h.onPlusEdge || h.onPlusNode);
  const key = (fn: () => void) => (e: { key: string; preventDefault: () => void }) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };
  const plus = (x: number, y: number, id: string, title: string, fn: () => void) => (
    <g key={'p' + id} className="no-print cursor-pointer" role="button" tabIndex={0} aria-label={title} onClick={fn} onKeyDown={key(fn)} data-testid="flow-plus" data-plus={id}>
      <title>{title}</title>
      <circle cx={x} cy={y} r={11} fill={pending === id ? '#ff7a1a' : '#fff'} stroke={pending === id ? '#c2410c' : BRAND} strokeWidth={1.6} />
      <path d={`M${x - 5} ${y}H${x + 5}M${x} ${y - 5}V${y + 5}`} stroke={pending === id ? '#fff' : BRAND} strokeWidth={2} strokeLinecap="round" />
    </g>
  );
  return (
    <svg viewBox={`0 0 ${L.width} ${L.height}`} role="group" aria-label={label} data-testid="flow-svg" style={{ width: '100%', maxWidth: L.width * 1.15, minWidth: fit ? undefined : Math.min(L.width, 520), height: 'auto', display: 'block', margin: '0 auto' }} fontFamily="inherit">
      <defs><marker id="pf-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill={LINE} /></marker></defs>
      {L.unreachable.size > 0 && (() => { const ys = [...L.unreachable].map((id) => L.pos[id].y); return <text x={8} y={Math.min(...ys) - 44} fontSize={11} fontWeight={700} fill={BAD}>Nicht verbunden:</text>; })()}
      {/* Verbindungen */}
      <g fill="none" stroke={LINE} strokeWidth={1.5}>
        {flow.edges.filter((e) => L.pos[e.from] && L.pos[e.to]).map((e) => { const r = routeEdge(flow, L, e); return <path key={e.id} d={'M' + r.pts.map((p) => p.join(' ')).join('L')} markerEnd="url(#pf-arrow)" strokeDasharray={L.back.has(e.id) ? '5 4' : undefined} />; })}
      </g>
      {flow.edges.filter((e) => L.pos[e.from] && L.pos[e.to]).map((e) => {
        const r = routeEdge(flow, L, e);
        const left = r.label[0] < r.pts[0][0];
        return (
          <g key={'l' + e.id}>
            {e.label && <text x={r.label[0]} y={r.label[1]} fontSize={12} fontWeight={700} fill={e.label === 'Ja' ? '#047857' : '#b91c1c'} textAnchor={left ? 'end' : 'start'} stroke="#fff" strokeWidth={3} paintOrder="stroke">{e.label}</text>}
            {h.onPlusEdge && plus(r.plus[0], r.plus[1], e.id, 'Element hier einfügen', () => h.onPlusEdge!(e.id))}
          </g>
        );
      })}
      {/* Elemente */}
      {flow.nodes.map((n) => {
        const p = L.pos[n.id];
        if (!p) return null;
        const sel = selected === n.id, bad = marked?.has(n.id);
        const tag = n.kind === 'step' || n.kind === 'sub' ? KIND_TAG[n.kind] : undefined;
        const lines = wrap(n.title || '(ohne Titel)', n.kind === 'decision' ? 14 : n.kind === 'sub' ? 17 : n.kind === 'step' ? 20 : 22, n.kind === 'start' || n.kind === 'end' ? 2 : 3);
        const fs = 12, lh = 14.5, shift = tag ? 6 : 0;
        const rh = 18, ry = -(RACI_ROWS.length * rh) / 2, rx = p.w / 2;
        const outs = outEdges(flow, n.id);
        const click = h.onSelect ? () => h.onSelect!(n.id) : undefined;
        return (
          <g key={n.id} transform={`translate(${p.x} ${p.y})`} data-testid="flow-node" data-kind={n.kind} data-node={n.id}>
            <g role={click ? 'button' : undefined} tabIndex={click ? 0 : undefined} aria-label={click ? `${L.numbers[n.id] ? L.numbers[n.id] + ' ' : ''}${n.title} bearbeiten` : undefined} aria-pressed={click ? sel : undefined} onClick={click} onKeyDown={click ? key(click) : undefined} className={click ? 'cursor-pointer' : undefined}>
              {symbol(n.kind, p.w, p.h, { fill: sel ? TINT : n.kind === 'start' || n.kind === 'end' ? '#f1f5f9' : '#fff', stroke: bad ? BAD : sel ? BRAND : INK, sw: sel ? 2.6 : bad ? 2 : 1.4, dash: bad && !sel ? '6 3' : undefined })}
              {lines.map((t, i) => <text key={i} x={0} y={(i - (lines.length - 1) / 2) * lh + fs / 3 - (n.kind === 'doc' ? 4 : 0) + shift} fontSize={fs} fontWeight={n.kind === 'start' || n.kind === 'end' ? 700 : 500} fill={n.title ? INK : BAD} textAnchor="middle">{t}</text>)}
              {L.numbers[n.id] && <g transform={`translate(${n.kind === 'decision' ? -p.w / 2 + 16 : -p.w / 2 + 4} ${n.kind === 'decision' ? -p.h / 2 + 10 : -p.h / 2 - 2})`}><rect x={-4} y={-11} width={L.numbers[n.id].length * 7 + 10} height={18} rx={9} fill={BRAND} /><text x={1} y={2} fontSize={10.5} fontWeight={700} fill="#fff">{L.numbers[n.id]}</text></g>}
              {tag && <text x={n.kind === 'sub' ? -p.w / 2 + 16 : -p.w / 2 + 7} y={-p.h / 2 + 22} fontSize={7.5} fontWeight={700} letterSpacing={0.6} fill="#64748b">{tag}</text>}
            </g>
            {/* RACI-Felder: rechts bündig angedockt, von oben nach unten R · A · C · I */}
            {p.rw > 0 && RACI_ROWS.map((row, i) => {
              const roles = flow.roles.filter((r) => inRow(row, n.raci[r.id]));
              const names = roles.map((r) => r.name).join(', ');
              const max = Math.floor((p.rw - 22) / 5.1);
              const shown = !roles.length ? RACI_ROW_LABEL[row] : names.length <= max ? names : roles.map((r) => r.short).join(', ').length <= max ? roles.map((r) => r.short).join(', ') : roles.map((r) => r.short).join(', ').slice(0, max - 1) + '…';
              const need = row === 'R' && !roles.length;
              const open = h.onRaci ? (e: { clientX?: number; clientY?: number; currentTarget: Element }) => { const b = e.currentTarget.getBoundingClientRect(); h.onRaci!(n.id, row, { x: e.clientX || b.left + b.width / 2, y: e.clientY || b.bottom }); } : undefined;
              return (
                <g key={row} transform={`translate(${rx} ${ry + i * rh})`} data-testid="raci-badge" data-row={row} data-filled={roles.length ? '1' : '0'}
                  role={open ? 'button' : undefined} tabIndex={open ? 0 : undefined} className={open ? 'cursor-pointer' : undefined} onClick={open}
                  onKeyDown={open ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); } } : undefined}
                  aria-label={`${n.title}: ${RACI_ROW_LABEL[row]} – ${roles.length ? names : 'noch nicht zugewiesen'}${open ? ', klicken zum Zuweisen' : ''}`}>
                  <title>{`${RACI_ROW_LABEL[row]} (${row}): ${roles.length ? names : 'noch nicht zugewiesen'}`}</title>
                  <rect x={0} y={0} width={p.rw} height={rh} fill={roles.length ? roleTint(flow, roles[0].id) : '#fff'} stroke={need && bad ? BAD : INK} strokeWidth={need && bad ? 1.6 : 1} />
                  {roles.length > 1 && roles.slice(1, 4).map((r, k) => <rect key={r.id} x={p.rw - 7 * (k + 1)} y={0.5} width={7} height={rh - 1} fill={roleTint(flow, r.id)} />)}
                  <text x={5} y={12.5} fontSize={9} fontWeight={800} fill={INK}>{row}</text>
                  <text x={17} y={12.5} fontSize={9.6} fontWeight={roles.length ? 600 : 400} fontStyle={roles.length ? undefined : 'italic'} fill={roles.length ? INK : '#64748b'}>{shown}</text>
                </g>
              );
            })}
            {/* freie Ausgänge */}
            {edit && h.onPlusNode && n.kind !== 'end' && n.kind !== 'decision' && outs.length === 0 && plus(0, p.h / 2 + 22, n.id + '/', 'Nächstes Element anhängen', () => h.onPlusNode!(n.id, ''))}
            {edit && h.onPlusNode && n.kind === 'decision' && !outs.some((e) => e.label === 'Ja') && <>{plus(0, p.h / 2 + 22, n.id + '/Ja', 'Ja-Ausgang: Element anhängen', () => h.onPlusNode!(n.id, 'Ja'))}<text x={16} y={p.h / 2 + 26} fontSize={11} fontWeight={700} fill="#047857">Ja</text></>}
            {edit && h.onPlusNode && n.kind === 'decision' && !outs.some((e) => e.label === 'Nein') && <>{plus(p.w / 2 + p.rw + 24, 0, n.id + '/Nein', 'Nein-Ausgang: Element anhängen', () => h.onPlusNode!(n.id, 'Nein'))}<text x={p.w / 2 + p.rw + 40} y={4} fontSize={11} fontWeight={700} fill="#b91c1c">Nein</text></>}
          </g>
        );
      })}
    </svg>
  );
}

/** Kleines Symbol mit Titel für die Ablauftabelle */
export function MiniSymbol({ kind, title, nr }: { kind: ProcKind; title: string; nr?: string }) {
  const w = 150, h = kind === 'decision' ? 66 : kind === 'start' || kind === 'end' ? 34 : 50;
  const lines = wrap(title || '–', kind === 'decision' ? 14 : 21, kind === 'start' || kind === 'end' ? 2 : 3);
  return (
    <svg viewBox={`${-w / 2 - 4} ${-h / 2 - 4} ${w + 8} ${h + 8}`} width={w + 8} height={h + 8} role="img" aria-label={`${nr ? nr + ' ' : ''}${title}`} style={{ display: 'block', margin: '0 auto', maxWidth: '100%' }}>
      {symbol(kind, w, h, { fill: kind === 'start' || kind === 'end' ? '#f1f5f9' : '#fff', stroke: INK, sw: 1.2 })}
      {lines.map((t, i) => <text key={i} x={0} y={(i - (lines.length - 1) / 2) * 11.5 + 3.4 - (kind === 'doc' ? 3 : 0)} fontSize={9.6} fontWeight={kind === 'start' || kind === 'end' ? 700 : 500} fill={INK} textAnchor="middle">{t}</text>)}
    </svg>
  );
}

/** Ablaufbeschreibung: Symbol, S / D / E und Erläuterung je Element – die Kern-Tabelle des Dokuments */
export function SopTable({ flow, compact }: { flow: ProcFlow; compact?: boolean }) {
  const rows = sopRows(flow);
  const H = 'border border-slate-400 bg-slate-100 px-1.5 py-1 text-left text-[10px] font-bold uppercase tracking-wide text-slate-700';
  const T = 'border border-slate-400 px-1.5 py-1.5 align-top';
  return (
    <div>
      <div className="overflow-x-auto print:overflow-visible">
      <table className={cx('w-full min-w-[560px] border-collapse bg-white text-slate-900', compact ? 'text-[10.5px]' : 'text-[11.5px]')} data-testid="sop-table">
        <thead>
          <tr><th className={cx(H, 'w-9')}>Nr.</th><th className={cx(H, 'w-[170px]')}>Ablauf / Tätigkeit</th><th className={cx(H, 'w-10 text-center')} title="Ausführend (R)">S</th><th className={cx(H, 'w-10 text-center')} title="Verantwortlich (A)">D</th><th className={cx(H, 'w-16 text-center')} title="Mitwirkend (C) / Informiert (I)">E</th><th className={H}>Input / Output / Erläuterungen</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.node.id} className="avoid-break" data-testid="sop-row" data-kind={r.node.kind}>
              <td className={cx(T, 'text-center font-bold')}>{r.nr}</td>
              <td className={cx(T, '!p-1')}><MiniSymbol kind={r.node.kind} title={r.node.title} nr={r.nr} /></td>
              <td className={cx(T, 'text-center font-semibold')}>{r.s}</td>
              <td className={cx(T, 'text-center font-semibold')}>{r.d}</td>
              <td className={cx(T, 'text-center')}>{r.e}</td>
              <td className={T}>
                {r.node.input && <p><b>Input:</b> {r.node.input}</p>}
                {r.node.text && <p className="whitespace-pre-wrap">{r.node.text}</p>}
                {r.node.output && <p><b>Output:</b> {r.node.output}</p>}
                {r.flowText && <p className="mt-0.5 font-semibold text-slate-700">{r.flowText}</p>}
                {!r.node.input && !r.node.text && !r.node.output && !r.flowText && (isActivity(r.node.kind) ? <span className="text-slate-500">–</span> : null)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="mt-1.5 text-[10px] leading-snug text-slate-700" data-testid="sop-legend">
        <b>S</b> = führt aus (R) · <b>D</b> = verantwortet und entscheidet (A, genau eine Stelle) · <b>E</b> = wirkt mit (C) oder wird informiert (I).{' '}
        <b>Rollen:</b> {flow.roles.length ? flow.roles.map((r) => `${r.short} = ${r.name}`).join(' · ') : '–'}
      </p>
    </div>
  );
}

export const FLOW_NODE_W = NODE_W;
