import { useEffect, useMemo, useState } from 'react';
import { LuArrowUpRight, LuCheck, LuCircleCheck, LuClock, LuListChecks, LuPlay, LuPlus, LuRepeat, LuSparkles, LuSquareCheck, LuTriangleAlert, LuUsers, LuX } from 'react-icons/lu';
import { SFM_CAT_LABEL, SFM_PRIO_LABEL, type Defect, type Measure, type SfmCat, type SfmMeeting, type SfmPoint, type SfmPrio, type ArticleRef } from '../types';
import { act, getState, useStore } from '../lib/store';
import { useOfficialDefects } from '../lib/useOfficial';
import { usePerm } from '../lib/perm';
import { go, Link } from '../lib/router';
import { cx, fmtDate, fmtDateTime, addDays } from '../lib/util';
import { toast } from '../lib/toast';
import { savedNr, trackNr, useNrPending } from '../lib/db/adapter';
import { actS } from '../lib/sfmStore';
import { SFM_AMPEL, SFM_STATUS_LABEL, agenda, areaToLocation, closeBlockers, escalationReasons, guessErrorType, lastClosedMeeting, sfmDue, sfmStatus, similarPoints, suggestForPoint, type SfmSuggestion } from '../lib/sfmLogic';
import { ToolFrame } from '../components/ToolFrame';
import { PersonField } from '../components/PersonField';
import { Ampel, Btn, Card, Empty, Hint, LockBanner, Notice, SelectField, Stat, TextField } from '../components/ui';
import { ArticlePicker } from '../components/ArticlePicker';
import { hitLabel, refForText } from '../lib/articles';
import { OplReviewPage, SfmTabs } from './OplReview';
import { parseReviewParams, reviewPath } from '../lib/oplReviewLogic';

import { MicButton } from './Fehler';
import { activeItems, activeLabelFor, defectLocLabel, pickLabels, pickOptions } from '../lib/picklists';

const STEPS: [string, string, string] = [
  'Die offene Punkteliste (OPL) für das tägliche Shopfloor-Meeting: Alle produktionsnahen Teams bringen ihre Probleme ein und legen gemeinsam Sofort- und Langfristmaßnahmen fest – die schlanke Form des 8D, nur für Produktionsthemen.',
  'Pflicht je Punkt: Thema, Bereich, Kategorie und Priorität. Im Meeting kommen Sofortmaßnahme (wer, bis wann) und Langfristmaßnahme (wer, bis wann) dazu. Fehlermeldungen aus der Fehleraufnahme werden per Klick übernommen.',
  'Langfristmaßnahmen landen automatisch im Maßnahmen-Cockpit (mit Eskalation bei Überfälligkeit). Wiederholer oder Kundenbezug → per Klick in die Ursachenanalyse (5W/Ishikawa → 8D). Jedes Meeting wird als Protokoll mit SHA-256 eingefroren.',
];

const PRIO_CLS: Record<SfmPrio, string> = { A: 'bg-red-600 text-white', B: 'bg-amber-500 text-amber-950', C: 'bg-slate-500 text-white' };
const CAT_CLS: Record<SfmCat, string> = { S: 'bg-red-50 text-red-800 border-red-200', Q: 'bg-sky-50 text-sky-800 border-sky-200', L: 'bg-violet-50 text-violet-800 border-violet-200', K: 'bg-amber-50 text-amber-900 border-amber-200', P: 'bg-emerald-50 text-emerald-800 border-emerald-200', A: 'bg-slate-100 text-slate-700 border-slate-300' };

export const PrioBadge = ({ p }: { p: SfmPrio }) => <span className={cx('inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold', PRIO_CLS[p])} title={SFM_PRIO_LABEL[p]}>{p}</span>;
const CatChip = ({ c }: { c: SfmCat }) => <span className={cx('rounded border px-1.5 py-0.5 text-[10.5px] font-bold', CAT_CLS[c])}>{SFM_CAT_LABEL[c]}</span>;

export function ShopfloorPage({ param, sub, rest }: { param?: string; sub?: string; rest?: string[] }) {
  if (!param) return <SfmList />;
  if (param === 'neu') return <SfmNew defectId={sub} />;
  if (param === 'meeting' && sub) return <SfmMeetingPage id={sub} />;
  if (param === 'jourfixe') return <OplReviewPage daysRaw={sub} areaRaw={rest?.[0]} />;
  // Punkt aus der Besprechungsansicht geöffnet: /sfm/<id>/jf/<Tage>/<Bereich> → Rückweg in dieselbe Ansicht
  const from = sub === 'jf' ? parseReviewParams(rest?.[0], rest?.[1]) : undefined;
  return <SfmDetail id={param} from={from} />;
}

// =====================================================================================================
// Übersicht: offene Punkteliste
// =====================================================================================================
type Filter = 'offen' | 'ueberfaellig' | 'ohne' | 'eskaliert' | 'erledigt' | 'alle';

