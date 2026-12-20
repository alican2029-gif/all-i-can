// Digitale Fehlersammelkarte & Trend-Analyse (Read-Only): Heatmap Fehlerart × Tag/Schicht/Ort, Sparklines (14 Tage),
// Anomalie-Warnungen gegen den 30-Tage-Schnitt. Keine Eingabe – alle Zahlen kommen aus der Fehleraufnahme.
import { officialState } from '../lib/firstReviewLogic';
import { useEffect, useMemo, useState } from 'react';
import { LuArrowDownRight, LuArrowRight, LuArrowUpRight, LuCircleCheck, LuExternalLink, LuGrid3X3, LuSparkles, LuTriangleAlert, LuUsers } from 'react-icons/lu';
import type { Defect } from '../types';
import { useStore } from '../lib/store';
import { canAccess } from '../lib/perm';
import { Link } from '../lib/router';
import { cx, fmtDateTime, todayISO } from '../lib/util';
import {
  shiftLabel, adviceFor, anomalies, buildMatrix, dayShift, fmt1, heatLevel, mockRows, rowsFromDefects,
  type FskAlert, type FskCols, type FskLine, type FskMeasure, type FskOpts, type FskRow,
} from '../lib/fskLogic';
import { ToolFrame } from '../components/ToolFrame';
import { Card, Dialog, Empty } from '../components/ui';
import { defectLocLabel, defectTypeLabel, isCustomerLoc, restTypeLabel } from '../lib/picklists';
import { activeShifts, crossesMidnight, shiftSub } from '../lib/shifts';

const STEPS: [string, string, string] = [
  'Die digitale Strichliste: Welche Fehler häufen sich wann und wo? Häufungen leuchten rot, die Kurve zeigt den Trend der letzten 14 Tage.',
  'Nichts – hier wird nur ausgewertet. Jede Fehlermeldung aus der Fehleraufnahme zählt automatisch mit. Oben Ansicht, Zeitraum und Herkunft wählen; ein Klick auf eine Zelle zeigt die Meldungen dahinter.',
  'Steigt eine Fehlerart diese Woche um mehr als 50 % über den Durchschnitt der 30 Tage davor (mind. 3 Fälle), erscheint oben eine Trend-Warnung mit Empfehlung. Die Daten werden dabei nicht verändert.',
];
/** Feste Klassen, damit Tailwind sie erzeugt: 0 = leer, 1–6 = red-100 … red-600 */
const HEAT = ['bg-white text-slate-400', 'bg-red-100 text-red-950', 'bg-red-200 text-red-950', 'bg-red-300 text-red-950', 'bg-red-400 text-slate-950', 'bg-red-500 text-slate-950', 'bg-red-600 text-white'];
const PREF = 'allican.fsk';
type Prefs = Omit<FskOpts, 'today'>;
const readPrefs = (): Prefs => { try { return { cols: 'tage', range: 7, measure: 'meldungen', origin: 'intern', ...JSON.parse(localStorage.getItem(PREF) || '{}') }; } catch { return { cols: 'tage', range: 7, measure: 'meldungen', origin: 'intern' }; } };

