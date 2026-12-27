// Turtle-Ansicht je Prozess: Schildkröten-Schema aus den vorhandenen Daten der Prozesslandkarte (keine eigene Erfassung).
import { useMemo } from 'react';
import { LuArrowLeft, LuArrowRight, LuGauge, LuTriangleAlert, LuUsers, LuFileText, LuWrench, LuLogIn, LuLogOut, LuCircleAlert, LuPrinter } from 'react-icons/lu';
import type { AppState, MapProcess } from '../types';
import { canAccess, type Area } from '../lib/perm';
import { go, Link } from '../lib/router';
import { cx, fmtDate } from '../lib/util';
import { assetAmpel, assetBase } from '../lib/assetLogic';
import { DOK_STATE_LABEL, dokState } from '../lib/dokLogic';
import { activeProcs, ownerLabel, procNr, processLinks, roleOf, TYPE_LABEL } from '../lib/mapLogic';
import { bandOf, BAND_LABEL, currentScore, riskStatus, statusLabel } from '../lib/riskLogic';
import { capLines, turtleBoxes, turtleGaps, type TurtleBox, type TurtleData, type TurtleKey } from '../lib/turtleLogic';
import { Btn, Card, Empty } from '../components/ui';

const ICON: Record<TurtleKey, typeof LuGauge> = { mitWas: LuWrench, risiken: LuTriangleAlert, mitWem: LuUsers, input: LuLogIn, output: LuLogOut, wie: LuFileText, kennzahlen: LuGauge };
/** Platz im 3×3-Raster (schmal: in der Reihenfolge Input → Prozess → Output → Rest) */
const CELL: Record<TurtleKey, string> = {
  mitWas: 'order-4 lg:order-none lg:col-start-1 lg:row-start-1 print:order-none print:col-start-1 print:row-start-1',
  risiken: 'order-8 lg:order-none lg:col-start-2 lg:row-start-1 print:order-none print:col-start-2 print:row-start-1',
  mitWem: 'order-5 lg:order-none lg:col-start-3 lg:row-start-1 print:order-none print:col-start-3 print:row-start-1',
  input: 'order-1 lg:order-none lg:col-start-1 lg:row-start-2 print:order-none print:col-start-1 print:row-start-2',
  output: 'order-3 lg:order-none lg:col-start-3 lg:row-start-2 print:order-none print:col-start-3 print:row-start-2',
  wie: 'order-6 lg:order-none lg:col-start-1 lg:row-start-3 print:order-none print:col-start-1 print:row-start-3',
  kennzahlen: 'order-7 lg:order-none lg:col-start-3 lg:row-start-3 print:order-none print:col-start-3 print:row-start-3',
};

function turtleData(s: AppState, p: MapProcess): TurtleData {
  const l = processLinks(s, p);
  const may = (a: Area) => canAccess(s.role, a) && (!s.allowedAreas || s.allowedAreas.includes(a));
  const o = ownerLabel(s, p);
  const r = roleOf(s, p.ownerRoleId);
  const audit = l.audits[0];
  return {
    input: p.input, output: p.output, kpi: p.kpi,
    owner: r && r.active ? { role: o.role, holder: o.holder, deputy: r.deputy, to: `/struktur/organigramm/${r.id}` } : null,
    docs: [...l.docs, ...l.karten].map((d) => ({ text: `${d.nr} ${d.title} · ${DOK_STATE_LABEL[dokState(d)]}`, to: may('dokumente') ? `/dokumente/${d.id}` : undefined })),
    assets: l.assets.map((a) => ({ text: `${a.nr} ${a.name}`, warn: assetAmpel(a).ampel === 'rot', to: may(a.kind === 'pruefmittel' ? 'pruefmittel' : 'anlagen') ? `${assetBase(a.kind)}/${a.nr}` : undefined })),
    employees: { count: l.employees.length, teams: p.teams, skillGaps: l.skillGaps, to: may('schulungen') ? '/schulungen' : undefined },
    defects30: l.defects30, openDefects: l.openDefects, openMeasures: l.openMeasures.length, overdueMeasures: l.overdueMeasures,
    lastAudit: audit ? { text: `Letztes Audit: ${audit.nr} vom ${fmtDate(audit.date)}`, to: may('audit') ? `/audit/${audit.id}` : undefined } : null,
    risks: may('risiken')
      ? (s.risks ?? []).filter((x) => x.active && x.processId === p.id).map((x) => {
        const score = currentScore(x);
        const band = bandOf(score);
        return { text: `${x.nr} ${x.title} · ${x.kind === 'chance' ? 'Chance' : `Risiko ${BAND_LABEL[band]} (${score})`} · ${statusLabel(x, riskStatus(s, x))}`, score, warn: x.kind === 'risiko' && (band === 'hoch' || band === 'kritisch'), to: `/risiken/matrix/${x.id}` };
      })
      : null,
  };
}