function SfmList() {
  const perm = usePerm();
  const points = useStore((s) => s.sfmPoints);
  const measures = useStore((s) => s.measures);
  const meetings = useStore((s) => s.sfmMeetings);
  const defects = useStore((s) => s.defects);
  const officialDefs = useOfficialDefects();
  const [f, setF] = useState<Filter>('offen');
  const [area, setArea] = useState('');
  const [cat, setCat] = useState('');
  const [owner, setOwner] = useState('');
  const [q, setQ] = useState('');

  const rows = useMemo(() => points.map((p) => ({ p, st: sfmStatus(p), due: sfmDue(p, measures), esc: escalationReasons(p, points, measures, officialDefs) })), [points, measures, officialDefs]);
  const open = rows.filter((r) => r.st !== 'erledigt');
  const late = open.filter((r) => r.due.late);
  const noAction = open.filter((r) => r.st === 'offen');
  const closed30 = rows.filter((r) => r.p.closedAt && r.p.closedAt >= addDays(-30));
  const owners = Array.from(new Set(points.flatMap((p) => [p.sofortOwner, p.langOwner]).filter(Boolean))).sort();
  const running = meetings.find((m) => !m.closedAt);
  const last = lastClosedMeeting(meetings);

  const list = rows
    .filter((r) => (f === 'offen' ? r.st !== 'erledigt' : f === 'ueberfaellig' ? r.due.late : f === 'ohne' ? r.st === 'offen' : f === 'eskaliert' ? r.st === 'eskaliert' : f === 'erledigt' ? r.st === 'erledigt' : true))
    .filter((r) => (!area || r.p.area === area) && (!cat || r.p.cat === cat) && (!owner || r.p.sofortOwner === owner || r.p.langOwner === owner))
    .filter((r) => !q.trim() || `${r.p.nr} ${r.p.title} ${r.p.description} ${r.p.article}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (a.st === 'erledigt' ? 1 : 0) - (b.st === 'erledigt' ? 1 : 0) || Number(b.due.late) - Number(a.due.late) || a.p.prio.localeCompare(b.p.prio) || b.p.createdAt.localeCompare(a.p.createdAt));

  // Fehlermeldungen (intern, offen, letzte 14 Tage), die noch nicht in der OPL oder in einer Analyse sind
  const linked = new Set(points.map((p) => p.defectId).filter(Boolean));
  const candidates = defects.filter((d) => (d.origin ?? 'intern') === 'intern' && d.status === 'offen' && !linked.has(d.id) && d.createdAt.slice(0, 10) >= addDays(-14)).slice(0, 5);

  return (
    <ToolFrame
      title="Shopfloor-Meeting (OPL)"
      icon={<LuUsers />}
      subtitle={<>Offene Punkteliste (OPL <Hint term="opl" className="ml-1 align-middle" />) aller produktionsnahen Teams – Sofortmaßnahme, Langfristmaßnahme, Eskalation</>}
      steps={STEPS}
      status={late.length ? 'offen' : open.length ? 'in_arbeit' : 'freigegeben'}
      statusLabel={late.length ? `${late.length} überfällig` : open.length ? `${open.length} offen` : 'Alles erledigt'}
      onExport={() => window.print()}
      headerExtra={perm.raiseSfm && <Btn icon={<LuPlus />} onClick={() => go('/sfm/neu')} data-testid="sfm-new">Neuer Punkt</Btn>}
      banner={!perm.raiseSfm ? <LockBanner>Nur Lesen: Du siehst die Punkteliste und die Meeting-Protokolle.</LockBanner> : undefined}
      ai={<>
        <ListAi rows={rows.filter((r) => r.esc.length)} candidates={candidates} canRaise={perm.raiseSfm} />
      </>}
      audit={{ type: 'sfm', id: '*' }}
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Offene Punkte" value={open.length} tone="amber" sub={`${open.filter((r) => r.p.prio === 'A').length} mit Priorität A`} />
        <Stat label="Überfällig" value={late.length} tone={late.length ? 'red' : 'green'} sub="Sofort- oder Langfristmaßnahme" />
        <Stat label="Ohne Maßnahme" value={noAction.length} tone={noAction.length ? 'red' : 'green'} sub="im nächsten Meeting festlegen" />
        <Stat label="Erledigt (30 Tage)" value={closed30.length} tone="green" sub={closed30.length ? `Ø ${Math.round(closed30.reduce((a, r) => a + (new Date(r.p.closedAt!).getTime() - new Date(r.p.createdAt).getTime()) / 86400000, 0) / closed30.length)} Tage Durchlaufzeit` : undefined} />
      </div>

      <SfmTabs active="liste" />

      <MeetingStarter running={running} last={last} canRun={perm.editSfm} />

      <Card>
        <div className="no-print mb-3 flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter" data-testid="sfm-filter">
            {([['offen', `Offen (${open.length})`], ['ueberfaellig', `Überfällig (${late.length})`], ['ohne', `Ohne Maßnahme (${noAction.length})`], ['eskaliert', 'Eskaliert'], ['erledigt', 'Erledigt'], ['alle', 'Alle']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setF(k)} className={cx('rounded-full border px-3 py-1.5 text-xs font-bold', f === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{l}</button>
            ))}
          </div>
          <div className="flex w-full flex-wrap gap-2 lg:ml-auto lg:w-auto">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Thema, Nr., Artikel …" aria-label="Punkte durchsuchen" className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm lg:w-40 lg:flex-none" />
            <select value={area} onChange={(e) => setArea(e.target.value)} aria-label="Bereich" className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"><option value="">Alle Bereiche</option>{pickLabels('sfmBereiche').map((a) => <option key={a}>{a}</option>)}</select>
            <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Kategorie" className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"><option value="">Alle Kategorien</option>{(Object.keys(SFM_CAT_LABEL) as SfmCat[]).map((c) => <option key={c} value={c}>{SFM_CAT_LABEL[c]}</option>)}</select>
            <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Verantwortlich" className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"><option value="">Alle Verantwortlichen</option>{owners.map((o) => <option key={o}>{o}</option>)}</select>
          </div>
        </div>
        {list.length === 0 ? <Empty>Keine Punkte in dieser Ansicht.</Empty> : (
          <ul className="space-y-2" data-testid="sfm-list">
            {list.map((r) => <PointRow key={r.p.id} p={r.p} measure={r.due.measure} late={r.due} esc={r.esc.length > 0} />)}
          </ul>
        )}
      </Card>

      <MeetingHistory meetings={meetings} />
    </ToolFrame>
  );
}

function PointRow({ p, measure, late, esc }: { p: SfmPoint; measure?: Measure; late: ReturnType<typeof sfmDue>; esc: boolean }) {
  const st = sfmStatus(p);
  return (
    <li data-point={p.nr} className={cx('rounded-2xl border p-3 transition hover:border-brand-300', st === 'erledigt' ? 'border-emerald-200 bg-emerald-50/30' : late.late ? 'border-red-300 bg-red-50/50' : 'border-slate-200 bg-white')}>
      <div className="flex items-start gap-3">
        <PrioBadge p={p.prio} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <Link to={`/sfm/${p.id}`} className="font-bold text-brand-700 hover:underline">{p.nr}</Link>
            <CatChip c={p.cat} />
            <span className="text-slate-500">{p.area}</span>
            <span className="text-slate-500">· seit {late.age === 0 ? 'heute' : `${late.age} T`}</span>
            {esc && <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900" title="Eskalation empfohlen"><LuRepeat /> Eskalation empfohlen</span>}
            {p.analysisId && <span className="rounded bg-violet-600 px-1.5 py-0.5 font-bold text-white">IN ANALYSE</span>}
          </div>
          <Link to={`/sfm/${p.id}`} className={cx('mt-0.5 block text-sm font-semibold hover:underline', st === 'erledigt' ? 'text-slate-500 line-through' : 'text-slate-900')}>{p.title}</Link>
          <div className="mt-1.5 grid gap-1 text-xs sm:grid-cols-2">
            <ActionLine label="Sofort" text={p.sofort} owner={p.sofortOwner} due={p.sofortDue} done={p.sofortDone} late={late.sofortLate} />
            <ActionLine label="Langfrist" text={p.lang || (p.langNotNeeded ? `nicht nötig – ${p.langNotNeeded}` : '')} owner={p.langOwner} due={measure?.due ?? p.langDue} done={!!measure?.done || !!p.langNotNeeded} late={late.langLate} cockpit={!!measure} />
          </div>
        </div>
        <div className="hidden shrink-0 sm:block"><Ampel status={SFM_AMPEL[st]} label={SFM_STATUS_LABEL[st]} /></div>
      </div>
    </li>
  );
}

function ActionLine({ label, text, owner, due, done, late, cockpit }: { label: string; text: string; owner: string; due: string; done: boolean; late: boolean; cockpit?: boolean }) {
  if (!text.trim()) return <div className="rounded-lg border border-dashed border-red-200 bg-red-50/40 px-2 py-1 text-red-700"><b>{label}:</b> noch nicht festgelegt</div>;
  return (
    <div className={cx('rounded-lg px-2 py-1', done ? 'bg-emerald-50 text-emerald-900' : late ? 'bg-red-100 text-red-900' : 'bg-slate-50 text-slate-700')}>
      <b>{label}{done ? ' ✓' : ''}:</b> <span className="line-clamp-2">{text}</span>
      <span className="block text-[10.5px] opacity-80">{owner || 'ohne Verantwortlichen'}{due ? ` · bis ${fmtDate(due)}` : ''}{late ? ' · ÜBERFÄLLIG' : ''}{cockpit ? ' · im Cockpit' : ''}</span>
    </div>
  );
}

function MeetingStarter({ running, last, canRun }: { running?: SfmMeeting; last?: SfmMeeting; canRun: boolean }) {
  const allTeams = useStore((s) => activeItems('teams', s)).map((t) => t.label);
  const [teams, setTeams] = useState<string[]>(allTeams);
  if (running) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-3xl border-2 border-brand-300 bg-brand-50 px-5 py-4" data-testid="meeting-running">
        <span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-400 opacity-75" /><span className="relative inline-flex h-3 w-3 rounded-full bg-brand-600" /></span>
        <div className="min-w-0 flex-1 text-sm"><b>{running.nr} läuft</b> seit {fmtDateTime(running.startedAt).slice(-5)} Uhr · Moderation {running.moderator} · {running.discussed.length} Punkte besprochen</div>
        <Btn icon={<LuPlay />} onClick={() => go(`/sfm/meeting/${running.id}`)}>Meeting fortsetzen</Btn>
      </div>
    );
  }
  return (
    <Card title="Shopfloor-Meeting starten" icon={<LuPlay />} right={last && <Link to={`/sfm/meeting/${last.id}`} className="text-xs font-semibold text-brand-700 hover:underline">Letztes: {last.nr} · {fmtDate(last.closedAt)}</Link>}>
      <p className="mb-2 text-xs text-slate-600">Wer ist heute dabei? Die App führt durch die Tagesordnung: neue Punkte → überfällige → offene A-Punkte → Rest. Ziel: 15 Minuten, im Stehen am Board.</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Teilnehmende Teams">
        {allTeams.map((t) => (
          <button key={t} type="button" disabled={!canRun} onClick={() => setTeams((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]))} aria-pressed={teams.includes(t)}
            className={cx('rounded-full border px-3 py-1.5 text-xs font-semibold transition', teams.includes(t) ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-500')}>{teams.includes(t) ? '✓ ' : ''}{t}</button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Btn icon={<LuPlay />} disabled={!canRun || !teams.length} onClick={() => { const m = actS.startMeeting(teams); go(`/sfm/meeting/${m.id}`); }} data-testid="meeting-start">Meeting starten</Btn>
        {!canRun && <span className="text-xs text-slate-500">Moderieren dürfen Bearbeiter und QM-Leitung – Punkte einbringen darfst du trotzdem.</span>}
      </div>
    </Card>
  );
}

function MeetingHistory({ meetings }: { meetings: SfmMeeting[] }) {
  const done = meetings.filter((m) => m.closedAt);
  if (!done.length) return null;
  return (
    <Card title="Meeting-Protokolle" icon={<LuListChecks />}>
      <ul className="divide-y divide-slate-100 text-sm">
        {done.slice(0, 8).map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2">
            <Link to={`/sfm/meeting/${m.id}`} className="font-semibold text-brand-700 hover:underline">{m.nr}</Link>
            <span className="text-slate-600">{fmtDate(m.closedAt)}</span>
            <span className="text-xs text-slate-500">{m.discussed.length} besprochen · {m.summary?.open ?? '–'} offen · {m.summary?.overdue ?? 0} überfällig</span>
            <span className="ml-auto font-mono text-[10px] text-slate-500">SHA-256 {m.hash.slice(0, 10)}…</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Rechte Spalte der Übersicht: Eskalationsempfehlungen + Übernahme aus der Fehleraufnahme */
function ListAi({ rows, candidates, canRaise }: { rows: { p: SfmPoint; esc: string[] }[]; candidates: Defect[]; canRaise: boolean }) {
  return (
    <Card tone="ai" title="KI-Assistent" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
      <p className="mb-3 text-xs text-slate-600">Hinweise sind <b>Vorschläge</b> – übernommen wird erst nach deinem Klick.</p>
      <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Eskalation empfohlen</h3>
      {rows.length === 0 ? <p className="mb-3 text-xs text-slate-500">Kein Punkt braucht gerade die große Problemlösung.</p> : (
        <ul className="mb-4 space-y-2" data-testid="sfm-escalate-hints">
          {rows.slice(0, 4).map(({ p, esc }) => (
            <li key={p.id} className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2.5 text-xs">
              <Link to={`/sfm/${p.id}`} className="font-bold text-brand-700 hover:underline">{p.nr}</Link> <span className="font-semibold text-slate-800">{p.title}</span>
              <ul className="mt-1 list-disc pl-4 text-amber-900">{esc.map((e) => <li key={e}>{e}</li>)}</ul>
            </li>
          ))}
        </ul>
      )}
      <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Aus der Fehleraufnahme (noch nicht in der OPL)</h3>
      {candidates.length === 0 ? <p className="text-xs text-slate-500">Keine offenen internen Meldungen der letzten 14 Tage.</p> : (
        <ul className="space-y-2" data-testid="sfm-candidates">
          {candidates.map((d) => (
            <li key={d.id} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-xs">
              <div className="min-w-0 flex-1"><b>{d.nr}</b> · {d.article}<span className="block truncate text-slate-500">{d.errorType} · {d.location}{d.blocked ? ' · gesperrt' : ''}</span></div>
              {canRaise && <Btn small variant="soft" icon={<LuPlus />} onClick={() => go(`/sfm/neu/${d.id}`)}>Übernehmen</Btn>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// =====================================================================================================
// KI-Vorschläge für einen Punkt (neu oder bestehend)
// =====================================================================================================
function PointAi({ draft, all, onApply, disabled }: { draft: Pick<SfmPoint, 'id' | 'title' | 'description' | 'cat' | 'area' | 'prio' | 'sofort' | 'lang'>; all: SfmPoint[]; onApply: (s: SfmSuggestion) => void; disabled?: boolean }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const list = suggestForPoint(draft, all).filter((s) => !hidden.includes(s.key + s.value));
  const sim = similarPoints(all, draft);
  const show = (s: SfmSuggestion) => (s.key === 'cat' ? SFM_CAT_LABEL[s.value as SfmCat] : s.value);
  return (
    <Card tone="ai" title="KI-Assistent" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">Simulationsmodus</span>}>
      <p className="mb-3 text-xs text-slate-600">Liest Thema und Beschreibung mit und schlägt Kategorie, Bereich, Priorität und Maßnahmen vor – bevorzugt Maßnahmen, die bei ähnlichen Punkten schon gewirkt haben.</p>
      {draft.title.trim().length + draft.description.trim().length < 6 ? <p className="text-xs text-slate-500">Erst Thema eintragen – dann kommen Vorschläge.</p> : list.length === 0 ? <p className="text-xs text-slate-500">Keine weiteren Vorschläge.</p> : (
        <ul className="space-y-2" data-testid="sfm-ai">
          {list.map((s) => (
            <li key={s.key + s.value} data-suggestion className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2.5">
              <div className="flex items-center justify-between gap-2"><span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Vorschlag (ungeprüft)</span><span className="text-[10.5px] text-slate-500">{s.why}</span></div>
              <div className="mt-1 text-xs"><b>{s.label}:</b> {show(s)}</div>
              <div className="mt-1.5 flex gap-1.5">
                <Btn small variant="success" icon={<LuCheck />} disabled={disabled} onClick={() => { onApply(s); setHidden((h) => [...h, s.key + s.value]); }} data-testid={`sfm-ai-${s.key}`}>Prüfen &amp; übernehmen</Btn>
                <Btn small variant="secondary" icon={<LuX />} onClick={() => setHidden((h) => [...h, s.key + s.value])}>Verwerfen</Btn>
              </div>
            </li>
          ))}
        </ul>
      )}
      {sim.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-1 flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-slate-500"><LuRepeat /> Ähnliche Punkte (120 Tage)</h3>
          <ul className="space-y-1 text-xs" data-testid="sfm-similar">
            {sim.map(({ point }) => <li key={point.id}><Link to={`/sfm/${point.id}`} className="font-semibold text-brand-700 hover:underline">{point.nr}</Link> {point.title} <span className="text-slate-500">{point.closedAt ? `· erledigt ${fmtDate(point.closedAt)}` : '· offen'}</span></li>)}
          </ul>
        </div>
      )}
    </Card>
  );
}

// =====================================================================================================
// Neuer Punkt
// =====================================================================================================
function SfmNew({ defectId }: { defectId?: string }) {
  const perm = usePerm();
  const all = useStore((s) => s.sfmPoints);
  const defects = useStore((s) => s.defects);
  const src = defectId ? defects.find((d) => d.id === defectId) : undefined;
  const [f, setF] = useState(() => ({
    title: src ? `${src.errorType}: ${src.article}` : '', description: src?.description ?? '', area: src ? activeLabelFor('sfmBereiche', defectLocLabel(src)) : '',
    cat: 'Q' as SfmCat, prio: (src?.blocked ? 'A' : 'B') as SfmPrio, article: src ? `${src.article}${src.batch ? ' / ' + src.batch : ''}` : '', articleRef: src?.articleRef as ArticleRef | undefined, defectId: src?.id ?? '',
    sofort: src?.blocked ? 'Betroffene Teile gesperrt (Sofort-Sperre aus der Fehlermeldung)' : '', sofortOwner: '', sofortDue: '',
  }));
  const [tried, setTried] = useState(false);
  const set = (k: Exclude<keyof typeof f, 'articleRef'>, v: string) => setF((x) => ({ ...x, [k]: v }));
  const err = { title: tried && f.title.trim().length < 5 && 'Kurzes, klares Thema (mind. 5 Zeichen)', area: tried && !f.area && 'Bereich wählen', owner: tried && !!f.sofort.trim() && !f.sofortOwner.trim() && 'Wer kümmert sich um die Sofortmaßnahme?' };
  const save = () => {
    setTried(true);
    if (err.title || !f.area || (f.sofort.trim() && !f.sofortOwner.trim()) || f.title.trim().length < 5) { toast('Bitte die markierten Pflichtfelder ausfüllen.', 'warn'); return; }
    const p = actS.addPoint({ ...f, defectId: f.defectId || null, sofortDue: f.sofort.trim() ? f.sofortDue || addDays(1) : '' });
    trackNr('shopfloor', p.id);
    void savedNr('shopfloor', () => getState().sfmPoints.find((x) => x.id === p.id)?.nr, p.nr).then((nr) => toast(`${nr} steht in der offenen Punkteliste.`)).catch(() => undefined);
    go(`/sfm/${p.id}`);
  };
  if (!perm.raiseSfm) return <ToolFrame title="Neuer OPL-Punkt" icon={<LuPlus />} steps={STEPS} back={{ to: '/sfm', label: 'Zur Punkteliste' }}><LockBanner>Deine Rolle darf keine Punkte einbringen.</LockBanner></ToolFrame>;
  const recent = defects.filter((d) => (d.origin ?? 'intern') === 'intern').slice(0, 30);
  return (
    <ToolFrame
      title="Neuer OPL-Punkt" icon={<LuPlus />} subtitle="Problem aus der Produktion in die Shopfloor-Runde bringen" steps={STEPS} status="offen" statusLabel="Neu"
      back={{ to: '/sfm', label: 'Zur Punkteliste' }}
      ai={<PointAi draft={{ id: '', lang: '', ...f }} all={all} onApply={(s) => set(s.key as Exclude<keyof typeof f, 'articleRef'>, s.value)} />}
    >
      <Card title="Was ist das Problem?" icon={<LuTriangleAlert />}>
        {src && <div className="mb-3"><Notice kind="ok">Aus Fehlermeldung <b>{src.nr}</b> übernommen – Artikel, Beschreibung und Sperre werden nicht doppelt erfasst.</Notice></div>}
        <div className="grid gap-3">
          <TextField label="Thema (ein Satz)" required value={f.title} onChange={(v) => set('title', v)} error={err.title} placeholder="z. B. Stanzpresse P3: Stempelbruch" />
          <div className="relative">
            <TextField label="Beschreibung – was, wo, seit wann, wie oft?" multiline rows={3} value={f.description} onChange={(v) => set('description', v)} hint="Tippen oder einsprechen (Mikrofon rechts)." />
            <MicButton onText={(t) => set('description', (f.description ? f.description + ' ' : '') + t)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField label="Bereich" required value={f.area} options={pickOptions('sfmBereiche', f.area)} onChange={(v) => set('area', v)} error={err.area} />
            <SelectField label="Kategorie" required value={f.cat} options={(Object.keys(SFM_CAT_LABEL) as SfmCat[]).map((c) => ({ value: c, label: SFM_CAT_LABEL[c] }))} onChange={(v) => set('cat', v || 'Q')} />
            <SelectField label="Priorität" required value={f.prio} options={(['A', 'B', 'C'] as SfmPrio[]).map((p) => ({ value: p, label: SFM_PRIO_LABEL[p] }))} onChange={(v) => set('prio', v || 'B')} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <ArticlePicker label="Artikel / Auftrag (optional)" live value={f.article} articleRef={f.articleRef} auto={!!src} testId="sfm-article"
              onPick={(h) => setF((x) => ({ ...x, article: hitLabel(h), articleRef: h.ref }))} onText={(t) => setF((x) => ({ ...x, article: t, articleRef: refForText(t) }))} />
            <SelectField label="Verknüpfte Fehlermeldung (optional)" value={f.defectId} options={recent.map((d) => ({ value: d.id, label: `${d.nr} · ${d.article} · ${d.errorType}` }))} onChange={(v) => set('defectId', v)} placeholder="– keine –" />
          </div>
        </div>
      </Card>
      <Card title="Sofortmaßnahme (falls schon klar)" icon={<LuClock />}>
        <div className="grid gap-3">
          <TextField label="Was wurde sofort getan bzw. ist sofort zu tun?" multiline rows={2} value={f.sofort} onChange={(v) => set('sofort', v)} hint="Kann auch erst im Meeting festgelegt werden." />
          <div className="grid gap-3 sm:grid-cols-2">
            <PersonField label="Verantwortlich" value={f.sofortOwner} onChange={(v) => set('sofortOwner', v)} required={!!f.sofort.trim()} error={err.owner} />
            <TextField label="Frist" type="date" value={f.sofortDue} onChange={(v) => set('sofortDue', v)} hint="leer = morgen" />
          </div>
        </div>
      </Card>
      <div className="flex flex-wrap gap-2"><Btn icon={<LuCheck />} onClick={save} data-testid="sfm-save">In die Punkteliste aufnehmen</Btn><Btn variant="secondary" onClick={() => go('/sfm')}>Abbrechen</Btn></div>
    </ToolFrame>
  );
}

// =====================================================================================================
// Detail eines Punktes
// =====================================================================================================
function SfmDetail({ id, from }: { id: string; from?: { days: Parameters<typeof reviewPath>[0]; area: string } }) {
  const backTo = from ? { to: reviewPath(from.days, from.area), label: 'Zurück zur Besprechung' } : { to: '/sfm', label: 'Zur Punkteliste' };
  const nrPending = useNrPending(id);
  const perm = usePerm();
  const all = useStore((s) => s.sfmPoints);
  const measures = useStore((s) => s.measures);
  const defects = useStore((s) => s.defects);
  const officialDefs = useOfficialDefects();
  const analyses = useStore((s) => s.analyses);
  const meetings = useStore((s) => s.sfmMeetings);
  const p = all.find((x) => x.id === id);
  if (!p) return <ToolFrame title="Shopfloor-Meeting (OPL)" icon={<LuUsers />} steps={STEPS} back={backTo}><Empty>Punkt nicht gefunden.</Empty></ToolFrame>;
  const st = sfmStatus(p);
  const due = sfmDue(p, measures);
  const closed = !!p.closedAt;
  const ed = perm.editSfm && !closed;
  const u = (patch: Parameters<typeof actS.update>[1]) => actS.update(p.id, patch);
  const defect = p.defectId ? defects.find((d) => d.id === p.defectId) : undefined;
  const analysis = p.analysisId ? analyses.find((a) => a.id === p.analysisId) : undefined;
  const esc = escalationReasons(p, all, measures, officialDefs);
  const blockers = closeBlockers(p, measures);
  const hist = meetings.flatMap((m) => m.discussed.filter((d) => d.pointId === p.id).map((d) => ({ m, d }))).sort((a, b) => b.d.at.localeCompare(a.d.at));

  const applyAi = (s: SfmSuggestion) => {
    if (!ed) return;
    u({ [s.key]: s.value } as Parameters<typeof actS.update>[1]);
    act.logAI('sfm', p.id, p.nr, `${s.label}: ${s.value}`);
    toast('KI-Vorschlag übernommen – bitte fachlich prüfen.');
  };

  return (
    <ToolFrame
      title={`${nrPending ? 'Nummer wird vergeben …' : p.nr} · ${p.title}`} icon={<LuUsers />}
      subtitle={<span className="flex flex-wrap items-center gap-2"><PrioBadge p={p.prio} /><CatChip c={p.cat} />{p.area} · eingebracht von {p.raisedBy} am {fmtDate(p.createdAt)}</span>}
      steps={STEPS} status={SFM_AMPEL[st]} statusLabel={SFM_STATUS_LABEL[st]} onExport={() => window.print()}
      back={backTo}
      banner={closed ? <Notice kind="ok">Erledigt am {fmtDate(p.closedAt)}{p.closeNote ? ` – ${p.closeNote}` : ''}. Änderungen nur nach begründetem Wiederöffnen.</Notice> : !perm.editSfm ? <LockBanner>{perm.raiseSfm ? 'Du kannst die Sofortmaßnahme abhaken – Maßnahmen festlegen und schließen machen Bearbeiter/QM-Leitung im Meeting.' : 'Nur Lesen.'}</LockBanner> : undefined}
      ai={<PointAi draft={p} all={all} onApply={applyAi} disabled={!ed} />}
      audit={{ type: 'sfm', id: p.id }}
    >
      <Card title="Problem" icon={<LuTriangleAlert />}>
        <div className="grid gap-3">
          <TextField label="Thema" required value={p.title} disabled={!ed} onCommit={(v) => v.trim().length >= 5 ? u({ title: v }) : toast('Thema zu kurz.', 'warn')} />
          <TextField label="Beschreibung" multiline rows={3} value={p.description} disabled={!ed} onCommit={(v) => u({ description: v })} />
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField label="Bereich" required value={p.area} options={pickOptions('sfmBereiche', p.area)} disabled={!ed} onCommit={(v) => v && u({ area: v })} />
            <SelectField label="Kategorie" required value={p.cat} disabled={!ed} options={(Object.keys(SFM_CAT_LABEL) as SfmCat[]).map((c) => ({ value: c, label: SFM_CAT_LABEL[c] }))} onCommit={(v) => v && u({ cat: v as SfmCat })} />
            <SelectField label="Priorität" required value={p.prio} disabled={!ed} options={(['A', 'B', 'C'] as SfmPrio[]).map((x) => ({ value: x, label: SFM_PRIO_LABEL[x] }))} onCommit={(v) => v && u({ prio: v as SfmPrio })} />
          </div>
          <ArticlePicker label="Artikel / Auftrag" value={p.article} articleRef={p.articleRef} disabled={!ed} testId="sfm-article-edit"
            onPick={(h) => u({ article: hitLabel(h), articleRef: h.ref })} onText={(t) => u({ article: t, articleRef: refForText(t) })} />
          {defect && <p className="text-xs text-slate-600">Verknüpfte Fehlermeldung: <Link to={`/fehler/${defect.id}`} className="font-semibold text-brand-700 underline">{defect.nr}</Link> · {defect.errorType} · {defect.location}</p>}
        </div>
      </Card>

      <Card title="1 · Sofortmaßnahme (eindämmen)" icon={<LuClock />} right={due.sofortLate && <span className="rounded bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">ÜBERFÄLLIG</span>}>
        <div className="grid gap-3">
          <TextField label="Was wird sofort getan?" required multiline rows={2} value={p.sofort} disabled={!ed} onCommit={(v) => u({ sofort: v })} />
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <PersonField label="Verantwortlich" required value={p.sofortOwner} disabled={!ed} onCommit={(v) => u({ sofortOwner: v })} error={!!p.sofort.trim() && !p.sofortOwner.trim() && 'Verantwortlichen eintragen'} />
            <TextField label="Frist" type="date" required value={p.sofortDue} disabled={!ed} onCommit={(v) => u({ sofortDue: v })} />
            <Btn variant={p.sofortDone ? 'secondary' : 'success'} icon={<LuSquareCheck />} disabled={closed || !perm.raiseSfm || !p.sofort.trim()} onClick={() => actS.toggleSofort(p.id)} data-testid="sofort-done">{p.sofortDone ? 'Wieder öffnen' : 'Erledigt'}</Btn>
          </div>
        </div>
      </Card>

      <Card title="2 · Langfristmaßnahme (abstellen)" icon={<LuListChecks />} right={due.measure && <Link to="/capa" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">im Maßnahmen-Cockpit <LuArrowUpRight /></Link>}>
        <div className="grid gap-3">
          <TextField label="Was verhindert, dass es wieder passiert?" multiline rows={2} value={p.lang} disabled={!ed} onCommit={(v) => u({ lang: v })} />
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <PersonField label="Verantwortlich" value={p.langOwner} disabled={!ed} onCommit={(v) => u({ langOwner: v })} />
            <TextField label="Frist" type="date" value={p.langDue} disabled={!ed} onCommit={(v) => u({ langDue: v })} />
            {due.measure ? (
              <span className={cx('inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-xs font-bold', due.measure.done ? 'bg-emerald-100 text-emerald-800' : due.langLate ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900')} data-testid="lang-state">
                {due.measure.done ? <><LuCircleCheck /> erledigt {fmtDate(due.measure.doneAt)}</> : due.langLate ? 'überfällig – Eskalation im Cockpit' : 'offen im Cockpit'}
              </span>
            ) : <Btn variant="primary" icon={<LuArrowUpRight />} disabled={!ed || !p.lang.trim() || !p.langOwner.trim() || !p.langDue} onClick={() => actS.pushLang(p.id)} data-testid="push-lang">Ins Maßnahmen-Cockpit</Btn>}
          </div>
          {!due.measure && (
            <TextField label="… oder: keine Langfristmaßnahme nötig, weil" value={p.langNotNeeded} disabled={!ed} onCommit={(v) => u({ langNotNeeded: v })} hint="z. B. Einzelfall durch Fremdeinwirkung – die Begründung wird protokolliert." />
          )}
        </div>
      </Card>

      <Card title="3 · Eskalation in die Problemlösung" icon={<LuRepeat />}>
        {analysis ? (
          <Notice kind="info">In Ursachenanalyse <Link to={`/analyse/${analysis.id}`} className="font-semibold underline">{analysis.nr}</Link> eskaliert{analysis.reportId ? ' – daraus ist ein 8D-Report entstanden' : ''}. Der Punkt bleibt in der OPL sichtbar, bis die Maßnahmen wirken.</Notice>
        ) : (
          <EscalateBox p={p} reasons={esc} hasDefect={!!defect} canEdit={ed} />
        )}
      </Card>

      <Card title="4 · Abschluss (Wirksamkeit)" icon={<LuCircleCheck />}>
        {closed ? (
          <ReopenBox id={p.id} canEdit={perm.editSfm} />
        ) : (
          <CloseBox p={p} blockers={blockers} canEdit={ed} />
        )}
      </Card>

      {hist.length > 0 && (
        <Card title="Im Meeting besprochen" icon={<LuUsers />}>
          <ul className="space-y-1.5 text-sm">{hist.map(({ m, d }) => <li key={m.id + d.at}><Link to={`/sfm/meeting/${m.id}`} className="font-semibold text-brand-700 hover:underline">{m.nr}</Link> <span className="text-xs text-slate-500">{fmtDate(d.at)}</span> – {d.decision}</li>)}</ul>
        </Card>
      )}
    </ToolFrame>
  );
}

function EscalateBox({ p, reasons, hasDefect, canEdit }: { p: SfmPoint; reasons: string[]; hasDefect: boolean; canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const [art, setArt] = useState(p.article);
  const [type, setType] = useState(guessErrorType(p) || '');
  const [loc, setLoc] = useState(areaToLocation(p.area));
  const run = () => {
    if (!hasDefect && (!art.trim() || !type || !loc)) { toast('Für die Fehlermeldung braucht es Artikel, Fehlerart und Fehlerort.', 'warn'); return; }
    const aid = actS.escalate(p.id, { article: art.trim(), articleRef: refForText(art), errorType: type, location: loc });
    if (aid) { toast('Ursachenanalyse angelegt – Daten aus dem OPL-Punkt übernommen.'); go(`/analyse/${aid}`); }
  };
  return (
    <div className="space-y-3">
      {reasons.length ? (
        <div className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-3 text-sm" data-testid="escalate-reasons">
          <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Hinweis (ungeprüft)</span>
          <p className="mt-1 font-semibold text-amber-900">Dieser Punkt sollte in die Ursachenanalyse (5W/Ishikawa → 8D):</p>
          <ul className="mt-1 list-disc pl-5 text-amber-900">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      ) : <p className="text-sm text-slate-600">Der Shopfloor reicht, solange das Problem einmalig ist und die Maßnahmen wirken. Bei Wiederholern, Kundenbezug oder Stillstand: eskalieren.</p>}
      {!open ? <Btn variant={reasons.length ? 'warn' : 'secondary'} icon={<LuArrowUpRight />} disabled={!canEdit} onClick={() => setOpen(true)} data-testid="escalate-open">Ursachenanalyse starten …</Btn> : (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
          {hasDefect ? <p className="mb-2 text-sm">Die verknüpfte Fehlermeldung wird als Grundlage verwendet.</p> : (
            <>
              <p className="mb-2 text-xs text-slate-600">Es wird eine Fehlermeldung aus diesem Punkt erzeugt (Thema, Beschreibung, Sofortmaßnahme werden übernommen) – nur noch diese drei Angaben prüfen:</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <ArticlePicker label="Artikel / Bauteil" required live value={art} articleRef={refForText(art)} error={!art.trim() && 'Pflicht'} testId="sfm-escalate-article"
                  onPick={(h) => setArt(hitLabel(h))} onText={setArt} />
                <SelectField label="Fehlerart" required value={type} options={pickOptions('fehlerarten', type)} onChange={setType} error={!type && 'Pflicht'} hint={guessErrorType(p) ? 'KI-Vorschlag aus dem Text – bitte prüfen' : undefined} />
                <SelectField label="Fehlerort" required value={loc} options={activeItems('fehlerorte').filter((x) => !x.flags?.includes('customer')).map((x) => x.label)} onChange={setLoc} error={!loc && 'Pflicht'} />
              </div>
            </>
          )}
          <div className="mt-3 flex gap-2"><Btn icon={<LuArrowUpRight />} onClick={run} data-testid="escalate-run">Analyse anlegen &amp; öffnen</Btn><Btn variant="secondary" onClick={() => setOpen(false)}>Abbrechen</Btn></div>
        </div>
      )}
    </div>
  );
}

function CloseBox({ p, blockers, canEdit }: { p: SfmPoint; blockers: string[]; canEdit: boolean }) {
  const [note, setNote] = useState('');
  return (
    <div className="space-y-3">
      {blockers.length ? (
        <ul className="space-y-1 text-sm" data-testid="close-blockers">{blockers.map((b) => <li key={b} className="flex items-center gap-2 text-red-700"><LuX className="shrink-0" />{b}</li>)}</ul>
      ) : <Notice kind="ok">Sofort- und Langfristmaßnahme sind erledigt. Hat es gewirkt? Dann schließen.</Notice>}
      <TextField label="Wirksamkeit – woran sieht man, dass es gewirkt hat?" value={note} onChange={setNote} disabled={!canEdit || blockers.length > 0} placeholder="z. B. 2 Wochen ohne Wiederholung" />
      <Btn variant="success" icon={<LuCircleCheck />} disabled={!canEdit || blockers.length > 0 || note.trim().length < 3} onClick={() => actS.close(p.id, note)} data-testid="sfm-close">Punkt schließen</Btn>
    </div>
  );
}

function ReopenBox({ id, canEdit }: { id: string; canEdit: boolean }) {
  const [r, setR] = useState('');
  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
      <TextField label="Wieder öffnen – Grund" value={r} onChange={setR} disabled={!canEdit} placeholder="z. B. Fehler erneut aufgetreten" />
      <Btn variant="secondary" icon={<LuRepeat />} disabled={!canEdit || r.trim().length < 3} onClick={() => actS.reopen(id, r)}>Wieder öffnen</Btn>
    </div>
  );
}

// =====================================================================================================
// Meeting-Modus & Protokoll
// =====================================================================================================
function Timer({ start, stop }: { start: string; stop?: string | null }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (stop) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [stop]);
  const sec = Math.max(0, Math.round(((stop ? new Date(stop).getTime() : now) - new Date(start).getTime()) / 1000));
  const over = sec > 15 * 60;
  return <span className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-sm font-bold', over ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-700')} title="Ziel: 15 Minuten" data-testid="meeting-timer"><LuClock />{String(Math.floor(sec / 60)).padStart(2, '0')}:{String(sec % 60).padStart(2, '0')}{over ? ' · > 15 min' : ''}</span>;
}

function SfmMeetingPage({ id }: { id: string }) {
  const perm = usePerm();
  const meetings = useStore((s) => s.sfmMeetings);
  const points = useStore((s) => s.sfmPoints);
  const measures = useStore((s) => s.measures);
  const officialDefs = useOfficialDefects();
  const m = meetings.find((x) => x.id === id);
  if (!m) return <ToolFrame title="Shopfloor-Meeting" icon={<LuUsers />} steps={STEPS} back={{ to: '/sfm', label: 'Zur Punkteliste' }}><Empty>Meeting nicht gefunden.</Empty></ToolFrame>;
  const running = !m.closedAt;
  const prev = lastClosedMeeting(meetings.filter((x) => x.id !== m.id && (x.closedAt ?? '') < m.startedAt));
  const sections = agenda(points, measures, prev?.closedAt ?? undefined);
  const total = sections.reduce((a, s) => a + s.items.length, 0);
  const done = new Set(m.discussed.map((d) => d.pointId));
  const ed = running && perm.editSfm;
  const escRows = points.filter((p) => !p.closedAt).map((p) => ({ p, esc: escalationReasons(p, points, measures, officialDefs) })).filter((r) => r.esc.length);
  const noOwner = points.filter((p) => !p.closedAt && (!p.sofort.trim() || !p.sofortOwner.trim()));

  return (
    <ToolFrame
      title={`Shopfloor-Meeting ${m.nr}`} icon={<LuUsers />}
      subtitle={`${fmtDateTime(m.startedAt)} · Moderation ${m.moderator}`}
      steps={STEPS} status={running ? 'in_arbeit' : 'freigegeben'} statusLabel={running ? 'Meeting läuft' : 'Protokoll eingefroren'}
      onExport={() => window.print()} exportLabel={running ? 'Als PDF exportieren' : 'Protokoll als PDF'}
      headerExtra={<Timer start={m.startedAt} stop={m.closedAt} />}
      back={{ to: '/sfm', label: 'Zur Punkteliste' }}
      ai={running ? (
        <Card tone="ai" title="KI-Moderationshilfe" icon={<LuSparkles className="text-amber-500" />}>
          <p className="mb-2 text-xs text-slate-600">Hinweise für die Runde – entschieden wird im Team.</p>
          {noOwner.length > 0 && <div className="mb-3 text-xs"><b className="text-red-700">Ohne Sofortmaßnahme/Verantwortlichen:</b><ul className="mt-1 space-y-0.5">{noOwner.map((p) => <li key={p.id}><Link to={`/sfm/${p.id}`} className="font-semibold text-brand-700 hover:underline">{p.nr}</Link> {p.title}</li>)}</ul></div>}
          {escRows.length > 0 ? <div className="text-xs"><b className="text-amber-900">Eskalation ansprechen:</b><ul className="mt-1 space-y-1">{escRows.map(({ p, esc }) => <li key={p.id}><Link to={`/sfm/${p.id}`} className="font-semibold text-brand-700 hover:underline">{p.nr}</Link> – {esc[0]}</li>)}</ul></div> : <p className="text-xs text-slate-500">Keine Eskalation nötig.</p>}
        </Card>
      ) : undefined}
      audit={{ type: 'sfm', id: m.id }}
    >
      <Card>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <b>Teams:</b>
          {running ? Array.from(new Set([...pickLabels('teams'), ...m.teams])).map((t) => (
            <button key={t} type="button" disabled={!ed} onClick={() => actS.setTeams(m.id, m.teams.includes(t) ? m.teams.filter((x) => x !== t) : [...m.teams, t])} aria-pressed={m.teams.includes(t)}
              className={cx('rounded-full border px-2.5 py-1 text-xs font-semibold', m.teams.includes(t) ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-500')}>{t}</button>
          )) : m.teams.map((t) => <span key={t} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{t}</span>)}
        </div>
        {running && (
          <div className="mt-3">
            <div className="mb-1 flex justify-between text-xs font-semibold text-slate-600"><span>Fortschritt</span><span data-testid="meeting-progress">{m.discussed.length} / {total} besprochen</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${total ? Math.min(100, (m.discussed.length / total) * 100) : 0}%` }} /></div>
          </div>
        )}
      </Card>

      {running ? (
        <>
          {sections.map((s) => s.items.length > 0 && (
            <Card key={s.key} title={`${s.title} (${s.items.length})`} icon={s.key === 'ueberfaellig' ? <LuTriangleAlert className="text-red-600" /> : s.key === 'neu' ? <LuPlus /> : <LuListChecks />}>
              <p className="-mt-1 mb-3 text-xs text-slate-500">{s.hint}</p>
              <ul className="space-y-2" data-section={s.key}>{s.items.map((p) => <MeetingItem key={p.id} p={p} m={m} measures={measures} discussed={done.has(p.id)} canEdit={ed} canTick={running && perm.raiseSfm} />)}</ul>
            </Card>
          ))}
          {total === 0 && <Empty>Keine offenen Punkte – kurze Runde heute.</Empty>}
          <QuickAdd meetingId={m.id} canAdd={running && perm.raiseSfm} />
          <Card title="Notizen & Abschluss" icon={<LuCircleCheck />}>
            <TextField label="Allgemeine Notizen (Info an alle, Termine, Lob)" multiline rows={2} value={m.notes} disabled={!ed} onCommit={(v) => actS.setNotes(m.id, v)} />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Btn variant="success" icon={<LuCircleCheck />} disabled={!ed} onClick={() => { actS.closeMeeting(m.id); toast('Meeting abgeschlossen – Protokoll eingefroren.'); }} data-testid="meeting-close">Meeting abschließen &amp; Protokoll einfrieren</Btn>
              {total - m.discussed.length > 0 && <span className="text-xs text-amber-700">{total - m.discussed.length} Punkte noch nicht besprochen – sie bleiben offen für das nächste Meeting.</span>}
            </div>
          </Card>
        </>
      ) : <MeetingProtocol m={m} points={points} />}
    </ToolFrame>
  );
}

