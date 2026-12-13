// Regelkarten und Streudiagramme (B6, #/dashboard/regelkarten): Auswertung der Messwerte aus den Prüfkarten an der Maschine.
// Nur lesend – es wird nichts gespeichert. Rechenregeln in ../lib/spcLogic.
import { useMemo, useState, type ReactNode } from 'react';
import { LuArrowLeft, LuChartLine, LuChartScatter } from 'react-icons/lu';
import { Card, Empty, Notice } from '../components/ui';
import { Link } from '../lib/router';
import { chartState, controlChart, correlation, merkmale, MIN_N, MIN_PAIRS, pairs, RULE_LABEL, seriesOf, strength, type Chart } from '../lib/spcLogic';
import { useStore } from '../lib/store';
import { cx, fmtDateTime } from '../lib/util';
import type { PkRecord } from '../types';

const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';
const LINE = '#006b78';
const BAD = '#b91c1c';
const W = 720;
const PAD = { l: 56, r: 56, t: 10, b: 20 };
const num = (v: number, d = 3) => new Intl.NumberFormat('de-AT', { maximumFractionDigits: d }).format(v);
const STATE = {
  gruen: { cls: 'border-emerald-300 bg-emerald-50 text-emerald-900', text: 'Grün: keine Auffälligkeit' },
  gelb: { cls: 'border-amber-300 bg-amber-50 text-amber-900', text: 'Gelb: auffälliges Muster – Ursache prüfen' },
  rot: { cls: 'border-red-300 bg-red-50 text-red-900', text: 'Rot: Werte außerhalb der Grenzen – handeln' },
};

function scale(min: number, max: number, from: number, to: number) {
  const span = max - min || Math.abs(max) || 1;
  const lo = min - span * 0.08, hi = max + span * 0.08;
  return { at: (v: number) => from + ((v - lo) / (hi - lo)) * (to - from), ticks: [0, 1, 2, 3, 4].map((i) => lo + ((hi - lo) * i) / 4) };
}