function Box({ b }: { b: TurtleBox }) {
  const I = ICON[b.key];
  const { shown, more } = capLines(b.lines);
  return (
    <section className={cx('rounded-2xl border-2 bg-white p-3 print:break-inside-avoid', b.gap ? 'border-amber-300' : 'border-slate-200', CELL[b.key])} data-testid={`turtle-${b.key}`} data-gap={b.gap ? '1' : '0'}>
      <h3 className="flex items-center gap-2 text-base font-bold text-slate-900"><I aria-hidden className="text-brand-700" />{b.title}</h3>
      <p className="mb-2 text-xs text-slate-600">{b.question}</p>
      <ul className="space-y-1 text-sm text-slate-900">
        {shown.map((l, i) => (
          <li key={i} className={cx('break-words', l.warn && 'font-semibold text-red-700')}>
            {l.to ? <Link to={l.to} className="underline decoration-slate-300 underline-offset-2 hover:decoration-brand-700">{l.text}</Link> : l.text}
          </li>
        ))}
        {more > 0 && <li className="text-xs text-slate-600">und {more} weitere</li>}
      </ul>
      {b.gap && <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900"><LuCircleAlert aria-hidden className="mt-0.5 shrink-0" />{b.gap}</p>}
      {!b.gap && !b.lines.length && <p className="text-sm text-slate-600">Keine Berechtigung für diesen Bereich.</p>}
    </section>
  );
}

export function TurtleView({ s, id }: { s: AppState; id?: string }) {
  const procs = activeProcs(s);
  const p = procs.find((x) => x.id === id) ?? procs[0];
  const boxes = useMemo(() => (p ? turtleBoxes(turtleData(s, p)) : []), [s, p]);
  if (!p) return <Empty>Noch keine Prozesse in der Landkarte.</Empty>;
  const gaps = turtleGaps(boxes);
  const o = ownerLabel(s, p);
  return (
    <Card>
      <div className="no-print mb-3 flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-xs font-semibold text-slate-700">Prozess</span>
          <select value={p.id} onChange={(e) => go(`/struktur/turtle/${e.target.value}`)} className="w-full max-w-md rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" data-testid="turtle-select">
            {procs.map((x) => <option key={x.id} value={x.id}>{procNr(s, x)} {x.name}</option>)}
          </select>
        </label>
        <Btn variant="soft" icon={<LuArrowLeft />} onClick={() => go(`/struktur/karte/${p.id}`)}>Prozess öffnen</Btn>
        <Btn variant="secondary" icon={<LuPrinter />} onClick={() => window.print()}>Drucken</Btn>
      </div>
      <p className={cx('mb-3 rounded-xl px-3 py-2 text-sm font-semibold', gaps.length === 0 ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900')} data-testid="turtle-status">
        {gaps.length === 0 ? 'Vollständig: alle Felder sind beschrieben.' : `${gaps.length} von ${boxes.length} Feldern unvollständig.`}
      </p>
      <div className="flex flex-col gap-3 lg:grid lg:grid-cols-3 print:grid print:grid-cols-3">
        {boxes.map((b) => <Box key={b.key} b={b} />)}
        <div className="order-2 flex flex-col items-center justify-center rounded-[2.5rem] bg-[#18181b] p-4 text-center text-white lg:order-none lg:col-start-2 lg:row-start-2 print:order-none print:col-start-2 print:row-start-2" data-testid="turtle-center">
          <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-[#18181b]">{procNr(s, p)} · {TYPE_LABEL[p.type]}</span>
          <h2 className="mt-2 text-xl font-black">{p.name}</h2>
          <p className="mt-1 text-sm text-[#e0f2f4]">{o.role}{o.holder ? ` | ${o.holder}` : ''}</p>
          <LuArrowRight aria-hidden className="mt-2 text-2xl" />
        </div>
        <div className="order-9 rounded-2xl border border-dashed border-slate-300 p-3 text-sm text-slate-700 lg:order-none lg:col-start-2 lg:row-start-3 print:order-none print:col-start-2 print:row-start-3">
          <p className="mb-1 text-xs font-semibold text-slate-600">Zweck</p>
          {p.purpose || <i className="text-slate-600">nicht beschrieben</i>}
        </div>
      </div>
    </Card>
  );
}
