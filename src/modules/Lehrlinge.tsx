// Lehrlingsplan (AP B10): Lehrverhältnisse, Meilensteine und Feedbackgespräche. Sichtbar nur für die hinterlegte
// Ausbildungsperson und ab „Bearbeiten & Freigeben“; Lehrlinge haben keinen eigenen Zugang. Keine Noten.
import { useState } from 'react';
import { LuCheck, LuGraduationCap, LuPrinter, LuSave, LuSparkles, LuUserPlus, LuX } from 'react-icons/lu';
import type { ApprenticeMilestone, ApprenticeTalk, Apprenticeship, AppState } from '../types';
import { apprenticeYear, apprenticeError, milestoneState, planStatus, talkError, type ApprenticeDraft, type MilestoneState } from '../lib/lehrlingLogic';
import { actL, canManage, canWrite, trainerOptions, visibleApprentices } from '../lib/lehrlingStore';
import { Link } from '../lib/router';
import { useStore } from '../lib/store';
import { toast } from '../lib/toast';
import { cx, fmtDate, todayISO } from '../lib/util';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty } from '../components/ui';

const STEPS: [string, string, string] = [
  'Lehrverhältnis anlegen (ab „Bearbeiten & Freigeben“): Person aus dem Mitarbeiterstamm, Lehrberuf, Dauer, Ausbildungsperson.',
  'Meilensteine je Lehrjahr planen. Mit einer Qualifikation gekoppelt erfüllt sie der Schulungsnachweis automatisch.',
  'Alle 3 Monate ein Feedbackgespräch festhalten, ohne Noten, dann drucken und gemeinsam unterschreiben. Nachträglich ist nichts änderbar.',
];
const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';
const DOT = { gruen: 'bg-emerald-500', gelb: 'bg-amber-400', rot: 'bg-red-600' };
const DOT_TEXT = { gruen: 'im Plan', gelb: 'bald fällig', rot: 'überfällig' };
const STATE: Record<MilestoneState, [string, string]> = {
  erfuellt: ['erfüllt', 'bg-emerald-100 text-emerald-900'], gestrichen: ['gestrichen', 'bg-slate-100 text-slate-700'],
  ueberfaellig: ['überfällig', 'bg-red-100 text-red-900'], bald: ['bald fällig', 'bg-amber-100 text-amber-900'], offen: ['offen', 'bg-slate-100 text-slate-800'],
};
const say = (r: { ok: boolean; msg: string }) => { if (r.msg) toast(r.msg, r.ok ? 'ok' : 'warn'); return r.ok; };

export function LehrlingePage({ param, sub }: { param?: string; sub?: string }) {
  const s = useStore((x) => x);
  const list = visibleApprentices(s);
  const a = param ? list.find((x) => x.id === param) : undefined;
  if (a) return sub ? <TalkSheet a={a} t={(s.apprenticeTalks ?? []).find((t) => t.id === sub)} /> : <Plan key={a.id} a={a} s={s} />;
  return <Overview s={s} list={list} missing={!!param} />;
}