export function FehlersammelkartePage() {
  const defects = useStore((s) => officialState(s).defects);
  const role = useStore((s) => s.role);
  const shifts = useStore((s) => s.shifts); // Schichten geändert → neu gruppieren
  const today = todayISO();
  const real = useMemo(() => rowsFromDefects(defects), [defects, shifts]); // eslint-disable-line react-hooks/exhaustive-deps
  const real37 = real.filter((r) => r.day >= addDays(today, -36)).reduce((a, r) => a + r.n, 0);
  const [demo, setDemo] = useState(real37 < 15);
  const rows = useMemo(() => (demo ? mockRows(today) : real), [demo, real, today, shifts]); // eslint-disable-line react-hooks/exhaustive-deps
  const [p, setP] = useState<Prefs>(readPrefs);
  useEffect(() => { try { localStorage.setItem(PREF, JSON.stringify(p)); } catch { /* egal */ } }, [p]);
  const o: FskOpts = { ...p, today };
  const m = useMemo(() => buildMatrix(rows, o), [rows, p.cols, p.range, p.measure, p.origin, today, shifts]); // eslint-disable-line react-hooks/exhaustive-deps
  const alerts = useMemo(() => anomalies(rows, o), [rows, p.measure, p.origin, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const [mark, setMark] = useState<string | null>(null);
  const [cell, setCell] = useState<{ type: string; col: number } | null>(null);
  const crit = alerts.filter((a) => a.level === 'kritisch').length;
  const unit = p.measure === 'stueck' ? 'Stück' : 'Meldungen';

  return (
    <ToolFrame title="Fehlersammelkarte" icon={<LuGrid3X3 />} subtitle="Häufungen und Trends aus allen Fehlermeldungen – nur Auswertung, keine Eingabe" steps={STEPS} onExport={() => window.print()}
      status={crit ? 'offen' : alerts.length ? 'in_pruefung' : 'freigegeben'} statusLabel={alerts.length ? `${alerts.length} Trend-Warnung${alerts.length === 1 ? '' : 'en'}` : 'unauffällig'}
      ai={<FskAi alerts={alerts} rows={rows} o={o} share={sonstigesShare(m.lines)} />}>
      {demo && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-dashed border-violet-300 bg-violet-50 px-4 py-3 text-sm text-violet-950" data-testid="fsk-demo">
          <b>Beispieldaten</b><span className="flex-1">Simulierter Produktionsmonat mit einem Ausreißer – nicht Ihre Meldungen, wird nicht gespeichert.{real37 < 15 ? ` (Bisher nur ${real37} echte Meldungen in 37 Tagen.)` : ''}</span>
          <button type="button" onClick={() => setDemo(false)} className="rounded-full bg-white px-3 py-1 font-semibold text-violet-900 ring-1 ring-violet-300 hover:bg-violet-100" data-testid="fsk-real">Echte Daten zeigen</button>
        </div>
      )}

      {/* ---------- 3. Smart Alerts ---------- */}
      <section aria-label="Trend-Warnungen" data-testid="fsk-alerts">
        {alerts.length === 0 ? (
          <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900"><LuCircleCheck className="shrink-0 text-2xl" aria-hidden /><div><b>Keine Trend-Warnung.</b> Keine Fehlerart liegt diese Woche mehr als 50 % über ihrem 30-Tage-Schnitt.</div></div>
        ) : (
          <ul className="space-y-2">
            {alerts.map((a) => (
              <li key={a.id} className={cx('rounded-2xl border-l-[6px] px-4 py-3 shadow-sm', a.level === 'kritisch' ? 'border-red-600 bg-red-50' : 'border-amber-400 bg-amber-50')} data-testid="fsk-alert" data-level={a.level}>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                  <LuTriangleAlert className={cx('mt-0.5 shrink-0 text-2xl', a.level === 'kritisch' ? 'text-red-700' : 'text-amber-700')} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-950"><span aria-hidden>⚠️ </span>{a.kind === 'tag' ? 'Ausreißer heute' : a.kind === 'neu' ? 'Neue Häufung' : 'Trend-Warnung'}: {a.text}</div>
                    <div className="mt-1 text-sm text-slate-800"><span className="mr-1.5 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Hinweis</span>{adviceFor(a, rows, o)}</div>
                  </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1.5 pl-9 sm:pl-0">
                    <button type="button" onClick={() => { setMark(a.type); document.getElementById(rowId(a.type))?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }} className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50" data-testid="fsk-alert-show">In der Karte zeigen</button>
                    {canAccess(role, 'sfm') && <Link to="/sfm" className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50"><LuUsers aria-hidden /> Shopfloor</Link>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---------- Steuerung ---------- */}
      <Card>
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3" data-testid="fsk-controls">
          <Seg label="Spalten" value={p.cols} onChange={(v) => setP({ ...p, cols: v as FskCols })} opts={[['tage', 'Tage'], ['schicht', 'Schichten'], ['ort', 'Fehlerorte']]} testid="fsk-cols" />
          <Seg label="Zeitraum" value={String(p.range)} onChange={(v) => setP({ ...p, range: Number(v) as 7 | 14 | 30 })} opts={[['7', '7 Tage'], ['14', '14 Tage'], ['30', '30 Tage']]} testid="fsk-range" />
          <Seg label="Zählen" value={p.measure} onChange={(v) => setP({ ...p, measure: v as FskMeasure })} opts={[['meldungen', 'Meldungen'], ['stueck', 'Stück']]} testid="fsk-measure" />
          <Seg label="Herkunft" value={p.origin} onChange={(v) => setP({ ...p, origin: v as Prefs['origin'] })} opts={[['intern', 'Produktion / WE'], ['reklamation', 'Reklamationen'], ['alle', 'Alle']]} testid="fsk-origin" />
          {!demo && <button type="button" onClick={() => setDemo(true)} className="ml-auto text-xs font-semibold text-violet-800 underline" data-testid="fsk-demo-on">Beispieldaten ansehen</button>}
        </div>
      </Card>

      {/* ---------- 1. Heatmap + 2. Sparklines ---------- */}
      <Card title={<>Fehler-Matrix · {m.total} {unit}</>} icon={<LuGrid3X3 />} right={<HeatLegend max={m.max} />}>
        {m.lines.length === 0 ? <Empty>Im gewählten Zeitraum keine Fehlermeldungen.</Empty> : (
          <div className="-mx-1 overflow-x-auto px-1" data-testid="fsk-matrix">
            <table className="w-full border-separate border-spacing-[3px] text-sm">
              <caption className="sr-only">Anzahl {unit} je Fehlerart und {p.cols === 'tage' ? 'Tag' : p.cols === 'schicht' ? 'Schicht' : 'Fehlerort'}, mit Trend der letzten 14 Tage</caption>
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 z-10 min-w-[180px] bg-white px-2 py-1 text-left align-bottom text-xs font-semibold text-slate-600">Fehlerart <span className="font-normal">· Trend 14 Tage</span></th>
                  {m.cols.map((c) => (
                    <th key={c.key} scope="col" className={cx('min-w-[38px] rounded-lg px-0.5 py-1 text-center align-bottom text-xs', c.today ? 'bg-brand-50 text-brand-900' : 'text-slate-700')}>
                      <div className="font-bold">{c.label}</div><div className="font-normal text-[10px] text-slate-600">{c.sub}{c.today ? ' · heute' : ''}</div>
                    </th>
                  ))}
                  <th scope="col" className="px-1 text-right text-xs font-semibold text-slate-600">Σ</th>
                </tr>
              </thead>
              <tbody>
                {m.lines.map((l) => (
                  <tr key={l.type} id={rowId(l.type)} className={cx(mark === l.type && 'outline outline-2 outline-offset-1 outline-red-600')} data-testid="fsk-row" data-type={l.type}>
                    <th scope="row" className="sticky left-0 z-10 bg-white px-2 py-1 text-left font-normal">
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate font-semibold text-slate-900" title={l.type}>{l.type}{alerts.some((a) => a.type === l.type) && <LuTriangleAlert className="ml-1 inline text-red-600" aria-label="Trend-Warnung" />}</span>
                        <Sparkline l={l} />
                      </div>
                    </th>
                    {l.cells.map((v, i) => {
                      const lv = heatLevel(v, m.max);
                      return (
                        <td key={i} className="p-0">
                          <button type="button" disabled={!v} onClick={() => setCell({ type: l.type, col: i })} className={cx('h-10 w-full min-w-[38px] rounded-lg text-center text-sm font-bold tabular-nums transition disabled:cursor-default', HEAT[lv], v ? 'hover:ring-2 hover:ring-slate-900' : 'ring-1 ring-inset ring-slate-100', m.cols[i].today && !v && 'bg-brand-50/60')}
                            aria-label={`${l.type}, ${m.cols[i].label} ${m.cols[i].sub}: ${v} ${unit}`} data-level={lv} data-testid="fsk-cell">{v || '·'}</button>
                        </td>
                      );
                    })}
                    <td className="px-2 text-right font-bold tabular-nums text-slate-900">{l.total}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" className="sticky left-0 z-10 bg-white px-2 pt-2 text-left text-xs font-semibold text-slate-600">Summe</th>
                  {m.colTotals.map((v, i) => <td key={i} className="pt-2 text-center text-xs font-bold tabular-nums text-slate-700">{v}</td>)}
                  <td className="px-2 pt-2 text-right font-extrabold tabular-nums">{m.total}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="mt-3 text-[11px] text-slate-600">Farbe relativ zur größten Zelle der Ansicht. Schichten: {activeShifts().map((x) => `${x.name} ${shiftSub(x).replace(' Uhr', '')}`).join(', ')} Uhr{activeShifts().some(crossesMidnight) ? ' (nach Mitternacht zählt zum Tag des Schichtbeginns)' : ''} – einstellbar unter <Link to="/auswahllisten/schichten" className="underline">Auswahllisten → Schichten</Link>. Grundlage: {demo ? 'Beispieldaten' : 'alle Meldungen der Fehleraufnahme'}, Zeitraum {fmtD(m.from)}–{fmtD(m.to)}.</p>
      </Card>

      {cell && <CellDialog type={cell.type} col={m.cols[cell.col]} cols={p.cols} value={m.lines.find((l) => l.type === cell.type)?.cells[cell.col] ?? 0} unit={unit} demo={demo} defects={defects} o={o} rows={rows} onClose={() => setCell(null)} />}
    </ToolFrame>
  );
}

const rowId = (t: string) => `fsk-${t.replace(/[^a-z0-9]+/gi, '-')}`;
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtD = (iso: string) => iso.split('-').reverse().join('.');
const sonstigesShare = (lines: FskLine[]) => { const t = lines.reduce((a, l) => a + l.total, 0); const s = lines.find((l) => l.type === restTypeLabel())?.total ?? 0; return t ? s / t : 0; };

function Seg({ label, value, onChange, opts, testid }: { label: string; value: string; onChange: (v: string) => void; opts: [string, string][]; testid: string }) {
  return (
    <div><div className="mb-1 text-xs font-semibold text-slate-700">{label}</div>
      <div className="inline-flex rounded-full bg-slate-100 p-0.5" role="radiogroup" aria-label={label} data-testid={testid}>
        {opts.map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)} className={cx('rounded-full px-3 py-1.5 text-sm font-semibold transition', value === k ? 'bg-white text-brand-800 shadow' : 'text-slate-700 hover:text-slate-900')} data-value={k}>{t}</button>)}
      </div>
    </div>
  );
}

function HeatLegend({ max }: { max: number }) {
  return (
    <div className="hidden items-center gap-1 text-[10px] text-slate-600 sm:flex" aria-label="Farbskala">
      <span>wenig</span>{HEAT.slice(1).map((c, i) => <i key={i} className={cx('h-3 w-5 rounded', c.split(' ')[0])} aria-hidden />)}<span>viel{max ? ` (${max})` : ''}</span>
    </div>
  );
}

/** Kleine Trendkurve der letzten 14 Tage (SVG, ohne Bibliothek) */
function Sparkline({ l }: { l: FskLine }) {
  const W = 64, H = 22, mx = Math.max(1, ...l.spark);
  const pts = l.spark.map((v, i) => [(i / (l.spark.length - 1)) * (W - 4) + 2, H - 2 - (v / mx) * (H - 4)] as const);
  const col = l.trend === 'steigend' ? '#dc2626' : l.trend === 'fallend' ? '#059669' : '#64748b';
  const Arrow = l.trend === 'steigend' ? LuArrowUpRight : l.trend === 'fallend' ? LuArrowDownRight : LuArrowRight;
  const last = pts[pts.length - 1];
  return (
    <span className="inline-flex shrink-0 items-center gap-1" title={`Trend 14 Tage: ${l.trend} (${l.spark.join(', ')})`} data-trend={l.trend} data-testid="fsk-spark">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
        <polyline points={`2,${H - 2} ${pts.map((p) => p.join(',')).join(' ')} ${W - 2},${H - 2}`} fill={col} fillOpacity={0.08} stroke="none" />
        <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={col} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={last[0]} cy={last[1]} r={2.4} fill={col} />
      </svg>
      <Arrow className="text-base" style={{ color: col }} aria-label={`Trend ${l.trend}`} />
    </span>
  );
}

/** Drill-down: welche Meldungen stecken in der Zelle? (Read-Only, Link zur Meldung) */
function CellDialog({ type, col, cols, value, unit, demo, defects, o, rows, onClose }: { type: string; col: { key: string; label: string; sub: string }; cols: FskCols; value: number; unit: string; demo: boolean; defects: Defect[]; o: FskOpts; rows: FskRow[]; onClose: () => void }) {
  const today = o.today ?? todayISO();
  const from = addDays(today, -(o.range - 1));
  const hit = (d: Defect) => {
    if (defectTypeLabel(d) !== type) return false;
    const { day, shift } = dayShift(d.createdAt);
    const origin = d.origin === 'reklamation' || isCustomerLoc(d) ? 'reklamation' : 'intern';
    if (o.origin !== 'alle' && origin !== o.origin) return false;
    if (day < from || day > today) return false;
    return cols === 'tage' ? day === col.key : cols === 'schicht' ? shift === col.key : (defectLocLabel(d) || '–') === col.key;
  };
  const list = demo ? [] : defects.filter(hit).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const demoRows = demo ? rows.filter((r) => r.type === type && r.day >= from && r.day <= today && (cols === 'tage' ? r.day === col.key : cols === 'schicht' ? r.shift === col.key : r.location === col.key)) : [];
  const by = (k: 'location' | 'shift') => { const m = new Map<string, number>(); demoRows.forEach((r) => m.set(k === 'shift' ? shiftLabel(r.shift) : r.location, (m.get(k === 'shift' ? shiftLabel(r.shift) : r.location) ?? 0) + r.n)); return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([x, n]) => `${x} ${n}`).join(' · '); };
  return (
    <Dialog label="Meldungen in dieser Zelle" onClose={onClose} wide>
      <div data-testid="fsk-cell-dialog">
        <h2 className="pr-8 text-lg font-bold">{type}</h2>
        <p className="text-sm text-slate-700">{col.label} {col.sub} · <b>{value} {unit}</b></p>
        {demo ? (
          <div className="mt-3 space-y-1 text-sm text-slate-800"><p>Beispieldaten – keine echten Meldungen dahinter.</p>{cols !== 'ort' && <p>Nach Ort: {by('location') || '–'}</p>}{cols !== 'schicht' && <p>Nach Schicht: {by('shift') || '–'}</p>}</div>
        ) : (
          <ul className="mt-3 max-h-[55vh] divide-y divide-slate-100 overflow-auto rounded-xl border border-slate-200">
            {list.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <span className="font-mono text-xs text-slate-600">{d.nr}</span>
                <span className="min-w-0 flex-1"><b className="text-slate-900">{d.article || '–'}</b> · {d.location} · {shiftLabel(dayShift(d.createdAt).shift)}<span className="block truncate text-xs text-slate-600">{fmtDateTime(d.createdAt)} · {d.qty ?? 1} Stk. · {d.description}</span></span>
                <Link to={`/fehler/${d.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 underline">Öffnen <LuExternalLink aria-hidden /></Link>
              </li>
            ))}
            {list.length === 0 && <li className="px-3 py-3 text-sm text-slate-600">Keine Meldungen sichtbar (evtl. fehlen die Rechte für die Fehleraufnahme).</li>}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/** KI-Assistent rechts: regelbasierte Deutung der Warnungen (nur Hinweise – das Modul ändert keine Daten) */
function FskAi({ alerts, rows, o, share }: { alerts: FskAlert[]; rows: FskRow[]; o: FskOpts; share: number }) {
  const tips: string[] = alerts.map((a) => `${a.type}: ${adviceFor(a, rows, o)}`);
  if (share > 0.1) tips.push(`Datenqualität: ${Math.round(share * 100)} % der Fehler sind „${restTypeLabel()}“ – in der Fehleraufnahme genauer zuordnen, sonst bleiben Trends unsichtbar.`);
  if (!alerts.length) tips.push('Aktuell keine Ausreißer. Steigende Kurven (rot) trotzdem im Shopfloor-Meeting ansprechen, bevor sie zur Warnung werden.');
  return (
    <Card tone="ai" title="KI-Assistent: Trends" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
      <p className="mb-3 text-xs text-slate-600">Vergleicht die letzten 7 Tage mit dem Schnitt der 30 Tage davor (Warnung ab +50 %, kritisch ab +100 %, mindestens 3 Fälle) und schaut, wo und in welcher Schicht sich die Fälle ballen. Hinweise sind <b>Entwürfe</b> zum Besprechen.</p>
      <ul className="space-y-2">{tips.map((t, i) => <li key={i} className="rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 p-2.5 text-sm text-slate-800" data-suggestion><span className="mr-1.5 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Hinweis</span>{t}</li>)}</ul>
      <p className="mt-3 text-[11px] text-slate-600">Schwellen: {fmt1(50)} % / {fmt1(100)} %, Basis 30 Tage, Mindestanzahl 3.</p>
    </Card>
  );
}
