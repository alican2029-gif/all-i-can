import { useMemo } from 'react';
import { countInFirstReview, officialDefects, reviewNote } from '../lib/firstReviewLogic';
import { useReviewCtx } from '../lib/firstReviewStore';
import { TeamTeaser } from '../components/TeamTeaser';
import { useState } from 'react';
import { LuChartColumn, LuCheck, LuClipboardList, LuFileText, LuListChecks, LuTriangleAlert, LuPackageCheck, LuSparkles, LuX, LuChevronDown } from 'react-icons/lu';
import { act } from '../lib/store';
import { useCurrentUser } from '../lib/auth';
import { areaLabel, canAccess, usePerm } from '../lib/perm';
import { toast } from '../lib/toast';
import { classifyErrorType, detection, trend30 } from '../lib/quality';
import type { Defect } from '../types';
import { measureState, useStore } from '../lib/store';
import type { MassProtokoll, PruefAuftrag } from '../types';
import { isOpen, isOverdue, protocolSummary } from '../lib/pruefLogic';
import { cx, todayISO } from '../lib/util';
import { Link } from '../lib/router';
import { byApDesc, isApHigh, rowAp, withRule, AP_CLASS, AP_LABEL } from '../lib/fmeaLogic';
import { sfmDue } from '../lib/sfmLogic';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty, Hint, Notice, Stat } from '../components/ui';
import { defectTypeLabel, isRestType, restTypeLabel } from '../lib/picklists';
import { allMeasures } from '../lib/measureSource';

const STEPS: [string, string, string] = [
  'Überblick über Fehlerhäufigkeit (Pareto 80/20), offene 8D-Reports, FMEA-Risiken und überfällige Maßnahmen.',
  'Nichts – das Dashboard wird vollständig aus den erfassten Meldungen, 8D-Reports, FMEA-Zeilen und Maßnahmen berechnet.',
  'Jede neue Fehlermeldung verändert sofort das Pareto-Diagramm; Klick auf eine Kennzahl führt direkt zum jeweiligen Werkzeug.',
];

interface Bar { label: string; n: number; cum: number; pct: number }

function pareto(items: string[]): Bar[] {
  const m = new Map<string, number>();
  items.forEach((x) => m.set(x, (m.get(x) ?? 0) + 1));
  const sorted = [...m.entries()].sort((a, b) => b[1] - a[1]);
  const total = items.length || 1;
  let c = 0;
  return sorted.map(([label, n]) => { c += n; return { label, n, cum: c, pct: (c / total) * 100 }; });
}

function ParetoChart({ data, total }: { data: Bar[]; total: number }) {
  return (
    <>
      <ParetoSvg data={data} total={total} />
      {/* Am Handy ist die Achsenschrift klein: dieselben Werte als lesbare Liste mit vollen Namen */}
      <ol className="mt-2 space-y-1 text-sm text-slate-700 sm:hidden" data-testid="pareto-list">
        {data.map((d, i) => <li key={d.label} className="flex justify-between gap-3"><span className="min-w-0 [overflow-wrap:anywhere]">{i + 1}. {d.label}</span><b className="shrink-0">{d.n} · {Math.round(d.pct)} %</b></li>)}
      </ol>
    </>
  );
}