function Overview({ s, list, missing }: { s: AppState; list: Apprenticeship[]; missing: boolean }) {
  const today = todayISO();
  const [old, setOld] = useState(false);
  const shown = list.filter((a) => old || a.status === 'laufend');
  return (
    <ToolFrame title="Lehrlingsplan" icon={<LuGraduationCap />} subtitle="Ausbildungsplan, Meilensteine und Feedbackgespräche" steps={STEPS} audit={canManage() ? { type: 'lehrling', id: '*' } : undefined}>
      {missing && <Empty>Dieser Lehrlingsplan ist nicht vorhanden oder für dich nicht freigegeben.</Empty>}
      {canManage() && <NewForm s={s} />}
      <label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={old} onChange={(e) => setOld(e.target.checked)} className="h-4 w-4" /> Beendete anzeigen</label>
      {shown.length === 0 ? <Empty>Noch kein Lehrverhältnis.</Empty> : (
        <ul className="grid gap-3 sm:grid-cols-2" data-testid="lehr-list">
          {shown.map((a) => {
            const p = planStatus(a, s.apprenticeMilestones ?? [], s.apprenticeTalks ?? [], today);
            return (
              <li key={a.id}>
                <Link to={`/lehrlinge/${a.id}`} className="block rounded-2xl border border-slate-200 bg-white p-4 hover:shadow-card">
                  <p className="flex items-center gap-2 text-lg font-bold text-slate-900"><span className={cx('h-3 w-3 rounded-full', DOT[p.ampel])} aria-hidden />{a.employeeName}<span className="ml-auto text-xs font-semibold text-slate-600">{a.status === 'laufend' ? DOT_TEXT[p.ampel] : a.status}</span></p>
                  <p className="text-sm text-slate-700">{a.occupation} · {apprenticeYear(a.start, today)}. Lehrjahr · Ausbildung: {a.trainerName}</p>
                  <p className="mt-1 text-sm text-slate-700">{p.done} von {p.total} Meilensteinen{p.late ? ` · ${p.late} überfällig` : ''}{a.status === 'laufend' ? ` · Gespräch ${p.talkDue ? 'fällig seit' : 'bis'} ${fmtDate(p.next)}` : ''}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </ToolFrame>
  );
}

function NewForm({ s }: { s: AppState }) {
  const empty: ApprenticeDraft = { employeeId: '', occupation: '', start: todayISO(), end: '', trainerId: '' };
  const [open, setOpen] = useState(false);
  const [d, setD] = useState(empty);
  const error = apprenticeError(d, s.apprenticeships ?? []);
  const people = (s.employees ?? []).filter((e) => e.active).sort((a, b) => a.lastName.localeCompare(b.lastName, 'de'));
  if (!open) return <div className="no-print"><Btn icon={<LuUserPlus />} onClick={() => setOpen(true)} data-testid="lehr-new">Lehrverhältnis anlegen</Btn></div>;
  return (
    <Card title="Neues Lehrverhältnis" icon={<LuUserPlus />}>
      <div className="grid gap-3 sm:grid-cols-2" data-testid="lehr-form">
        <label><span className={lbl}>Person *</span><select value={d.employeeId} onChange={(e) => setD({ ...d, employeeId: e.target.value })} className={inp} data-testid="lehr-employee"><option value="">– wählen –</option>{people.map((e) => <option key={e.id} value={e.id}>{e.lastName} {e.firstName} ({e.team})</option>)}</select></label>
        <label><span className={lbl}>Lehrberuf *</span><input value={d.occupation} maxLength={120} onChange={(e) => setD({ ...d, occupation: e.target.value })} className={inp} data-testid="lehr-occupation" /></label>
        <label><span className={lbl}>Lehrbeginn *</span><input type="date" value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} className={inp} data-testid="lehr-start" /></label>
        <label><span className={lbl}>Geplantes Ende *</span><input type="date" value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} className={inp} data-testid="lehr-end" /></label>
        <label className="sm:col-span-2"><span className={lbl}>Ausbildungsperson *</span><select value={d.trainerId} onChange={(e) => setD({ ...d, trainerId: e.target.value })} className={inp} data-testid="lehr-trainer"><option value="">– wählen –</option>{trainerOptions(s).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      </div>
      {!people.length && <p className="mt-2 text-xs font-semibold text-amber-900">Zuerst die Person unter „Schulungen“ im Mitarbeiterstamm anlegen.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Btn icon={<LuSave />} disabled={!!error} onClick={() => void actL.create(d).then((r) => { if (say(r)) { setD(empty); setOpen(false); } })} data-testid="lehr-save">Anlegen</Btn>
        <Btn variant="secondary" onClick={() => setOpen(false)}>Abbrechen</Btn>
        {d.employeeId && error && <span className="text-xs font-semibold text-red-700">{error}</span>}
      </div>
    </Card>
  );
}

function Plan({ a, s }: { a: Apprenticeship; s: AppState }) {
  const today = todayISO();
  const write = canWrite(a);
  const manage = canManage() && a.status === 'laufend';
  const ms = (s.apprenticeMilestones ?? []).filter((m) => m.apprenticeshipId === a.id).sort((x, y) => x.year - y.year || x.due.localeCompare(y.due));
  const talks = (s.apprenticeTalks ?? []).filter((t) => t.apprenticeshipId === a.id).sort((x, y) => y.date.localeCompare(x.date));
  const p = planStatus(a, ms, talks, today);
  const skills = (s.skills ?? []).filter((k) => k.active);
  const [m, setM] = useState({ year: apprenticeYear(a.start, today), title: '', due: '', skillId: '' });
  const [t, setT] = useState({ date: today, good: '', goals: '' });
  const [ask, setAsk] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const open = ms.filter((x) => ['ueberfaellig', 'bald'].includes(milestoneState(x, today)));
  const draft = open.length ? `Offene Meilensteine angehen: ${open.map((x) => `${x.title} (bis ${fmtDate(x.due)})`).join('; ')}.` : '';
  return (
    <ToolFrame title={a.employeeName} icon={<LuGraduationCap />} back={{ to: '/lehrlinge', label: 'Alle Lehrlinge' }} subtitle={`${a.occupation} · ${fmtDate(a.start)} bis ${fmtDate(a.end)} · Ausbildung: ${a.trainerName}`} steps={STEPS}
      audit={{ type: 'lehrling', id: a.id }}
      ai={write ? (
        <Card tone="ai" title="KI-Assistent: Gesprächsvorbereitung" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
          <p className="text-xs text-slate-700">{p.talkDue ? `Das Gespräch ist seit ${fmtDate(p.next)} fällig.` : `Nächstes Gespräch bis ${fmtDate(p.next)}.`}</p>
          {draft ? <><p className="mt-2 rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-900">{draft}</p><Btn small variant="success" className="mt-1" icon={<LuCheck />} onClick={() => setT((v) => ({ ...v, goals: draft }))}>Prüfen &amp; übernehmen</Btn></> : <p className="mt-2 text-xs text-slate-600">Keine offenen oder bald fälligen Meilensteine.</p>}
        </Card>
      ) : undefined}>
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-900"><span className={cx('h-3 w-3 rounded-full', DOT[p.ampel])} aria-hidden />{a.status === 'laufend' ? `${DOT_TEXT[p.ampel]} · ${apprenticeYear(a.start, today)}. Lehrjahr` : `${a.status}${a.closedReason ? `: ${a.closedReason}` : ''}`} · {p.done} von {p.total} Meilensteinen</p>

      <Card title="Meilensteine" icon={<LuCheck />}>
        {ms.length === 0 ? <p className="text-sm text-slate-600">Noch keine Meilensteine.</p> : (
          <ul className="divide-y divide-slate-100" data-testid="lehr-milestones">
            {ms.map((x) => <MilestoneRow key={x.id} m={x} today={today} write={write} skill={skills.find((k) => k.id === x.skillId)?.name} />)}
          </ul>
        )}
        {write && (
          <div className="no-print mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-4">
            <label><span className={lbl}>Lehrjahr</span><select value={m.year} onChange={(e) => setM({ ...m, year: Number(e.target.value) })} className={inp}>{[1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>{y}.</option>)}</select></label>
            <label className="sm:col-span-3"><span className={lbl}>Meilenstein *</span><input value={m.title} maxLength={160} onChange={(e) => setM({ ...m, title: e.target.value })} className={inp} data-testid="lehr-m-title" /></label>
            <label><span className={lbl}>Bis *</span><input type="date" value={m.due} min={a.start} onChange={(e) => setM({ ...m, due: e.target.value })} className={inp} data-testid="lehr-m-due" /></label>
            <label className="sm:col-span-2"><span className={lbl}>Gekoppelte Qualifikation</span><select value={m.skillId} onChange={(e) => setM({ ...m, skillId: e.target.value })} className={inp} data-testid="lehr-m-skill"><option value="">– keine –</option>{skills.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
            <div className="flex items-end"><Btn icon={<LuSave />} disabled={m.title.trim().length < 3 || !m.due} onClick={() => void actL.addMilestone(a.id, { ...m, skillId: m.skillId || null }).then((r) => { if (say(r)) setM({ ...m, title: '', due: '' }); })} data-testid="lehr-m-add">Hinzufügen</Btn></div>
          </div>
        )}
      </Card>

      <Card title="Feedbackgespräche" icon={<LuGraduationCap />}>
        {write && (
          <div className="no-print mb-3 grid gap-2 border-b border-slate-100 pb-3">
            <label className="max-w-xs"><span className={lbl}>Gespräch am *</span><input type="date" value={t.date} min={a.start} max={today} onChange={(e) => setT({ ...t, date: e.target.value })} className={inp} data-testid="lehr-t-date" /></label>
            <label><span className={lbl}>Was läuft gut *</span><textarea value={t.good} rows={3} maxLength={2000} onChange={(e) => setT({ ...t, good: e.target.value })} className={inp} data-testid="lehr-t-good" /></label>
            <label><span className={lbl}>Nächste Ziele *</span><textarea value={t.goals} rows={3} maxLength={2000} onChange={(e) => setT({ ...t, goals: e.target.value })} className={inp} data-testid="lehr-t-goals" /></label>
            <div><Btn icon={<LuSave />} disabled={!!talkError(t, a.start, today)} onClick={() => void actL.addTalk(a.id, t).then((r) => { if (say(r)) setT({ date: today, good: '', goals: '' }); })} data-testid="lehr-t-add">Gespräch festhalten (danach unveränderlich)</Btn></div>
          </div>
        )}
        {talks.length === 0 ? <p className="text-sm text-slate-600">Noch kein Gespräch festgehalten.</p> : (
          <ul className="space-y-3" data-testid="lehr-talks">
            {talks.map((x) => (
              <li key={x.id} className="rounded-xl border border-slate-200 p-3 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-bold text-slate-900">{fmtDate(x.date)}<span className="text-xs font-normal text-slate-600">festgehalten von {x.createdBy}</span><Link to={`/lehrlinge/${a.id}/${x.id}`} className="no-print ml-auto inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"><LuPrinter aria-hidden /> Druckblatt</Link></p>
                <p className="mt-1 whitespace-pre-wrap break-words"><b>Gut:</b> {x.good}</p>
                <p className="mt-1 whitespace-pre-wrap break-words"><b>Ziele:</b> {x.goals}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {manage && (
        <Card title="Verwalten" icon={<LuUserPlus />} className="no-print">
          <div className="flex flex-wrap items-end gap-3">
            <label><span className={lbl}>Ausbildungsperson</span><select value={a.trainerId} onChange={(e) => void actL.update(a.id, { trainerId: e.target.value }).then(say)} className={inp}>{trainerOptions(s).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            {ask ? (
              <>
                <label className="min-w-60 flex-1"><span className={lbl}>{ask === 'abgebrochen' ? 'Grund *' : 'Bemerkung'}</span><input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className={inp} /></label>
                <Btn variant="danger" onClick={() => void actL.update(a.id, { status: ask as 'abgeschlossen' | 'abgebrochen', reason }).then((r) => { if (say(r)) setAsk(null); })}>Endgültig {ask}</Btn>
                <Btn variant="secondary" onClick={() => setAsk(null)}>Abbrechen</Btn>
              </>
            ) : <><Btn variant="secondary" onClick={() => setAsk('abgeschlossen')}>Abschließen</Btn><Btn variant="secondary" onClick={() => setAsk('abgebrochen')}>Abbrechen (Lehre)</Btn></>}
          </div>
        </Card>
      )}
    </ToolFrame>
  );
}

function MilestoneRow({ m, today, write, skill }: { m: ApprenticeMilestone; today: string; write: boolean; skill?: string }) {
  const state = milestoneState(m, today);
  const [drop, setDrop] = useState(false);
  const [why, setWhy] = useState('');
  return (
    <li className="flex flex-wrap items-center gap-2 py-2 text-sm">
      <span className="w-20 text-xs font-semibold text-slate-600">{m.year}. Jahr</span>
      <span className="min-w-0 flex-1 break-words text-slate-900">{m.title}<span className="block text-xs text-slate-600">bis {fmtDate(m.due)}{skill ? ` · Qualifikation: ${skill}` : ''}{m.doneAt ? ` · erfüllt am ${fmtDate(m.doneAt)} (${m.doneBy})` : m.skillDoneAt ? ` · geschult am ${fmtDate(m.skillDoneAt)}` : ''}{m.note ? ` · ${m.note}` : ''}</span></span>
      <span className={cx('rounded-full px-2 py-0.5 text-xs font-bold', STATE[state][1])}>{STATE[state][0]}</span>
      {write && state !== 'erfuellt' && state !== 'gestrichen' && (drop ? (
        <span className="no-print flex items-center gap-1">
          <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Grund" aria-label="Grund" className={cx(inp, 'w-44')} />
          <Btn small variant="danger" disabled={why.trim().length < 3} onClick={() => void actL.setMilestone(m.id, 'gestrichen', why).then(say)}>Streichen</Btn>
          <Btn small variant="secondary" onClick={() => setDrop(false)}>Zurück</Btn>
        </span>
      ) : (
        <span className="no-print flex gap-1">
          <Btn small variant="success" icon={<LuCheck />} onClick={() => void actL.setMilestone(m.id, 'erfuellt').then(say)} data-testid="lehr-m-done">Erfüllt</Btn>
          <Btn small variant="secondary" icon={<LuX />} onClick={() => setDrop(true)}>Streichen</Btn>
        </span>
      ))}
    </li>
  );
}

function TalkSheet({ a, t }: { a: Apprenticeship; t?: ApprenticeTalk }) {
  return (
    <ToolFrame title={`Feedbackgespräch ${a.employeeName}`} icon={<LuPrinter />} back={{ to: `/lehrlinge/${a.id}`, label: 'Zum Lehrlingsplan' }} subtitle={`${a.occupation} · Ausbildung: ${a.trainerName}`} steps={STEPS} onExport={() => window.print()} exportLabel="Drucken / PDF">
      {!t ? <Empty>Gespräch nicht gefunden.</Empty> : (
        <Card>
          <div className="space-y-4 text-sm text-slate-900" data-testid="lehr-sheet">
            <p><b>Gespräch am:</b> {fmtDate(t.date)} · <b>festgehalten von:</b> {t.createdBy}</p>
            <div><h2 className="font-bold">Was läuft gut</h2><p className="whitespace-pre-wrap break-words">{t.good}</p></div>
            <div><h2 className="font-bold">Nächste Ziele</h2><p className="whitespace-pre-wrap break-words">{t.goals}</p></div>
            <div className="grid grid-cols-2 gap-10 pt-16 text-xs"><p className="border-t border-slate-800 pt-1">Ort, Datum, Unterschrift Lehrling</p><p className="border-t border-slate-800 pt-1">Ort, Datum, Unterschrift Ausbildung</p></div>
          </div>
        </Card>
      )}
    </ToolFrame>
  );
}
