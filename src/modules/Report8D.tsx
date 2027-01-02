import { SupplierPicker } from '../components/SupplierPicker';
import { useMemo, useState } from 'react';
import { normalizeReport } from '../lib/migrate';
import { PersonField } from '../components/PersonField';
import { LuArrowRight, LuCheck, LuCircle, LuFileText, LuLink, LuPlus, LuSend, LuSparkles, LuStamp, LuTrash2, LuUndo2 } from 'react-icons/lu';
import { rowAp, withRule, AP_LABEL, AP_CLASS } from '../lib/fmeaLogic';
import { D7_ITEMS, EVAL_LABEL, M7, type CheckState, type Report8D } from '../types';
import { STAGE_LABEL } from '../types';
import { proposeA, similarFmea } from '../lib/quality';
import { act, measureState, statusLabel, useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { go, Link } from '../lib/router';
import { cx, fmtDate, todayISO, uid } from '../lib/util';
import { toast } from '../lib/toast';
import { EIGHT_D_SELFCHECK } from '../lib/eightDSelfCheck';
import { useNrPending } from '../lib/db/adapter';
import { useActionLock } from '../components/useActionLock';
import { ReasonDialog } from '../components/ReasonDialog';
import type { Suggestion } from '../lib/ai';
import { AiPanel } from '../components/AiPanel';
import { ToolFrame } from '../components/ToolFrame';
import { IsNotTable } from '../components/IsNotTable';
import { DecisionMatrix } from '../components/DecisionMatrix';
import { QualityCard, Ring, scoreOf, type StepCrit } from '../components/Quality';
import { Celebrate } from '../components/Celebrate';
import { plural } from '../lib/plural';
import { Ampel, Btn, Card, Collapsible, Empty, Hint, LockBanner, Notice, PhotoGrid, SelectField, TextField } from '../components/ui';
import { ClosureCard } from '../components/ClosureCard';
import { CustomerViewCard } from '../components/CustomerViewCard';
import { SupplierRequestCard } from '../components/SupplierRequestCard';
import { MeasureBadges } from '../components/MeasureExtras';
import { MemoryCard, type MemoryApply } from '../components/MemoryCard';
import { queryOfReport } from '../lib/memoryLogic';
import { addWeeks, openVerifications, verifyClosed } from '../lib/measureVerifyLogic';

const STEPS: [string, string, string] = [
  'Der 8D-Report dokumentiert Problem, Sofortmaßnahmen, Ursache, Abstellmaßnahmen, Wirksamkeit und Vorbeugung – kundentauglich und revisionssicher.',
  'D1–D4 sind bereits aus Meldung und Analyse vorbefüllt (kleines Link-Symbol). Du ergänzt Kopfdaten, Team, IST/IST-NICHT und Sofortmaßnahmen, trennst in D4 Auftreten und Nicht-Entdeckung, wählst in D5 per Entscheidungsmatrix und trägst Maßnahmen mit Verantwortlichem und Frist ein – dann D6, D7-Checkliste und D8.',
  'Maßnahmen aus D5/D7 erscheinen sofort im Maßnahmen-Cockpit (mit Eskalation bei Überfälligkeit). Nach Prüfung durch die QM-Leitung wird der Report grün/freigegeben und ist für Kunden und Auditoren lesbar.',
];

// ---- Liste --------------------------------------------------------------------------------
export function ReportList() {
  const perm = usePerm();
  const reports = useStore((s) => s.reports);
  const defects = useStore((s) => s.defects);
  const measures = useStore((s) => s.measures);
  const rows = perm.seeOnlyReleased ? reports.filter((r) => r.status === 'freigegeben') : reports;

  return (
    <ToolFrame
      title="8D-Reports"
      icon={<LuFileText />}
      subtitle="8D-Report Generator – von der Meldung bis zum Abschluss"
      steps={STEPS}
      onExport={() => window.print()}
      banner={perm.seeOnlyReleased ? <LockBanner>Rolle <b>Auditor / Leser</b>: Du siehst nur final freigegebene 8D-Reports im Lese-Modus.</LockBanner> : undefined}
    >
      <Card>
        {rows.length === 0 ? <Empty>{perm.seeOnlyReleased ? 'Noch keine freigegebenen 8D-Reports.' : 'Noch keine 8D-Reports. Überführe eine Analyse in „5W & Ishikawa“.'}</Empty> : (
          <ul className="divide-y divide-slate-100" data-testid="report-list">
            {rows.map((r) => {
              const d = defects.find((x) => x.id === r.defectId);
              const ms = measures.filter((m) => m.refType === '8d' && m.refId === r.id);
              const open = ms.filter((m) => !m.done).length;
              return (
                <li key={r.id}>
                  <Link to={`/8d/${r.id}`} className="flex items-center gap-3 rounded-lg px-2 py-3 hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-extrabold text-brand-800">{r.nr}</span><Ampel status={r.status} /><span className="text-xs text-slate-500">{d?.nr}</span></div>
                      <div className="mt-0.5 truncate text-sm font-semibold text-slate-800">{d?.article}</div>
                      <div className="text-xs text-slate-500">{d?.errorType} · erstellt {fmtDate(r.createdAt)} · {plural(ms.length, 'Maßnahme', 'Maßnahmen')}{open ? ` (${open} offen)` : ''}{r.approvedAt ? ` · freigegeben ${fmtDate(r.approvedAt)}` : ''}</div>
                    </div>
                    <LuArrowRight className="text-slate-500" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </ToolFrame>
  );
}

// ---- Maßnahmen-Tabelle (D5 / D7) ---------------------------------------------------------------
function MeasureBlock({ report, phase, locked, draftTitle, setDraftTitle }: { report: Report8D; phase: 'D5' | 'D7'; locked: boolean; draftTitle: string; setDraftTitle: (s: string) => void }) {
  const all = useStore((s) => s.measures);
  const list = all.filter((m) => m.refType === '8d' && m.refId === report.id && m.phase === phase);
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState('');
  const [verify, setVerify] = useState<'' | '4' | '8'>('');
  const [err, setErr] = useState(false);

  const add = () => {
    if (draftTitle.trim().length < 5 || !owner.trim() || !due) { setErr(true); toast('Maßnahme, Verantwortlicher und Frist sind Pflicht.', 'warn'); return; }
    // D5 = Korrektur, D7 = Vorbeugung; optional gleich ein Nachprüfungstermin (Wochen nach der Frist)
    act.addMeasure({ refType: '8d', refId: report.id, phase, title: draftTitle.trim(), owner: owner.trim(), due, kind: phase === 'D7' ? 'vorbeugung' : 'korrektur', ...(verify ? { verifyDue: addWeeks(due, Number(verify)) } : {}) });
    setDraftTitle(''); setOwner(''); setDue(''); setVerify(''); setErr(false);
    toast('Maßnahme angelegt – sie erscheint jetzt im Maßnahmen-Cockpit.');
  };

  return (
    <div data-measures={phase}>
      {list.length === 0 ? <p className="mb-3 text-sm text-slate-500">Noch keine {phase}-Maßnahmen.</p> : (
        <ul className="mb-3 space-y-2">
          {list.map((m) => {
            const ms = measureState(m);
            return (
              <li key={m.id} className={cx('rounded-lg border p-3', m.done ? 'border-emerald-200 bg-emerald-50/50' : ms.overdue ? 'border-red-300 bg-red-50/50' : 'border-slate-200 bg-slate-50')}>
                <div className="grid grid-cols-2 gap-2 [&>*:first-child]:col-span-2 [&>*:last-child]:col-span-2 xl:grid-cols-[1fr_150px_140px_auto] xl:[&>*:first-child]:col-span-1 xl:[&>*:last-child]:col-span-1">
                  <TextField label="Maßnahme" value={m.title} disabled={locked || m.done} onCommit={(v) => act.updateMeasure(m.id, { title: v })} />
                  <PersonField label="Verantwortlich" value={m.owner} disabled={locked || m.done} onCommit={(v) => act.updateMeasure(m.id, { owner: v })} />
                  <TextField label="Frist" type="date" value={m.due} disabled={locked || m.done} onCommit={(v) => v && act.updateMeasure(m.id, { due: v })} />
                  <div className="flex items-end gap-1.5 pb-0.5">
                    <Btn small variant={m.done ? 'success' : 'secondary'} disabled={locked} onClick={() => act.toggleMeasure(m.id)} icon={<LuCheck />}>{m.done ? 'Erledigt' : 'Erledigen'}</Btn>
                    {!locked && !m.done && <button type="button" onClick={() => act.removeMeasure(m.id)} aria-label="Maßnahme entfernen" className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"><LuTrash2 /></button>}
                  </div>
                </div>
                {ms.overdue && <p className="mt-1.5 text-xs font-bold text-red-700">Überfällig seit {ms.days} Tag{ms.days === 1 ? '' : 'en'} – im Cockpit eskaliert.</p>}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs" data-testid="measure-verify">
                  <MeasureBadges m={m} />
                  {!m.verifyDue && !locked && !verifyClosed(m) && (
                    <>
                      <span className="text-slate-600">Nachprüfung:</span>
                      <button type="button" onClick={() => act.setMeasureVerifyDue(m.id, addWeeks(m.done && m.doneAt ? m.doneAt : m.due || todayISO(), 4))} className="rounded-full border border-slate-300 bg-white px-2 py-1 font-bold text-slate-700">+4 Wochen</button>
                      <button type="button" onClick={() => act.setMeasureVerifyDue(m.id, addWeeks(m.done && m.doneAt ? m.doneAt : m.due || todayISO(), 8))} className="rounded-full border border-slate-300 bg-white px-2 py-1 font-bold text-slate-700">+8 Wochen</button>
                    </>
                  )}
                  {m.verifyDue && !verifyClosed(m) && <Link to="/capa" className="font-bold text-brand-700 underline">Ergebnis im Maßnahmen-Cockpit eintragen</Link>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!locked && (
        <div className="no-print rounded-lg border border-dashed border-brand-200 bg-brand-50/40 p-3">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-brand-800"><LuLink /> Neue {phase}-Maßnahme → geht automatisch ins Maßnahmen-Cockpit</div>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,9rem)_auto]">
            <div className="min-w-0 sm:col-span-2 2xl:col-span-1"><TextField label="Maßnahme" required value={draftTitle} onChange={setDraftTitle} error={err && draftTitle.trim().length < 5 && 'Pflicht'} placeholder="Was wird getan?" data-testid={`m-title-${phase}`} /></div>
            <div className="min-w-0"><PersonField label="Verantwortlich" required value={owner} onChange={setOwner} error={err && !owner.trim() && 'Pflicht'} /></div>
            <div className="min-w-0"><TextField label="Frist" required type="date" min={todayISO()} value={due} onChange={setDue} error={err && !due && 'Pflicht'} /></div>
            <div className="min-w-0"><SelectField label="Nachprüfung (optional)" value={verify} options={[{ value: '', label: 'Keine' }, { value: '4', label: '4 Wochen nach Frist' }, { value: '8', label: '8 Wochen nach Frist' }]} onChange={(v) => setVerify(v as '' | '4' | '8')} data-testid={`m-verify-${phase}`} /></div>
            <div className="flex items-end sm:col-span-2 2xl:col-span-1"><Btn small icon={<LuPlus />} onClick={add} data-testid={`m-add-${phase}`}>Hinzufügen</Btn></div>
          </div>
        </div>
      )}
    </div>
  );
}


// ---- Termine (VDA/TÜV-Richtwerte: D1–D3 24 h, D1–D4 4–5 Werktage, D1–D8 10 Werktage) ----------------
function addWorkdays(from: Date, n: number) {
  const d = new Date(from); let left = n;
  while (left > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) left--; }
  return d;
}
function Deadlines({ r, done }: { r: Report8D; done: { d3: boolean; d4: boolean; d8: boolean } }) {
  const start = new Date(r.createdAt);
  const items = [
    { k: 'D3', due: new Date(start.getTime() + 24 * 3600 * 1000), ok: done.d3, hint: '24 Stunden' },
    { k: 'D4', due: addWorkdays(start, 5), ok: done.d4, hint: '5 Werktage' },
    { k: 'D8', due: addWorkdays(start, 10), ok: done.d8, hint: '10 Werktage' },
  ];
  const now = Date.now();
  return (
    <div className="no-print flex flex-wrap gap-2" aria-label="Richtfristen" data-testid="deadlines">
      {items.map((i) => {
        const late = !i.ok && i.due.getTime() < now;
        return <span key={i.k} title={`Richtwert ${i.hint} ab Start`} className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1', i.ok ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : late ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-white text-slate-600 ring-slate-200')}>{i.ok ? <LuCheck /> : <LuCircle className="opacity-60" />}{i.k} bis {fmtDate(i.due.toISOString())}{late && ' · überfällig'}</span>;
      })}
    </div>
  );
}

function EffortBlock({ r, locked }: { r: Report8D; locked: boolean }) {
  const total = r.effort.reduce((a, e) => a + (Number(e.hours) || 0), 0);
  const upd = (id: string, p: Partial<Report8D['effort'][number]>) => act.updateReport(r.id, { effort: r.effort.map((e) => (e.id === id ? { ...e, ...p } : e)) });
  return (
    <div>
      <div className="mb-2 flex items-center justify-between"><span className="text-xs font-bold text-slate-700">Aufwand</span><span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-bold text-brand-800">{total} h gesamt</span></div>
      {r.effort.length === 0 && <p className="mb-2 text-xs text-slate-500">Noch kein Aufwand erfasst.</p>}
      <ul className="space-y-2">
        {r.effort.map((e) => (
          <li key={e.id} className="grid gap-2 sm:grid-cols-[150px_1fr_90px_auto]">
            <TextField label="Team" value={e.who} disabled={locked} onCommit={(v) => upd(e.id, { who: v })} />
            <TextField label="Was wurde gemacht?" value={e.what} disabled={locked} onCommit={(v) => upd(e.id, { what: v })} />
            <TextField label="Stunden" type="number" value={String(e.hours)} disabled={locked} onCommit={(v) => upd(e.id, { hours: Math.max(0, Number(v) || 0) })} />
            {!locked && <div className="flex items-end pb-1"><button type="button" aria-label="Zeile entfernen" onClick={() => act.updateReport(r.id, { effort: r.effort.filter((x) => x.id !== e.id) })} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"><LuTrash2 /></button></div>}
          </li>
        ))}
      </ul>
      {!locked && <Btn small variant="soft" className="mt-2" icon={<LuPlus />} onClick={() => act.updateReport(r.id, { effort: [...r.effort, { id: uid(), who: '', what: '', hours: 0 }] })}>Aufwand erfassen</Btn>}
    </div>
  );
}

const STATE_OPTS: { v: CheckState; l: string }[] = [{ v: 'offen', l: 'Offen' }, { v: 'in_arbeit', l: 'In Bearbeitung' }, { v: 'erledigt', l: 'Erledigt' }, { v: 'nicht_noetig', l: 'Nicht notwendig' }];
const STATE_CLS: Record<CheckState, string> = { offen: 'bg-slate-100 text-slate-600', in_arbeit: 'bg-amber-100 text-amber-800', erledigt: 'bg-emerald-100 text-emerald-800', nicht_noetig: 'bg-slate-200 text-slate-500' };

function D7Checklist({ r, locked }: { r: Report8D; locked: boolean }) {
  const upd = (k: keyof Report8D['d7Checks'], p: Partial<Report8D['d7Checks'][typeof k]>) => act.updateReport(r.id, { d7Checks: { ...r.d7Checks, [k]: { ...r.d7Checks[k], ...p } } });
  return (
    <ul className="space-y-2" data-testid="d7-check">
      {D7_ITEMS.map((i) => {
        const c = r.d7Checks[i.key];
        return (
          <li key={i.key} className="rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 text-sm font-semibold text-slate-800">{i.label}</span>
              <div className="flex rounded-full bg-slate-100 p-0.5" role="radiogroup" aria-label={i.label}>
                {STATE_OPTS.map((o) => <button key={o.v} type="button" role="radio" aria-checked={c.state === o.v} disabled={locked} onClick={() => upd(i.key, { state: o.v })} className={cx('rounded-full px-2.5 py-1 text-xs font-bold transition disabled:cursor-not-allowed', c.state === o.v ? STATE_CLS[o.v] + ' shadow-sm ring-1 ring-black/5' : 'text-slate-600 hover:text-slate-800')}>{o.l}</button>)}
              </div>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_180px]">
              <TextField label="Notiz / Dokument" value={c.note} disabled={locked} onCommit={(v) => upd(i.key, { note: v })} placeholder="z. B. FMEA P-014, Rev. C" />
              <PersonField label="Verantwortlich" value={c.owner} disabled={locked} onCommit={(v) => upd(i.key, { owner: v })} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Toggle({ label, on, disabled, onChange }: { label: string; on: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left text-sm font-semibold text-slate-800 disabled:cursor-not-allowed">
      <span>{label}</span>
      <span className={cx('relative h-7 w-12 shrink-0 rounded-full transition', on ? 'bg-emerald-500' : 'bg-slate-300')}><span className={cx('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all', on ? 'left-[22px]' : 'left-0.5')} /></span>
    </button>
  );
}

// ---- Editor -------------------------------------------------------------------------------------
export function ReportEditor({ id }: { id: string }) {
  const perm = usePerm();
  const rRaw = useStore((s) => s.reports.find((x) => x.id === id));
  const r = useMemo(() => (rRaw ? normalizeReport(rRaw) : undefined), [rRaw]);   // nie am unvollständigen JSON abstürzen
  const d = useStore((s) => s.defects.find((x) => x.id === r?.defectId));
  const a = useStore((s) => s.analyses.find((x) => x.id === r?.analysisId));
  const measures = useStore((s) => s.measures.filter((m) => m.refType === '8d' && m.refId === id));
  const fmeaRows = useStore((s) => withRule(s.fmea.filter((f) => f.sourceReportId === id), s.fmeaDocs));
  const [draftTitle, setDraftTitle] = useState<Record<'D5' | 'D7', string>>({ D5: '', D7: '' });
  const [showMissing, setShowMissing] = useState(false);
  const nrPending = useNrPending(id);
  const lock = useActionLock();
  const [reasonFor, setReasonFor] = useState<'back' | 'unrelease' | 'release' | null>(null);

  if (!r || !d || !a) return <Empty>8D-Report nicht gefunden. <Link to="/8d" className="font-semibold text-brand-700 underline">Zur Liste</Link></Empty>;
  if (perm.seeOnlyReleased && r.status !== 'freigegeben') return <Empty>Dieser 8D-Report ist noch nicht freigegeben und für deine Rolle nicht sichtbar.</Empty>;

  const locked = !perm.edit8D || r.status === 'freigegeben' || r.status === 'in_pruefung' && !perm.approve;
  const d5 = measures.filter((m) => m.phase === 'D5');
  const d7 = measures.filter((m) => m.phase === 'D7');
  const set = (patch: Partial<Report8D>) => act.updateReport(r.id, patch);

  const checks = [
    { k: 'D1', ok: r.d1Leader.trim().length > 1, text: 'D1 Teamleiter benannt' },
    { k: 'D2', ok: r.d2Problem.trim().length >= 10, text: 'D2 Problembeschreibung' },
    { k: 'D3', ok: r.d3Containment.trim().length >= 10, text: 'D3 Sofortmaßnahmen beschrieben' },
    { k: 'D4', ok: r.d4RootCause.trim().length >= 10, text: 'D4 Grundursache' },
    { k: 'D5', ok: d5.length >= 1, text: 'D5 mindestens eine Abstellmaßnahme (mit Verantwortlichem und Frist)' },
    { k: 'D6', ok: !!r.d6Result && r.d6Method.trim().length >= 10, text: 'D6 Prüfmethode und Ergebnis der Wirksamkeitsprüfung' },
    { k: 'D7', ok: d7.length + fmeaRows.length >= 1 || r.d7Text.trim().length >= 10, text: 'D7 Vorbeugung (Text, Maßnahme oder FMEA-Verweis)' },
    { k: 'D8', ok: r.d8Text.trim().length >= 10 && !!r.d8Date, text: 'D8 Abschlusstext und -datum' },
  ];
  const missing = checks.filter((c) => !c.ok);
  const complete = missing.length === 0;

  const isNotFilled = Object.values(r.isNot).filter((x) => x.is.trim() && x.not.trim()).length;
  const evaluated = M7.flatMap((c) => a.ishikawa[c]).filter((x) => x.eval === 'bestaetigt' || x.eval === 'ausgeschlossen').length;
  const d7Done = D7_ITEMS.filter((i) => r.d7Checks[i.key].state === 'erledigt' || r.d7Checks[i.key].state === 'nicht_noetig').length;
  const dm = r.decision;
  const matrixUsed = dm.goal.trim() && dm.must.some((m) => m.text.trim()) && dm.soll.some((m) => m.text.trim() && m.scores.some((x) => x > 0));
  const crit: StepCrit[] = [
    { k: 'D1', title: 'Team', items: [{ text: 'Teamleiter benannt', ok: checks[0].ok }, { text: 'Sponsor festgelegt', ok: r.sponsor.trim().length > 1 }, { text: 'Mindestens 2 Teammitglieder / alle Fachbereiche', ok: r.d1Team.trim().length > 8 }, { text: 'Kunde / Ansprechpartner genannt', ok: r.d1Partner.trim().length > 1, excellent: true }] },
    { k: 'D2', title: 'Problem', items: [{ text: 'Problembeschreibung (WAS, WO)', ok: r.d2Problem.trim().length >= 30 }, { text: 'IST / IST-NICHT in mind. 2 Dimensionen', ok: isNotFilled >= 2 }, { text: 'Menge / Umfang angegeben', ok: !!d.qty || r.isNot.wieviel.is.trim().length > 1 }, { text: 'Fotos / Medien verlinkt', ok: d.photos.length > 0, excellent: true }, { text: 'Lückenanalyse (SOLL ↔ IST) dokumentiert', ok: r.d2Gap.trim().length > 10, excellent: true }] },
    { k: 'D3', title: 'Sofortmaßnahmen', items: [{ text: 'Maßnahme beschrieben (oder Begründung)', ok: checks[2].ok }, { text: 'Wirksamkeit nachgewiesen', ok: r.d3Effect.trim().length > 10 }, { text: 'Restrisiko / Nebenwirkungen bewertet', ok: r.d3Risk.trim().length > 5, excellent: true }] },
    { k: 'D4', title: 'Ursachen', items: [{ text: 'Technische Ursache – Auftreten (TUA)', ok: checks[3].ok }, { text: 'Technische Ursache – Nicht-Entdeckung (TUN)', ok: r.d4Tun.trim().length > 8 }, { text: 'Systemische Ursache – Auftreten (SUA) oder Nicht-Entdeckung (SUN)', ok: r.d4Sua.trim().length > 8 || r.d4Sun.trim().length > 8 }, { text: 'Ursachen bewertet (Ishikawa: bestätigt / ausgeschlossen)', ok: evaluated >= 1, excellent: true }] },
    { k: 'D5', title: 'Abstellmaßnahmen', items: [{ text: 'Maßnahme mit Verantwortlichem und Termin', ok: checks[4].ok }, { text: 'Je Ursache (TUA, TUN, SUA, SUN) eine Maßnahme', ok: d5.length >= [r.d4RootCause, r.d4Tun, r.d4Sua, r.d4Sun].filter((x) => x.trim().length > 8).length && d5.length > 0 }, { text: 'Auswahl per Entscheidungsmatrix nachvollziehbar', ok: !!matrixUsed, excellent: true }] },
    { k: 'D6', title: 'Wirksamkeit', items: [{ text: 'Prüfmethode und Ergebnis', ok: checks[5].ok }, { text: 'Ergebnis „wirksam“', ok: r.d6Result === 'wirksam' }, { text: 'Sofortmaßnahme (D3) aufgehoben', ok: r.d6Lifted, excellent: true }] },
    { k: 'D7', title: 'Vorbeugung', items: [{ text: 'Vorbeugung beschrieben / Maßnahme / FMEA-Verweis', ok: checks[6].ok }, { text: 'Checkliste vollständig bearbeitet', ok: d7Done === D7_ITEMS.length }, { text: 'Verantwortlicher für Überleitung', ok: D7_ITEMS.some((i) => r.d7Checks[i.key].owner.trim()), excellent: true }] },
    { k: 'D8', title: 'Abschluss', items: [{ text: 'Abschlusstext und -datum', ok: checks[7].ok }, { text: 'Ursache verstanden & Maßnahmen dauerhaft wirksam', ok: r.d8Understood && r.d8Effective }, { text: 'Review-Partner benannt', ok: r.reviewPartner.trim().length > 1, excellent: true }, { text: 'Aufwand dokumentiert', ok: r.effort.length > 0, excellent: true }] },
  ];
  const score = scoreOf(crit);

  const submit = () => lock.run(() => {
    if (!complete) { setShowMissing(true); toast(`Noch ${missing.length} Pflichtpunkt${missing.length === 1 ? '' : 'e'} offen.`, 'warn'); return; }
    act.setReportStatus(r.id, 'in_pruefung');
    toast('Zur Prüfung an die QM-Leitung eingereicht.');
  });
  const approve = () => lock.run(() => {
    if (!complete) { setShowMissing(true); toast('Freigabe nicht möglich – Pflichtangaben fehlen.', 'warn'); return; }
    const open = measures.filter((m) => !m.done).length;
    if (open > 0) { setReasonFor('release'); return; }
    act.setReportStatus(r.id, 'freigegeben');
    toast(`${r.nr} freigegeben.`);
  });
  const openMeasures = measures.filter((m) => !m.done).length;
  const revert = (reason: string) => lock.run(() => {
    if (reasonFor === 'release') {
      act.setReportStatus(r.id, 'freigegeben', `trotz ${openMeasures} offener Maßnahme${openMeasures === 1 ? '' : 'n'} freigegeben${reason ? `: ${reason}` : ''}`);
      setReasonFor(null);
      toast(`${r.nr} freigegeben.`);
      return;
    }
    const unrelease = reasonFor === 'unrelease';
    act.setReportStatus(r.id, 'in_arbeit', unrelease ? `Freigabe aufgehoben: ${reason}` : `zur Überarbeitung zurückgegeben: ${reason}`);
    setReasonFor(null);
    toast(unrelease ? 'Freigabe aufgehoben.' : 'Zur Überarbeitung zurückgegeben.');
  });

  const memQuery = queryOfReport(r, d);
  const applyMemory = (m: MemoryApply) => {
    if (locked) return;
    if (m.kind === 'cause' || m.kind === 'failureMode') { set({ d4RootCause: r.d4RootCause.trim() ? `${r.d4RootCause.trim()}\n${m.text}` : m.text }); toast('Als technische Ursache (TUA) übernommen – bitte prüfen und anpassen.'); }
    else if (m.kind === 'measure') { setDraftTitle((x) => ({ ...x, D5: x.D5.trim() ? `${x.D5.trim()}; ${m.text}` : m.text })); toast('Als D5-Maßnahme vorbelegt – bitte Verantwortlichen und Frist ergänzen und „Hinzufügen“ klicken.'); }
  };

  const apply = (s: Suggestion): boolean => {
    if (locked) return false;
    if (s.target === 'd3Containment') set({ d3Containment: r.d3Containment.trim() ? r.d3Containment.trim() + '\n' + s.text : s.text });
    else if (s.target === 'd3Customer') set({ d3Customer: s.text });
    else if (s.target === 'd6Method') set({ d6Method: s.text });
    else if (s.target === 'd7Text') set({ d7Text: s.text });
    else if (s.target === 'measureDraft') { const ph = s.extra?.phase === 'D7' ? 'D7' : 'D5'; setDraftTitle((x) => ({ ...x, [ph]: s.text })); toast(`Als ${ph}-Maßnahme vorbelegt – bitte Verantwortlichen und Frist ergänzen und „Hinzufügen“ klicken.`); }
    else if (s.target === 'fmeaRow') { const e = s.extra as { step: string; effect: string; cause: string; controls: string; b: number; a: number; e: number }; act.addFmea({ step: e.step, effect: e.effect, cause: e.cause, controls: e.controls, b: e.b, a: e.a, e: e.e, sourceReportId: r.id }); }
    else return false;
    return true;
  };

  const createFmea = () => {
    act.addFmea({ step: d.location, effect: `${d.errorType} – ${d.article}`, cause: r.d4RootCause, controls: '', sourceReportId: r.id });
    toast('FMEA-Zeile aus D7 angelegt – bitte in „FMEA-Ordner → Sammel-FMEA aus 8D-Reports“ bewerten (B, A, E).');
  };

  const stepPill = (k: string, ok: boolean) => (
    <a href={`#/8d/${r.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(k)?.scrollIntoView({ behavior: 'smooth' }); }} className={cx('tap flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-bold', ok ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-white text-slate-600')}>{ok ? <LuCheck /> : <LuCircle />}{k}</a>
  );

  return (
    <ToolFrame
      title={nrPending ? 'Nummer wird vergeben …' : r.nr}
      icon={<LuFileText />}
      subtitle={`${d.article} · ${d.nr}`}
      steps={STEPS}
      status={r.status}
      headerExtra={<div className="flex items-center gap-2" data-testid="score-ring"><Ring pct={score.pct} size={46} /><span className="text-xs font-semibold text-slate-700">{score.pct} % fertig</span></div>}
      onExport={() => go(`/8d/${r.id}/druck`)}
      exportLabel="Als PDF exportieren"
      back={{ to: '/8d', label: 'Zur 8D-Liste' }}
      banner={
        r.status === 'freigegeben' ? <Notice kind="ok">Freigegeben am {fmtDate(r.approvedAt)} durch {r.approvedBy}. Änderungen sind gesperrt{perm.approve ? ' – die QM-Leitung kann die Freigabe aufheben.' : '.'}</Notice>
        : !perm.edit8D ? <LockBanner>Für deine Rolle ist der 8D-Report nur lesbar.</LockBanner>
        : r.status === 'in_pruefung' && !perm.approve ? <LockBanner>Der Report liegt zur Prüfung bei der QM-Leitung und ist für Bearbeiter gesperrt.</LockBanner> : undefined
      }
      ai={
        <AiPanel
          buttons={[
            { action: 'd3_containment', label: 'D3 Sofortmaßnahme & Kunden-Stellungnahme formulieren' },
            { action: 'd5_actions', label: 'D5 Abstellmaßnahmen vorschlagen' },
            { action: 'd6_check', label: 'D6 Wirksamkeitsprüfung formulieren' },
            { action: 'd7_prevention', label: 'D7 Vorbeugung & FMEA-Verweis vorschlagen' },
          ]}
          context={{ defect: d, analysis: { nr: a.nr, problem: a.problem, whys: a.whys, rootCause: a.rootCause }, report: { nr: r.nr, d3Containment: r.d3Containment, d4RootCause: r.d4RootCause } }}
          entity={{ type: '8d', id: r.id, ref: r.nr }}
          onApply={apply}
          disabled={locked}
          disabledReason="Der Report ist für deine Rolle bzw. in diesem Status gesperrt."
        />
      }
      audit={{ type: '8d', id: r.id }}
    >
      <div className="no-print sticky top-[52px] z-20 -mx-1 flex gap-1.5 overflow-x-auto rounded-xl bg-white/95 px-1 py-2 shadow-sm backdrop-blur md:top-[58px]" aria-label="D-Schritte">
        {checks.map((c) => <span key={c.k}>{stepPill(c.k, c.ok)}</span>)}
        <span className="ml-auto whitespace-nowrap pl-2 text-xs font-bold text-slate-500">{8 - missing.length}/8</span>
      </div>

      <Deadlines r={r} done={{ d3: checks[2].ok, d4: checks[3].ok, d8: r.status === 'freigegeben' }} />
      {r.status === 'freigegeben' && <Celebrate nr={r.nr} team={r.d1Team.split(',').map((x) => x.replace(/\(.*?\)/g, '').trim()).filter(Boolean).slice(0, 4).join(', ')} date={r.approvedAt} score={`${score.label} · ${score.pct} %`} />}

      <Card id="KOPF" title="Kopfdaten & Aufwand">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <TextField label="Problem / Titel" value={r.title} disabled={locked} onCommit={(v) => set({ title: v })} placeholder="z. B. Oberflächenkratzer am Profil" />
            <TextField label="Gemeldet von" auto disabled value={`${d.reporter}`} />
            <TextField label="Startdatum" type="date" value={r.startDate} disabled={locked} onCommit={(v) => set({ startDate: v })} />
            <SupplierPicker label="Lieferant" value={r.supplier} supplierId={r.supplierId} disabled={locked} testId="8d-supplier" placeholder="Eigenfertigung oder Lieferant"
              onChange={(name, supplierId) => set({ supplier: name, supplierId })} />
            {r.supplierId && <Link to={`/lieferanten/${r.supplierId}`} className="-mt-2 text-xs font-semibold text-brand-700 underline sm:col-span-2" data-testid="8d-supplier-akte">Lieferanten-Akte öffnen</Link>}
            <PersonField label="8D-Leiter" value={r.d1Leader} disabled={locked} onCommit={(v) => set({ d1Leader: v })} />
            <TextField label="8D-Nummer" auto disabled value={r.nr} />
          </div>
          <EffortBlock r={r} locked={locked} />
        </div>
      </Card>

      <Card id="D1" title="D1 · Team" icon={<LuFileText />}>
        <div className="grid gap-4 sm:grid-cols-2">
          <PersonField label="Teamleiter" required value={r.d1Leader} disabled={locked} onCommit={(v) => set({ d1Leader: v })} error={showMissing && !checks[0].ok && 'Pflichtfeld'} />
          <TextField label="Kunde / Ansprechpartner" value={r.d1Partner} disabled={locked} onCommit={(v) => set({ d1Partner: v })} placeholder="z. B. Kunde, Lieferant, intern" />
          <div className="sm:col-span-2"><TextField label="Teammitglieder (Funktion)" value={r.d1Team} disabled={locked} onCommit={(v) => set({ d1Team: v })} placeholder="z. B. M. Muster (Produktion), K. Schablone (Instandhaltung)" /></div>
          <TextField label="Sponsor (Führungskraft, stellt Ressourcen)" value={r.sponsor} disabled={locked} onCommit={(v) => set({ sponsor: v })} placeholder="z. B. Leitung Produktion" />
          <div className="hidden sm:block" />
          <TextField label="Artikel / Bauteil" auto disabled value={d.article} />
          <TextField label="Charge / Auftrag" auto disabled value={d.batch} />
        </div>
      </Card>

      <Card id="D2" title="D2 · Problembeschreibung">
        <div className="space-y-4">
          <TextField label="Problembeschreibung" required multiline rows={4} auto disabled={locked} value={r.d2Problem} onCommit={(v) => set({ d2Problem: v })} error={showMissing && !checks[1].ok && 'Pflichtfeld'} />
          <div className="grid gap-3 text-sm sm:grid-cols-3">
            <div><span className="text-xs font-semibold uppercase text-slate-500">Fehlerart</span><div className="font-medium">{d.errorType}</div></div>
            <div><span className="text-xs font-semibold uppercase text-slate-500">Fehlerort</span><div className="font-medium">{d.location}</div></div>
            <div><span className="text-xs font-semibold uppercase text-slate-500">Menge</span><div className="font-medium">{d.qty ? `${d.qty} Stk.` : '–'}</div></div>
          </div>
          <PhotoGrid photos={d.photos} />
          <Collapsible title={`IST / IST-NICHT-Analyse (${isNotFilled}/4 Dimensionen)`} defaultOpen={isNotFilled > 0}>
            <p className="mb-3 text-xs text-slate-600"><Hint term="istnicht" className="mr-1.5 align-middle" />Nur Fakten sammeln – keine „Warum“-Fragen und keine Schlussfolgerungen auf die Ursache (die folgen in D4).</p>
            <IsNotTable value={r.isNot} locked={locked} onChange={(v) => set({ isNot: v })} />
          </Collapsible>
          <TextField label="GAP – Lückenanalyse (Was ist der Unterschied SOLL ↔ IST? Was ist wirklich das Problem?)" multiline rows={3} disabled={locked} value={r.d2Gap} onCommit={(v) => set({ d2Gap: v })} />
        </div>
      </Card>

      <Card id="D3" title="D3 · Sofortmaßnahmen">
        <div className="space-y-4">
          <Notice kind={d.blocked ? 'warn' : 'info'}>Sofort-Sperre laut Meldung: <b>{d.blocked ? 'Ja – Ware gesperrt' : 'Nein'}</b> (aus Fehleraufnahme übernommen).</Notice>
          <TextField label="Sofortmaßnahmen (Eindämmung)" required multiline rows={4} disabled={locked} value={r.d3Containment} onCommit={(v) => set({ d3Containment: v })} error={showMissing && !checks[2].ok && 'Pflichtfeld'} />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Wirksamkeitsnachweis (fängt die Maßnahme den Fehler zu 100 % ab?)" help="wirksamkeit" multiline rows={3} disabled={locked} value={r.d3Effect} onCommit={(v) => set({ d3Effect: v })} placeholder="Daten / Test / Dummy-Prüfung" />
            <TextField label="Restrisiko & Nebenwirkungen" multiline rows={3} disabled={locked} value={r.d3Risk} onCommit={(v) => set({ d3Risk: v })} placeholder="z. B. Mehraufwand Prüfung, Lieferverzug" />
          </div>
          <TextField label="Kunden-Stellungnahme (Entwurf / Versandtext)" multiline rows={5} disabled={locked} value={r.d3Customer} onCommit={(v) => set({ d3Customer: v })} hint="Optional – per KI-Helfer als Entwurf formulierbar, immer fachlich prüfen." />
        </div>
      </Card>

      <Card id="D4" title="D4 · Ursachenanalyse (Auftreten / Nicht-Entdeckung)">
        <div className="space-y-4">
          <Notice>Menschliches Versagen ist das Symptom, nicht die Ursache. Analysiere die Systemlücke, die den Fehler ermöglicht hat – ohne Schuldzuweisung.</Notice>
          <div className="grid gap-4 md:grid-cols-2">
            <TextField label="Technische Ursache – Auftreten (TUA)" help="tua" required multiline rows={4} auto disabled={locked} value={r.d4RootCause} onCommit={(v) => set({ d4RootCause: v })} error={showMissing && !checks[3].ok && 'Pflichtfeld'} hint="Warum ist der Fehler entstanden?" />
            <TextField label="Technische Ursache – Nicht-Entdeckung (TUN)" help="tun" multiline rows={4} disabled={locked} value={r.d4Tun} onCommit={(v) => set({ d4Tun: v })} hint="Warum wurde der Fehler nicht entdeckt?" />
            <TextField label="Systemische Ursache – Auftreten (SUA)" help="sua" multiline rows={4} disabled={locked} value={r.d4Sua} onCommit={(v) => set({ d4Sua: v })} hint="Warum hat das Managementsystem die technische Ursache zugelassen?" />
            <TextField label="Systemische Ursache – Nicht-Entdeckung (SUN)" help="sun" multiline rows={4} disabled={locked} value={r.d4Sun} onCommit={(v) => set({ d4Sun: v })} hint="Warum hat das Prüfsystem die Entdeckung nicht erzwungen?" />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between"><span className="text-xs font-bold text-slate-700">5-Warum-Kette (aus {a.nr})</span><Link to={`/analyse/${a.id}`} className="no-print text-xs font-semibold text-brand-700 underline">Analyse öffnen</Link></div>
            <ol className="space-y-1 text-sm">{a.whys.filter((w) => w.trim()).map((w, i) => <li key={i} className="rounded-xl bg-slate-50 px-3 py-1.5"><b className="text-brand-700">Warum {i + 1}:</b> {w}</li>)}</ol>
          </div>
          {M7.some((c) => a.ishikawa[c].some((x) => x.eval === 'bestaetigt' || x.likely)) && (
            <div><span className="text-xs font-bold text-slate-700">Bewertete Ursachen (Ishikawa)</span>
              <ul className="mt-1 flex flex-wrap gap-1.5">{M7.flatMap((c) => a.ishikawa[c].filter((x) => x.eval === 'bestaetigt' || x.likely).map((x) => <li key={x.id} className={cx('rounded-full border px-2.5 py-1 text-xs', x.eval === 'bestaetigt' ? 'border-emerald-300 bg-emerald-50' : 'border-amber-300 bg-amber-50')}><b>{c}{x.side === 'nicht_entdeckt' ? ' (N-E)' : ''}:</b> {x.text} <span className="opacity-60">· {EVAL_LABEL[x.eval ?? 'wahrscheinlich']}</span></li>))}</ul>
            </div>
          )}
          <MemoryCard query={memQuery} articleText={d.article} pots={['ursache']} locked={locked} lockedReason="Der 8D-Report ist gesperrt oder freigegeben." onApply={applyMemory} tid="memory-d4" />
          {!locked && <FmeaNudge r={r} errorType={d.errorType} article={d.article} hasLink={fmeaRows.length > 0} onCreate={createFmea} onSkip={(why) => set({ fmeaSkip: why })} />}
        </div>
      </Card>

      <Card id="D5" title="D5 · Abstellmaßnahmen">
        <div className="mb-3"><MemoryCard query={memQuery} articleText={d.article} pots={['massnahme']} locked={locked} lockedReason="Der 8D-Report ist gesperrt oder freigegeben." onApply={applyMemory} tid="memory-d5" /></div>
        <MeasureBlock report={r} phase="D5" locked={locked} draftTitle={draftTitle.D5} setDraftTitle={(s) => setDraftTitle((x) => ({ ...x, D5: s }))} />
        {showMissing && !checks[4].ok && <p className="mt-2 text-xs font-semibold text-red-600">Mindestens eine Abstellmaßnahme ist Pflicht.</p>}
        <div className="mt-4"><Collapsible title="Entscheidungsmatrix – Maßnahmen nachvollziehbar auswählen" defaultOpen={!!matrixUsed}>
          <DecisionMatrix value={r.decision} locked={locked} onChange={(v) => set({ decision: v })} />
        </Collapsible></div>
        <div className="mt-3"><Notice>Poka-Yoke <Hint term="pokayoke" className="align-middle" /> zuerst denken: <b>hart</b> (mechanische Codierung, Anschlag, Prozessabschaltung) verhindert den Fehler – <b>weich</b> (Checkliste, Farbmarkierung, Signal) weist nur darauf hin. Lösung gemeinsam mit den Betroffenen finden.</Notice></div>
      </Card>

      <Card id="D6" title="D6 · Wirksamkeitsprüfung">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><TextField label="Prüfmethode / Nachweis" required multiline rows={3} disabled={locked} value={r.d6Method} onCommit={(v) => set({ d6Method: v })} error={showMissing && r.d6Method.trim().length < 10 && 'Pflichtfeld'} /></div>
          <SelectField label="Ergebnis" required disabled={locked} value={r.d6Result} options={[{ value: 'wirksam', label: 'Wirksam' }, { value: 'nicht_wirksam', label: 'Nicht wirksam' }, { value: 'offen', label: 'Prüfung läuft' }]} onChange={(v) => set({ d6Result: v as Report8D['d6Result'] })} error={showMissing && !r.d6Result && 'Pflichtfeld'} />
          <TextField label="Prüfdatum" type="date" disabled={locked} value={r.d6Date} onCommit={(v) => set({ d6Date: v })} />
        </div>
        <div className="mt-4"><Toggle label="Sofortmaßnahme (D3) wurde nach Validierung aufgehoben" on={r.d6Lifted} disabled={locked} onChange={(v) => set({ d6Lifted: v })} /></div>
        {r.d6Result === 'nicht_wirksam' && <div className="mt-3"><Notice kind="warn">Maßnahme nicht wirksam – zurück zu D4/D5: Ursache neu bewerten und Maßnahmen anpassen.</Notice></div>}
        {(() => {
          const pending = openVerifications(measures, '8d', r.id);
          if (!pending.length) return null;
          return (
            <div className="mt-3" data-testid="d6-open-verify"><Notice kind={r.d6Result === 'wirksam' ? 'warn' : 'info'}>
              {pending.length} zeitversetzte Wirksamkeits-Nachprüfung{pending.length === 1 ? ' ist' : 'en sind'} noch offen: {pending.map((m) => `${m.title} (${fmtDate(m.verifyDue)})`).join('; ')}.
              {r.d6Result === 'wirksam' ? ' Das Ergebnis „wirksam“ gilt vorläufig, bis diese Prüfungen abgeschlossen sind.' : ''} Ergebnis im <Link to="/capa" className="font-bold underline">Maßnahmen-Cockpit</Link> eintragen.
            </Notice></div>
          );
        })()}
        <SonderPruefungen reportId={r.id} />
      </Card>

      <Card id="D7" title="D7 · Vorbeugung (inkl. FMEA-Verweis)">
        <div className="space-y-4">
          <TextField label="Vorbeugende Maßnahmen / Übertragung auf ähnliche Prozesse" multiline rows={3} disabled={locked} value={r.d7Text} onCommit={(v) => set({ d7Text: v })} />
          <D7Checklist r={r} locked={locked} />
          <MeasureBlock report={r} phase="D7" locked={locked} draftTitle={draftTitle.D7} setDraftTitle={(s) => setDraftTitle((x) => ({ ...x, D7: s }))} />
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-bold text-slate-700">FMEA-Verweis</span>
              {!locked && <Btn small variant="soft" icon={<LuPlus />} onClick={createFmea}>FMEA-Zeile aus diesem Report anlegen</Btn>}
            </div>
            {fmeaRows.length === 0 ? <p className="text-xs text-slate-500">Noch keine FMEA-Zeile verknüpft.</p> : (
              <ul className="space-y-1.5">{fmeaRows.map((f) => <li key={f.id} className="flex flex-wrap items-center gap-2 text-sm"><Link to="/fmea" className="font-bold text-brand-700 underline">{f.nr}</Link><span className="min-w-0 flex-1 truncate">{f.step}</span><span className={cx('rounded px-1.5 py-0.5 text-xs font-extrabold', AP_CLASS[rowAp(f)])} title={`Bedeutung ${f.b} · Auftreten ${f.a} · Entdeckung ${f.e}`}>AP {AP_LABEL[rowAp(f)]}</span></li>)}</ul>
            )}
          </div>
        </div>
      </Card>

      <Card id="D8" title="D8 · Abschluss">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><TextField label="Abschlusstext / Lessons Learned" required multiline rows={4} disabled={locked} value={r.d8Text} onCommit={(v) => set({ d8Text: v })} error={showMissing && r.d8Text.trim().length < 10 && 'Pflichtfeld'} /></div>
          <TextField label="Abschlussdatum" required type="date" disabled={locked} value={r.d8Date} onCommit={(v) => set({ d8Date: v })} error={showMissing && !r.d8Date && 'Pflichtfeld'} />
          <PersonField label="8D-Review-Partner" load={false} testId="d8-review-partner" value={r.reviewPartner} disabled={locked} onCommit={(v) => set({ reviewPartner: v })} placeholder="Unabhängige Person für den finalen Review" />
          <Toggle label="Ursache verstanden?" on={r.d8Understood} disabled={locked} onChange={(v) => set({ d8Understood: v })} />
          <Toggle label="Maßnahmen überprüft und dauerhaft wirksam?" on={r.d8Effective} disabled={locked} onChange={(v) => set({ d8Effective: v })} />
          <div className="sm:col-span-2"><TextField label="Würdigung / Kommentar zum Teamerfolg" multiline rows={2} disabled={locked} value={r.d8Comment} onCommit={(v) => set({ d8Comment: v })} placeholder="Was lief gut? Wer hat besonders geholfen?" /></div>
        </div>
      </Card>

      {(d.direction === 'kunde' || d.supplierId) && (
        <Card id="AUSSEN" title="Außenwirkung" icon={<LuSend />} className="no-print">
          <div className="space-y-4">
            {d.supplierId && <SupplierRequestCard defectId={d.id} />}
            {d.direction === 'kunde' && <CustomerViewCard r={r} />}
          </div>
        </Card>
      )}

      <Card title="8D-Bewertung nach VDA-Kriterien" icon={<LuSparkles />} className="no-print"><QualityCard steps={crit} /></Card>

      <ClosureCard key={r.id} refType="8d" id={r.id} nr={r.nr} closed={r.status === 'freigegeben'} />

      <Card title="Prüfung & Freigabe" icon={<LuStamp />} className="no-print">
        {r.status !== 'freigegeben' && (
          <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50 p-3" data-testid="selfcheck-8d" role="note" aria-label="Fachliche Selbstprüfung vor der Freigabe">
            <h3 className="mb-1 text-sm font-bold text-slate-900">Kurz gegenprüfen, bevor Sie freigeben</h3>
            <ul className="space-y-1 text-sm text-slate-800">{EIGHT_D_SELFCHECK.map((c) => <li key={c.id}><b>{c.q}</b> <span className="text-slate-700">{c.hint}</span></li>)}</ul>
            <p className="mt-1.5 text-xs text-slate-600">Reine Gedankenstütze – es wird nichts abgehakt oder gespeichert. Ist eine Antwort „nein“, den Report zur Überarbeitung zurückgeben.</p>
          </div>
        )}
        <ul className="mb-3 grid gap-1 sm:grid-cols-2">{checks.map((c) => <li key={c.k} className={cx('flex items-center gap-2 text-sm', c.ok ? 'text-emerald-700' : 'text-slate-500')}>{c.ok ? <LuCheck /> : <LuCircle />}{c.text}</li>)}</ul>
        <div className="flex flex-wrap gap-2">
          {r.status !== 'freigegeben' && r.status !== 'in_pruefung' && <Btn icon={<LuSend />} disabled={!perm.submit || lock.cooling} onClick={submit} data-testid="submit-8d">Zur Prüfung einreichen</Btn>}
          {r.status !== 'freigegeben' && <Btn variant="success" icon={<LuStamp />} disabled={!perm.approve || !complete || lock.cooling} onClick={approve} data-testid="approve-8d" title={!perm.approve ? 'Nur QM-Leitung darf freigeben' : !complete ? `Noch ${missing.length} Pflichtpunkt${missing.length === 1 ? '' : 'e'} offen` : ''}>Freigeben</Btn>}
          {r.status === 'in_pruefung' && <Btn variant="secondary" icon={<LuUndo2 />} disabled={!perm.submit || lock.cooling} onClick={() => setReasonFor('back')} data-testid="back-8d" className="ml-auto">Zur Überarbeitung zurück</Btn>}
          {r.status === 'freigegeben' && <Btn variant="warn" icon={<LuUndo2 />} disabled={!perm.approve || lock.cooling} onClick={() => setReasonFor('unrelease')} data-testid="unrelease-8d">Freigabe aufheben</Btn>}
        </div>
        {!complete && r.status !== 'freigegeben' && <p className="mt-2 text-sm font-semibold text-amber-800" data-testid="missing-hint">Noch {missing.length} Pflichtpunkt{missing.length === 1 ? '' : 'e'} offen: {missing.map((m) => m.k).join(', ')}. Erst danach lässt sich der Report freigeben.</p>}
        {!perm.approve && r.status !== 'freigegeben' && <p className="mt-2 text-xs text-slate-500">Freigeben darf nur, wer die Stufe <b>„Bearbeiten &amp; Freigeben“</b> oder höher hat.</p>}
        {showMissing && !complete && <div className="mt-3"><Notice kind="err">Noch offen: {missing.map((m) => m.k).join(', ')}.</Notice></div>}
        <p className="mt-2 text-xs text-slate-500">Status: {statusLabel(r.status)}</p>
      </Card>
      {reasonFor && <ReasonDialog title={reasonFor === 'release' ? 'Trotz offener Maßnahmen freigeben?' : reasonFor === 'back' ? 'Zur Überarbeitung zurückgeben' : 'Freigabe aufheben'} hint={reasonFor === 'release' ? `Es ${openMeasures === 1 ? 'ist noch 1 offene Maßnahme' : `sind noch ${openMeasures} offene Maßnahmen`} vorhanden. Eine Freigabe ist möglich, z. B. bei langfristiger Wirksamkeitsprüfung – bitte kurz begründen, die Begründung steht im Audit-Trail.` : reasonFor === 'back' ? 'Der Report wird wieder bearbeitbar.' : 'Der freigegebene Report wird wieder bearbeitbar und gilt nicht mehr als freigegeben.'} confirmLabel={reasonFor === 'release' ? 'Trotzdem freigeben' : reasonFor === 'back' ? 'Zurückgeben' : 'Freigabe aufheben'} minLength={5} onConfirm={revert} onClose={() => setReasonFor(null)} />}
    </ToolFrame>
  );
}

export const ReportPage = ({ param }: { param?: string }) => (param ? <ReportEditor id={param} /> : <ReportList />);

/** D6-Nachweis aus dem Wareneingang: Sonderprüfungen (Kategorie S) der nächsten Lieferungen */
function SonderPruefungen({ reportId }: { reportId: string }) {
  const orders = useStore((s) => s.orders.filter((o) => o.reportId === reportId));
  const protocols = useStore((s) => s.protocols);
  if (!orders.length) return null;
  return (
    <div className="mt-4 rounded-2xl border border-red-200 bg-red-50/50 p-3" data-testid="d6-sonder">
      <div className="mb-1.5 text-xs font-bold text-red-800">Sonderprüfungen im Wareneingang (Kategorie S)</div>
      <ul className="space-y-1 text-sm">
        {orders.map((o) => {
          const p = o.protocolId ? protocols.find((x) => x.id === o.protocolId) : undefined;
          return <li key={o.id}><Link to={`/pruef/${o.id}`} className="font-semibold text-brand-700 underline">{o.nr}</Link> · {o.article} · {o.result ? (o.result === 'nio' ? <b className="text-red-700">n.i.O.</b> : <b className="text-emerald-700">i.O.</b>) : <span className="text-slate-600">{STAGE_LABEL[o.stage]}</span>}{p && <> · <Link to={`/mass/${p.id}`} className="underline">{p.nr}</Link></>}</li>;
        })}
      </ul>
      <p className="mt-1.5 text-xs text-slate-600">Kann als Nachweis für die Wirksamkeitsprüfung (D6) dienen.</p>
    </div>
  );
}

/** 8D → FMEA: neue Ursache aktiv in die FMEA tragen (bestehende Fehlerkette neu bewerten oder neue anlegen) */
function FmeaNudge({ r, errorType, article, hasLink, onCreate, onSkip }: { r: Report8D; errorType: string; article: string; hasLink: boolean; onCreate: () => void; onSkip: (why: string) => void }) {
  const rows = useStore((s) => withRule(s.fmea, s.fmeaDocs));
  const docs = useStore((s) => s.fmeaDocs);
  const [why, setWhy] = useState('');
  const [later, setLater] = useState(false);
  if (hasLink || later || r.d4RootCause.trim().length < 10) return null;
  if (r.fmeaSkip) return <p className="text-xs text-slate-500" data-testid="fmea-skipped">FMEA-Übertrag bewusst nicht nötig: „{r.fmeaSkip}“ <button type="button" className="font-semibold text-brand-700 underline" onClick={() => onSkip('')}>neu entscheiden</button></p>;
  const matches = similarFmea(rows.filter((x) => x.sourceReportId !== r.id), r.d4RootCause, `${errorType} ${article}`);
  return (
    <div className="rounded-2xl border-2 border-brand-200 bg-brand-50/50 p-4" data-testid="fmea-nudge">
      <div className="mb-1 flex items-center gap-2 text-sm font-bold text-brand-900"><LuSparkles className="text-amber-500" /> Neue Erkenntnis aus D4 – in die FMEA übertragen?</div>
      <p className="mb-3 text-xs text-slate-600">Die Ursache „{r.d4RootCause.slice(0, 90)}{r.d4RootCause.length > 90 ? '…' : ''}“ ist im Feld aufgetreten. Damit die FMEA lebt, gehört sie dort hinein – sonst bleibt die Risikobewertung (Aufgabenpriorität) zu optimistisch.</p>
      {matches.length > 0 && (
        <ul className="mb-3 space-y-1.5">
          {matches.map(({ row, score }) => {
            const doc = docs.find((x) => x.id === row.docId);
            const newA = proposeA(row.a);
            const sealed = doc?.status === 'freigegeben';
            return (
              <li key={row.id} data-suggestion className="rounded-xl border-2 border-dashed border-amber-300 bg-white p-2.5 text-sm">
                <span className="rounded bg-amber-200 px-1.5 py-0.5 text-xs font-extrabold uppercase text-amber-900">KI-Vorschlag (ungeprüft)</span>
                <span className="ml-2">Passt zu <b>{row.nr}</b> in {doc ? <Link to={`/fmea/${doc.id}`} className="font-semibold text-brand-700 underline">{doc.nr}</Link> : 'FMEA'} ({Math.round(score * 100)} %): „{row.cause || row.failureMode}“</span>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <span>Auftreten neu bewerten: <b>A {row.a} → {newA}</b> · Aufgabenpriorität {AP_LABEL[rowAp(row)]} → <b className={rowAp({ ...row, a: newA }) === 'H' ? 'text-red-600' : ''}>{AP_LABEL[rowAp({ ...row, a: newA })]}</b></span>
                  {sealed ? <span className="font-semibold text-amber-800">FMEA ist freigegeben – dort „Neue Revision“ starten.</span> : (
                    <Btn small variant="success" icon={<LuCheck />} data-testid="fmea-reassess" onClick={() => { act.updateFmea(row.id, { a: newA, sourceReportId: r.id }); toast(`${row.nr}: A ${row.a} → ${newA}, mit ${r.nr} verknüpft. Bitte im FMEA-Team bestätigen.`); }}>Prüfen & übernehmen</Btn>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <Btn small icon={<LuPlus />} data-testid="fmea-new" onClick={onCreate}>Als neue Fehlerkette in die FMEA</Btn>
        <Btn small variant="secondary" onClick={() => setLater(true)}>Später (in D7)</Btn>
        <div className="flex min-w-[220px] flex-1 items-end gap-2">
          <div className="flex-1"><TextField label="Nicht relevant, weil …" value={why} onChange={setWhy} placeholder="z. B. Einmaliger Lieferantenfehler, Prozess nicht in FMEA" /></div>
          <Btn small variant="secondary" disabled={why.trim().length < 10} onClick={() => onSkip(why.trim())}>Begründet ablehnen</Btn>
        </div>
      </div>
    </div>
  );
}