function ParetoSvg({ data, total }: { data: Bar[]; total: number }) {
  const W = 640, H = 300, L = 66, R = 44, T = 16, B = 110;
  const iw = W - L - R, ih = H - T - B;
  const max = Math.ceil(Math.max(...data.map((d) => d.n), 1) / 4) * 4;
  const bw = iw / data.length;
  const y = (v: number) => T + ih - (v / max) * ih;
  const yp = (p: number) => T + ih - (p / 100) * ih;
  const line = data.map((d, i) => `${L + bw * i + bw / 2},${yp(d.pct)}`).join(' ');
  const cut = data.findIndex((d) => d.pct >= 80);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Pareto-Diagramm der Fehlerarten">
      {[0, 0.25, 0.5, 0.75, 1].map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={T + ih - ih * t} y2={T + ih - ih * t} stroke="#e2e8f0" />
          <text x={L - 6} y={T + ih - ih * t + 4} textAnchor="end" fontSize="10" fill="#64748b">{Math.round(max * t)}</text>
          <text x={W - R + 6} y={T + ih - ih * t + 4} fontSize="10" fill="#64748b">{Math.round(t * 100)}%</text>
        </g>
      ))}
      <line x1={L} x2={W - R} y1={yp(80)} y2={yp(80)} stroke="#71717a" strokeDasharray="4 4" />
      <text x={W - R - 2} y={yp(80) - 4} textAnchor="end" fontSize="10" fill="#52525b">80 %</text>
      {data.map((d, i) => (
        <g key={d.label}>
          <title>{`${d.label}: ${d.n} (kumuliert ${Math.round(d.pct)} %)`}</title>
          <rect x={L + bw * i + bw * 0.15} y={y(d.n)} width={bw * 0.7} height={T + ih - y(d.n)} rx="3" style={{ fill: cut >= 0 && i <= cut ? 'var(--color-brand-600)' : 'var(--color-brand-200)' }} />
          <text x={L + bw * i + bw * 0.5} y={y(d.n) + 16} textAnchor="middle" fontSize="12" fontWeight="700" style={{ fill: cut >= 0 && i <= cut ? '#fff' : '#0f172a' }}>{d.n}</text>
          <text transform={`translate(${L + bw * i + bw / 2 + 4},${T + ih + 12}) rotate(-40)`} textAnchor="end" fontSize="10" fill="#334155">{d.label.length > 22 ? d.label.slice(0, 21) + '…' : d.label}</text>
        </g>
      ))}
      <polyline points={line} fill="none" stroke="#fff" strokeWidth="5.5" strokeLinejoin="round" />
      <polyline points={line} fill="none" stroke="#3f3f46" strokeWidth="2.5" strokeLinejoin="round" />
      {data.map((d, i) => <circle key={i} cx={L + bw * i + bw / 2} cy={yp(d.pct)} r="4" fill="#fff" stroke="#18181b" strokeWidth="2" />)}
      <title>{`Gesamt ${total} Meldungen`}</title>
    </svg>
  );
}

