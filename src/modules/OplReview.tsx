// Paket 2.5 – OPL-Besprechungsansicht (Jour-Fixe, wöchentliche Besprechungsrunde): reine Leseansicht im bestehenden OPL.
// Route /sfm/jourfixe/<Tage>/<Bereich> und Druckblatt /sfm/jourfixe/druck/<Tage>/<Bereich>. Keine eigene Speicherung:
// alle Zahlen kommen aus den OPL-Punkten und den eingefrorenen Tagesmeeting-Protokollen; die Regeln liegen in sfmLogic.ts.
import { useMemo, type ReactNode } from 'react';
import { LuArrowLeft, LuCalendarCheck, LuListChecks, LuPrinter, LuTriangleAlert, LuUsers } from 'react-icons/lu';
import { SFM_CAT_LABEL, type SfmPoint } from '../types';
import { useStore } from '../lib/store';
import { useOfficialDefects } from '../lib/useOfficial';
import { Link, go } from '../lib/router';
import { cx, fmtDate, todayISO } from '../lib/util';
import { currentName } from '../lib/auth';
import { APP, orgLine } from '../lib/brand';
import { escalationReasons, sfmDue, sfmStatus } from '../lib/sfmLogic';
import {
  ALL_AREAS, AMPEL_TEXT, DECIDE_LABEL, REVIEW_DAYS, buildReview, parseReviewParams, pointPath, reviewPath, reviewPrintPath,
  type AmpelLevel, type Review, type ReviewDays, type ReviewPorts,
} from '../lib/oplReviewLogic';
import { pickLabels } from '../lib/picklists';
import { ToolFrame } from '../components/ToolFrame';
import { usePrintRunning, brandLine } from '../components/PrintDoc';
import { OrgMark } from '../components/OrgMark';
import { Wordmark } from '../components/Logo';
import { Btn, Card, Empty, Notice, Stat } from '../components/ui';

const STEPS: [string, string, string] = [
  'Die Besprechungsansicht (Jour-Fixe, wöchentliche Besprechungsrunde) zeigt die offene Punkteliste für einen Zeitraum: was neu, erledigt und überfällig ist und worüber die Runde entscheiden muss.',
  'Zeitraum (7, 14 oder 28 Tage) und Bereich wählen. Ein Punkt öffnet sich mit einem Klick – der Rückweg führt wieder genau in diese Ansicht.',
  'Es wird nichts gespeichert oder verändert. Beschlüsse entstehen weiter im täglichen Shopfloor-Meeting; hier werden sie nur zusammengefasst. „Druckblatt“ erzeugt eine A4-Seite für die Runde.',
];

const AMPEL: Record<AmpelLevel, { cls: string; dot: string }> = {
  leer: { cls: 'bg-slate-100 text-slate-700 border-slate-300', dot: 'bg-slate-400' },
  gruen: { cls: 'bg-emerald-50 text-emerald-800 border-emerald-300', dot: 'bg-emerald-600' },
  gelb: { cls: 'bg-amber-50 text-amber-900 border-amber-300', dot: 'bg-amber-500' },
  rot: { cls: 'bg-red-50 text-red-800 border-red-300', dot: 'bg-red-600' },
};

/** Regeln aus sfmLogic.ts hereinreichen – keine zweite Kopie in oplReviewLogic.ts */
function makePorts(all: SfmPoint[], s: { measures: Parameters<typeof sfmDue>[1]; defects: Parameters<typeof escalationReasons>[3] }): ReviewPorts {
  return {
    status: sfmStatus,
    due: (p) => { const d = sfmDue(p, s.measures); return { late: d.late, sofortLate: d.sofortLate, langLate: d.langLate }; },
    escalate: (p) => escalationReasons(p, all, s.measures, s.defects),
  };
}
function useReview(days: ReviewDays, area: string): Review {
  const points = useStore((s) => s.sfmPoints);
  const meetings = useStore((s) => s.sfmMeetings);
  const measures = useStore((s) => s.measures);
  const defects = useOfficialDefects();
  return useMemo(() => buildReview({ points, meetings, today: todayISO(), days, area, ports: makePorts(points, { measures, defects }) }), [points, meetings, measures, defects, days, area]);
}
const areaText = (area: string) => (area === ALL_AREAS ? 'Alle Bereiche' : area);
const periodText = (r: Review) => `${fmtDate(r.from)} – ${fmtDate(r.today)} (${r.days} Tage)`;

