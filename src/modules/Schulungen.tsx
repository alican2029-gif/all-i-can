// Schulungen & Qualifikationen: Live-Kompetenzmatrix, Mitarbeiter-Akte (Slide-Over mit 90-Tage-Onboarding und Historie),
// Schulungs-Planer mit .ics-Termin und Erinnerungen (Glocke und Mail über /api/notify).
import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  LuBell, LuCalendarClock, LuCalendarPlus, LuCheck, LuCircleCheck, LuCircleMinus, LuCircleX, LuClock, LuDownload, LuGraduationCap, LuMail, LuPencil,
  LuPhone, LuPlus, LuSearch, LuSparkles, LuTriangleAlert, LuUserPlus, LuUsers,
 LuPenLine,
} from 'react-icons/lu';
import type { AppState, Employee, Skill, SkillCategory, TrainingSession } from '../types';
import { useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { go, Link } from '../lib/router';
import { toast } from '../lib/toast';
import { cx, todayISO } from '../lib/util';
import { PersonList } from '../components/PersonField';
import { catFilter, catLabel, catOptions } from '../lib/picklists';
import { catId } from '../lib/picklistDefs';
import {
  AMPEL_TXT, activeEmployees, activeSkills, cellOf, empName, fmtD, intervalLabel, isRequired, onboardingOf, sessionEvent,
  skillHints, skillStats, suggestParticipants, teamsOfEmployees, type SkillAmpel, type SkillHint,
} from '../lib/skillLogic';
import { actS, emptyEmployee, emptySkill, employeeBlockers, skillBlockers, type EmployeeDraft, type SkillDraft } from '../lib/skillStore';
import { buildIcs, downloadIcs, localToUtc } from '../lib/ics';
import { PinCard } from './Geraete';
import { signAvailable } from '../lib/db/unterschriften';
import { actN } from '../lib/notifyStore';
import { dueReminders } from '../lib/reminderLogic';
import { ToolFrame } from '../components/ToolFrame';
import { AuditCompact } from '../components/AuditTrail';
import { Drawer } from '../components/Drawer';
import { Btn, Card, Dialog, Empty, Notice } from '../components/ui';
import { chosenEvidence, QuizEvidence, useQuizOverview } from '../components/QuizEvidence';
import { reasonOk, runningAttempt } from '../lib/liveQuizLogic';

const STEPS: [string, string, string] = [
  'Ersetzt die Excel-Qualifikationsmatrix: Wer darf welche Maschine bedienen, wessen Unterweisung läuft ab, wo fehlt eine Vertretung – und wie weit sind die Neuen in ihren ersten 90 Tagen?',
  'Einmal je Person Team und Eintrittsdatum, je Qualifikation Gültigkeit und Pflicht-Teams. Danach nur noch: Schulung planen (Thema, Personen, Termin) und nach dem Termin die Teilnahme mit Wirksamkeit bestätigen.',
  'Die Ampeln rechnen sich selbst (Grün gültig · Gelb läuft in ≤ 30 Tagen ab · Rot fehlt/abgelaufen · Grau nicht relevant). Termine gibt es als .ics für Outlook/Apple; Erinnerungen in der Glocke und per Mail 24 h vorher und vor Ablauf. Alles im Audit-Trail.',
];
const TABS = [{ k: 'matrix', t: 'Kompetenzmatrix' }, { k: 'mitarbeiter', t: 'Mitarbeiter' }, { k: 'planer', t: 'Schulungs-Planer' }] as const;
type Tab = (typeof TABS)[number]['k'];
const AMP: Record<SkillAmpel, { I: typeof LuCircleCheck; cls: string; bg: string }> = {
  gruen: { I: LuCircleCheck, cls: 'text-emerald-600', bg: 'bg-emerald-50' },
  gelb: { I: LuClock, cls: 'text-amber-500', bg: 'bg-amber-50' },
  rot: { I: LuCircleX, cls: 'text-red-600', bg: 'bg-red-50' },
  grau: { I: LuCircleMinus, cls: 'text-slate-300', bg: '' },
};
const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';
const FILTER_KEY = 'allican.schulung.filter';

export function SchulungenPage({ param, sub }: { param?: string; sub?: string }) {
  const s = useStore((x) => x);
  const tab: Tab = (TABS.some((t) => t.k === param) ? param : 'matrix') as Tab;
  const hints = useMemo(() => skillHints(s), [s]);
  const [draft, setDraft] = useState<{ skillId: string; participants: string[] } | null>(null);
  const emp = sub ? (s.employees ?? []).find((e) => e.id === sub) : undefined;
  const crit = hints.filter((h) => h.level === 'kritisch').length;
  const rotN = useMemo(() => { const k = activeSkills(s); return activeEmployees(s).reduce((a, e) => a + k.filter((x) => cellOf(s, e, x).ampel === 'rot').length, 0); }, [s]);
  const setTab = (t: Tab) => go(`/schulungen${t === 'matrix' ? '' : `/${t}`}`);
  const openEmp = (id: string) => go(`/schulungen/${tab}/${id}`);
  const closeEmp = () => go(`/schulungen${tab === 'matrix' ? '' : `/${tab}`}`);
  const takeHint = (h: SkillHint) => { if (!h.skillId) { if (h.employeeIds?.[0]) openEmp(h.employeeIds[0]); return; } setDraft({ skillId: h.skillId, participants: h.employeeIds ?? [] }); setTab('planer'); };
  return (
    <ToolFrame title="Schulungen & Qualifikationen" icon={<LuGraduationCap />} subtitle="Kompetenzmatrix, Einarbeitung (90 Tage), Unterweisungen und Termine" steps={STEPS} onExport={() => window.print()}
      status={crit ? 'offen' : rotN ? 'in_pruefung' : 'freigegeben'} statusLabel={crit ? `${crit} kritisch` : rotN ? `${rotN} Lücken` : 'alles aktuell'}
      ai={<SkillAi hints={hints} onTake={takeHint} />}>
      <div className="no-print flex gap-1 overflow-x-auto rounded-2xl bg-slate-100 p-1" role="tablist" aria-label="Ansicht">
        {TABS.map((t) => <button key={t.k} type="button" role="tab" aria-selected={tab === t.k} onClick={() => setTab(t.k)} className={cx('flex-1 whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-bold transition', tab === t.k ? 'bg-white text-brand-800 shadow' : 'text-slate-700 hover:bg-white/60')} data-testid={`sk-tab-${t.k}`}>{t.t}</button>)}
      </div>
      {tab === 'matrix' && <Matrix s={s} onOpen={openEmp} />}
      {tab === 'mitarbeiter' && <EmployeeList s={s} onOpen={openEmp} />}
      {tab === 'planer' && <Planer s={s} draft={draft} clearDraft={() => setDraft(null)} />}
      {emp && <Akte e={emp} s={s} onClose={closeEmp} />}
    </ToolFrame>
  );
}

// =====================================================================================================
// Tab 1: Live-Kompetenzmatrix
// =====================================================================================================
function readFilter() {
  try { const f = { team: '', cat: '', need: false, ...JSON.parse(localStorage.getItem(FILTER_KEY) || '{}') } as { team: string; cat: SkillCategory | ''; need: boolean }; return { ...f, cat: catId('qualiKategorien', f.cat) }; } // alter Filter ohne Listenpräfix
  catch { return { team: '', cat: '' as SkillCategory | '', need: false }; }
}
function Matrix({ s, onOpen }: { s: AppState; onOpen: (id: string) => void }) {
  const [f, setF] = useState(readFilter);
  const [q, setQ] = useState('');
  useEffect(() => { try { localStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch { /* egal */ } }, [f]);
  const teams = teamsOfEmployees(s);
  const skills = activeSkills(s).filter((k) => (!f.cat || k.category === f.cat) && (!f.team || k.teams.includes('*') || k.teams.includes(f.team) || activeEmployees(s).some((e) => e.team === f.team && isRequired(e, k))));
  const emps = activeEmployees(s).filter((e) => (!f.team || e.team === f.team) && (!q.trim() || empName(e).toLowerCase().includes(q.trim().toLowerCase())));
  const cells = new Map(emps.map((e) => [e.id, skills.map((k) => cellOf(s, e, k))]));
  const shown = f.need ? emps.filter((e) => cells.get(e.id)!.some((c) => c.ampel === 'rot' || c.ampel === 'gelb')) : emps;
  const stats = new Map(skillStats(s, f.team || undefined).map((x) => [x.skill.id, x]));
  const byTeam = [...new Set(shown.map((e) => e.team))];
  const cats = [...new Set(skills.map((k) => k.category))]; // activeSkills ist bereits nach der Reihenfolge der Kategorien sortiert
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <label><span className={lbl}>Team</span><select value={f.team} onChange={(e) => setF({ ...f, team: e.target.value })} className={inp} data-testid="sk-f-team"><option value="">Alle Teams</option>{teams.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label><span className={lbl}>Bereich</span><select value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value as SkillCategory | '' })} className={inp}><option value="">Alle</option>{catFilter('qualiKategorien', activeSkills(s).map((k) => k.category), s).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
        <label className="relative min-w-[10rem] flex-1"><span className={lbl}>Person</span><LuSearch className="pointer-events-none absolute bottom-2.5 left-3 text-slate-500" aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} className={cx(inp, 'pl-9')} placeholder="Name …" /></label>
        <label className="inline-flex items-center gap-2 pb-2 text-sm text-slate-800"><input type="checkbox" checked={f.need} onChange={(e) => setF({ ...f, need: e.target.checked })} className="h-4 w-4 accent-brand-700" data-testid="sk-f-need" /> nur mit Handlungsbedarf</label>
      </div>
      <Legend />
      {!shown.length || !skills.length ? <Empty>Keine Einträge für diese Auswahl.</Empty> : (
        <div className="mt-3 -mx-1 max-h-[70vh] overflow-auto px-1" data-testid="sk-matrix">
          <table className="border-separate border-spacing-0 text-sm">
            <caption className="sr-only">Kompetenzmatrix: Zeilen Mitarbeitende nach Team, Spalten Qualifikationen; Zelle = Status</caption>
            <thead className="sticky top-0 z-20 bg-white">
              <tr>
                <th scope="col" rowSpan={2} className="sticky left-0 z-30 min-w-[180px] border-b border-slate-200 bg-white px-2 text-left align-bottom text-xs font-semibold text-slate-600">Mitarbeiter</th>
                {cats.map((c) => <th key={c} scope="colgroup" colSpan={skills.filter((k) => k.category === c).length} className="border-b border-l border-slate-200 bg-slate-50 px-1 py-1 text-center text-[10px] font-bold uppercase tracking-wide text-slate-600">{catLabel('qualiKategorien', c, s)}</th>)}
              </tr>
              <tr>
                {skills.map((k, i) => {
                  const st = stats.get(k.id);
                  const first = i === 0 || skills[i - 1].category !== k.category;
                  return (
                    <th key={k.id} scope="col" className={cx('h-40 w-10 min-w-[2.5rem] border-b border-slate-200 px-0 align-bottom', first && 'border-l')}>
                      <div className="mx-auto flex h-full w-10 flex-col items-center justify-end gap-1 pb-1">
                        <span className="max-h-32 overflow-hidden text-ellipsis whitespace-nowrap text-xs font-semibold text-slate-800 [writing-mode:vertical-rl] rotate-180" title={`${k.name} · ${intervalLabel(k.intervalMonths)}`}>{k.name}</span>
                        {st && st.required > 0 && <span className={cx('rounded px-1 text-[10px] font-bold tabular-nums', st.pct === 100 ? 'bg-emerald-50 text-emerald-800' : st.pct >= 75 ? 'bg-amber-50 text-amber-900' : 'bg-red-50 text-red-800')} title={`${st.ok + st.warn} von ${st.required} Pflicht-Personen freigegeben`}>{st.pct}%</span>}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {byTeam.map((t) => (
                <Fragment key={t}>
                  <tr><th scope="rowgroup" colSpan={skills.length + 1} className="sticky left-0 bg-slate-100 px-2 py-1 text-left text-xs font-bold uppercase tracking-wide text-slate-700">{t} <span className="font-normal normal-case text-slate-600">· {shown.filter((e) => e.team === t).length} Personen</span></th></tr>
                  {shown.filter((e) => e.team === t).map((e) => {
                    const onb = onboardingOf(s, e);
                    return (
                      <tr key={e.id} className="group" data-testid="sk-row" data-emp={e.id}>
                        <th scope="row" className="sticky left-0 z-10 border-b border-slate-100 bg-white px-2 py-1 text-left font-normal group-hover:bg-slate-50">
                          <button type="button" onClick={() => onOpen(e.id)} className="flex w-full items-center gap-2 text-left" data-testid="sk-name">
                            <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-slate-900 underline-offset-2 group-hover:underline">{empName(e)}</span><span className="block truncate text-[11px] text-slate-600">{e.position}</span></span>
                            {onb.active && <span className={cx('shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold', onb.overdue ? 'bg-red-100 text-red-800' : 'bg-sky-100 text-sky-900')} title={`Onboarding Tag ${onb.day}: ${onb.done}/${onb.total}`}>Tag {onb.day}</span>}
                          </button>
                        </th>
                        {cells.get(e.id)!.map((c, i) => {
                          const A = AMP[c.ampel]; const k = skills[i];
                          const first = i === 0 || skills[i - 1].category !== k.category;
                          return (
                            <td key={k.id} className={cx('border-b border-slate-100 p-0 text-center group-hover:bg-slate-50', first && 'border-l border-l-slate-200', A.bg)}>
                              <button type="button" onClick={() => onOpen(e.id)} className="relative flex h-9 w-10 items-center justify-center" aria-label={`${empName(e)} – ${k.name}: ${AMPEL_TXT[c.ampel]}. ${c.label}`} title={`${k.name}: ${c.label}`} data-testid="sk-cell" data-ampel={c.ampel}>
                                <A.I className={cx('text-xl', A.cls)} aria-hidden />
                                {c.planned && <LuCalendarClock className="absolute right-0.5 top-0.5 text-[11px] text-sky-700" aria-hidden />}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
function Legend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700" aria-label="Legende">
      {(Object.keys(AMP) as SkillAmpel[]).map((k) => { const A = AMP[k]; return <li key={k} className="inline-flex items-center gap-1"><A.I className={cx('text-base', A.cls)} aria-hidden />{AMPEL_TXT[k]}</li>; })}
      <li className="inline-flex items-center gap-1"><LuCalendarClock className="text-sky-700" aria-hidden /> Schulung geplant</li>
      <li className="inline-flex items-center gap-1"><span className="rounded-full bg-sky-100 px-1.5 text-[10px] font-bold text-sky-900">Tag 20</span> im Onboarding</li>
    </ul>
  );
}

// =====================================================================================================
// Tab 2: Mitarbeiterliste + Akte (Slide-Over)
// =====================================================================================================
function EmployeeList({ s, onOpen }: { s: AppState; onOpen: (id: string) => void }) {
  const perm = usePerm();
  const [neu, setNeu] = useState(false);
  const [old, setOld] = useState(false);
  const list = (s.employees ?? []).filter((e) => (old ? !e.active : e.active)).sort((a, b) => a.team.localeCompare(b.team, 'de') || a.lastName.localeCompare(b.lastName, 'de'));
  const skills = activeSkills(s);
  return (
    <Card title={`Mitarbeiter (${list.length})`} icon={<LuUsers />} right={perm.editDok && <Btn small icon={<LuUserPlus />} onClick={() => setNeu(true)} data-testid="sk-emp-new">Neu</Btn>}>
      <ul className="divide-y divide-slate-100" data-testid="sk-emp-list">
        {list.map((e) => {
          const c = skills.map((k) => cellOf(s, e, k)); const rot = c.filter((x) => x.ampel === 'rot').length; const gelb = c.filter((x) => x.ampel === 'gelb').length; const onb = onboardingOf(s, e);
          return (
            <li key={e.id}>
              <button type="button" onClick={() => onOpen(e.id)} className="flex w-full flex-wrap items-center gap-3 px-1 py-2.5 text-left hover:bg-slate-50" data-testid="sk-emp">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-800">{e.firstName[0]}{e.lastName[0]}</span>
                <span className="min-w-0 flex-1"><b className="block truncate text-slate-900">{empName(e)}</b><span className="block truncate text-xs text-slate-600">{e.team} · {e.position} · seit {fmtD(e.startDate)}</span></span>
                {onb.active && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-900">Onboarding {onb.done}/{onb.total}</span>}
                {rot > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-bold text-red-800"><LuCircleX aria-hidden />{rot}</span>}
                {gelb > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900"><LuClock aria-hidden />{gelb}</span>}
                {!rot && !gelb && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-800"><LuCircleCheck aria-hidden />aktuell</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={old} onChange={(e) => setOld(e.target.checked)} className="h-4 w-4 accent-brand-700" /> Ausgetretene anzeigen</label>
      {neu && <EmployeeDialog s={s} onClose={() => setNeu(false)} onSaved={(id) => { setNeu(false); onOpen(id); }} />}
    </Card>
  );
}

function Akte({ e, s, onClose }: { e: Employee; s: AppState; onClose: () => void }) {
  const perm = usePerm();
  const onb = onboardingOf(s, e);
  const skills = activeSkills(s);
  const [edit, setEdit] = useState(false);
  const [rec, setRec] = useState<string | null>(null);
  const [leave, setLeave] = useState(false);
  const cells = skills.map((k) => ({ k, c: cellOf(s, e, k) })).filter((x) => x.c.required || x.c.last);
  const hist = (s.trainingRecords ?? []).filter((r) => r.employeeId === e.id).sort((a, b) => (b.trainedAt ?? b.createdAt).localeCompare(a.trainedAt ?? a.createdAt));
  const sessions = (s.trainingSessions ?? []).filter((x) => x.status === 'geplant' && x.participants.includes(e.id)).sort((a, b) => a.date.localeCompare(b.date));
  const name = (id: string) => skills.find((k) => k.id === id)?.name ?? (s.skills ?? []).find((k) => k.id === id)?.name ?? id;
  const pct = Math.min(100, (onb.day / 90) * 100);
  return (
    <Drawer label={`Mitarbeiter-Akte ${empName(e)}`} onClose={onClose} testId="sk-drawer">
      <header className="border-b border-slate-200 bg-slate-50 px-6 pb-4 pt-6">
        <div className="flex items-start gap-4 pr-10">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-700 text-xl font-black text-white">{e.firstName[0]}{e.lastName[0]}</span>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold text-slate-900">{empName(e)}{!e.active && <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 align-middle text-xs text-slate-700">ausgetreten</span>}</h2>
            <p className="text-sm text-slate-700">{e.team} · {e.position}{e.personalNr ? ` · Pers.-Nr. ${e.personalNr}` : ''}</p>
            <p className="text-sm text-slate-700">Eintritt {fmtD(e.startDate)} · Tag {onb.day}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              {e.phone && <a href={`tel:${e.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 font-semibold text-brand-800 ring-1 ring-slate-200"><LuPhone aria-hidden />{e.phone}</a>}
              {e.email && <a href={`mailto:${e.email}`} className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 font-semibold text-brand-800 ring-1 ring-slate-200"><LuMail aria-hidden />{e.email}</a>}
            </div>
          </div>
        </div>
        {perm.editDok && e.active && <div className="mt-3 flex flex-wrap gap-2"><Btn small variant="soft" icon={<LuPencil />} onClick={() => setEdit(true)} data-testid="sk-emp-edit">Stammdaten</Btn><Btn small variant="secondary" onClick={() => setLeave(true)}>Austritt</Btn></div>}
      </header>
      <div className="space-y-6 px-6 py-5">
        <PinCard e={e} />
        {/* 90-Tage-Onboarding */}
        {onb.total > 0 && (onb.active || onb.day <= 180) && (
          <section aria-label="90-Tage-Onboarding" data-testid="sk-onb">
            <h3 className="mb-2 flex items-center gap-2 text-base font-bold text-slate-900"><LuFlagIcon /> 90-Tage-Onboarding <span className={cx('rounded-full px-2 py-0.5 text-xs font-bold', onb.overdue ? 'bg-red-100 text-red-800' : onb.done === onb.total ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-900')}>{onb.done}/{onb.total} erledigt{onb.overdue ? ` · ${onb.overdue} überfällig` : ''}</span></h3>
            <div className="relative mb-6 mt-3 h-3 rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={90} aria-valuenow={Math.min(90, onb.day)} aria-label={`Tag ${onb.day} von 90`}>
              <div className={cx('h-3 rounded-full', onb.overdue ? 'bg-red-500' : 'bg-sky-500')} style={{ width: `${pct}%` }} />
              {[30, 60, 90].map((m) => (
                <div key={m} className="absolute top-0 -translate-x-1/2" style={{ left: `${(m / 90) * 100}%` }}>
                  <div className={cx('h-5 w-1 -translate-y-1 rounded', onb.day >= m ? 'bg-slate-700' : 'bg-slate-400')} aria-hidden />
                  <div className="mt-0.5 whitespace-nowrap text-[11px] font-semibold text-slate-700">Tag {m}</div>
                </div>
              ))}
              {onb.day <= 90 && <div className="absolute -top-6 -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white" style={{ left: `${pct}%` }}>heute</div>}
            </div>
            <ol className="space-y-1.5">
              {onb.items.map((i) => (
                <li key={i.skill.id} className={cx('flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm', i.done ? 'border-emerald-200 bg-emerald-50/50' : i.overdue ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white')} data-testid="sk-onb-item" data-state={i.done ? 'done' : i.overdue ? 'overdue' : 'open'}>
                  {i.done ? <LuCircleCheck className="text-lg text-emerald-600" aria-hidden /> : i.overdue ? <LuTriangleAlert className="text-lg text-red-600" aria-hidden /> : <LuClock className="text-lg text-slate-500" aria-hidden />}
                  <span className="min-w-0 flex-1"><b className="text-slate-900">{i.skill.name}</b><span className="block text-xs text-slate-600">bis Tag {i.skill.onboardingDay} ({fmtD(i.due)}){i.done && i.doneAt ? ` · erledigt ${fmtD(i.doneAt)}` : i.cell.planned ? ` · geplant ${fmtD(i.cell.planned.date)}` : i.overdue ? ' · überfällig' : ''}</span></span>
                  {!i.done && perm.editDok && e.active && <Btn small variant="secondary" onClick={() => setRec(i.skill.id)}>Eintragen</Btn>}
                </li>
              ))}
            </ol>
          </section>
        )}

        {/* Qualifikationen */}
        <section aria-label="Qualifikationen">
          <h3 className="mb-2 text-base font-bold text-slate-900">Qualifikationen</h3>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {cells.map(({ k, c }) => { const A = AMP[c.ampel]; return (
              <li key={k.id} className={cx('flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2', A.bg)}>
                <A.I className={cx('shrink-0 text-xl', A.cls)} aria-label={AMPEL_TXT[c.ampel]} />
                <span className="min-w-0 flex-1 text-sm"><b className="block truncate text-slate-900">{k.name}</b><span className="block text-xs text-slate-700">{c.label}{!c.required ? ' · freiwillig' : ''}</span></span>
                {perm.editDok && e.active && <button type="button" onClick={() => setRec(k.id)} className="rounded-lg p-1.5 text-slate-600 hover:bg-white" title="Schulung eintragen" aria-label={`Schulung ${k.name} eintragen`}><LuPlus aria-hidden /></button>}
              </li>
            ); })}
          </ul>
          {perm.editDok && e.active && <Btn className="mt-2" small variant="soft" icon={<LuPlus />} onClick={() => setRec('')} data-testid="sk-rec-open">Schulung eintragen</Btn>}
        </section>

        {sessions.length > 0 && (
          <section aria-label="Geplante Schulungen">
            <h3 className="mb-2 text-base font-bold text-slate-900">Geplante Termine</h3>
            <ul className="space-y-1.5">{sessions.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm"><LuCalendarClock className="text-sky-700" aria-hidden /><span className="flex-1"><b>{name(x.skillId)}</b> · {fmtD(x.date)} {x.time} · {x.location}</span><Btn small variant="secondary" icon={<LuDownload />} onClick={() => downloadIcs(`Schulung-${x.date}.ics`, buildIcs([sessionEvent(s, x, false)]))}>.ics</Btn></li>)}</ul>
          </section>
        )}

        {/* Historie */}
        <section aria-label="Historie">
          <h3 className="mb-2 text-base font-bold text-slate-900">Historie</h3>
          {hist.length === 0 ? <p className="text-sm text-slate-600">Noch keine Schulungen.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="sk-hist">
              <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-600"><th className="py-1.5 pr-2">Datum</th><th className="pr-2">Schulung</th><th className="pr-2">Geschult von</th><th className="pr-2">Gültig bis</th><th>Status</th></tr></thead>
              <tbody>{hist.map((r) => <tr key={r.id} className="border-b border-slate-100 align-top"><td className="whitespace-nowrap py-1.5 pr-2 tabular-nums">{r.trainedAt ? fmtD(r.trainedAt) : '–'}</td><td className="pr-2">{name(r.skillId)}{r.note && <span className="block text-xs text-slate-600">{r.note}</span>}</td><td className="pr-2">{r.trainer}</td><td className="whitespace-nowrap pr-2 tabular-nums">{r.validUntil ? fmtD(r.validUntil) : r.status === 'geschult' ? 'unbefristet' : '–'}</td><td className="whitespace-nowrap">{r.status === 'geschult' ? <span className="text-emerald-800">geschult{r.effective ? ' ✓' : ''}</span> : r.status === 'geplant' ? <span className="text-sky-800">geplant</span> : <span className="text-slate-600">abgesagt</span>}</td></tr>)}</tbody>
            </table></div>
          )}
        </section>
        <AuditCompact type="schulung" id={e.id} />
      </div>
      {edit && <EmployeeDialog s={s} e={e} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />}
      {rec !== null && <RecordDialog s={s} e={e} skillId={rec} onClose={() => setRec(null)} />}
      {leave && <LeaveDialog e={e} onClose={() => setLeave(false)} />}
    </Drawer>
  );
}
const LuFlagIcon = () => <LuGraduationCap className="text-brand-700" aria-hidden />;

function EmployeeDialog({ s, e, onClose, onSaved }: { s: AppState; e?: Employee; onClose: () => void; onSaved: (id: string) => void }) {
  const [d, setD] = useState<EmployeeDraft>(() => e ? { firstName: e.firstName, lastName: e.lastName, personalNr: e.personalNr, team: e.team, position: e.position, startDate: e.startDate, phone: e.phone, email: e.email, smsConsent: e.smsConsent, extraSkills: e.extraSkills, exemptSkills: e.exemptSkills } : emptyEmployee());
  const set = (p: Partial<EmployeeDraft>) => setD((x) => ({ ...x, ...p }));
  const bl = employeeBlockers(d, e?.id);
  const teams = [...new Set([...teamsOfEmployees(s), ...(s.workplaces ?? []).map((w) => w.team)])];
  const skills = activeSkills(s);
  const toggle = (key: 'extraSkills' | 'exemptSkills', id: string) => set({ [key]: d[key].includes(id) ? d[key].filter((x) => x !== id) : [...d[key], id], ...(key === 'extraSkills' ? { exemptSkills: d.exemptSkills.filter((x) => x !== id) } : { extraSkills: d.extraSkills.filter((x) => x !== id) }) } as Partial<EmployeeDraft>);
  const save = () => { if (e) { if (actS.updateEmployee(e.id, d)) toast('Gespeichert.', 'ok'); onSaved(e.id); } else { const n = actS.addEmployee(d); if (n) { toast(`${empName(n)} angelegt – Onboarding-Plan steht.`, 'ok'); onSaved(n.id); } } };
  return (
    <Dialog label={e ? 'Stammdaten bearbeiten' : 'Mitarbeiter anlegen'} onClose={onClose} wide>
      <div className="space-y-3" data-testid="sk-emp-dialog">
        <h2 className="pr-8 text-lg font-bold">{e ? `${empName(e)} bearbeiten` : 'Mitarbeiter anlegen'}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label><span className={lbl}>Vorname *</span><input value={d.firstName} onChange={(x) => set({ firstName: x.target.value })} className={inp} data-testid="sk-e-first" /></label>
          <label><span className={lbl}>Nachname *</span><input value={d.lastName} onChange={(x) => set({ lastName: x.target.value })} className={inp} data-testid="sk-e-last" /></label>
          <label><span className={lbl}>Team *</span><input value={d.team} onChange={(x) => set({ team: x.target.value })} list="sk-teams" className={inp} data-testid="sk-e-team" /><datalist id="sk-teams">{teams.map((t) => <option key={t} value={t} />)}</datalist></label>
          <label><span className={lbl}>Funktion</span><input value={d.position} onChange={(x) => set({ position: x.target.value })} className={inp} /></label>
          <label><span className={lbl}>Eintritt * (Start 90-Tage-Plan)</span><input type="date" value={d.startDate} onChange={(x) => set({ startDate: x.target.value })} className={inp} data-testid="sk-e-start" /></label>
          <label><span className={lbl}>Personalnummer</span><input value={d.personalNr} onChange={(x) => set({ personalNr: x.target.value })} className={inp} /></label>
          <label><span className={lbl}>Telefon</span><input type="tel" value={d.phone} onChange={(x) => set({ phone: x.target.value })} className={inp} data-testid="sk-e-phone" /></label>
          <label><span className={lbl}>E-Mail</span><input type="email" value={d.email} onChange={(x) => set({ email: x.target.value })} className={inp} /></label>
        </div>
        <details className="rounded-xl border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-semibold text-slate-800">Abweichungen von der Team-Vorgabe ({d.extraSkills.length + d.exemptSkills.length})</summary>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">{skills.map((k) => { const byTeam = k.teams.includes('*') || k.teams.includes(d.team); return (
            <li key={k.id} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1 truncate">{k.name}</span>
              {byTeam ? <label className="inline-flex items-center gap-1 text-xs"><input type="checkbox" checked={d.exemptSkills.includes(k.id)} onChange={() => toggle('exemptSkills', k.id)} className="h-3.5 w-3.5" /> nicht relevant</label>
                : <label className="inline-flex items-center gap-1 text-xs"><input type="checkbox" checked={d.extraSkills.includes(k.id)} onChange={() => toggle('extraSkills', k.id)} className="h-3.5 w-3.5" /> zusätzlich Pflicht</label>}
            </li>); })}</ul>
        </details>
        {bl.length > 0 && <Notice kind="warn">Noch offen: {bl.join(' · ')}</Notice>}
        <div className="flex gap-2"><Btn icon={<LuCheck />} disabled={bl.length > 0} onClick={save} data-testid="sk-e-save">{e ? 'Speichern' : 'Anlegen'}</Btn><Btn variant="secondary" onClick={onClose}>Abbrechen</Btn></div>
      </div>
    </Dialog>
  );
}

function RecordDialog({ s, e, skillId, onClose }: { s: AppState; e: Employee; skillId: string; onClose: () => void }) {
  const me = useStore((x) => x.me);
  const [k, setK] = useState(skillId || activeSkills(s).find((x) => isRequired(e, x) && cellOf(s, e, x).ampel !== 'gruen')?.id || '');
  const [date, setDate] = useState(todayISO());
  const [trainer, setTrainer] = useState(me ?? '');
  const [eff, setEff] = useState(false);
  const [note, setNote] = useState('');
  const sk = activeSkills(s).find((x) => x.id === k);
  const save = () => { if (actS.recordTraining(e.id, k, { trainedAt: date, trainer, effective: eff, note })) { toast('Schulung eingetragen.', 'ok'); onClose(); } };
  return (
    <Dialog label="Schulung eintragen" onClose={onClose}>
      <div className="space-y-3" data-testid="sk-rec-dialog">
        <h2 className="pr-8 text-lg font-bold">Schulung eintragen</h2>
        <p className="text-sm text-slate-700">{empName(e)} · z. B. Einweisung direkt an der Maschine</p>
        <label className="block"><span className={lbl}>Qualifikation *</span><select value={k} onChange={(x) => setK(x.target.value)} className={inp} data-testid="sk-rec-skill"><option value="">– wählen –</option>{activeSkills(s).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <div className="grid grid-cols-2 gap-3">
          <label><span className={lbl}>Geschult am *</span><input type="date" value={date} max={todayISO()} onChange={(x) => setDate(x.target.value)} className={inp} data-testid="sk-rec-date" /></label>
          <label><span className={lbl}>Geschult von *</span><input value={trainer} onChange={(x) => setTrainer(x.target.value)} list="sk-people" className={inp} data-testid="sk-rec-trainer" /><PersonList id="sk-people" /></label>
        </div>
        {sk && <p className="text-xs text-slate-600">Gültigkeit: {intervalLabel(sk.intervalMonths)}{sk.intervalMonths ? ` → bis ${fmtD(validFrom(date, sk.intervalMonths))}` : ''}</p>}
        <label className="block"><span className={lbl}>Bemerkung</span><input value={note} onChange={(x) => setNote(x.target.value)} className={inp} placeholder="z. B. Inhalte, Vorführung an der Maschine" /></label>
        <label className="flex items-start gap-2 rounded-xl border-2 border-emerald-200 bg-emerald-50 p-3 text-sm"><input type="checkbox" checked={eff} onChange={(x) => setEff(x.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-600" data-testid="sk-rec-eff" /><span><b>Wirksamkeit bestätigt</b><span className="block text-xs text-slate-700">Die Person hat die Tätigkeit vorgeführt bzw. Verständnisfragen richtig beantwortet (ISO 9001, 7.2).</span></span></label>
        <div className="flex gap-2"><Btn variant="success" icon={<LuCheck />} disabled={!k || !eff || trainer.trim().length < 2} onClick={save} data-testid="sk-rec-save">Eintragen</Btn><Btn variant="secondary" onClick={onClose}>Abbrechen</Btn></div>
      </div>
    </Dialog>
  );
}
const validFrom = (d: string, m: number) => { const x = new Date(d + 'T00:00:00'); const day = x.getDate(); x.setMonth(x.getMonth() + m); if (x.getDate() !== day) x.setDate(0); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

function LeaveDialog({ e, onClose }: { e: Employee; onClose: () => void }) {
  const [r, setR] = useState('');
  return (
    <Dialog label="Austritt" onClose={onClose}>
      <h2 className="pr-8 text-lg font-bold">{empName(e)} – Austritt</h2>
      <p className="mt-1 text-sm text-slate-700">Die Person verschwindet aus Matrix und Planung. Schulungsnachweise bleiben erhalten (Aufbewahrung).</p>
      <label className="mt-3 block"><span className={lbl}>Grund *</span><input value={r} onChange={(x) => setR(x.target.value)} className={inp} placeholder="z. B. Austritt, Wechsel in andere Firma" /></label>
      <div className="mt-3 flex gap-2"><Btn variant="danger" disabled={r.trim().length < 5} onClick={() => { if (actS.retireEmployee(e.id, r)) { onClose(); go('/schulungen/mitarbeiter'); } }}>Austritt speichern</Btn><Btn variant="secondary" onClick={onClose}>Abbrechen</Btn></div>
    </Dialog>
  );
}

// =====================================================================================================
// Tab 3: Schulungs-Planer & Erinnerungen
// =====================================================================================================
function Planer({ s, draft, clearDraft }: { s: AppState; draft: { skillId: string; participants: string[] } | null; clearDraft: () => void }) {
  const perm = usePerm();
  const me = useStore((x) => x.me);
  const skills = activeSkills(s);
  const emps = activeEmployees(s);
  const [skillId, setSkillId] = useState(draft?.skillId ?? '');
  const [sel, setSel] = useState<Set<string>>(new Set(draft?.participants ?? []));
  const [fromAi, setFromAi] = useState(!!draft);
  const [date, setDate] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 7); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const [time, setTime] = useState('07:30');
  const [dur, setDur] = useState(60);
  const [loc, setLoc] = useState('Schulungsraum Halle 1');
  const [trainer, setTrainer] = useState(me ?? '');
  const [note, setNote] = useState('');
  const [created, setCreated] = useState<TrainingSession | null>(null);
  const [skillDlg, setSkillDlg] = useState<Skill | 'neu' | null>(null);
  useEffect(() => { if (draft) { setSkillId(draft.skillId); setSel(new Set(draft.participants)); setFromAi(true); clearDraft(); } }, [draft, clearDraft]);
  const sk = skills.find((k) => k.id === skillId);
  const suggested = useMemo(() => (skillId ? suggestParticipants(s, skillId) : []), [s, skillId]);
  const pick = (id: string) => setSel((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const create = () => {
    const t = actS.planSession({ skillId, date, time, durationMin: dur, location: loc, trainer, participants: [...sel], note });
    if (t) { setCreated(t); setSel(new Set()); setFromAi(false); toast('Schulung geplant – Termin als .ics herunterladen und verteilen.', 'ok'); }
  };
  const upcoming = (s.trainingSessions ?? []).filter((x) => x.status === 'geplant').sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const done = (s.trainingSessions ?? []).filter((x) => x.status !== 'geplant').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  return (
    <div className="space-y-4">
      {perm.editDok && (
        <Card title="Neue Schulung planen" icon={<LuCalendarPlus />}>
          <div className="space-y-3" data-testid="sk-plan">
            {fromAi && <p className="rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 px-3 py-2 text-xs text-slate-800"><span className="mr-1.5 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Vorschlag</span>Thema und Teilnehmer vorausgefüllt – bitte prüfen, Termin festlegen und erst dann speichern.</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label><span className={lbl}>Modul / Qualifikation *</span><select value={skillId} onChange={(x) => { setSkillId(x.target.value); setSel(new Set()); setFromAi(false); }} className={inp} data-testid="sk-p-skill"><option value="">– wählen –</option>{[...new Set(skills.map((k) => k.category))].map((c) => <optgroup key={c} label={catLabel('qualiKategorien', c, s)}>{skills.filter((k) => k.category === c).map((k) => <option key={k.id} value={k.id}>{k.name} ({intervalLabel(k.intervalMonths)})</option>)}</optgroup>)}</select></label>
              <label><span className={lbl}>Trainer *</span><input value={trainer} onChange={(x) => setTrainer(x.target.value)} list="sk-people2" className={inp} data-testid="sk-p-trainer" /><PersonList id="sk-people2" extra={['Sicherheitsfachkraft (extern)']} /></label>
              <div className="grid grid-cols-3 gap-2">
                <label><span className={lbl}>Datum *</span><input type="date" value={date} min={todayISO()} onChange={(x) => setDate(x.target.value)} className={inp} data-testid="sk-p-date" /></label>
                <label><span className={lbl}>Beginn *</span><input type="time" value={time} onChange={(x) => setTime(x.target.value)} className={inp} data-testid="sk-p-time" /></label>
                <label><span className={lbl}>Minuten</span><input type="number" min={15} max={600} step={15} value={dur} onChange={(x) => setDur(Number(x.target.value) || 0)} className={inp} /></label>
              </div>
              <label><span className={lbl}>Ort *</span><input value={loc} onChange={(x) => setLoc(x.target.value)} className={inp} data-testid="sk-p-loc" /></label>
            </div>
            {sk && (
              <fieldset className="rounded-xl border border-slate-200 p-3"><legend className="px-1 text-sm font-bold text-slate-900">Teilnehmer ({sel.size})</legend>
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                  {suggested.length > 0 && <button type="button" onClick={() => { setSel(new Set([...sel, ...suggested])); setFromAi(true); }} className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 font-semibold text-amber-900 hover:bg-amber-200" data-testid="sk-p-suggest"><LuSparkles aria-hidden /> Vorschlag: {suggested.length} mit Bedarf auswählen</button>}
                  <button type="button" onClick={() => setSel(new Set())} className="rounded-full bg-slate-100 px-3 py-1 font-semibold text-slate-700">keine</button>
                </div>
                <div className="grid max-h-64 gap-x-4 overflow-auto sm:grid-cols-2">
                  {teamsOfEmployees(s).map((t) => (
                    <div key={t} className="mb-2"><div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">{t}</div>
                      {emps.filter((e) => e.team === t).map((e) => { const c = cellOf(s, e, sk); const A = AMP[c.ampel]; return (
                        <label key={e.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-sm hover:bg-slate-50">
                          <input type="checkbox" checked={sel.has(e.id)} onChange={() => pick(e.id)} className="h-4 w-4 accent-brand-700" data-testid="sk-p-pick" data-emp={e.id} />
                          <A.I className={cx('shrink-0', A.cls)} aria-label={AMPEL_TXT[c.ampel]} /><span className="min-w-0 flex-1 truncate">{empName(e)}</span>
                          {c.planned && <span className="text-[10px] text-sky-800">geplant {fmtD(c.planned.date)}</span>}
                        </label>); })}
                    </div>
                  ))}
                </div>
              </fieldset>
            )}
            <label className="block"><span className={lbl}>Hinweis an die Teilnehmer</span><input value={note} onChange={(x) => setNote(x.target.value)} className={inp} placeholder="z. B. PSA mitbringen" /></label>
            <div className="flex flex-wrap gap-2"><Btn icon={<LuCalendarPlus />} disabled={!skillId || !sel.size || !loc.trim() || trainer.trim().length < 2} onClick={create} data-testid="sk-p-save">Schulung planen</Btn>
              {created && <Btn variant="soft" icon={<LuDownload />} onClick={() => downloadIcs(`Schulung-${created.date}.ics`, buildIcs([sessionEvent(s, created)]))} data-testid="sk-p-ics">Termin (.ics) herunterladen</Btn>}</div>
          </div>
        </Card>
      )}

      <Card title={`Geplante Schulungen (${upcoming.length})`} icon={<LuCalendarClock />}>
        {upcoming.length === 0 ? <p className="text-sm text-slate-600">Keine geplanten Termine.</p> : <ul className="space-y-2" data-testid="sk-sessions">{upcoming.map((x) => <SessionCard key={x.id} s={s} x={x} />)}</ul>}
      </Card>

      <Reminders s={s} />

      <Card title="Qualifikationen & Pflicht je Team" icon={<LuGraduationCap />} right={perm.editDok && <Btn small icon={<LuPlus />} onClick={() => setSkillDlg('neu')} data-testid="sk-skill-new">Neu</Btn>}>
        <ul className="divide-y divide-slate-100 text-sm" data-testid="sk-skills">
          {skills.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1"><b className="text-slate-900">{k.name}</b><span className="block text-xs text-slate-600">{catLabel('qualiKategorien', k.category, s)} · {intervalLabel(k.intervalMonths)} · Pflicht: {k.teams.includes('*') ? 'alle' : k.teams.join(', ') || 'nur einzeln'}{k.onboardingDay ? ` · Onboarding bis Tag ${k.onboardingDay}` : ''}{k.minQualified ? ` · mind. ${k.minQualified} je Team` : ''}</span></span>
              {perm.editDok && <Btn small variant="secondary" icon={<LuPencil />} onClick={() => setSkillDlg(k)}>Bearbeiten</Btn>}
            </li>
          ))}
        </ul>
      </Card>

      {done.length > 0 && (
        <details className="rounded-2xl border border-slate-200 bg-white p-4"><summary className="cursor-pointer text-sm font-semibold text-slate-800">Vergangene Termine ({done.length})</summary>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">{done.map((x) => <li key={x.id} className="py-1.5">{fmtD(x.date)} · {skills.find((k) => k.id === x.skillId)?.name} · {x.status === 'durchgefuehrt' ? 'durchgeführt' : 'abgesagt'} · {x.participants.length} Personen{x.status === 'durchgefuehrt' && signAvailable() && <> · <Link to={`/schulungen/protokoll/${x.id}`} className="font-semibold text-brand-700 hover:underline" data-testid="sk-s-protocol-done">Protokoll</Link>{perm.editDok && <> · <Link to={`/schulungen/unterschrift/${x.id}`} className="font-semibold text-brand-700 hover:underline">Unterschriften</Link></>}</>}</li>)}</ul>
        </details>
      )}
      {skillDlg && <SkillDialog s={s} k={skillDlg === 'neu' ? undefined : skillDlg} onClose={() => setSkillDlg(null)} />}
    </div>
  );
}

function SessionCard({ s, x }: { s: AppState; x: TrainingSession }) {
  const perm = usePerm();
  const k = (s.skills ?? []).find((y) => y.id === x.skillId);
  const people = (s.employees ?? []).filter((e) => x.participants.includes(e.id));
  const [done, setDone] = useState(false);
  const [att, setAtt] = useState<Set<string>>(new Set(x.participants));
  const [eff, setEff] = useState(false);
  const [note, setNote] = useState('');
  // Quiz als Wirksamkeitsnachweis (4d-2): null = noch nicht gewählt
  const [quizPick, setQuizPick] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const quiz = useQuizOverview(x.id, done);
  const evidence = chosenEvidence(quiz.data, att.size, quizPick);
  const blocked = quiz.loading || (att.size > 0 && (!eff || !!runningAttempt(quiz.data.attempts) || (!!evidence && !evidence.result.passed && !reasonOk(reason))));
  const [cancel, setCancel] = useState<string | null>(null);
  const past = x.date <= todayISO();
  return (
    <li className={cx('rounded-2xl border p-3', past ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200 bg-white')} data-testid="sk-session">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex w-14 shrink-0 flex-col items-center rounded-xl bg-brand-700 py-1 text-white"><span className="text-[10px] font-bold uppercase">{new Date(x.date + 'T12:00:00').toLocaleDateString('de-AT', { weekday: 'short' })}</span><span className="text-lg font-black leading-none">{x.date.slice(8)}</span><span className="text-[10px]">{x.date.slice(5, 7)}/{x.date.slice(2, 4)}</span></div>
        <div className="min-w-0 flex-1">
          <b className="text-slate-900">{k?.name}</b>
          <div className="text-xs text-slate-700">{x.time} Uhr · {x.durationMin} min · {x.location} · Trainer {x.trainer}</div>
          <div className="mt-1 text-xs text-slate-700">{people.map((e) => empName(e)).join(', ')}</div>
          {x.note && <div className="text-xs italic text-slate-600">{x.note}</div>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Btn small variant="soft" icon={<LuDownload />} onClick={() => downloadIcs(`Schulung-${k?.name ?? ''}-${x.date}.ics`, buildIcs([sessionEvent(s, x)]))} data-testid="sk-s-ics">.ics</Btn>
          {perm.editDok && past && !done && signAvailable() && <Btn small variant="soft" icon={<LuPenLine />} onClick={() => go(`/schulungen/unterschrift/${x.id}`)} data-testid="sk-s-sign">Unterschriften</Btn>}
          {past && signAvailable() && !done && <Btn small variant="secondary" onClick={() => go(`/schulungen/protokoll/${x.id}`)} data-testid="sk-s-protocol">Protokoll</Btn>}
          {perm.editDok && past && !done && <Btn small variant="success" icon={<LuCheck />} onClick={() => setDone(true)} data-testid="sk-s-done">Durchgeführt</Btn>}
          {perm.editDok && !done && <Btn small variant="secondary" onClick={() => setCancel('')}>Absagen</Btn>}
        </div>
      </div>
      {done && (
        <div className="mt-3 space-y-2 rounded-xl bg-white p-3 ring-1 ring-slate-200" data-testid="sk-s-done-form">
          <div className="text-xs font-bold text-slate-700">Wer war da?</div>
          <div className="flex flex-wrap gap-2">{people.map((e) => <label key={e.id} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-sm"><input type="checkbox" checked={att.has(e.id)} onChange={() => setAtt((a) => { const n = new Set(a); if (n.has(e.id)) n.delete(e.id); else n.add(e.id); return n; })} className="h-4 w-4 accent-brand-700" data-testid="sk-s-att" />{empName(e)}</label>)}</div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={eff} onChange={(ev) => setEff(ev.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-600" data-testid="sk-s-eff" /><span><b>Wirksamkeit bestätigt</b> – Verständnis geprüft (Vorführen, Fragen, Test).</span></label>
          {quiz.error && <p role="alert" className="text-xs font-semibold text-red-800">Quiz-Ergebnisse konnten nicht geladen werden.</p>}
          {att.size > 0 && <QuizEvidence overview={quiz.data} attended={att.size} chosen={evidence?.sessionId ?? ''} onChoose={setQuizPick} reason={reason} onReason={setReason} />}
          <input value={note} onChange={(ev) => setNote(ev.target.value)} className={inp} placeholder="Bemerkung (optional)" />
          <div className="flex gap-2"><Btn small variant="success" icon={<LuCheck />} disabled={blocked} onClick={() => { if (actS.completeSession(x.id, [...att], eff, note, evidence && att.size > 0 ? { id: evidence.sessionId, reason: evidence.result.passed ? '' : reason } : undefined)) toast(`${att.size} Teilnahme${att.size === 1 ? '' : 'n'} eingetragen – Matrix aktualisiert.`, 'ok'); }} data-testid="sk-s-save">Speichern</Btn><Btn small variant="secondary" onClick={() => setDone(false)}>Abbrechen</Btn></div>
        </div>
      )}
      {cancel !== null && (
        <div className="mt-3 flex flex-wrap gap-2 rounded-xl bg-white p-3 ring-1 ring-slate-200"><input value={cancel} onChange={(ev) => setCancel(ev.target.value)} className={cx(inp, 'flex-1')} placeholder="Grund der Absage" /><Btn small variant="danger" disabled={cancel.trim().length < 5} onClick={() => { if (actS.cancelSession(x.id, cancel)) { setCancel(null); toast('Abgesagt – Teilnehmer per .ics (Absage) informieren.', 'warn'); downloadIcs(`Absage-${x.date}.ics`, buildIcs([sessionEvent(s, { ...x, status: 'abgesagt' })])); } }}>Absagen</Btn><Btn small variant="secondary" onClick={() => setCancel(null)}>Zurück</Btn></div>
      )}
    </li>
  );
}

/** Erinnerungen: was gerade fällig ist. Angelegt werden sie in der Glocke; die Mail verschickt n8n über den eigenen SMTP-Server. */
function Reminders({ s }: { s: AppState }) {
  const items = useMemo(() => dueReminders(s, Date.now(), localToUtc), [s]);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); await actN.check(); setBusy(false); setDone(true); };
  return (
    <Card title={`Erinnerungen (${items.length} fällig)`} icon={<LuBell />} right={<Btn small variant="soft" icon={<LuBell />} disabled={busy} onClick={() => void run()} data-testid="sk-notify">Jetzt prüfen</Btn>}>
      <p className="text-xs text-slate-600">Regel: Schulung beginnt in den nächsten 24 Stunden, oder Pflicht-Qualifikation läuft in ≤ 30 Tagen ab (ohne geplanten Termin). Benachrichtigt werden Verantwortliche (ab „Bearbeiten &amp; Freigeben“) und Teilnehmende mit eigenem Konto – in der Glocke und per Mail.</p>
      {done && <Notice kind="info"><span data-testid="sk-notify-res">Geprüft. Neue Hinweise stehen in der Glocke; schon Gemeldetes kommt nicht doppelt.</span></Notice>}
      {items.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100 text-sm" data-testid="sk-notify-list">
          {items.map((n) => <li key={n.dedupeKey} className="flex flex-wrap items-start gap-2 py-1.5"><span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold uppercase', n.kind === 'termin' ? 'bg-violet-100 text-violet-900' : 'bg-sky-100 text-sky-900')}>{n.kind === 'termin' ? 'Termin' : 'Ablauf'}</span><span className="min-w-0 flex-1"><b>{n.title}</b><span className="block text-xs text-slate-600">{n.body}</span></span></li>)}
        </ul>
      )}
    </Card>
  );
}

function SkillDialog({ s, k, onClose }: { s: AppState; k?: Skill; onClose: () => void }) {
  const [d, setD] = useState<SkillDraft>(() => k ? { name: k.name, category: k.category, intervalMonths: k.intervalMonths, teams: k.teams, onboardingDay: k.onboardingDay, workplaceId: k.workplaceId, minQualified: k.minQualified, description: k.description } : emptySkill());
  const set = (p: Partial<SkillDraft>) => setD((x) => ({ ...x, ...p }));
  const bl = skillBlockers(d, k?.id);
  const teams = [...new Set([...teamsOfEmployees(s), ...(s.workplaces ?? []).map((w) => w.team)])];
  const all = d.teams.includes('*');
  const save = () => { if (k ? actS.updateSkill(k.id, d) : actS.addSkill(d)) { toast('Gespeichert.', 'ok'); onClose(); } };
  return (
    <Dialog label="Qualifikation" onClose={onClose} wide>
      <div className="space-y-3" data-testid="sk-skill-dialog">
        <h2 className="pr-8 text-lg font-bold">{k ? `${k.name} bearbeiten` : 'Neue Qualifikation'}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label><span className={lbl}>Bezeichnung *</span><input value={d.name} onChange={(x) => set({ name: x.target.value })} className={inp} placeholder="z. B. Säge 5, Kran-Unterweisung" data-testid="sk-k-name" /></label>
          <label><span className={lbl}>Bereich</span><select value={d.category} onChange={(x) => set({ category: x.target.value as SkillCategory })} className={inp}>{!d.category && <option value="">– wählen –</option>}{catOptions('qualiKategorien', d.category).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
          <label><span className={lbl}>Gültigkeit</span><select value={d.intervalMonths} onChange={(x) => set({ intervalMonths: Number(x.target.value) })} className={inp} data-testid="sk-k-int"><option value={0}>einmalig (unbefristet)</option><option value={12}>jährlich</option><option value={24}>alle 2 Jahre</option><option value={36}>alle 3 Jahre</option><option value={60}>alle 5 Jahre</option></select></label>
          <label><span className={lbl}>Teil des Onboardings</span><select value={d.onboardingDay ?? ''} onChange={(x) => set({ onboardingDay: x.target.value ? (Number(x.target.value) as 30 | 60 | 90) : null })} className={inp}><option value="">nein</option><option value={30}>bis Tag 30</option><option value={60}>bis Tag 60</option><option value={90}>bis Tag 90</option></select></label>
          <label><span className={lbl}>Maschine / Arbeitsplatz</span><select value={d.workplaceId ?? ''} onChange={(x) => set({ workplaceId: x.target.value || null })} className={inp}><option value="">–</option>{(s.workplaces ?? []).filter((w) => w.active).map((w) => <option key={w.id} value={w.id}>{w.team} · {w.name}</option>)}</select></label>
          <label><span className={lbl}>Mindestens freigegeben je Team (Vertretung)</span><input type="number" min={0} max={20} value={d.minQualified} onChange={(x) => set({ minQualified: Math.max(0, Math.round(Number(x.target.value) || 0)) })} className={inp} /></label>
        </div>
        <fieldset><legend className={lbl}>Pflicht für</legend>
          <div className="flex flex-wrap gap-1.5">
            <label className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-sm"><input type="checkbox" checked={all} onChange={(x) => set({ teams: x.target.checked ? ['*'] : [] })} className="h-4 w-4" />alle</label>
            {!all && teams.map((t) => <label key={t} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-sm"><input type="checkbox" checked={d.teams.includes(t)} onChange={() => set({ teams: d.teams.includes(t) ? d.teams.filter((x) => x !== t) : [...d.teams, t] })} className="h-4 w-4" data-testid="sk-k-team" />{t}</label>)}
          </div>
        </fieldset>
        <label className="block"><span className={lbl}>Inhalte</span><textarea value={d.description} onChange={(x) => set({ description: x.target.value })} rows={2} className={inp} /></label>
        {k && k.intervalMonths !== d.intervalMonths && <Notice kind="info">Bestehende Nachweise behalten ihr damaliges Ablaufdatum; die neue Gültigkeit gilt ab der nächsten Schulung.</Notice>}
        {bl.length > 0 && <Notice kind="warn">Noch offen: {bl.join(' · ')}</Notice>}
        <div className="flex gap-2"><Btn icon={<LuCheck />} disabled={bl.length > 0} onClick={save} data-testid="sk-k-save">{k ? 'Speichern' : 'Anlegen'}</Btn>{k && <Btn variant="secondary" onClick={() => { if (actS.updateSkill(k.id, { active: false })) onClose(); }}>Deaktivieren</Btn>}<Btn variant="secondary" onClick={onClose}>Abbrechen</Btn></div>
      </div>
    </Dialog>
  );
}

// =====================================================================================================
// KI-Assistent (regelbasiert): Sammelschulungen, Engpässe, Onboarding-Rückstand → als Entwurf in den Planer
// =====================================================================================================
function SkillAi({ hints, onTake }: { hints: SkillHint[]; onTake: (h: SkillHint) => void }) {
  const perm = usePerm();
  return (
    <Card tone="ai" title="KI-Assistent: Qualifikationen" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
      <p className="mb-3 text-xs text-slate-600">Sucht Sammelschulungen (≥ 3 Personen mit Bedarf), Engpässe bei der Vertretung (Mindestanzahl je Team) und überfällige Onboarding-Schritte. „Prüfen &amp; übernehmen“ füllt nur den Planer vor – gespeichert wird erst dort.</p>
      {hints.length === 0 ? <p className="text-sm text-emerald-800">Keine Auffälligkeiten.</p> : (
        <ul className="space-y-2.5" data-testid="sk-hints">
          {hints.map((h) => (
            <li key={h.id} data-suggestion className={cx('rounded-lg border-2 border-dashed p-2.5', h.level === 'kritisch' ? 'border-red-300 bg-red-50/60' : 'border-amber-300 bg-amber-50/60')}>
              <div className="mb-1 flex flex-wrap items-center gap-2"><span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">{h.skillId ? 'KI-Vorschlag (ungeprüft)' : 'KI-Hinweis'}</span><b className="text-xs text-slate-800">{h.title}</b></div>
              <p className="text-sm text-slate-800">{h.text}</p>
              {(h.skillId ? perm.editDok : true) && <Btn small className="mt-2" variant={h.skillId ? 'success' : 'secondary'} icon={h.skillId ? <LuCalendarPlus /> : <LuUsers />} onClick={() => onTake(h)} data-testid="sk-hint-take">{h.skillId ? 'Prüfen & übernehmen' : 'Akte öffnen'}</Btn>}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-slate-600">Rechtsgrundlagen, Fristen und Inhalte von Unterweisungen legt die Sicherheitsfachkraft fest – die App erinnert nur.</p>
      <Link to="/aufgaben" className="mt-1 inline-block text-xs font-semibold text-brand-700 underline">Termine erscheinen auch in „Meine Aufgaben“</Link>
    </Card>
  );
}