interface Line { v: number; label: string; color: string; dash?: string }
function Series({ title, values, lines, bad, tip, height }: { title: string; values: (number | null)[]; lines: Line[]; bad: boolean[]; tip: (i: number) => string; height: number }) {
  const known = values.filter((v): v is number => v !== null);
  const y = scale(Math.min(...known, ...lines.map((l) => l.v)), Math.max(...known, ...lines.map((l) => l.v)), height - PAD.b, PAD.t);
  const x = (i: number) => PAD.l + (values.length > 1 ? (i / (values.length - 1)) * (W - PAD.l - PAD.r) : 0);
  // Beschriftungen nahe beieinander liegender Linien auseinanderschieben
  const labelY = new Map<string, number>();
  [...lines].sort((a, b) => y.at(a.v) - y.at(b.v)).reduce((prev, l) => { const at = Math.max(y.at(l.v) + 4, prev + 12); labelY.set(l.label, at); return at; }, -Infinity);
  const path = values.map((v, i) => (v === null ? '' : `${i && values[i - 1] !== null ? 'L' : 'M'}${x(i)},${y.at(v)}`)).join('');
  const r = values.length > 80 ? 2.5 : 4;
  return (
    <figure>
      <figcaption className="text-xs font-bold text-slate-700">{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label={`${title}: ${known.length} Werte, ${bad.filter(Boolean).length} auffällig`}>
        {y.ticks.map((t) => <g key={t}><line x1={PAD.l} x2={W - PAD.r} y1={y.at(t)} y2={y.at(t)} stroke="#e2e8f0" /><text x={PAD.l - 6} y={y.at(t) + 4} textAnchor="end" fontSize="11" fill="#475569">{num(t)}</text></g>)}
        {lines.map((l) => <g key={l.label}><line x1={PAD.l} x2={W - PAD.r} y1={y.at(l.v)} y2={y.at(l.v)} stroke={l.color} strokeWidth="1.5" strokeDasharray={l.dash} /><text x={W - PAD.r + 4} y={labelY.get(l.label)} fontSize="11" fill="#334155">{l.label}</text></g>)}
        <path d={path} fill="none" stroke={LINE} strokeWidth="2" />
        {values.map((v, i) => v === null ? null : (
          <g key={i}>
            {bad[i] ? <rect x={x(i) - r} y={y.at(v) - r} width={2 * r} height={2 * r} transform={`rotate(45 ${x(i)} ${y.at(v)})`} fill={BAD} stroke="#fff" strokeWidth="1.5" />
              : <circle cx={x(i)} cy={y.at(v)} r={r} fill={LINE} stroke="#fff" strokeWidth="1.5" />}
            <circle cx={x(i)} cy={y.at(v)} r={10} fill="transparent"><title>{tip(i)}</title></circle>
          </g>
        ))}
        <text x={PAD.l} y={height - 4} fontSize="11" fill="#475569">ältester Wert</text>
        <text x={W - PAD.r} y={height - 4} textAnchor="end" fontSize="11" fill="#475569">neuester Wert</text>
      </svg>
    </figure>
  );
}

function ControlChartView({ c, series, unit }: { c: Chart; series: PkRecord[]; unit: string }) {
  const state = chartState(c);
  const found = c.flags.map((f, i) => ({ f, i })).filter((x) => x.f.length).reverse();
  const tol: Line[] = [
    ...(c.osg !== null ? [{ v: c.osg, label: 'OSG', color: BAD, dash: '2 3' }] : []),
    ...(c.usg !== null ? [{ v: c.usg, label: 'USG', color: BAD, dash: '2 3' }] : []),
  ];
  const tip = (i: number) => `${fmtDateTime(series[i].at)} · ${num(c.values[i])} ${unit} · ${series[i].by}${c.flags[i].length ? ` · ${c.flags[i].map((f) => RULE_LABEL[f]).join(', ')}` : ''}`;
  const stats: [string, ReactNode][] = [
    ['Werte', c.n], ['Mittelwert', `${num(c.mean)} ${unit}`], ['σ (aus MR̄)', num(c.sigma, 4)], ['OEG / UEG', `${num(c.ucl)} / ${num(c.lcl)}`],
    ['Cp', c.cp === null ? '–' : num(c.cp, 2)], ['Cpk', c.cpk === null ? '–' : num(c.cpk, 2)],
  ];
  return (
    <div className="space-y-3" data-testid="spc-chart">
      <p className={cx('rounded-xl border px-3 py-2 text-sm font-bold', STATE[state].cls)} data-testid="spc-state">{STATE[state].text}</p>
      {c.provisional && <Notice kind="info">Erst {c.n} von {MIN_N} Werten: Die Eingriffsgrenzen sind vorläufig, Cp/Cpk werden noch nicht berechnet.</Notice>}
      {c.tolChanged && <Notice kind="warn">Die Toleranz wurde im Zeitraum geändert. Gezeigt ist die neueste; jeder Wert wird gegen seine damalige Toleranz geprüft. Cp/Cpk entfallen.</Notice>}
      <dl className="grid grid-cols-3 gap-2 sm:grid-cols-6">{stats.map(([k, v]) => <div key={k} className="rounded-xl bg-slate-50 px-2 py-1.5"><dt className="text-[11px] font-semibold text-slate-600">{k}</dt><dd className="text-sm font-bold text-slate-900">{v}</dd></div>)}</dl>
      <Series title={`Einzelwerte (x) in ${unit}`} height={260} values={c.values} bad={c.flags.map((f) => f.some((x) => x !== 'sprung'))} tip={tip}
        lines={[{ v: c.ucl, label: 'OEG', color: '#475569', dash: '6 4' }, { v: c.mean, label: 'x̄', color: '#475569' }, { v: c.lcl, label: 'UEG', color: '#475569', dash: '6 4' }, ...tol]} />
      <Series title={`Gleitende Spannweite (mR) in ${unit}`} height={150} values={c.ranges} bad={c.flags.map((f) => f.includes('sprung'))} tip={(i) => `${fmtDateTime(series[i].at)} · Spannweite ${num(c.ranges[i] ?? 0)} ${unit}`}
        lines={[{ v: c.mrUcl, label: 'OEG', color: '#475569', dash: '6 4' }, { v: c.mrBar, label: 'MR̄', color: '#475569' }]} />
      <p className="text-xs text-slate-600">Blauer Punkt: unauffällig. Rote Raute: auffällig. Gestrichelt grau: Eingriffsgrenzen (OEG/UEG). Gepunktet rot: Toleranz (OSG/USG).</p>
      {found.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm" data-testid="spc-findings">{found.slice(0, 20).map(({ f, i }) => <li key={series[i].id} className="py-1.5"><b>{fmtDateTime(series[i].at)}</b> · {num(c.values[i])} {unit} · {f.map((x) => RULE_LABEL[x]).join(', ')}</li>)}</ul>
      )}
      <details><summary className="cursor-pointer text-sm font-semibold text-slate-800">Werte als Tabelle</summary>
        <table className="mt-2 w-full text-xs"><thead><tr className="text-left text-slate-600"><th>Zeit</th><th>Wert</th><th>Maschine</th><th>Charge</th><th>Geprüft von</th></tr></thead>
          <tbody>{series.slice().reverse().slice(0, 200).map((r) => <tr key={r.id} className="border-t border-slate-100"><td>{fmtDateTime(r.at)}</td><td>{num(r.value as number)} {r.einheit}</td><td>{r.machine}</td><td>{r.batch || '–'}</td><td>{r.by}</td></tr>)}</tbody></table>
      </details>
    </div>
  );
}