function MeetingItem({ p, m, measures, discussed, canEdit, canTick }: { p: SfmPoint; m: SfmMeeting; measures: Measure[]; discussed: boolean; canEdit: boolean; canTick: boolean }) {
  const due = sfmDue(p, measures);
  const [dec, setDec] = useState('');
  const entry = m.discussed.find((d) => d.pointId === p.id);
  const [edit, setEdit] = useState(false);
  return (
    <li className={cx('rounded-2xl border p-3', discussed ? 'border-emerald-200 bg-emerald-50/40' : due.late ? 'border-red-300 bg-red-50/40' : 'border-slate-200 bg-white')} data-meeting-item={p.nr}>
      <div className="flex items-start gap-3">
        <PrioBadge p={p.prio} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]"><Link to={`/sfm/${p.id}`} className="font-bold text-brand-700 hover:underline">{p.nr}</Link><CatChip c={p.cat} /><span className="text-slate-500">{p.area} · {p.raisedBy}</span></div>
          <div className="text-sm font-semibold text-slate-900">{p.title}</div>
          <div className="mt-1.5 grid gap-1 text-xs sm:grid-cols-2">
            <ActionLine label="Sofort" text={p.sofort} owner={p.sofortOwner} due={p.sofortDue} done={p.sofortDone} late={due.sofortLate} />
            <ActionLine label="Langfrist" text={p.lang || (p.langNotNeeded ? `nicht nötig – ${p.langNotNeeded}` : '')} owner={p.langOwner} due={due.measure?.due ?? p.langDue} done={!!due.measure?.done || !!p.langNotNeeded} late={due.langLate} cockpit={!!due.measure} />
          </div>
          {(edit || (canEdit && (!p.sofort.trim() || !p.sofortOwner.trim()))) && canEdit && (
            <div className="mt-2 grid gap-2 rounded-xl bg-slate-50 p-2 sm:grid-cols-[2fr_1fr_auto]" data-testid="inline-sofort">
              <TextField label="Sofortmaßnahme" value={p.sofort} onCommit={(v) => actS.update(p.id, { sofort: v })} />
              <PersonField label="Verantwortlich" value={p.sofortOwner} onCommit={(v) => actS.update(p.id, { sofortOwner: v })} />
              <TextField label="Frist" type="date" value={p.sofortDue} onCommit={(v) => actS.update(p.id, { sofortDue: v })} />
            </div>
          )}
          {discussed ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-800"><LuCircleCheck /> Besprochen: {entry?.decision}</p>
          ) : (canEdit || canTick) && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input value={dec} onChange={(e) => setDec(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && canEdit) { actS.discuss(m.id, p.id, dec); setDec(''); } }} placeholder="Entscheidung / Stand (optional)" aria-label={`Entscheidung zu ${p.nr}`} disabled={!canEdit} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm" />
              {p.sofort.trim() && !p.sofortDone && <Btn small variant="secondary" icon={<LuSquareCheck />} disabled={!canTick} onClick={() => actS.toggleSofort(p.id)}>Sofort erledigt</Btn>}
              {canEdit && !edit && p.sofort.trim() && p.sofortOwner.trim() && <Btn small variant="secondary" onClick={() => setEdit(true)}>Ändern</Btn>}
              <Btn small variant="success" icon={<LuCheck />} disabled={!canEdit} onClick={() => { actS.discuss(m.id, p.id, dec); setDec(''); setEdit(false); }} data-testid="discuss">Besprochen</Btn>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function QuickAdd({ meetingId, canAdd }: { meetingId: string; canAdd: boolean }) {
  const [t, setT] = useState('');
  const [area, setArea] = useState('');
  const [prio, setPrio] = useState<SfmPrio>('B');
  const all = useStore((s) => s.sfmPoints);
  if (!canAdd) return null;
  const sug = suggestForPoint({ id: '', title: t, description: '', cat: 'Q', area, prio, sofort: 'x', lang: 'x' }, all);
  const cat = (sug.find((s) => s.key === 'cat')?.value as SfmCat) ?? 'Q';
  const add = () => {
    if (t.trim().length < 5 || !area) { toast('Thema (mind. 5 Zeichen) und Bereich angeben.', 'warn'); return; }
    const p = actS.addPoint({ title: t, description: '', area, cat, prio, article: '' }, meetingId);
    trackNr('shopfloor', p.id); void savedNr('shopfloor', () => getState().sfmPoints.find((x) => x.id === p.id)?.nr, p.nr).then((nr) => toast(`${nr} aufgenommen – erscheint unter „Neu“.`)).catch(() => undefined); setT(''); setArea('');
  };
  return (
    <Card title="Neuer Punkt aus der Runde" icon={<LuPlus />}>
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr_auto_auto] sm:items-end" data-testid="quick-add">
        <TextField label="Thema" value={t} onChange={(v) => { setT(v); const a = suggestForPoint({ id: '', title: v, description: '', cat: 'Q', area: '', prio: 'B', sofort: 'x', lang: 'x' }, all).find((s) => s.key === 'area'); if (a && !area) setArea(a.value); }} placeholder="Problem in einem Satz" />
        <SelectField label="Bereich" value={area} options={pickOptions('sfmBereiche', area)} onChange={setArea} />
        <SelectField label="Prio" value={prio} options={['A', 'B', 'C']} onChange={(v) => setPrio((v || 'B') as SfmPrio)} placeholder="–" />
        <Btn icon={<LuPlus />} onClick={add}>Aufnehmen</Btn>
      </div>
      {t.trim().length >= 5 && <p className="mt-1.5 text-[11px] text-slate-500">Kategorie (KI-Vorschlag): <b>{SFM_CAT_LABEL[cat]}</b> – im Detail änderbar.</p>}
    </Card>
  );
}