export function DashboardPage() {
  const allDefects = useStore((s) => s.defects);
  const rc = useReviewCtx();
  // Paket 5.3a: Meldungen in der Erstprüfung zählen für alle (auch QM) nicht; Hinweis „zzgl. n in Erstprüfung“
  const defects = useMemo(() => officialDefects(allDefects, rc.flagOn), [allDefects, rc.flagOn]);
  const inReviewN = countInFirstReview(allDefects, rc.flagOn, rc.viewer.qm ? undefined : rc.viewer.depts);
  const reports = useStore((s) => s.reports);
  const fmea = useStore((s) => withRule(s.fmea, s.fmeaDocs));
  const measures = useStore(allMeasures);
  const sfmOpen = useStore((s) => s.sfmPoints).filter((p) => !p.closedAt);
  const orders = useStore((s) => s.orders);
  // Wareneingangsprüfung ausgeschaltet (Feature-Flag pruef): keine Kachel, keine Zähler, keine Links
  const pruefOn = useStore((s) => canAccess(s.role, 'pruef'));
  const protocols = useStore((s) => s.protocols);

  const [origin, setOrigin] = useState<'alle' | 'intern' | 'reklamation'>('alle');
  const fd = useMemo(() => (origin === 'alle' ? defects : defects.filter((d) => (d.origin ?? 'intern') === origin)), [defects, origin]);
  const lists = useStore((s) => s.picklists);
  // Gruppiert über die stabile id der Auswahlliste – umbenannte Fehlerarten zählen zusammen, angezeigt wird der heutige Name
  const byType = useMemo(() => pareto(fd.map((d) => defectTypeLabel(d))), [fd, lists]);
  const det = useMemo(() => detection(fd), [fd, lists]);
  const tD = trend30(defects, (d) => d.createdAt);
  const t8 = trend30(reports, (r) => r.createdAt);
  const tF = trend30(fmea.filter(isApHigh), (f) => f.createdAt);
  const d30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const overdue30 = measures.filter((m) => m.due < d30 && (!m.done || (m.doneAt ?? '') > d30)).length;
  const rest = fd.filter((d) => isRestType(d));
  const restPct = fd.length ? (rest.length * 100) / fd.length : 0;
  const openD = defects.filter((d) => d.status !== 'freigegeben').length;
  const open8D = reports.filter((r) => r.status !== 'freigegeben').length;
  const critical = fmea.filter(isApHigh).length;
  const overdue = measures.filter((m) => measureState(m).overdue).length;
  const moreKey = `allican.dash.more.${useCurrentUser()?.id ?? ''}`;
  const [moreOpen, setMoreOpen] = useState(() => { try { return localStorage.getItem(moreKey) === '1'; } catch { return false; } });
  const toggleMore = () => { const v = !moreOpen; setMoreOpen(v); try { localStorage.setItem(moreKey, v ? '1' : '0'); } catch { /* privat-Modus */ } };
  const sfmLate = sfmOpen.filter((p) => sfmDue(p, measures).late).length;
  const preview: { label: string; alert?: boolean; warn?: boolean }[] = [
    { label: `${critical} kritische Risiken (Aufgabenpriorität hoch)`, alert: critical > 0 },
    { label: `${defects.filter((d) => d.status === 'offen').length} Meldungen ohne Analyse`, warn: defects.some((d) => d.status === 'offen') },
    ...(pruefOn ? [{ label: `${orders.filter(isOpen).length} offene Wareneingangsprüfungen` }] : []),
    { label: `${sfmLate} OPL überfällig`, alert: sfmLate > 0 },
    { label: `Datenqualität: ${fd.length ? Math.round(restPct) : 0} % „${restTypeLabel()}“`, warn: restPct > 10 },
  ];
  const vital = byType.filter((_, i) => i === 0 || byType[i - 1].pct < 80);

  return (
    <ToolFrame
      title="Kennzahlen"
      icon={<LuChartColumn />}
      subtitle={<>Lagebild aller Fehler, 8D-Reports, Risiken und Maßnahmen · Aufgabenpriorität (AP <Hint term="ap" className="ml-1 align-middle" />)</>}
      steps={STEPS}
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat to="/fehler" label="Offene Meldungen" value={openD} tone={openD ? 'amber' : 'green'} trend={{ delta: tD.delta, text: `${tD.cur} neu in 30 Tagen (davor ${tD.prev})`, short: `${tD.cur} neu in 30 T. (davor ${tD.prev})` }} sub={`von ${defects.length} gesamt`} />
        <Stat to="/8d" label="8D in Bearbeitung" value={open8D} tone={open8D ? 'amber' : 'green'} trend={{ delta: t8.delta, text: `${t8.cur} neu in 30 Tagen (davor ${t8.prev})`, short: `${t8.cur} neu in 30 T. (davor ${t8.prev})`, neutral: true }} sub={`${reports.length} Reports`} />
        <Stat to="/fmea" label="FMEA: AP hoch" value={critical} tone={critical ? 'red' : 'green'} trend={{ delta: tF.delta, text: `${tF.cur} neu in 30 Tagen (davor ${tF.prev})`, short: `${tF.cur} neu in 30 T. (davor ${tF.prev})` }} sub={`${fmea.length} Zeilen`} />
        <Stat to="/capa" label="Überfällige Maßnahmen" value={overdue} tone={overdue ? 'red' : 'green'} trend={{ delta: overdue - overdue30, text: `vor 30 Tagen: ${overdue30}`, short: `vor 30 T.: ${overdue30}` }} sub={`${measures.filter((m) => !m.done).length} offen`} />
      </div>

      {inReviewN > 0 && <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="review-note"><b>{reviewNote(inReviewN)}</b> – diese Meldungen zählen in den Kennzahlen erst nach der Freigabe durch die Abteilung.</p>}

      <TeamTeaser />

      <Link to="/dashboard/regelkarten" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline" data-testid="to-regelkarten"><LuChartColumn /> Regelkarten & Streudiagramme (Messwerte aus den Prüfkarten)</Link>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Herkunft" data-testid="origin-filter">
        <span className="text-xs font-semibold text-slate-600">Auswertung für:</span>
        {([['alle', `Alle Meldungen (${defects.length})`], ['intern', `Intern (${defects.filter((d) => (d.origin ?? 'intern') === 'intern').length})`], ['reklamation', `Kundenreklamationen (${defects.filter((d) => d.origin === 'reklamation').length})`]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setOrigin(k)} className={cx('rounded-full border px-3 py-1.5 text-xs font-bold transition', origin === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300')}>{l}</button>
        ))}
      </div>

      <Card title="Pareto-Analyse: Fehlerarten (80/20)" icon={<LuChartColumn />}>
        {fd.length === 0 ? <Empty>Keine Meldungen in dieser Auswahl.</Empty> : (
          <>
            <ParetoChart data={byType} total={fd.length} />
            <Link to="/pareto" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline" data-testid="to-product-pareto"><LuChartColumn /> Produkt-Pareto je Produktgruppe & Quartal (Top-5-Maßnahmen)</Link>
            <p className="mt-2 text-sm text-slate-700">
              <b>{vital.length} von {byType.length}</b> Fehlerarten ({vital.map((v) => v.label).join(', ')}) verursachen rund 80 % aller {fd.length} Meldungen – hier lohnt sich die Ursachenanalyse zuerst.
            </p>
          </>
        )}
      </Card>

      {/* Weitere Auswertungen: Standard zu, Zustand je Person gemerkt; die Kopfzeile zeigt, was Aufmerksamkeit braucht */}
      <section className="rounded-3xl border border-slate-200 bg-white shadow-card" data-testid="more-eval">
        <button type="button" onClick={toggleMore} aria-expanded={moreOpen} aria-controls="more-eval-body" data-testid="more-eval-toggle" className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-3xl px-4 py-3 text-left sm:px-5">
          <span className="min-w-0">
            <span className="block text-base font-bold text-slate-900">Weitere Auswertungen</span>
            <span className="mt-1 flex flex-wrap gap-1.5" data-testid="more-eval-preview">
              {preview.map((c) => <span key={c.label} className={cx('rounded-full px-2.5 py-0.5 text-xs font-bold', c.alert ? 'bg-red-100 text-red-800' : c.warn ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700')}>{c.label}</span>)}
            </span>
          </span>
          <LuChevronDown className={cx('shrink-0 text-xl text-slate-600 transition', moreOpen && 'rotate-180')} aria-hidden />
        </button>
        {moreOpen && <div id="more-eval-body" className="space-y-4 border-t border-slate-100 p-3 sm:p-4">
      {restPct > 10 && <div data-testid="dq-card"><DataQualityCard rest={rest} pct={restPct} total={fd.length} /></div>}
  
        <div data-testid="detection"><DetectionCard det={det} total={fd.length} /></div>
  
        {pruefOn && <WareneingangCard orders={orders} protocols={protocols} />}
  
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Offene Arbeit" icon={<LuClipboardList />}>
            <ul className="space-y-2 text-sm">
              <li className="flex justify-between"><Link to="/fehler" className="text-brand-700 hover:underline">Meldungen ohne Analyse</Link><b>{defects.filter((d) => d.status === 'offen').length}</b></li>
              <li className="flex justify-between"><Link to="/8d" className="text-brand-700 hover:underline">8D-Reports in Prüfung</Link><b>{reports.filter((r) => r.status === 'in_pruefung').length}</b></li>
              <li className="flex justify-between"><Link to="/sfm" className="text-brand-700 hover:underline">Shopfloor-OPL offen (davon überfällig)</Link><b>{sfmOpen.length} ({sfmOpen.filter((p) => sfmDue(p, measures).late).length})</b></li>
              <li className="flex justify-between"><Link to="/capa" className="text-brand-700 hover:underline">Offene Maßnahmen</Link><b>{measures.filter((m) => !m.done).length}</b></li>
              {pruefOn && <li className="flex justify-between"><Link to="/pruef" className="text-brand-700 hover:underline">Offene Prüfaufträge</Link><b>{orders.filter(isOpen).length}</b></li>}
            </ul>
          </Card>
          <Card title="Höchste Risiken (FMEA)" icon={<LuTriangleAlert />}>
            <ul className="space-y-1.5 text-sm">
              {[...fmea].sort(byApDesc).slice(0, 5).map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">{f.step || '(ohne Prozessschritt)'}</span>
                  <span className={'rounded px-2 py-0.5 text-xs font-bold ' + AP_CLASS[rowAp(f)]}>AP {AP_LABEL[rowAp(f)]}</span>
                </li>
              ))}
            </ul>
            <Link to="/8d" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"><LuFileText /> Zu den 8D-Reports</Link>
            <Link to="/capa" className="ml-4 mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"><LuListChecks /> Zum Maßnahmen-Cockpit</Link>
          </Card>
        </div>
        </div>}
      </section>
    </ToolFrame>
  );
}

// ---- Modul 6/7 im Lagebild: Prüfaufträge, Fristen, n.i.O.-Quote je Lieferant -------------------
function WareneingangCard({ orders, protocols }: { orders: PruefAuftrag[]; protocols: MassProtokoll[] }) {
  const today = todayISO();
  const open = orders.filter(isOpen);
  const late = orders.filter((o) => isOverdue(o, today));
  const done = orders.filter((o) => o.result);
  const bySup = Object.values(done.reduce<Record<string, { s: string; n: number; nio: number }>>((a, o) => { const k = o.supplier || '–'; a[k] = a[k] ?? { s: k, n: 0, nio: 0 }; a[k].n++; if (o.result === 'nio') a[k].nio++; return a; }, {})).sort((a, b) => b.nio / b.n - a.nio / a.n || b.n - a.n).slice(0, 5);
  const nokDims = protocols.reduce((n, p) => n + protocolSummary(p).nok, 0);
  return (
    <Card title="Wareneingangsprüfung" icon={<LuPackageCheck />} right={<Link to="/pruef" className="text-xs font-semibold text-brand-700 hover:underline">Zu: {areaLabel('pruef')}</Link>}>
      <div className="grid gap-4 md:grid-cols-[1fr_1.4fr]">
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-2xl bg-slate-50 p-3"><div className="text-xs font-semibold uppercase text-slate-500">Offene Prüfaufträge</div><div className="text-2xl font-extrabold">{open.length}</div></div>
          <div className={'rounded-2xl p-3 ' + (late.length ? 'bg-red-50 text-red-700' : 'bg-slate-50')}><div className="text-xs font-semibold uppercase text-slate-600">Prüffrist überschritten</div><div className="text-2xl font-extrabold">{late.length}</div></div>
          <div className="rounded-2xl bg-slate-50 p-3"><div className="text-xs font-semibold uppercase text-slate-500">Sonderfälle (8D)</div><div className="text-2xl font-extrabold">{open.filter((o) => o.cat === 'S').length}</div></div>
          <div className="rounded-2xl bg-slate-50 p-3"><div className="text-xs font-semibold uppercase text-slate-500">NON-CONFORM-Maße</div><div className="text-2xl font-extrabold">{nokDims}</div></div>
        </div>
        <div>
          <div className="mb-1.5 text-xs font-semibold text-slate-600">Prüfergebnisse je Lieferant</div>
          {bySup.length === 0 ? <p className="text-xs text-slate-500">Noch keine abgeschlossenen Prüfungen.</p> : (
            <ul className="space-y-1.5 text-sm">
              {bySup.map((x) => (
                <li key={x.s}><div className="flex justify-between gap-2"><span className="truncate">{x.s}</span><span className="text-xs"><b className={x.nio ? 'text-red-600' : 'text-emerald-700'}>{x.nio} n.i.O.</b> / {x.n}</span></div>
                  <div className="h-1.5 rounded bg-emerald-100"><div className="h-1.5 rounded bg-red-500" style={{ width: `${(x.nio / x.n) * 100}%` }} /></div></li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}

// ---- Datenqualität: zu viel „Sonstiges“ = Kategoriensystem passt nicht ---------------------------
function DataQualityCard({ rest, pct, total }: { rest: Defect[]; pct: number; total: number }) {
  const perm = usePerm();
  const [hidden, setHidden] = useState<string[]>([]);
  const list = rest.filter((d) => !hidden.includes(d.id)).map((d) => ({ d, s: classifyErrorType(`${d.fehlerbild ?? ''} ${d.fehlerbildProposal ?? ''} ${d.description}`) }));
  const fixable = list.filter((x) => x.s);
  return (
    <Card title={`Datenqualität: zu viele Meldungen unter „${restTypeLabel()}“`} icon={<LuTriangleAlert className="text-amber-500" />} className="border-amber-200">
      <Notice kind="warn"><b>{rest.length} von {total} Meldungen ({pct.toFixed(0)} %)</b> stehen unter „{restTypeLabel()}“ (Richtwert: unter 10 %). Dann passt die Auswertung nicht – meist fehlt eine passende Fehlerart, oder sie ist schwer zu finden. Fehlende Fehlerarten ergänzt die QM-Leitung unter <Link to="/auswahllisten" className="font-semibold underline">Auswahllisten</Link>; die Fehleraufnahme schlägt die Fehlerart aus dem Text vor.</Notice>
      {perm.editAnalysis && fixable.length > 0 && (
        <div className="mt-3 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700"><LuSparkles className="text-amber-500" /> KI-Vorschläge zur Nachschärfung ({fixable.length})</div>
          <ul className="space-y-1.5" data-testid="dq-list">
            {fixable.slice(0, 8).map(({ d, s }) => (
              <li key={d.id} data-suggestion className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 px-3 py-2 text-sm">
                <span className="rounded bg-amber-200 px-1.5 py-0.5 text-xs font-extrabold uppercase text-amber-900">KI-Vorschlag</span>
                <Link to={`/fehler/${d.id}`} className="font-semibold text-brand-700 underline">{d.nr}</Link>
                <span className="min-w-0 flex-1 truncate text-xs text-slate-600" title={d.description}>{d.description}</span>
                <span className="text-xs">→ <b>{s!.type}</b> <span className="text-slate-500">({s!.hits.join(', ')})</span></span>
                <Btn small variant="success" icon={<LuCheck />} data-testid="dq-accept" onClick={() => { act.updateDefect(d.id, { errorType: s!.type }); toast(`${d.nr}: Fehlerart → ${s!.type}`); }}>Prüfen & übernehmen</Btn>
                <button type="button" aria-label="verwerfen" onClick={() => setHidden([...hidden, d.id])} className="rounded-full p-1 text-slate-500 hover:bg-slate-100"><LuX /></button>
              </li>
            ))}
          </ul>
          {fixable.length > 8 && <p className="text-xs text-slate-500">… und {fixable.length - 8} weitere – nach dem Übernehmen rücken sie nach.</p>}
        </div>
      )}
      {list.length > fixable.length && <p className="mt-2 text-xs text-slate-500">{list.length - fixable.length} Meldungen ohne verwertbare Beschreibung – hier hilft nur Rückfrage beim Melder.</p>}
    </Card>
  );
}

// ---- Wo werden Fehler entdeckt? (zu späte Prüfung = teuer) ----------------------------------------
function DetectionCard({ det, total }: { det: ReturnType<typeof detection>; total: number }) {
  const max = Math.max(1, ...det.rows.map((r) => r.n));
  const warnInt = det.lateInternalPct > 50;
  const warnCust = det.customerPct > 30;
  return (
    <Card title="Entdeckungsort entlang des Prozesses" icon={<LuClipboardList />}>
      {(warnInt || warnCust) && (
        <div className="mb-3"><Notice kind="err">
          <b>Fehler werden zu spät entdeckt.</b>{' '}
          {warnInt && <>{det.lateInternalPct.toFixed(0)} % der internen Meldungen fallen erst in Endkontrolle oder Versand auf. </>}
          {warnCust && <>{det.customerPct.toFixed(0)} % aller Fehler findet erst der Kunde (enthält alle erfassten Kundenreklamationen – „Intern“ oben zeigt die Prüfkette im Werk). </>}
          Jeder Schritt später kostet ein Vielfaches (Zehnerregel). Prüfen, wo Werker-Selbstprüfung, Erststückprüfung oder Poka-Yoke <Hint term="pokayoke" className="align-middle" /> direkt am Entstehungsort greifen können.
        </Notice></div>
      )}
      <ul className="space-y-1.5 text-sm">
        {det.rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[150px_1fr_40px] items-center gap-2" data-loc={r.loc}>
            <span className={cx('truncate', r.late ? 'font-semibold text-slate-800' : 'text-slate-600')}>{r.loc}</span>
            <div className="h-2.5 rounded bg-slate-100"><div className={cx('h-2.5 rounded', r.customer ? 'bg-red-500' : r.late ? 'bg-amber-500' : 'bg-brand-500')} style={{ width: `${(r.n / max) * 100}%` }} /></div>
            <b className="text-right">{r.n}</b>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-slate-500">Reihenfolge = Prozessablauf · grün: früh entdeckt · gelb: spät (Endkontrolle/Versand) · rot: beim Kunden. {total} Meldungen. Hinweis: „Fehlerort“ ist der Entdeckungsort – der Entstehungsort ergibt sich erst aus der Ursachenanalyse.</p>
    </Card>
  );
}
