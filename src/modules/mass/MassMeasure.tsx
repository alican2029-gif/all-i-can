'use client';
// Maßprotokoll · Messen auf dem Ist-Scan (AP 2f): Werkzeuge mit Fang, Ergebnis per Klick in die gewählte Maßzeile übernehmen.
// IST + Messweg (Scan, Werkzeug, Punkte, Fang) landen zusammen in der Zeile; CONFORM/NON-CONFORM rechnet die App wie bisher (evalRow).
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { LuArrowRightToLine, LuRuler, LuX } from 'react-icons/lu';
import type { MassIstMeta, MassProtokoll } from '../../types';
import { actP } from '../../lib/pruefStore';
import { apply, inv, type Mat, type Pt } from '../../lib/dxf/geom';
import type { DxfDoc } from '../../lib/dxf/parse';
import { pickCircle, pickEdge, type SnapKind } from '../../lib/dxf/snap';
import { STEPS, TOOL_HELP, TOOL_LABEL, measureAngle, measureCircle, measureCircle3, measureDist, measurePerp, toIstMeta, type Measured, type Tool } from '../../lib/dxf/measure';
import { evalRow, fmtNum } from '../../lib/pruefLogic';
import { toast } from '../../lib/toast';
import { cx } from '../../lib/util';
import { Btn } from '../../components/ui';
import type { ViewApi, ViewerPointer } from '../../components/DxfViewer';
import { IST_RED, SnapMark, snapOn } from './MassScans';
import type { MassScan } from '../../types';

const MEASURE = '#7c3aed';
type Visible = { scan: MassScan; doc: DxfDoc; m: Mat };
interface Pick { p: Pt; kind: SnapKind | 'frei' | 'kante' | 'kreis'; edge?: [Pt, Pt]; circle?: { c: Pt; r: number } }

export interface MeasureStage {
  active: boolean;
  onClick?: (e: ViewerPointer, api: ViewApi) => void;
  onMove?: (e: ViewerPointer | null, api: ViewApi) => void;
  overlay: (api: ViewApi) => ReactNode;
  tools: ReactNode;
  panel: ReactNode;
}

const scaleOf = (m: Mat) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;