/** Reiter „Punkteliste | Besprechung“ – eine gemeinsame Zeile für beide Ansichten */
export function SfmTabs({ active }: { active: 'liste' | 'besprechung' }) {
  const t = (on: boolean) => cx('tap rounded-full px-4 py-1.5 text-sm font-bold', on ? 'bg-white text-brand-800 shadow' : 'text-slate-700 hover:bg-white/60');
  return (
    <div className="no-print inline-flex rounded-full bg-slate-100 p-1" role="tablist" aria-label="Ansicht">
      <a href="#/sfm" className={t(active === 'liste')} role="tab" aria-selected={active === 'liste'} data-testid="sfm-tab-liste">Punkteliste</a>
      <a href={'#' + reviewPath(14, ALL_AREAS)} className={t(active === 'besprechung')} role="tab" aria-selected={active === 'besprechung'} data-testid="sfm-tab-besprechung">Besprechung (Jour-Fixe)</a>
    </div>
  );
}

function AmpelPill({ r }: { r: Review }) {
  const a = AMPEL[r.ampel.level];
  return (
    <span className={cx('inline-flex flex-wrap items-center gap-2 rounded-2xl border px-3 py-1.5 text-sm font-bold', a.cls)} data-testid="review-ampel" data-level={r.ampel.level}>
      <span className={cx('h-3 w-3 shrink-0 rounded-full', a.dot)} aria-hidden />{AMPEL_TEXT[r.ampel.level]}
      {r.ampel.reasons.length > 0 && <span className="font-medium">· {r.ampel.reasons.join(' · ')}</span>}
    </span>
  );
}

const PrioChip = ({ p }: { p: SfmPoint['prio'] }) => <span className={cx('inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold', p === 'A' ? 'bg-red-600 text-white' : p === 'B' ? 'bg-amber-500 text-amber-950' : 'bg-slate-500 text-white')} title={`Priorität ${p}`}>{p}</span>;
const more = (n: number, max: number) => (n > max ? `+ ${n - max} weitere` : '');

