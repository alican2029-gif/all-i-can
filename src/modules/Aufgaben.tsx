import { useMemo, useState } from 'react';
import { LuCalendarDays, LuCheck, LuFileDown, LuListFilter, LuListTodo, LuSparkles, LuTriangleAlert, LuUsers } from 'react-icons/lu';
import { act, useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { Link } from '../lib/router';
import { cx, fmtDate, addDays, todayISO } from '../lib/util';
import { actS } from '../lib/sfmStore';
import { actA } from '../lib/auditStore';
import { actP } from '../lib/projectStore';
import { BUCKET_LABEL, allPeople, bucketOf, defaultMe, openOwners, overdueDays, personKey, tasksFor, toIcs, type Bucket, type Task, type TaskSource } from '../lib/tasks';
import { COUNT_RULES, LOAD_NOTE, SOURCE_AREA, countTasks, findUnassigned, hiddenAreaCount, hiddenAreaText, monthLabel, monthOf, roleContext, visibleTasks, gateAll } from '../lib/loadLogic';
import { gateOf, loadIndexFor } from '../lib/loadIndex';
import { personOptions, personStatus } from '../lib/people';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty, MoreMenu, Notice, Stat } from '../components/ui';
import { TAB_BUCKETS, TAB_LABEL, activeFilters, defaultTab, tabCounts, type TaskTab } from '../lib/taskTabsLogic';
import { toast } from '../lib/toast';
import { AbsenceCard } from './Vertretung';
import { useDeputies } from '../lib/vertretungStore';
import { actRefOf, isDeputizableTask, rangeLabel, representing, unseenReturns, type DeputyRow } from '../lib/deputyLogic';
import { logDeputyActCloud } from '../lib/db/vertretung';
import { dbMessage } from '../lib/db/client';

const STEPS: [string, string, string] = [
  'Deine persönliche offene Punkteliste: Alles, wofür du verantwortlich bist – Maßnahmen aus 8D, FMEA, Pareto, Shopfloor und Audits, Arbeitspakete und Meilensteine aus Projekten, Sofortmaßnahmen, Audits, Termine und Prüfaufträge deiner Abteilung – an einem Ort.',
  'Nichts – die Liste baut sich selbst aus den anderen Werkzeugen. Du hakst hier direkt ab oder springst mit einem Klick in den Vorgang.',
  'Erledigt-Haken wirken sofort im Ursprung (Maßnahmen-Cockpit, Shopfloor-OPL, Termine) und werden dort im Audit-Trail protokolliert. Überfälliges eskaliert wie im Cockpit. Fristen lassen sich als Kalenderdatei (.ics) in Outlook oder aufs Handy übernehmen.',
];
const SRC_CLS: Record<TaskSource, string> = { Maßnahme: 'bg-brand-50 text-brand-800', Wirksamkeit: 'bg-emerald-50 text-emerald-900', Shopfloor: 'bg-sky-50 text-sky-800', Audit: 'bg-violet-50 text-violet-800', Feststellung: 'bg-violet-50 text-violet-800', Termin: 'bg-amber-50 text-amber-900', '8D': 'bg-slate-100 text-slate-700', Prüfauftrag: 'bg-emerald-50 text-emerald-800', Projekt: 'bg-indigo-50 text-indigo-800', Dokument: 'bg-teal-50 text-teal-800', Anlage: 'bg-rust-50 text-rust-900', Prüfmittel: 'bg-rust-50 text-rust-900', Schulung: 'bg-sky-50 text-sky-900', Erstprüfung: 'bg-amber-50 text-amber-900' };