export function useMeasureStage(p: MassProtokoll, visible: Visible[], enabled: boolean, sel: string | null, onSel: (id: string) => void): MeasureStage {
  const [tool, setTool] = useState<Tool | null>(null);
  const [scanId, setScanId] = useState<string | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [obtuse, setObtuse] = useState(false);
  const [hover, setHover] = useState<{ world: Pt; kind: Pick['kind']; edge?: [Pt, Pt]; circle?: { c: Pt; r: number } } | null>(null);
  const cur = visible.find((v) => v.scan.id === scanId) ?? visible[0];
  useEffect(() => { if (!enabled) { setTool(null); setPicks([]); } }, [enabled]);
  useEffect(() => { setPicks([]); }, [tool, cur?.scan.id]);

  // Ergebnis aus den gesammelten Punkten
  const result: Measured | null = useMemo(() => {
    if (!tool) return null;
    if (tool === 'dist' && picks.length === 2) return measureDist(picks[0].p, picks[1].p, picks.map((x) => x.kind));
    if (tool === 'perp' && picks.length === 2 && picks[1].edge) return measurePerp(picks[0].p, picks[1].edge[0], picks[1].edge[1], picks[0].kind);
    if ((tool === 'dia' || tool === 'rad') && picks.length === 1 && picks[0].circle) return measureCircle(tool, picks[0].circle.c, picks[0].circle.r, 'kreis');
    if ((tool === 'dia' || tool === 'rad') && picks.length === 3) return measureCircle3(tool, picks[0].p, picks[1].p, picks[2].p);
    if (tool === 'angle' && picks.length === 2 && picks[0].edge && picks[1].edge) return measureAngle(picks[0].edge[0], picks[0].edge[1], picks[1].edge[0], picks[1].edge[1], obtuse);
    return null;
  }, [tool, picks, obtuse]);

  /** was ein Klick an dieser Stelle aufnehmen würde (Scan-Koordinaten) */
  const probe = (world: Pt, api: ViewApi): Pick | null => {
    if (!cur || !tool) return null;
    const local = apply(inv(cur.m), world);
    const tol = api.px(12) / scaleOf(cur.m);
    const wantEdge = tool === 'angle' || (tool === 'perp' && picks.length === 1);
    if (wantEdge) { const e = pickEdge(cur.doc.shapes, local, tol); return e ? { p: local, kind: 'kante', edge: [e.a, e.b] } : null; }
    if ((tool === 'dia' || tool === 'rad') && picks.length === 0) {
      const c = pickCircle(cur.doc.shapes, local, tol);
      if (c) return { p: local, kind: 'kreis', circle: { c: c.c, r: c.r } };
    }
    const s = snapOn(cur.doc, cur.m, world, api);
    return { p: s.local, kind: s.kind };
  };
  const click = (e: ViewerPointer, api: ViewApi) => {
    if (result) { setPicks([]); }
    const pk = probe(e.world, api);
    if (!pk) { toast(tool === 'angle' || tool === 'perp' ? 'Keine gerade Kante unter dem Zeiger.' : 'Nichts gefunden.', 'warn'); return; }
    setPicks((x) => {
      const base = result ? [] : x;
      // Kreis gewählt: ein Klick genügt
      if (pk.circle) return [pk];
      return [...base.filter((q) => !q.circle), pk].slice(0, STEPS[tool!]);
    });
  };
  const move = (e: ViewerPointer | null, api: ViewApi) => {
    if (!e) { setHover(null); return; }
    const pk = probe(e.world, api);
    setHover(pk && cur ? { world: apply(cur.m, pk.p), kind: pk.kind, edge: pk.edge, circle: pk.circle } : null);
  };

  const row = sel ? p.rows.find((r) => r.id === sel) : undefined;
  const transfer = () => {
    if (!result || !row || !cur) return;
    const meta = toIstMeta(result, cur.scan.id) as MassIstMeta;
    const ev = evalRow({ ...row, ist: result.value });
    actP.updateRow(p.id, row.id, { ist: result.value, istMeta: meta, ...(row.gauge ? {} : { gauge: `DXF-Scan ${cur.scan.name}`.slice(0, 120) }) });
    toast(`IST ${fmtNum(result.value, 4)} in Maß Nr. ${row.nr} übernommen${ev.verdict ? ` → ${ev.verdict}` : ''}.`, ev.verdict === 'NON-CONFORM' ? 'warn' : 'ok');
    setPicks([]);
    // nächste offene Zeile vorschlagen
    const next = p.rows.slice().sort((a, b) => a.nr - b.nr).find((r) => r.nr > row.nr && r.ist == null);
    if (next) onSel(next.id);
  };

  const W = (api: ViewApi, q: Pt) => api.toScreen(apply(cur!.m, q));
  const overlay = (api: ViewApi) => !tool || !cur ? null : (
    <g>
      {hover?.edge && (() => { const a = W(api, hover.edge[0]), b = W(api, hover.edge[1]); return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={MEASURE} strokeWidth={4} strokeOpacity={0.35} />; })()}
      {hover?.circle && (() => { const c = W(api, hover.circle.c); return <circle cx={c[0]} cy={c[1]} r={hover.circle.r * api.view.s * scaleOf(cur.m)} fill="none" stroke={MEASURE} strokeWidth={4} strokeOpacity={0.35} />; })()}
      {hover && !hover.edge && !hover.circle && <SnapMark p={api.toScreen(hover.world)} kind={hover.kind as SnapKind | 'frei'} color={MEASURE} />}
      {picks.map((q, i) => {
        if (q.edge) { const a = W(api, q.edge[0]), b = W(api, q.edge[1]); return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={MEASURE} strokeWidth={3} />; }
        if (q.circle) { const c = W(api, q.circle.c); return <circle key={i} cx={c[0]} cy={c[1]} r={q.circle.r * api.view.s * scaleOf(cur.m)} fill="none" stroke={MEASURE} strokeWidth={3} />; }
        const s = W(api, q.p); return <circle key={i} cx={s[0]} cy={s[1]} r={4.5} fill={MEASURE} stroke="#fff" strokeWidth={1.5} />;
      })}
      {result && result.guide.length === 2 && (() => {
        const a = W(api, result.guide[0]), b = W(api, result.guide[1]);
        const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        return (
          <g data-testid="measure-result-mark">
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={MEASURE} strokeWidth={2} strokeDasharray="5 3" />
            <rect x={m[0] + 6} y={m[1] - 22} width={92} height={20} rx={6} fill={MEASURE} />
            <text x={m[0] + 52} y={m[1] - 8} textAnchor="middle" fontSize={12} fontWeight={700} fill="#fff">{fmtNum(result.value, 3)} {result.unit}</text>
          </g>
        );
      })()}
    </g>
  );

  const tools = enabled && visible.length > 0 ? (
    <span className="flex flex-wrap items-center gap-1" role="group" aria-label="Messwerkzeug">
      <LuRuler className="text-violet-700" />
      {(Object.keys(TOOL_LABEL) as Tool[]).map((t) => (
        <button key={t} type="button" onClick={() => setTool(tool === t ? null : t)} aria-pressed={tool === t} data-testid={`tool-${t}`}
          className={cx('min-h-[36px] rounded-full px-3 text-xs font-semibold ring-1', tool === t ? 'bg-violet-700 text-white ring-violet-700' : 'bg-white text-violet-800 ring-violet-200 hover:bg-violet-50')}>{TOOL_LABEL[t]}</button>
      ))}
    </span>
  ) : null;

  const panel = enabled && tool && cur ? (
    <div className="no-print mt-2 flex flex-wrap items-center gap-2 rounded-2xl border-2 border-violet-200 bg-violet-50 p-2.5 text-xs text-violet-950" data-testid="measure-panel">
      <b>{TOOL_LABEL[tool]}:</b> <span>{TOOL_HELP[tool]}</span>
      {visible.length > 1 && (
        <label className="flex items-center gap-1">auf Scan
          <select value={cur.scan.id} onChange={(e) => setScanId(e.target.value)} className="rounded-lg border border-violet-200 px-1.5 py-1 text-xs" data-testid="measure-scan">
            {visible.map((v) => <option key={v.scan.id} value={v.scan.id}>{v.scan.name}{v.scan.sample ? ` (${v.scan.sample})` : ''}</option>)}
          </select></label>
      )}
      {visible.length === 1 && <span className="rounded bg-white px-1.5 py-0.5" style={{ color: IST_RED }}>{cur.scan.name}</span>}
      {tool === 'angle' && <label className="flex items-center gap-1"><input type="checkbox" checked={obtuse} onChange={(e) => setObtuse(e.target.checked)} /> stumpfer Winkel</label>}
      <span className="ml-auto flex flex-wrap items-center gap-2">
        {result
          ? <span className="rounded-lg bg-white px-2 py-1 font-mono text-sm font-bold text-violet-900" data-testid="measure-value">{fmtNum(result.value, 4)} {result.unit}</span>
          : <span className="text-violet-700">{picks.length}/{tool === 'dia' || tool === 'rad' ? '1 Kreis oder 3 Punkte' : STEPS[tool]} gewählt</span>}
        <Btn small variant="success" icon={<LuArrowRightToLine />} disabled={!result || !row} onClick={transfer} data-testid="measure-transfer"
          title={row ? undefined : 'Zuerst Maßzeile oder Ballon wählen'}>{row ? `In Zeile ${row.nr} übernehmen` : 'Zeile/Ballon wählen'}</Btn>
        <Btn small variant="secondary" icon={<LuX />} onClick={() => { setTool(null); setPicks([]); }}>Beenden</Btn>
      </span>
      {row && result && <span className="w-full text-[11px] text-violet-800">Zeile {row.nr} „{row.feature || '–'}“ · SOLL {fmtNum(row.nominal)} · Toleranz {fmtNum(row.plus)} / {fmtNum(row.minus)}{(() => { const ev = evalRow({ ...row, ist: result.value }); return ev.verdict ? ` → ${ev.verdict}` : ''; })()}</span>}
    </div>
  ) : null;

  return { active: enabled && !!tool && !!cur, onClick: enabled && tool && cur ? click : undefined, onMove: enabled && tool && cur ? move : undefined, overlay, tools, panel };
}