function Scatter({ points, xLabel, yLabel }: { points: { x: number; y: number; at: string }[]; xLabel: string; yLabel: string }) {
  const H = 320;
  const x = scale(Math.min(...points.map((p) => p.x)), Math.max(...points.map((p) => p.x)), PAD.l, W - PAD.r);
  const y = scale(Math.min(...points.map((p) => p.y)), Math.max(...points.map((p) => p.y)), H - 36, PAD.t);
  const c = correlation(points.map((p) => ({ ...p })));
  const xs = points.map((p) => p.x);
  return (
    <div className="space-y-2" data-testid="spc-scatter">
      <p className="text-sm text-slate-900" data-testid="spc-r">{c ? <><b>r = {num(c.r, 2)}</b> · {strength(c.r)} · {c.n} Wertepaare</> : 'r nicht berechenbar (mindestens 3 Paare mit streuenden Werten).'}</p>
      {points.length < MIN_PAIRS && <Notice kind="info">Weniger als {MIN_PAIRS} Wertepaare: Die Aussage ist noch unsicher.</Notice>}
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Streudiagramm ${yLabel} über ${xLabel}, ${points.length} Paare`}>
        {y.ticks.map((t) => <g key={t}><line x1={PAD.l} x2={W - PAD.r} y1={y.at(t)} y2={y.at(t)} stroke="#e2e8f0" /><text x={PAD.l - 6} y={y.at(t) + 4} textAnchor="end" fontSize="11" fill="#475569">{num(t)}</text></g>)}
        {x.ticks.map((t) => <text key={t} x={x.at(t)} y={H - 20} textAnchor="middle" fontSize="11" fill="#475569">{num(t)}</text>)}
        {c && <line x1={x.at(Math.min(...xs))} y1={y.at(c.intercept + c.slope * Math.min(...xs))} x2={x.at(Math.max(...xs))} y2={y.at(c.intercept + c.slope * Math.max(...xs))} stroke="#475569" strokeWidth="2" strokeDasharray="6 4" />}
        {points.map((p, i) => <g key={i}><circle cx={x.at(p.x)} cy={y.at(p.y)} r="5" fill={LINE} fillOpacity="0.8" stroke="#fff" strokeWidth="1.5" /><circle cx={x.at(p.x)} cy={y.at(p.y)} r="10" fill="transparent"><title>{`${fmtDateTime(p.at)} · x ${num(p.x)} · y ${num(p.y)}`}</title></circle></g>)}
        <text x={(W + PAD.l - PAD.r) / 2} y={H - 4} textAnchor="middle" fontSize="12" fill="#334155">{xLabel}</text>
      </svg>
      <p className="text-xs text-slate-600">Senkrecht: {yLabel}. Gestrichelt: Ausgleichsgerade. Ein Zusammenhang belegt noch keine Ursache.</p>
      <details><summary className="cursor-pointer text-sm font-semibold text-slate-800">Wertepaare als Tabelle</summary>
        <table className="mt-2 w-full text-xs"><thead><tr className="text-left text-slate-600"><th>Zeit</th><th>x</th><th>y</th></tr></thead><tbody>{points.slice().reverse().slice(0, 200).map((p, i) => <tr key={i} className="border-t border-slate-100"><td>{fmtDateTime(p.at)}</td><td>{num(p.x)}</td><td>{num(p.y)}</td></tr>)}</tbody></table>
      </details>
    </div>
  );
}

export function RegelkartenPage() {
  const records = useStore((s) => s.pkRecords) ?? [];
  const list = useMemo(() => merkmale(records), [records]);
  const [key, setKey] = useState('');
  const [other, setOther] = useState('');
  const [machine, setMachine] = useState('');
  const sel = list.find((m) => m.key === key) ?? list.slice().sort((a, b) => b.n - a.n)[0];
  const machines = useMemo(() => (sel ? [...new Set(seriesOf(records, sel.key).map((r) => r.machine).filter(Boolean))].sort() : []), [records, sel]);
  const m = machines.includes(machine) ? machine : '';
  const series = sel ? seriesOf(records, sel.key, m) : [];
  const chart = controlChart(series);
  const partners = sel ? list.filter((x) => x.dokId === sel.dokId && x.key !== sel.key) : [];
  const partner = partners.find((x) => x.key === other) ?? partners[0];
  const points = sel && partner ? pairs(records, sel.key, partner.key, m) : [];
  return (
    <div className="space-y-4">
      <Link to="/dashboard" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"><LuArrowLeft /> Kennzahlen</Link>
      <header><h1 className="text-2xl font-extrabold text-slate-900">Regelkarten & Streudiagramme</h1><p className="text-sm text-slate-600">Messwerte aus den Prüfkarten an der Maschine.</p></header>
      <Notice kind="info">1. Merkmal wählen. 2. Ampel lesen: Rot heißt Wert außerhalb der Grenzen, Gelb heißt Muster (7 Werte auf einer Seite oder in eine Richtung). 3. Für Zusammenhänge ein zweites Merkmal derselben Prüfkarte wählen.</Notice>
      {records.length >= 5000 && <Notice kind="warn">Ausgewertet werden die neuesten 5.000 Prüfergebnisse der Firma; ältere sind hier nicht enthalten.</Notice>}
      {!sel ? <Empty>Noch keine Messwerte. Sie entstehen, sobald an der Maschine messbare Merkmale einer Prüfkarte geprüft werden.</Empty> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className={lbl}>Merkmal</span><select className={inp} value={sel.key} onChange={(e) => setKey(e.target.value)} data-testid="spc-merkmal">{list.map((x) => <option key={x.key} value={x.key}>{x.label} ({x.n} Werte)</option>)}</select></label>
            <label><span className={lbl}>Maschine / Arbeitsplatz</span><select className={inp} value={m} onChange={(e) => setMachine(e.target.value)} data-testid="spc-machine"><option value="">alle</option>{machines.map((x) => <option key={x}>{x}</option>)}</select></label>
          </div>
          <Card title="Regelkarte (x-mR)" icon={<LuChartLine />}>
            {chart ? <ControlChartView c={chart} series={series} unit={series[series.length - 1].einheit} /> : <Empty>Für eine Regelkarte sind mindestens 2 Messwerte nötig.</Empty>}
          </Card>
          <Card title="Streudiagramm" icon={<LuChartScatter />}>
            {!partner ? <Empty>Diese Prüfkarte hat kein zweites messbares Merkmal mit Werten.</Empty> : (
              <div className="space-y-3">
                <label><span className={lbl}>Zweites Merkmal (senkrecht)</span><select className={inp} value={partner.key} onChange={(e) => setOther(e.target.value)} data-testid="spc-partner">{partners.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></label>
                {points.length >= 2 ? <Scatter points={points} xLabel={sel.label} yLabel={partner.label} /> : <Empty>Noch keine Wertepaare: Beide Merkmale müssen in derselben Prüfung erfasst werden.</Empty>}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