function MeetingProtocol({ m, points }: { m: SfmMeeting; points: SfmPoint[] }) {
  const byId = new Map(points.map((p) => [p.id, p]));
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Besprochen" value={m.discussed.length} />
        <Stat label="Neue Punkte" value={m.summary?.newPoints ?? 0} />
        <Stat label="Offen danach" value={m.summary?.open ?? 0} tone="amber" />
        <Stat label="Überfällig danach" value={m.summary?.overdue ?? 0} tone={m.summary?.overdue ? 'red' : 'green'} />
      </div>
      <Card title="Protokoll" icon={<LuListChecks />}>
        {m.discussed.length === 0 ? <Empty>Keine Punkte besprochen.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm" data-testid="protocol">
              <thead className="text-xs text-slate-500"><tr><th className="py-1.5 pr-3">Nr.</th><th className="py-1.5 pr-3">Thema</th><th className="py-1.5 pr-3">Entscheidung / Stand</th><th className="py-1.5">Sofort-Verantw.</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {m.discussed.map((d) => { const p = byId.get(d.pointId); return (
                  <tr key={d.pointId}><td className="py-2 pr-3 align-top"><Link to={`/sfm/${d.pointId}`} className="font-semibold text-brand-700 hover:underline">{d.nr}</Link></td><td className="py-2 pr-3 align-top">{d.title}</td><td className="py-2 pr-3 align-top">{d.decision}</td><td className="py-2 align-top text-xs">{p?.sofortOwner || '–'}</td></tr>
                ); })}
              </tbody>
            </table>
          </div>
        )}
        {m.notes && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm"><b>Notizen:</b> {m.notes}</p>}
        <p className="mt-3 font-mono text-[11px] text-slate-500">Abgeschlossen {fmtDateTime(m.closedAt!)} · SHA-256 {m.hash}</p>
      </Card>
    </>
  );
}