// =====================================================================================================
// Bildschirmansicht
// =====================================================================================================
export function OplReviewPage({ daysRaw, areaRaw }: { daysRaw?: string; areaRaw?: string }) {
  const { days, area } = parseReviewParams(daysRaw, areaRaw);
  const r = useReview(days, area);
  const points = useStore((s) => s.sfmPoints);
  const areas = useMemo(() => Array.from(new Set([...pickLabels('sfmBereiche'), ...points.map((p) => p.area)].filter(Boolean))).sort((a, b) => a.localeCompare(b, 'de')), [points]);
  const options = area !== ALL_AREAS && !areas.includes(area) ? [...areas, area] : areas;
  const L = (p: SfmPoint) => pointPath(p.id, days, area);

  return (
    <ToolFrame
      title="Shopfloor-Meeting (OPL)" icon={<LuUsers />}
      subtitle="Besprechung (Jour-Fixe) – wöchentliche Runde über die offene Punkteliste"
      steps={STEPS}
      headerExtra={<Btn icon={<LuPrinter />} onClick={() => go(reviewPrintPath(days, area))} data-testid="review-print">Druckblatt</Btn>}
      back={{ to: '/sfm', label: 'Zur Punkteliste' }}
    >
      <SfmTabs active="besprechung" />

      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-full bg-slate-100 p-1" role="group" aria-label="Zeitraum" data-testid="review-days">
            {REVIEW_DAYS.map((d) => (
              <a key={d} href={'#' + reviewPath(d, area)} aria-current={d === days ? 'true' : undefined} data-testid={`review-days-${d}`}
                className={cx('tap rounded-full px-3.5 py-1.5 text-sm font-bold', d === days ? 'bg-white text-brand-800 shadow' : 'text-slate-700 hover:bg-white/60')}>{d} Tage</a>
            ))}
          </div>
          <label className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-700">Bereich
            <select value={area} onChange={(e) => go(reviewPath(days, e.target.value || ALL_AREAS))} aria-label="Bereich" data-testid="review-area" className="min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
              <option value={ALL_AREAS}>Alle Bereiche</option>
              {options.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <AmpelPill r={r} />
          <span className="text-sm text-slate-600" data-testid="review-period">{periodText(r)} · {areaText(area)}</span>
        </div>
        {r.ampel.level === 'leer' && <p className="mt-2 text-sm text-slate-600">{area === ALL_AREAS ? 'Es gibt noch keine OPL-Punkte.' : 'In diesem Bereich gibt es noch keine OPL-Punkte.'} Die Ampel bleibt neutral, bis Daten vorhanden sind.</p>}
      </Card>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Neu im Zeitraum" value={r.stats.opened} tone="amber" />
        <Stat label="Erledigt im Zeitraum" value={r.stats.closed} tone="green" />
        <Stat label="Offen insgesamt" value={r.stats.open} tone="amber" />
        <Stat label="Überfällig" value={r.stats.late} tone={r.stats.late ? 'red' : 'green'} sub="Sofort- oder Langfristmaßnahme" />
      </div>

      <Card title={`Zu entscheiden (${r.decide.length})`} icon={<LuTriangleAlert className="text-amber-600" />}>
        {r.decide.length === 0 ? <Empty>{r.scopedCount ? 'Nichts zu entscheiden – keine Eskalation, nichts überfällig.' : 'Keine Punkte.'}</Empty> : (
          <ul className="space-y-2" data-testid="review-decide">
            {r.decide.map((d) => (
              <li key={d.p.id} className="rounded-2xl border border-slate-200 bg-white p-3" data-point={d.p.nr}>
                <div className="flex items-start gap-3">
                  <PrioChip p={d.p.prio} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <Link to={L(d.p)} className="font-bold text-brand-700 hover:underline">{d.p.nr}</Link>
                      <span className="text-slate-500">{d.p.area} · {SFM_CAT_LABEL[d.p.cat]} · seit {d.age} Tagen</span>
                    </div>
                    <div className="font-semibold text-slate-900 [overflow-wrap:anywhere]">{d.p.title}</div>
                    <ul className="mt-1 flex flex-wrap gap-1.5">{d.kinds.map((k) => <li key={k} className={cx('rounded border px-1.5 py-0.5 text-xs font-bold', k === 'ueberfaellig' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-900')}>{DECIDE_LABEL[k]}</li>)}</ul>
                    <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">{d.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Alter der offenen Punkte" icon={<LuListChecks />}>
        {r.stats.open === 0 ? <Empty>Keine offenen Punkte.</Empty> : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="review-aging">
            {r.aging.map((b) => (
              <div key={b.key} className="min-w-0 rounded-2xl border border-slate-200 p-3" data-bucket={b.key}>
                <div className="text-xs font-semibold text-slate-600">{b.label}</div>
                <div className="text-2xl font-extrabold text-slate-900">{b.points.length}</div>
                <ul className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs">{b.points.slice(0, 6).map((p) => <li key={p.id}><Link to={L(p)} className="tap font-semibold text-brand-700 hover:underline">{p.nr}</Link></li>)}{b.points.length > 6 && <li className="text-slate-500">{more(b.points.length, 6)}</li>}</ul>
              </div>
            ))}
          </div>
        )}
      </Card>

      {area === ALL_AREAS && r.byArea.length > 0 && (
        <Card title="Offene Punkte je Bereich" icon={<LuListChecks />}>
          <ul className="divide-y divide-slate-100" data-testid="review-areas">
            {r.byArea.map((a) => (
              <li key={a.area} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
                <Link to={reviewPath(days, a.area)} className="tap min-w-0 flex-1 font-semibold text-brand-700 hover:underline [overflow-wrap:anywhere]">{a.area}</Link>
                <span>{a.open} offen</span>
                <span className={a.late ? 'font-bold text-red-700' : 'text-slate-600'}>{a.late} überfällig</span>
                <span className="text-slate-600">{a.prioA} Priorität A</span>
                <span className="text-slate-600">{a.escalated} eskaliert</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Bewegung im Zeitraum" icon={<LuListChecks />}>
        <div className="grid gap-4 md:grid-cols-2">
          <PointList title={`Neu (${r.newPoints.length})`} points={r.newPoints} link={L} dateOf={(p) => p.createdAt} testId="review-new" />
          <PointList title={`Erledigt (${r.closedPoints.length})`} points={r.closedPoints} link={L} dateOf={(p) => p.closedAt ?? ''} testId="review-closed" />
        </div>
      </Card>

      <Card title="Beschlüsse der Tagesmeetings" icon={<LuCalendarCheck />}>
        {r.meetings.length === 0 ? <Empty>Im Zeitraum wurde kein Tagesmeeting abgeschlossen.</Empty> : (
          <ul className="space-y-3" data-testid="review-meetings">
            {r.meetings.map(({ m, decisions }) => (
              <li key={m.id} className="rounded-2xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm"><Link to={`/sfm/meeting/${m.id}`} className="font-bold text-brand-700 hover:underline">{m.nr}</Link><span className="text-slate-600">{fmtDate(m.closedAt)} · Moderation {m.moderator} · {decisions.length} besprochen</span></div>
                {decisions.length > 0 && <ul className="mt-1.5 space-y-1 text-sm">{decisions.map((d) => <li key={d.pointId} className="[overflow-wrap:anywhere]"><Link to={pointPath(d.pointId, days, area)} className="font-semibold text-brand-700 hover:underline">{d.nr}</Link> {d.title} – <span className="text-slate-700">{d.decision}</span></li>)}</ul>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {(r.gaps.noOwner.length > 0 || r.gaps.noDue.length > 0) && (
        <Notice kind="warn">
          Lücken im Bestand: {r.gaps.noOwner.length > 0 && <>{r.gaps.noOwner.length} offene Punkte mit Sofortmaßnahme ohne Verantwortliche ({r.gaps.noOwner.slice(0, 5).map((p, i) => <span key={p.id}>{i ? ', ' : ''}<Link to={L(p)} className="font-semibold underline">{p.nr}</Link></span>)}{more(r.gaps.noOwner.length, 5) ? ` ${more(r.gaps.noOwner.length, 5)}` : ''})</>}
          {r.gaps.noOwner.length > 0 && r.gaps.noDue.length > 0 && '; '}
          {r.gaps.noDue.length > 0 && <>{r.gaps.noDue.length} ohne Frist ({r.gaps.noDue.slice(0, 5).map((p, i) => <span key={p.id}>{i ? ', ' : ''}<Link to={L(p)} className="font-semibold underline">{p.nr}</Link></span>)}{more(r.gaps.noDue.length, 5) ? ` ${more(r.gaps.noDue.length, 5)}` : ''})</>}.
        </Notice>
      )}
    </ToolFrame>
  );
}

function PointList({ title, points, link, dateOf, testId }: { title: string; points: SfmPoint[]; link: (p: SfmPoint) => string; dateOf: (p: SfmPoint) => string; testId: string }) {
  return (
    <div className="min-w-0" data-testid={testId}>
      <h3 className="mb-1 text-sm font-bold text-slate-800">{title}</h3>
      {points.length === 0 ? <p className="text-sm text-slate-500">Keine.</p> : (
        <ul className="space-y-1 text-sm">{points.slice(0, 10).map((p) => <li key={p.id} className="[overflow-wrap:anywhere]"><Link to={link(p)} className="font-semibold text-brand-700 hover:underline">{p.nr}</Link> {p.title} <span className="text-xs text-slate-500">({fmtDate(dateOf(p))})</span></li>)}
          {points.length > 10 && <li className="text-xs text-slate-500">{more(points.length, 10)}</li>}</ul>
      )}
    </div>
  );
}

// =====================================================================================================
// Druckblatt: A4 hoch, weißer Hintergrund, keine Sidebar (Route ohne Rahmen); Seitenumbruch nur innerhalb kurzer Unterblöcke vermieden
// =====================================================================================================
const T = 'border border-slate-300 px-2 py-1 align-top';
const H2 = ({ children }: { children: ReactNode }) => <h2 className="mb-1 mt-4 border-b-2 border-slate-800 pb-0.5 text-[12px] font-extrabold">{children}</h2>;

export function OplReviewPrintPage({ daysRaw, areaRaw }: { daysRaw?: string; areaRaw?: string }) {
  const { days, area } = parseReviewParams(daysRaw, areaRaw);
  const r = useReview(days, area);
  const company = useStore((s) => s.company);
  const printedAt = fmtDate(todayISO());
  const org = orgLine() || company?.name || '';
  usePrintRunning(`OPL-Besprechung · ${areaText(area)} · ${r.days} Tage`, `${brandLine(company?.name)} · Stand ${printedAt} · ${currentName() ?? '–'} · Kopie ohne Änderungsdienst`);
  const a = AMPEL[r.ampel.level];

  return (
    <div data-print-doc>
      <style>{'@page{size:A4 portrait}'}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <Link to={reviewPath(days, area)} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline" data-testid="review-print-back"><LuArrowLeft /> Zurück zur Besprechung</Link>
        <div className="ml-auto"><Btn icon={<LuPrinter />} onClick={() => window.print()} data-testid="print-btn">Drucken / als PDF speichern</Btn></div>
      </div>
      <article className="paper print-area text-[11.5px] leading-snug text-slate-900" data-testid="review-print-doc">
        <header className="mb-3 flex items-start justify-between gap-6 border-b-[3px] border-brand-700 pb-3">
          <div className="flex items-center gap-3">
            <OrgMark size={44} />
            <div className="leading-tight"><Wordmark className="text-lg" /><div className="text-[10px] font-medium text-slate-500">QM &amp; QS Suite</div>{org && <div className="mt-0.5 text-[10.5px] font-semibold text-slate-700">{org}</div>}</div>
          </div>
          <div className="text-right">
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">OPL-Besprechung (Jour-Fixe)</div>
            <h1 className="text-[19px] font-extrabold leading-tight text-slate-900">{areaText(area)}</h1>
            <div className="text-[11px] text-slate-600">{periodText(r)}</div>
            <div className="text-[10.5px] text-slate-500">Stand {printedAt}</div>
          </div>
        </header>

        <section className="avoid-break mb-3 flex flex-wrap items-center gap-3">
          <span className={cx('inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[12px] font-extrabold', a.cls)} data-testid="review-print-ampel" data-level={r.ampel.level}><span className={cx('h-2.5 w-2.5 rounded-full', a.dot)} aria-hidden />{AMPEL_TEXT[r.ampel.level]}</span>
          <span className="text-[11px] text-slate-700">{r.ampel.level === 'leer' ? 'Es gibt noch keine OPL-Punkte.' : r.ampel.reasons.length ? r.ampel.reasons.join(' · ') : 'nichts überfällig, keine Eskalation empfohlen'}</span>
        </section>

        <table className="avoid-break mb-1 w-full border-collapse text-[11px]"><tbody>
          <tr><th className={cx(T, 'bg-slate-100 text-left font-semibold')}>Neu</th><th className={cx(T, 'bg-slate-100 text-left font-semibold')}>Erledigt</th><th className={cx(T, 'bg-slate-100 text-left font-semibold')}>Offen insgesamt</th><th className={cx(T, 'bg-slate-100 text-left font-semibold')}>Überfällig</th></tr>
          <tr><td className={T}>{r.stats.opened}</td><td className={T}>{r.stats.closed}</td><td className={T}>{r.stats.open}</td><td className={T}>{r.stats.late}</td></tr>
        </tbody></table>

        <H2>Zu entscheiden ({r.decide.length})</H2>
        {r.decide.length === 0 ? <p>{r.scopedCount ? 'Nichts zu entscheiden – keine Eskalation, nichts überfällig.' : 'Keine Punkte.'}</p> : (
          <ul className="space-y-1.5">
            {r.decide.map((d) => (
              <li key={d.p.id} className="avoid-break">
                <b className="font-mono">{d.p.nr}</b> · Prio {d.p.prio} · {d.p.area} · seit {d.age} Tagen<br />
                <span className="[overflow-wrap:anywhere]">{d.p.title}</span><br />
                <span className="text-slate-700">{d.reasons.join('; ')}</span>
              </li>
            ))}
          </ul>
        )}

        <H2>Alter der offenen Punkte</H2>
        {r.stats.open === 0 ? <p>Keine offenen Punkte.</p> : (
          <table className="avoid-break w-full table-fixed border-collapse text-[11px]"><tbody>
            <tr>{r.aging.map((b) => <th key={b.key} className={cx(T, 'bg-slate-100 text-left font-semibold')}>{b.label}</th>)}</tr>
            <tr>{r.aging.map((b) => <td key={b.key} className={T}>{b.points.length}{b.points.length > 0 && <span className="block font-mono text-[10px] text-slate-600 [overflow-wrap:anywhere]">{b.points.slice(0, 6).map((p) => p.nr).join(', ')}{b.points.length > 6 ? ` ${more(b.points.length, 6)}` : ''}</span>}</td>)}</tr>
          </tbody></table>
        )}

        {area === ALL_AREAS && r.byArea.length > 0 && <>
          <H2>Offene Punkte je Bereich</H2>
          <table className="w-full border-collapse text-[11px]">
            <thead><tr><th className={cx(T, 'bg-slate-100 text-left font-semibold')}>Bereich</th><th className={cx(T, 'bg-slate-100 text-left font-semibold')}>Offen</th><th className={cx(T, 'bg-slate-100 text-left font-semibold')}>Überfällig</th><th className={cx(T, 'bg-slate-100 text-left font-semibold')}>Prio A</th><th className={cx(T, 'bg-slate-100 text-left font-semibold')}>Eskaliert</th></tr></thead>
            <tbody>{r.byArea.map((x) => <tr key={x.area}><td className={T}>{x.area}</td><td className={T}>{x.open}</td><td className={T}>{x.late}</td><td className={T}>{x.prioA}</td><td className={T}>{x.escalated}</td></tr>)}</tbody>
          </table>
        </>}

        <H2>Beschlüsse der Tagesmeetings</H2>
        {r.meetings.length === 0 ? <p>Im Zeitraum wurde kein Tagesmeeting abgeschlossen.</p> : (
          <div className="space-y-2">
            {r.meetings.map(({ m, decisions }) => (
              <section key={m.id} className="avoid-break">
                <div className="font-semibold">{m.nr} · {fmtDate(m.closedAt)} · Moderation {m.moderator} · {decisions.length} besprochen</div>
                {decisions.length > 0 && (
                  <table className="mt-0.5 w-full border-collapse text-[11px]">
                    <thead><tr><th className={cx(T, 'w-24 bg-slate-100 text-left font-semibold')}>Nr.</th><th className={cx(T, 'bg-slate-100 text-left font-semibold')}>Thema</th><th className={cx(T, 'bg-slate-100 text-left font-semibold')}>Entscheidung / Stand</th></tr></thead>
                    <tbody>{decisions.map((d) => <tr key={d.pointId}><td className={cx(T, 'font-mono')}>{d.nr}</td><td className={cx(T, '[overflow-wrap:anywhere]')}>{d.title}</td><td className={cx(T, '[overflow-wrap:anywhere]')}>{d.decision}</td></tr>)}</tbody>
                  </table>
                )}
              </section>
            ))}
          </div>
        )}

        {(r.gaps.noOwner.length > 0 || r.gaps.noDue.length > 0) && (
          <p className="avoid-break mt-3 text-[10.5px] text-slate-700">Lücken im Bestand: {r.gaps.noOwner.length} offene Punkte mit Sofortmaßnahme ohne Verantwortliche, {r.gaps.noDue.length} ohne Frist.</p>
        )}

        <p className="avoid-break mt-4 border-t border-slate-300 pt-2 text-[9.5px] leading-relaxed text-slate-600">
          Auszug aus {APP} vom {printedAt}, erstellt von {currentName() ?? '–'}. Alle Angaben stammen aus der offenen Punkteliste und den eingefrorenen Protokollen der Tagesmeetings; jede Änderung ist im Audit-Trail nachvollziehbar. Ausgedruckte Exemplare unterliegen nicht dem Änderungsdienst.
        </p>
      </article>
    </div>
  );
}