export function AufgabenPage() {
  const s = useStore((x) => x);
  const perm = usePerm();
  // Team-Ansicht (andere Personen) nur für Bearbeiter / QM-Leitung – sonst immer die eigene Liste
  const person = perm.editCapa ? s.me ?? defaultMe(s) : defaultMe(s);
  const mine = personKey(person) === personKey(defaultMe(s));
  // eigene Person immer wählbar – auch ohne Eintrag in Benutzer-/Mitarbeiterliste (Altstand ohne Anmeldung)
  const people = useMemo(() => { const l = allPeople(s); return l.some((p) => personKey(p) === personKey(person)) ? l : [person, ...l]; }, [s, person]);
  const [src, setSrc] = useState<TaskSource | ''>('');
  const [showDone, setShowDone] = useState(false);
  const [tab, setTab] = useState<TaskTab | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Eigene Liste: nichts verschwindet still (auch Aufgaben aus Bereichen ohne eigenes Leserecht bleiben sichtbar, mit Hinweis).
  // Liste einer anderen Person: nur Bereiche, die man selbst sehen darf – ohne zu verraten, ob dort etwas liegt.
  const gate = useMemo(() => gateOf(s), [s]);
  const all = useMemo(() => { const a = tasksFor(s, person, true); return mine ? a : visibleTasks(a, gate); }, [s, person, mine, gate]);
  const open = all.filter((t) => !t.done);
  const cnt = useMemo(() => countTasks(open, todayISO()), [open]);
  const offModule = useMemo(() => (mine ? tasksFor(s, person, false, true).length - tasksFor(s, person, false).length : 0), [s, person, mine]);
  const noRights = mine ? open.filter((t) => !gate.rights(SOURCE_AREA[t.source])).length : 0;
  const hiddenText = !mine ? hiddenAreaText(hiddenAreaCount(gate)) : '';
  const doneRecent = all.filter((t) => t.done && (!t.doneAt || t.doneAt >= addDays(-30)));
  const list = (showDone ? [...open, ...doneRecent] : open).filter((t) => !src || t.source === src);
  const by = (b: Bucket) => list.filter((t) => bucketOf(t) === b).sort((a, c) => (a.due || '9').localeCompare(c.due || '9'));
  const late = open.filter((t) => bucketOf(t) === 'ueberfaellig');
  const week = open.filter((t) => ['heute', 'woche'].includes(bucketOf(t)));
  const counts = tabCounts(list.map((t) => bucketOf(t)));
  const shownTab: TaskTab = tab && (tab !== 'erledigt' || showDone) ? tab : defaultTab(counts);
  const nFilters = activeFilters({ src, showDone, otherPerson: !mine });
  const sources = Array.from(new Set(open.map((t) => t.source)));
  // Vertretung (E3-4): Aufgaben der heute vertretenen Personen zusätzlich, nur in der eigenen Liste; Rechte bleiben die eigenen
  const dep = useDeputies();
  const unseenBack = unseenReturns(dep.returns).length;
  const covers = useMemo(() => (mine && dep.list ? representing(dep.list) : []), [mine, dep.list]);
  const covered = useMemo(() => covers.map((r) => ({ r, tasks: tasksFor(s, r.absentName).filter(isDeputizableTask).sort((a, c) => (a.due || '9').localeCompare(c.due || '9')) })), [covers, s]);

  const can = (t: Task) => !!t.action && (t.action.kind === 'measure' ? perm.editCapa : t.action.kind === 'sofort' ? perm.raiseSfm : t.action.kind === 'ptask' || t.action.kind === 'pms' ? perm.editProject : t.action.kind === 'dokread' ? false : perm.editAudit);
  const tick = (t: Task) => {
    if (!t.action) return;
    if (t.action.kind === 'measure') act.toggleMeasure(t.action.id);
    else if (t.action.kind === 'sofort') actS.toggleSofort(t.action.id);
    else if (t.action.kind === 'ptask') actP.toggleTask(t.action.pid!, t.action.id);
    else if (t.action.kind === 'pms') actP.toggleMilestone(t.action.pid!, t.action.id);
    else actA.toggleEvent(t.action.id);
    toast(t.done ? 'Wieder geöffnet.' : 'Erledigt – im Ursprung protokolliert.');
  };
  // In Vertretung: erst „im Auftrag“ protokollieren (der Server prüft die gültige Vertretung), dann die eigentliche Aktion – schlägt das Protokoll fehl, passiert nichts
  const tickFor = async (r: DeputyRow, t: Task) => {
    if (!t.action) return;
    const ref = actRefOf(t.action.kind);
    if (!ref) { toast('Diese Aufgabe ist nicht vertretbar.', 'warn'); return; }
    try { await logDeputyActCloud(r.absentUser, ref, t.action.id, t.title, t.done ? 'bearbeitet' : 'erledigt'); }
    catch (e) { toast(dbMessage(e), 'warn'); return; }
    tick(t);
    toast(`${t.done ? 'Wieder geöffnet' : 'Erledigt'} im Auftrag von ${r.absentName} – protokolliert.`);
  };
  const ics = () => {
    const blob = new Blob([toIcs(person, open)], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `Aufgaben_${person.split('(')[0].trim().replace(/\W+/g, '_')}.ics`; a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <ToolFrame
      title="Meine Aufgaben" icon={<LuListTodo />}
      subtitle={<span>Persönliche offene Punkteliste von <b data-testid="me-name">{person}</b></span>}
      steps={STEPS}
      headerExtra={<>
        <Btn variant="secondary" icon={<LuListFilter />} onClick={() => setFiltersOpen(!filtersOpen)} aria-expanded={filtersOpen} data-testid="task-filter-toggle">{nFilters ? `Filter (${nFilters})` : 'Filter'}</Btn>
        <MoreMenu items={[
          { label: 'In Kalender (.ics)', icon: <LuCalendarDays />, onClick: () => (open.some((t) => t.due) ? ics() : toast('Keine Aufgabe mit Frist für den Kalender.', 'warn')), testId: 'ics' },
          { label: 'Als PDF exportieren', icon: <LuFileDown />, onClick: () => window.print() },
        ]} />
      </>}
      ai={<FocusCard tasks={open} />}
    >
      {mine && unseenBack > 0 && <Notice kind="info"><span className="flex flex-wrap items-center gap-2">Es gibt eine Übersicht zu deiner Abwesenheit. <Btn small variant="secondary" onClick={() => document.getElementById('abwesenheit')?.scrollIntoView({ behavior: 'smooth' })}>Ansehen</Btn></span></Notice>}
      {offModule > 0 && <Notice kind="info"><span data-testid="off-module-note">{offModule} {offModule === 1 ? 'offene Aufgabe gehört' : 'offene Aufgaben gehören'} zu Modulen, die deine Firma ausgeschaltet hat – sie werden hier nicht angezeigt.</span></Notice>}
      {noRights > 0 && <Notice kind="info"><span data-testid="no-rights-note">{noRights} {noRights === 1 ? 'Aufgabe stammt' : 'Aufgaben stammen'} aus Bereichen, für die dir die Ansicht fehlt. {noRights === 1 ? 'Sie bleibt' : 'Sie bleiben'} hier sichtbar; bearbeiten kannst du sie nur mit dem passenden Recht.</span></Notice>}
      {hiddenText && <Notice kind="info"><span data-testid="hidden-note">{hiddenText}</span></Notice>}
      <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 max-md:order-2 md:grid-cols-4">
        <Stat label="Offen" value={cnt.open} tone="amber" sub={cnt.open !== open.length ? 'Audit und Termin mit Audit-Bezug zählen einmal' : undefined} />
        <Stat label="Überfällig" value={cnt.late} tone={cnt.late ? 'red' : 'green'} sub={cnt.late ? `ältestes ${Math.max(...late.map((t) => overdueDays(t)))} Tage` : 'alles im Plan'} />
        <Stat label="Fällig in 14 Tagen" value={cnt.soon} />
        <Stat label="Erledigt (30 Tage)" value={doneRecent.length} tone="green" />
      </div>

      <Card>
        <div className="no-print mb-3 flex gap-1.5" role="tablist" aria-label="Fälligkeit">
          {(['jetzt', 'woche', 'spaeter', ...(showDone ? ['erledigt'] : [])] as TaskTab[]).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={shownTab === k} onClick={() => setTab(k)} data-testid={`task-tab-${k}`}
              className={cx('flex min-h-12 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full border px-2 text-sm font-semibold xl:min-h-10', shownTab === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50')}>
              <span className="truncate">{TAB_LABEL[k]}</span>
              <span className={cx('rounded-full px-1.5 text-xs', shownTab === k ? 'bg-white/20' : k === 'jetzt' && counts.jetzt ? 'bg-red-100 text-red-800' : 'bg-slate-100')}>{counts[k]}</span>
            </button>
          ))}
        </div>
        {filtersOpen && (
          <div className="no-print mb-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3" data-testid="task-filters">
            {perm.editCapa && (
              <label className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-700">
                <span>Person:</span>
                <select data-testid="me-switch" value={people.find((p) => personKey(p) === personKey(person)) ?? person} onChange={(e) => actA.setMe(e.target.value)} className="min-h-12 max-w-full rounded-full border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 xl:min-h-10">
                  {people.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                {!mine && <Btn small variant="secondary" onClick={() => actA.setMe(defaultMe(s))}>Zu meiner Liste</Btn>}
              </label>
            )}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quelle">
              <button type="button" onClick={() => setSrc('')} className={cx('min-h-12 rounded-full border px-3 text-xs font-bold xl:min-h-9', !src ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>Alle ({open.length})</button>
              {sources.map((x) => <button key={x} type="button" onClick={() => setSrc(x)} className={cx('min-h-12 rounded-full border px-3 text-xs font-bold xl:min-h-9', src === x ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{x} ({open.filter((t) => t.source === x).length})</button>)}
            </div>
            <label className="flex min-h-12 items-center gap-2 text-sm font-semibold text-slate-700 xl:min-h-9"><input type="checkbox" className="h-5 w-5" checked={showDone} onChange={(e) => { setShowDone(e.target.checked); if (!e.target.checked && tab === 'erledigt') setTab(null); }} /> Erledigte (30 Tage) zeigen</label>
          </div>
        )}
        {list.length === 0 ? <Empty>Keine Aufgaben – gute Arbeit.</Empty> : counts[shownTab] === 0 ? <Empty>In „{TAB_LABEL[shownTab]}“ steht nichts an.</Empty> : (
          <div className="space-y-5" data-testid="task-list">
            {TAB_BUCKETS[shownTab].map((b) => {
              const items = by(b);
              if (!items.length) return null;
              return (
                <section key={b} data-bucket={b}>
                  <h3 className={cx('mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide', b === 'ueberfaellig' ? 'text-red-700' : b === 'heute' ? 'text-amber-700' : 'text-slate-500')}>{b === 'ueberfaellig' && <LuTriangleAlert />}{BUCKET_LABEL[b]} ({items.length})</h3>
                  <ul className="space-y-2">{items.map((t) => <TaskRow key={t.id} t={t} canTick={can(t)} onTick={() => tick(t)} />)}</ul>
                </section>
              );
            })}
          </div>
        )}
      </Card>
      </div>

      {mine && <div id="abwesenheit" className="scroll-mt-28"><AbsenceCard /></div>}

      {covered.map(({ r, tasks }) => (
        <Card key={r.id} title={`In Vertretung für ${r.absentName}`} icon={<LuUsers />} right={<span className="text-xs text-slate-500">bis {rangeLabel(r.to, r.to)} · Rechte bleiben deine eigenen</span>}>
          <div data-testid={`deputy-group-${r.absentUser}`}>
            {tasks.length === 0 ? <Empty>Keine offenen Aufgaben von {r.absentName}.</Empty> : (
              <ul className="space-y-2">{tasks.map((t) => <TaskRow key={t.id} t={t} canTick={can(t)} onTick={() => void tickFor(r, t)} />)}</ul>
            )}
            <p className="mt-2 text-xs text-slate-500">Erledigtes wird „im Auftrag von {r.absentName}“ im Audit-Trail und in der Rückkehr-Übersicht protokolliert. Lesebestätigungen, Unterweisungen und Schulungen bleiben bei {r.absentName}.</p>
          </div>
        </Card>
      ))}

      {(perm.editCapa || perm.role === 'leitung') && <TeamOverview current={person} />}
    </ToolFrame>
  );
}

function TaskRow({ t, canTick, onTick }: { t: Task; canTick: boolean; onTick: () => void }) {
  const late = overdueDays(t);
  return (
    <li data-task={t.id} className={cx('flex flex-wrap items-start gap-3 rounded-2xl border p-3', t.done ? 'border-emerald-200 bg-emerald-50/40' : late ? 'border-red-300 bg-red-50/50' : 'border-slate-200 bg-white')}>
      <div className="min-w-0 flex-[1_1_14rem]">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className={cx('rounded px-1.5 py-0.5 font-bold', SRC_CLS[t.source])}>{t.source}</span>
          <Link to={t.to} className="inline-flex min-h-12 items-center font-semibold text-brand-700 hover:underline sm:min-h-0">{t.origin}</Link>
          {late > 0 && <span className="rounded bg-red-600 px-1.5 py-0.5 font-bold text-white">{late} T ÜBERFÄLLIG{late > 14 ? ' · ESKALATION' : ''}</span>}
        </div>
        <Link to={t.to} className={cx('mt-0.5 flex min-h-12 items-center break-words text-sm font-semibold hover:underline sm:block sm:min-h-0', t.done ? 'text-slate-500 line-through' : 'text-slate-900')}>{t.title}</Link>
        {t.sub && <div className="mt-0.5 line-clamp-2 text-xs text-slate-500">{t.sub}</div>}
      </div>
      <div className="text-right text-xs"><div className="font-semibold uppercase text-slate-500">Frist</div><div className={cx('font-semibold', late ? 'text-red-700' : 'text-slate-800')}>{t.due ? fmtDate(t.due) : '–'}</div></div>
      {t.action && <Btn small variant={t.done ? 'secondary' : 'success'} icon={<LuCheck />} disabled={!canTick} onClick={onTick} title={canTick ? '' : 'Für deine Rolle nicht freigegeben'}>{t.done ? 'Wieder öffnen' : 'Als erledigt markieren'}</Btn>}
    </li>
  );
}

/** KI-Fokus: die drei wichtigsten Dinge für heute – regelbasiert, nachvollziehbar */
function FocusCard({ tasks }: { tasks: Task[] }) {
  // Dringlichkeit: überfällig > heute > bald; Kundenfristen nur dann vorziehen, wenn sie in ≤ 7 Tagen fällig sind
  const days = (t: Task) => Math.round((new Date(t.due + 'T00:00:00').getTime() - new Date(todayISO() + 'T00:00:00').getTime()) / 86400000);
  const weight = (t: Task) => { const d = days(t); return (d < 0 ? 100 + -d * 3 : d === 0 ? 80 : Math.max(0, 40 - d * 3)) + (/reklam|kunde/i.test(t.origin + t.title) && d <= 7 ? 30 : 0) + (t.source === 'Feststellung' ? 8 : 0) + (t.source === 'Shopfloor' ? 6 : 0); };
  const top = [...tasks].filter((t) => t.due).sort((a, b) => weight(b) - weight(a)).slice(0, 3);
  return (
    <Card tone="ai" title="Hinweise: Fokus heute" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">regelbasiert</span>}>
      <p className="mb-2 text-xs text-slate-600">Reihenfolge-Vorschlag: Überfälliges zuerst (je älter, desto weiter oben), Kundenfristen der nächsten 7 Tage vorgezogen, dann Heutiges.</p>
      {top.length === 0 ? <p className="text-xs text-slate-500">Nichts Dringendes.</p> : (
        <ol className="space-y-2 text-sm" data-testid="focus">
          {top.map((t, i) => <li key={t.id} className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2.5"><span className="mr-1 font-extrabold text-amber-800">{i + 1}.</span><Link to={t.to} className="font-semibold text-slate-900 hover:underline">{t.title}</Link><div className="text-xs text-slate-500">{t.origin} · {t.due ? fmtDate(t.due) : ''}{overdueDays(t) ? ` · ${overdueDays(t)} T überfällig` : ''}</div></li>)}
        </ol>
      )}
      <p className="mt-3 text-xs text-slate-500">Änderungen werden im jeweiligen Vorgang im Audit-Trail protokolliert (Maßnahme, Shopfloor-Punkt, Termin).</p>
    </Card>
  );
}

const STATUS_TEXT = { unbekannt: 'Name steht nicht in der Mitarbeiterliste', inaktiv: 'Konto deaktiviert bzw. ausgeschieden', leser: 'Konto nur mit Leserecht' } as const;

/**
 * Team-Übersicht (Paket 5.2): reine Zählwerte je Person, alphabetisch – keine Prozente, keine Balken, keine Rangliste.
 * Nur ab Bearbeitung sichtbar; gezählt wird nur aus Bereichen, die die betrachtende Person selbst sehen darf. Audit-Tage stehen getrennt daneben.
 */
function TeamOverview({ current }: { current: string }) {
  const s = useStore((x) => x);
  const dep = useDeputies();
  const [ym, setYm] = useState(monthOf(todayISO()));
  const idx = loadIndexFor(s, ym);
  const gate = useMemo(() => gateOf(s), [s]);
  const visible = useMemo(() => gateAll(gate), [gate]);
  // In Vertretung: Aufgaben abwesender Personen, die jemand heute vertritt (nur wenn die Vertretungen geladen sind; lokal gibt es keine)
  const covered = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of dep.list?.rows ?? []) {
      if (r.state !== 'aktiv' || r.revokedAt) continue;
      const n = countTasks(visibleTasks(tasksFor(s, r.absentName).filter(isDeputizableTask), gate), todayISO()).open;
      m.set(personKey(r.deputyName), (m.get(personKey(r.deputyName)) ?? 0) + n);
    }
    return m;
  }, [s, dep.list, gate]);
  const rows = useMemo(() => Array.from(idx.others.values()).filter((r) => r.open > 0 || (r.auditDays ?? 0) > 0 || (covered.get(r.key) ?? 0) > 0).sort((a, b) => a.name.localeCompare(b.name, 'de')), [idx, covered]);
  const un = useMemo(() => {
    const names = personOptions(s).map((p) => p.name);
    return findUnassigned(openOwners(s), names, (n) => personStatus(s, n), visible);
  }, [s, visible]);
  const hidden = hiddenAreaText(idx.hidden);
  const auditShown = visible('audit');
  return (
    <Card title="Übersicht je Mitarbeiter" icon={<LuUsers />} right={<span className="text-xs text-slate-500">Klick = Liste dieser Person</span>}>
      <p className="mb-3 text-xs text-slate-600" data-testid="load-note">{LOAD_NOTE} <span title={COUNT_RULES} className="cursor-help underline decoration-dotted">So wird gezählt</span></p>
      <label className="no-print mb-3 flex items-center gap-2 text-xs font-semibold text-slate-600">Audit-Tage im Monat
        <input type="month" value={ym} onChange={(e) => e.target.value && setYm(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1 text-sm" data-testid="load-month" />
      </label>
      {rows.length === 0 ? <Empty>Keine offenen Aufgaben im Team.</Empty> : (
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm" data-testid="team-table">
          <thead className="text-xs text-slate-500"><tr>
            <th className="py-1.5 pr-3">Person</th><th className="py-1.5 pr-3 text-right">Offen</th><th className="py-1.5 pr-3 text-right">davon Maßnahmen</th>
            <th className="py-1.5 pr-3 text-right">Überfällig</th><th className="py-1.5 pr-3 text-right">14 Tage</th>
            {auditShown && <th className="py-1.5 pr-3 text-right">Audit-Tage ({monthLabel(ym)})</th>}
            {dep.list && <th className="py-1.5 text-right" title="Aufgaben abwesender Personen, die heute vertreten werden – nicht in „Offen“ enthalten">In Vertretung</th>}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const ctx = roleContext(s.orgRoles, r.key);
              return (
                <tr key={r.key} className={cx(r.key === personKey(current) && 'bg-brand-50/60')} data-testid={`team-row-${r.key}`}>
                  <td className="py-2 pr-3">
                    <button type="button" className="tap font-semibold text-brand-700 hover:underline" onClick={() => { actA.setMe(r.name); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{r.name}</button>
                    {ctx.length > 0 && <div className="text-xs text-slate-500" data-testid="role-context">Stelle: {ctx.join(', ')}</div>}
                  </td>
                  <td className="py-2 pr-3 text-right">{r.open}</td>
                  <td className="py-2 pr-3 text-right text-slate-600">{r.measures}</td>
                  <td className="py-2 pr-3 text-right font-semibold">{r.late}</td>
                  <td className="py-2 pr-3 text-right">{r.soon}</td>
                  {auditShown && <td className="py-2 pr-3 text-right">{r.auditDays ?? 0}</td>}
                  {dep.list && <td className="py-2 text-right">{covered.get(r.key) ?? 0}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>)}
      <p className="mt-2 text-xs text-slate-500">Personen ohne offene Aufgaben und ohne Audit-Tage sind nicht aufgeführt.{hidden && <> <span data-testid="hidden-note-team">{hidden}</span></>}</p>
      <div className="mt-4" data-testid="unassigned">
        <h4 className="mb-1 text-sm font-bold text-slate-800">Unzugeordnet / Schreibweise prüfen</h4>
        {un.groups.length === 0 && un.variants.length === 0 ? <p className="text-xs text-slate-500">Alle Verantwortlichen offener Einträge sind eindeutig einer Person zugeordnet.</p> : (
          <ul className="space-y-2 text-xs text-slate-700">
            {un.groups.map((g) => (
              <li key={g.key} data-testid="unassigned-group" className="rounded-xl border border-amber-200 bg-amber-50/60 p-2.5">
                <span className="font-semibold">{g.name}</span> – {STATUS_TEXT[g.status]} ({g.items.length} {g.items.length === 1 ? 'Eintrag' : 'Einträge'})
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">{g.items.slice(0, 4).map((it, i) => <Link key={i} to={it.to} className="inline-flex min-h-12 items-center font-semibold text-brand-700 hover:underline sm:min-h-0">{it.label}</Link>)}{g.items.length > 4 && <span className="text-slate-500">+{g.items.length - 4} weitere</span>}</div>
              </li>
            ))}
            {un.variants.map((v) => (
              <li key={v.kind + v.key} data-testid="variant-group" className="rounded-xl border border-amber-200 bg-amber-50/60 p-2.5">
                {v.kind === 'klammer' ? 'Gleicher Name, verschiedene Abteilung – wird als eine Person gezählt: ' : 'Mögliche Schreibvarianten derselben Person – bitte vereinheitlichen: '}
                <span className="font-semibold">{v.names.join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
