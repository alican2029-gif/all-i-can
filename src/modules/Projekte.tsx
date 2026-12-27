import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { LuArrowLeft, LuCheck, LuCircleCheck, LuExternalLink, LuFileText, LuFlag, LuFolderKanban, LuChartGantt, LuLink, LuPlus, LuPrinter, LuScale, LuSearch, LuShieldAlert, LuSparkles, LuStar, LuTarget, LuTrash2, LuUndo2, LuX } from 'react-icons/lu';
import { PATENT_RISK_LABEL, PROJ_STATUS_LABEL, PROJ_TYPE_LABEL, REQ_KIND_LABEL, VERIFY_LABEL, type PatentRisk, type ProjClass, type ProjReq, type ProjStatus, type ProjTask, type ProjType, type Project, type ReqKind, type SotaKind, type VerifyStatus } from '../types';
import { getState, useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { byApDesc, isApHigh, withRule } from '../lib/fmeaLogic';
import { go, Link } from '../lib/router';
import { cx, fmtDate, fmtDateTime, addDays, todayISO } from '../lib/util';
import { toast } from '../lib/toast';
import { savedNr, trackNr, useNrPending } from '../lib/db/adapter';
import { actP } from '../lib/projectStore';
import { PATENT_DBS, PHASES, benchGaps, benchTotals, depConflicts, gateChecks, health, lastPhase, msLate, planTemplate, plannedPct, pos, progressOf, range, shift, suggestCriteria, suggestPatentSearch, suggestReqs, suggestSota, suggestVerification, taskLate } from '../lib/projectLogic';
import { personKey } from '../lib/tasks';
import { ToolFrame } from '../components/ToolFrame';
import { PrintDoc } from '../components/PrintDoc';
import { PersonField, PersonList } from '../components/PersonField';
import { Ampel, Btn, Card, Empty, LockBanner, Notice, SelectField, Stat, TextField } from '../components/ui';
import { ClosureCard } from '../components/ClosureCard';
import { pickLabels, pickOptions } from '../lib/picklists';

const STEPS: [string, string, string] = [
  'Projekte professionell führen: A-Projekte (Entwicklung, Anlage, große Vorhaben) mit Phasen-Gates von Projektauftrag über Benchmark, Stand der Technik, Patentrecherche, Lastenheft, Pflichtenheft, FMEA und Projektplan bis zum Abschluss – B-Projekte schlank mit Aktionsplan und Meilensteinen.',
  'Projektauftrag (Ziel, Umfang, Team, Termine, Budget), dann je Phase die Inhalte. Jede Phase endet mit einem Gate: die App prüft automatisch, ob alles vollständig ist, erst dann entscheidet die QM-Leitung (bei B-Projekten der Bearbeiter).',
  'Benchmark-Lücken und Normen werden zu Lastenheft-Anforderungen, Anforderungen zu FMEA-Funktionen, das Pflichtenheft zum Prüfplan. Arbeitspakete und Meilensteine landen in „Meine Aufgaben“ der Verantwortlichen. Lasten- und Pflichtenheft werden mit SHA-256 eingefroren.',
];
const CLS_BADGE: Record<ProjClass, string> = { A: 'bg-indigo-700 text-white', B: 'bg-sky-700 text-white' };
const People = () => <PersonList id="pj-people" />;
const ClsBadge = ({ c }: { c: ProjClass }) => <span className={cx('inline-flex h-6 min-w-6 items-center justify-center rounded-lg px-1.5 text-xs font-extrabold', CLS_BADGE[c])}>{c}</span>;
const AiTag = ({ t = 'KI-Vorschlag (ungeprüft)' }: { t?: string }) => <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">{t}</span>;
const AiBox = ({ children }: { children: ReactNode }) => <div data-suggestion className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2.5 text-xs">{children}</div>;

/** Inline-Eingabe für Tabellen: übernimmt beim Verlassen / Enter */
function Cell({ value, onCommit, disabled, type = 'text', placeholder, list, className, multiline, label }: { value: string; onCommit: (v: string) => void; disabled?: boolean; type?: string; placeholder?: string; list?: string; className?: string; multiline?: boolean; label: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const cls = cx('w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/60 disabled:bg-slate-50 disabled:text-slate-600', className);
  if (multiline) return <textarea aria-label={label} rows={2} value={v} disabled={disabled} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onCommit(v)} className={cls} />;
  return <input aria-label={label} type={type} value={v} disabled={disabled} placeholder={placeholder} list={list} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onCommit(v)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} className={cls} />;
}

export function ProjektePage({ param, tab }: { param?: string; tab?: string }) {
  if (!param) return <Portfolio />;
  if (param === 'neu') return <NewProject />;
  return <ProjectDetail id={param} tab={tab} />;
}

// =====================================================================================================
// Gantt (Projekt und Portfolio)
// =====================================================================================================
interface GRow { id: string; label: ReactNode; sub?: string; start?: string; end?: string; due?: string; progress?: number; done?: boolean; late?: boolean; kind: 'bar' | 'ms' | 'head'; color?: string; to?: string; marks?: { due: string; done: boolean; late: boolean; name: string }[] }
function Gantt({ rows, extra = [] }: { rows: GRow[]; extra?: { start?: string; end?: string; due?: string }[] }) {
  const r = range([...rows, ...extra]);
  const today = todayISO();
  const months: { label: string; left: number }[] = [];
  const d = new Date(r.from + 'T00:00:00Z'); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
  while (d.toISOString().slice(0, 10) < r.to) { const iso = d.toISOString().slice(0, 10); months.push({ label: d.toLocaleDateString('de-AT', { month: 'short', year: '2-digit', timeZone: 'UTC' }), left: pos(iso, r) }); d.setUTCMonth(d.getUTCMonth() + 1); }
  const tl = pos(today, r);
  return (
    <div className="overflow-x-auto" data-testid="gantt">
      <div className="min-w-[680px]">
        <div className="relative ml-[13rem] h-6 border-b border-slate-200 text-[10px] font-semibold text-slate-500">
          {months.map((m) => <span key={m.label} className="absolute top-1 -translate-x-1/2 whitespace-nowrap" style={{ left: `${m.left}%` }}>{m.label}</span>)}
        </div>
        <div className="relative">
          <div className="pointer-events-none absolute bottom-0 top-0 ml-[13rem] w-[calc(100%-13rem)]"><div className="absolute bottom-0 top-0 w-px bg-red-500" style={{ left: `${tl}%` }} title="Heute" /><span className="absolute -top-0.5 -translate-x-1/2 rounded bg-red-600 px-1 text-[9px] font-bold text-white" style={{ left: `${tl}%` }}>heute</span></div>
          {rows.map((x) => x.kind === 'head' ? (
            <div key={x.id} className="mt-2 border-b border-slate-100 pb-0.5 text-[10.5px] font-bold uppercase tracking-wide text-slate-500">{x.label}</div>
          ) : (
            <div key={x.id} className="flex h-8 items-center border-b border-slate-50" data-grow={x.kind}>
              <div className="w-[13rem] shrink-0 truncate pr-2 text-xs" title={typeof x.label === 'string' ? x.label : undefined}>{x.to ? <Link to={x.to} className="font-semibold text-slate-800 hover:underline">{x.label}</Link> : <span className="text-slate-800">{x.label}</span>}{x.sub && <span className="block truncate text-[10px] text-slate-500">{x.sub}</span>}</div>
              <div className="relative h-full flex-1">
                {x.kind === 'bar' && x.start && x.end && (() => { const l = pos(x.start, r), w = Math.max(0.8, pos(shift(x.end, 1), r) - l); return (
                  <div className={cx('absolute top-1.5 h-5 overflow-hidden rounded-md', x.done ? 'bg-emerald-200' : x.late ? 'bg-red-200 ring-1 ring-red-400' : x.color ?? 'bg-brand-100')} style={{ left: `${l}%`, width: `${w}%` }} title={`${fmtDate(x.start)} – ${fmtDate(x.end)} · ${x.progress ?? 0} %`}>
                    <div className={cx('h-full', x.done ? 'bg-emerald-500' : x.late ? 'bg-red-500' : 'bg-brand-600')} style={{ width: `${x.done ? 100 : x.progress ?? 0}%` }} />
                  </div>
                ); })()}
                {x.marks?.map((m) => <span key={m.name + m.due} className={cx('absolute top-2 h-3.5 w-3.5 -translate-x-1/2 rotate-45 border-2 border-white shadow', m.done ? 'bg-emerald-500' : m.late ? 'bg-red-600' : 'bg-amber-500')} style={{ left: `${pos(m.due, r)}%` }} title={`${m.name} · ${fmtDate(m.due)}`} />)}
                {x.kind === 'ms' && x.due && <span className={cx('absolute top-2 h-4 w-4 -translate-x-1/2 rotate-45 border-2 border-white shadow', x.done ? 'bg-emerald-500' : x.late ? 'bg-red-600' : 'bg-amber-500')} style={{ left: `${pos(x.due, r)}%` }} title={fmtDate(x.due)} />}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-3 pl-[13rem] text-[10.5px] text-slate-500"><span className="flex items-center gap-1"><span className="h-2.5 w-5 rounded bg-brand-600" />Fortschritt</span><span className="flex items-center gap-1"><span className="h-2.5 w-5 rounded bg-red-500" />überfällig</span><span className="flex items-center gap-1"><span className="h-2.5 w-5 rounded bg-emerald-500" />erledigt</span><span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rotate-45 bg-amber-500" />Meilenstein</span></div>
      </div>
    </div>
  );
}

function PhaseStepper({ p, compact }: { p: Project; compact?: boolean }) {
  return (
    <ol className={cx('flex', compact ? 'gap-0.5' : 'flex-wrap gap-1.5')} data-testid="phases">
      {PHASES[p.cls].map((ph, i) => {
        const done = i < p.phase || p.status === 'abgeschlossen', cur = i === p.phase && p.status !== 'abgeschlossen';
        return compact
          ? <li key={i} title={ph.name} className={cx('h-2 w-6 rounded-full', done ? 'bg-emerald-500' : cur ? 'bg-brand-600' : 'bg-slate-200')} />
          : <li key={i} className={cx('flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold', done ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : cur ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-500')}>{done ? <LuCheck /> : <span className="font-extrabold">{i + 1}</span>}{ph.name}</li>;
      })}
    </ol>
  );
}

// =====================================================================================================
// Portfolio
// =====================================================================================================
function Portfolio() {
  const perm = usePerm();
  const s = useStore((x) => x);
  const [cls, setCls] = useState<ProjClass | ''>('');
  const [st, setSt] = useState<'aktiv' | 'alle' | 'abgeschlossen'>('aktiv');
  const list = s.projects.filter((p) => (!cls || p.cls === cls) && (st === 'alle' || (st === 'aktiv' ? p.status !== 'abgeschlossen' && p.status !== 'abgebrochen' : p.status === 'abgeschlossen'))).sort((a, b) => a.cls.localeCompare(b.cls) || a.end.localeCompare(b.end));
  const active = s.projects.filter((p) => p.status === 'aktiv');
  const lateMs = active.flatMap((p) => p.milestones.filter((m) => msLate(m)).map((m) => ({ p, m })));
  const ready = active.filter((p) => gateChecks(p, s).every((c) => c.ok));
  const crit = active.filter((p) => health(p).status === 'offen');
  return (
    <ToolFrame title="Projekte" icon={<LuFolderKanban />} subtitle="Projektportfolio – A-Projekte mit Phasen-Gates, B-Projekte mit Aktionsplan" steps={STEPS}
      status={crit.length ? 'offen' : active.length ? 'in_arbeit' : 'freigegeben'} statusLabel={crit.length ? `${crit.length} kritisch` : `${active.length} aktiv`} onExport={() => window.print()}
      headerExtra={perm.editProject && <Btn icon={<LuPlus />} onClick={() => go('/projekte/neu')} data-testid="pj-new">Neues Projekt</Btn>}
      ai={<PortfolioAi />} audit={{ type: 'projekt', id: '*' }}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Aktive A-Projekte" value={active.filter((p) => p.cls === 'A').length} sub={`Budget ${active.filter((p) => p.cls === 'A').reduce((a, p) => a + (p.budget ?? 0), 0).toLocaleString('de-AT')} €`} />
        <Stat label="Aktive B-Projekte" value={active.filter((p) => p.cls === 'B').length} />
        <Stat label="Meilensteine überfällig" value={lateMs.length} tone={lateMs.length ? 'red' : 'green'} sub={lateMs[0] ? `${lateMs[0].p.nr}: ${lateMs[0].m.name}` : 'alles im Plan'} />
        <Stat label="Gate-Entscheidung möglich" value={ready.length} tone={ready.length ? 'amber' : 'plain'} sub={ready.map((p) => p.nr).join(', ') || 'kein Gate vollständig'} />
      </div>
      <Card title="Portfolio-Zeitplan" icon={<LuChartGantt />}>
        {list.length === 0 ? <Empty>Keine Projekte.</Empty> : <Gantt rows={list.map((p) => ({ id: p.id, kind: 'bar' as const, label: `${p.cls} · ${p.title}`, sub: `${p.nr} · ${PHASES[p.cls][p.phase].name}`, start: p.start, end: p.end, progress: progressOf(p), done: p.status === 'abgeschlossen', late: health(p).status === 'offen' && p.status !== 'abgeschlossen', to: `/projekte/${p.id}`, color: p.cls === 'A' ? 'bg-indigo-100' : 'bg-sky-100', marks: p.milestones.map((m) => ({ due: m.due, done: !!m.doneAt, late: msLate(m), name: m.name })) }))} />}
      </Card>
      <Card>
        <div className="no-print mb-3 flex flex-wrap items-center gap-1.5">
          {([['', 'Alle'], ['A', 'A-Projekte'], ['B', 'B-Projekte']] as const).map(([k, l]) => <button key={k} type="button" onClick={() => setCls(k)} className={cx('rounded-full border px-3 py-1.5 text-xs font-bold', cls === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{l}</button>)}
          <select value={st} onChange={(e) => setSt(e.target.value as typeof st)} aria-label="Status" className="ml-auto rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"><option value="aktiv">Laufend</option><option value="abgeschlossen">Abgeschlossen</option><option value="alle">Alle</option></select>
        </div>
        <ul className="space-y-2" data-testid="pj-list">
          {list.map((p) => { const h = health(p); const prog = progressOf(p); const next = p.milestones.filter((m) => !m.doneAt).sort((a, b) => a.due.localeCompare(b.due))[0]; return (
            <li key={p.id} data-project={p.nr} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 transition hover:border-brand-300">
              <ClsBadge c={p.cls} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]"><Link to={`/projekte/${p.id}`} className="font-bold text-brand-700 hover:underline">{p.nr}</Link><span className="text-slate-500">{PROJ_TYPE_LABEL[p.type]} · {p.lead}</span>{p.status !== 'aktiv' && <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-slate-600">{PROJ_STATUS_LABEL[p.status]}</span>}</div>
                <Link to={`/projekte/${p.id}`} className="block truncate text-sm font-semibold text-slate-900 hover:underline">{p.title}</Link>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500"><PhaseStepper p={p} compact /><span>{PHASES[p.cls][Math.min(p.phase, lastPhase(p))].name}</span>{next && <span className={cx(msLate(next) && 'font-bold text-red-700')}>◆ {next.name} · {fmtDate(next.due)}</span>}</div>
              </div>
              <div className="w-28 text-right text-xs"><div className="font-bold text-slate-800">{prog} %</div><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-600" style={{ width: `${prog}%` }} /></div>{p.budget ? <div className={cx('mt-1', p.costActual && p.costActual > p.budget ? 'font-bold text-red-700' : 'text-slate-500')}>{Math.round(((p.costActual ?? 0) / p.budget) * 100)} % Budget</div> : null}</div>
              <span title={h.reasons.join(' · ')}><Ampel status={h.status} label={h.label} /></span>
            </li>
          ); })}
        </ul>
      </Card>
    </ToolFrame>
  );
}

function PortfolioAi() {
  const s = useStore((x) => x);
  const active = s.projects.filter((p) => p.status === 'aktiv');
  const today = todayISO(), in14 = addDays(14);
  const load = new Map<string, { name: string; n: number }>();
  active.forEach((p) => p.tasks.filter((t) => !t.doneAt && t.owner && t.start <= in14 && t.end >= today).forEach((t) => { const k = personKey(t.owner); const c = load.get(k) ?? { name: t.owner, n: 0 }; c.n++; load.set(k, c); }));
  const top = Array.from(load.values()).sort((a, b) => b.n - a.n).slice(0, 4);
  return (
    <Card tone="ai" title="KI-Assistent: Portfolio" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
      <ul className="space-y-2.5 text-xs" data-testid="pf-ai">
        {active.map((p) => ({ p, h: health(p) })).filter((x) => x.h.reasons.length).map(({ p, h }) => <li key={p.id}><Link to={`/projekte/${p.id}`} className="font-bold text-brand-700 hover:underline">{p.nr}</Link> <span className={cx('font-semibold', h.status === 'offen' ? 'text-red-700' : 'text-amber-800')}>{h.label}:</span> {h.reasons.join(' · ')}</li>)}
        {top.length > 0 && <li><b>Auslastung nächste 14 Tage (parallele Arbeitspakete):</b><ul className="mt-1 space-y-0.5">{top.map((x) => <li key={x.name} className={cx(x.n >= 4 && 'font-bold text-red-700')}>{x.name}: {x.n}{x.n >= 4 ? ' – Überlastung prüfen' : ''}</li>)}</ul></li>}
        <li className="text-slate-500">Projekte mit „Gate-Entscheidung möglich“ haben alle Prüfpunkte erfüllt – die Entscheidung trifft die QM-Leitung in der Projektakte.</li>
      </ul>
    </Card>
  );
}

// =====================================================================================================
// Neues Projekt
// =====================================================================================================
function NewProject() {
  const perm = usePerm();
  const [f, setF] = useState({ cls: 'A' as ProjClass, type: 'produkt' as ProjType, title: '', product: '', customer: '', reason: '', goal: '', lead: '', sponsor: 'Geschäftsleitung', start: todayISO(), end: addDays(180), budget: '' });
  const [tried, setTried] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const months = Math.round((new Date(f.end).getTime() - new Date(f.start).getTime()) / (30 * 86400000));
  const rec: ProjClass = f.type === 'produkt' || Number(f.budget) >= 50000 || months > 6 ? 'A' : 'B';
  const err = { title: tried && f.title.trim().length < 5 && 'Projekttitel (mind. 5 Zeichen)', goal: tried && f.goal.trim().length < 20 && 'Ziel messbar beschreiben (was, wie viel, bis wann)', lead: tried && !f.lead.trim() && 'Projektleiter angeben', end: tried && f.end <= f.start && 'Ende muss nach dem Start liegen' };
  const save = () => {
    setTried(true);
    if (f.title.trim().length < 5 || f.goal.trim().length < 20 || !f.lead.trim() || f.end <= f.start) { toast('Bitte die markierten Felder ausfüllen.', 'warn'); return; }
    const p = actP.create({ ...f, budget: Number(f.budget) || null });
    trackNr('projekte', p.id);
    void savedNr('projekte', () => getState().projects.find((x) => x.id === p.id)?.nr, p.nr).then((nr) => toast(`${nr} angelegt.`)).catch(() => undefined);
    go(`/projekte/${p.id}`);
  };
  if (!perm.editProject) return <ToolFrame title="Neues Projekt" icon={<LuPlus />} steps={STEPS}><LockBanner>Projekte anlegen dürfen Bearbeiter und QM-Leitung.</LockBanner></ToolFrame>;
  return (
    <ToolFrame title="Neues Projekt" icon={<LuPlus />} steps={STEPS} back={{ to: '/projekte', label: 'Zum Portfolio' }} status="offen" statusLabel="Entwurf"
      ai={<Card tone="ai" title="KI-Assistent: Einstufung" icon={<LuSparkles className="text-amber-500" />}><AiBox><AiTag /><p className="mt-1">Empfehlung: <b>{rec}-Projekt</b> – {rec === 'A' ? 'Produktentwicklung, Budget ≥ 50 T€ oder Laufzeit > 6 Monate brauchen Benchmark, Recherchen, Lasten-/Pflichtenheft, FMEA und Phasen-Gates.' : 'überschaubarer Umfang – Aktionsplan mit Meilensteinen reicht.'}</p>{rec !== f.cls && <Btn small variant="success" className="mt-1.5" icon={<LuCheck />} onClick={() => set('cls', rec)} data-testid="cls-ai">Prüfen &amp; übernehmen</Btn>}</AiBox></Card>}>
      <People />
      <Card title="1 · Projektklasse" icon={<LuFolderKanban />}>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
          {(['A', 'B'] as ProjClass[]).map((c) => <button key={c} type="button" role="radio" aria-checked={f.cls === c} onClick={() => set('cls', c)} data-testid={`cls-${c}`} className={cx('rounded-2xl border-2 p-3 text-left text-sm', f.cls === c ? 'border-brand-600 bg-brand-50' : 'border-slate-200 bg-white')}><div className="flex items-center gap-2 font-bold text-slate-900"><ClsBadge c={c} />{c === 'A' ? 'A-Projekt – Entwicklung / Anlage' : 'B-Projekt – Verbesserung / kleineres Vorhaben'}</div><div className="mt-1 text-xs text-slate-600">{c === 'A' ? `6 Phasen: ${PHASES.A.map((x) => x.short).join(' → ')}` : `4 Phasen: ${PHASES.B.map((x) => x.short).join(' → ')}`}</div></button>)}
        </div>
      </Card>
      <Card title="2 · Projektauftrag" icon={<LuTarget />}>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Projekttitel" required value={f.title} onChange={(v) => set('title', v)} error={err.title} />
          <SelectField label="Projektart" required value={f.type} options={(Object.keys(PROJ_TYPE_LABEL) as ProjType[]).map((k) => ({ value: k, label: PROJ_TYPE_LABEL[k] }))} onChange={(v) => set('type', (v || 'produkt') as ProjType)} />
          <TextField label="Produkt / Anlage / Gegenstand" value={f.product} onChange={(v) => set('product', v)} />
          <TextField label="Kunde / Auftraggeber" value={f.customer} onChange={(v) => set('customer', v)} placeholder="Intern – …" />
          <div className="sm:col-span-2"><TextField label="Ausgangslage – warum dieses Projekt?" multiline rows={2} value={f.reason} onChange={(v) => set('reason', v)} /></div>
          <div className="sm:col-span-2"><TextField label="Projektziel (SMART: was, wie viel, bis wann)" required multiline rows={2} value={f.goal} onChange={(v) => set('goal', v)} error={err.goal} placeholder="z. B. Rüstzeit an Presse P3 von 45 auf ≤ 20 min bis Ende Q1" /></div>
          <PersonField label="Projektleiter" required value={f.lead} onChange={(v) => set('lead', v)} error={err.lead} />
          <TextField label="Sponsor / Auftraggeber intern" value={f.sponsor} onChange={(v) => set('sponsor', v)} />
          <TextField label="Start" type="date" required value={f.start} onChange={(v) => set('start', v)} />
          <TextField label="Ende" type="date" required value={f.end} onChange={(v) => set('end', v)} error={err.end} />
          <TextField label="Budget (€)" type="number" min="0" value={f.budget} onChange={(v) => set('budget', v)} />
        </div>
      </Card>
      <div className="flex flex-wrap gap-2"><Btn icon={<LuCheck />} onClick={save} data-testid="pj-save">Projekt anlegen</Btn><Btn variant="secondary" onClick={() => go('/projekte')}>Abbrechen</Btn></div>
    </ToolFrame>
  );
}

// =====================================================================================================
// Projektakte
// =====================================================================================================
type Tab = 'uebersicht' | 'analyse' | 'lastenheft' | 'pflichtenheft' | 'plan' | 'fmea' | 'abschluss';
const TABS: Record<ProjClass, [Tab, string][]> = {
  A: [['uebersicht', 'Projektauftrag'], ['analyse', 'Benchmark & Recherche'], ['lastenheft', 'Lastenheft'], ['pflichtenheft', 'Pflichtenheft'], ['plan', 'Projektplan'], ['fmea', 'FMEA & Risiken'], ['abschluss', 'Abschluss']],
  B: [['uebersicht', 'Projektauftrag'], ['plan', 'Aktionsplan'], ['fmea', 'FMEA & Risiken'], ['abschluss', 'Abschluss']],
};

function ProjectDetail({ id, tab }: { id: string; tab?: string }) {
  const nrPending = useNrPending(id);
  const perm = usePerm();
  const s = useStore((x) => x);
  const p = s.projects.find((x) => x.id === id);
  if (!p) return <ToolFrame title="Projekt" icon={<LuFolderKanban />} steps={STEPS} back={{ to: '/projekte', label: 'Zum Portfolio' }}><Empty>Projekt nicht gefunden.</Empty></ToolFrame>;
  const t = (TABS[p.cls].some(([k]) => k === tab) ? tab : 'uebersicht') as Tab;
  const h = health(p);
  const ed = perm.editProject && p.status !== 'abgeschlossen';
  const printDoc = t === 'lastenheft' ? 'lastenheft' : t === 'pflichtenheft' ? 'pflichtenheft' : 'steckbrief';
  return (
    <ToolFrame title={`${nrPending ? 'Nummer wird vergeben …' : p.nr} · ${p.title}`} icon={<LuFolderKanban />}
      subtitle={<span className="flex flex-wrap items-center gap-2"><ClsBadge c={p.cls} />{PROJ_TYPE_LABEL[p.type]} · Projektleiter {p.lead} · {fmtDate(p.start)} – {fmtDate(p.end)}</span>}
      steps={STEPS} status={h.status} statusLabel={h.label} onExport={() => go(`/projekte/${p.id}/druck/${printDoc}`)} exportLabel={printDoc === 'steckbrief' ? 'Projektsteckbrief / PDF' : `${printDoc === 'lastenheft' ? 'Lastenheft' : 'Pflichtenheft'} / PDF`}
      back={{ to: '/projekte', label: 'Zum Portfolio' }}
      banner={!perm.editProject ? <LockBanner>Nur Lesen.</LockBanner> : p.status === 'abgeschlossen' ? <Notice kind="ok">Projekt abgeschlossen{p.closeNote ? ` – ${p.closeNote}` : ''}.</Notice> : p.status !== 'aktiv' ? <Notice kind="warn">Projekt ist {PROJ_STATUS_LABEL[p.status].toLowerCase()}.</Notice> : undefined}
      ai={<ProjectAi p={p} tab={t} />} audit={{ type: 'projekt', id: p.id }}>
      <People />
      <PhaseStepper p={p} />
      <nav className="no-print flex flex-wrap gap-1.5" aria-label="Projektbereiche" data-testid="pj-tabs">
        {TABS[p.cls].map(([k, l]) => <Link key={k} to={`/projekte/${p.id}/${k}`} className={cx('rounded-full border px-3.5 py-1.5 text-sm font-semibold', t === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-brand-400')}>{l}</Link>)}
      </nav>
      {t === 'uebersicht' && <Overview p={p} ed={ed} />}
      {t === 'analyse' && <Analyse p={p} ed={ed} />}
      {t === 'lastenheft' && <Lastenheft p={p} ed={ed} />}
      {t === 'pflichtenheft' && <Pflichtenheft p={p} ed={ed} />}
      {t === 'plan' && <Plan p={p} ed={ed} />}
      {t === 'fmea' && <FmeaTab p={p} ed={ed} />}
      {t === 'abschluss' && <Closing p={p} ed={ed} />}
      {t !== 'abschluss' && p.status === 'aktiv' && <GateCard p={p} />}
    </ToolFrame>
  );
}

function GateCard({ p }: { p: Project }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const [note, setNote] = useState('');
  const checks = gateChecks(p, s);
  const ok = checks.every((c) => c.ok);
  const last = p.phase >= lastPhase(p);
  const can = p.cls === 'A' ? perm.approve : perm.editProject;
  return (
    <Card title={last ? 'Abschluss-Gate' : `Gate ${p.phase + 1}: ${PHASES[p.cls][p.phase].name} → ${PHASES[p.cls][p.phase + 1].name}`} icon={<LuFlag />} right={<span className={cx('rounded-full px-2.5 py-1 text-xs font-bold', ok ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900')}>{checks.filter((c) => c.ok).length} / {checks.length} erfüllt</span>}>
      <p className="mb-2 text-xs text-slate-600">Ziel der Phase: {PHASES[p.cls][p.phase].goal}</p>
      <ul className="space-y-1 text-sm" data-testid="gate-checks">{checks.map((c) => <li key={c.label} className={cx('flex items-start gap-2', c.ok ? 'text-emerald-800' : 'text-slate-700')}>{c.ok ? <LuCircleCheck className="mt-0.5 shrink-0 text-emerald-600" /> : <LuX className="mt-0.5 shrink-0 text-red-600" />}{c.label}</li>)}</ul>
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <TextField label="Entscheidung / Auflagen (optional)" value={note} onChange={setNote} disabled={!can || !ok} />
        <Btn variant="success" icon={<LuFlag />} disabled={!can || !ok} onClick={() => { if (actP.passGate(p.id, note)) { setNote(''); toast(last ? 'Projekt abgeschlossen.' : 'Gate bestanden – nächste Phase.'); } }} data-testid="gate-pass">{last ? 'Projekt abschließen' : `Gate freigeben → ${PHASES[p.cls][p.phase + 1].short}`}</Btn>
      </div>
      {!can && <p className="mt-1 text-xs text-slate-500">{p.cls === 'A' ? 'Gate-Entscheidungen bei A-Projekten trifft die QM-Leitung (Lenkungskreis).' : 'Nur Bearbeiter/QM-Leitung.'}</p>}
      {p.gates.length > 0 && <div className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500"><b>Bisherige Gates:</b> {p.gates.map((g) => `${g.phase + 1} ${PHASES[p.cls][g.phase]?.short} (${fmtDate(g.passedAt)}, ${g.passedBy}${g.note ? ': ' + g.note : ''})`).join(' · ')}</div>}
    </Card>
  );
}

function Overview({ p, ed }: { p: Project; ed: boolean }) {
  const u = (patch: Partial<Project>) => actP.update(p.id, patch);
  const prog = progressOf(p);
  const next = p.milestones.filter((m) => !m.doneAt).sort((a, b) => a.due.localeCompare(b.due))[0];
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Fortschritt" value={`${prog} %`} sub={`${p.tasks.filter((t) => t.doneAt).length} / ${p.tasks.length} Pakete erledigt`} to={`/projekte/${p.id}/plan`} />
        <Stat label="Nächster Meilenstein" value={next ? fmtDate(next.due) : '–'} tone={next && msLate(next) ? 'red' : 'plain'} sub={next?.name} to={`/projekte/${p.id}/plan`} />
        <Stat label="Budget" value={p.budget ? `${Math.round(((p.costActual ?? 0) / p.budget) * 100)} %` : '–'} tone={p.budget && (p.costActual ?? 0) > p.budget ? 'red' : 'plain'} sub={p.budget ? `${(p.costActual ?? 0).toLocaleString('de-AT')} von ${p.budget.toLocaleString('de-AT')} €` : 'kein Budget'} />
        <Stat label="Anforderungen" value={p.reqs.length} sub={p.cls === 'A' ? `${p.reqs.filter((r) => r.verifyStatus === 'erfuellt').length} nachgewiesen · LH ${p.lh ? 'frei' : 'offen'}` : '–'} to={p.cls === 'A' ? `/projekte/${p.id}/lastenheft` : undefined} />
      </div>
      <Card title="Projektauftrag" icon={<LuTarget />}>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Titel" value={p.title} disabled={!ed} onCommit={(v) => v.trim().length >= 5 && u({ title: v })} />
          <SelectField label="Status" value={p.status} disabled={!ed} options={(['aktiv', 'pausiert', 'abgebrochen'] as ProjStatus[]).map((k) => ({ value: k, label: PROJ_STATUS_LABEL[k] }))} onCommit={(v) => v && u({ status: v as ProjStatus })} />
          <TextField label="Produkt / Anlage" value={p.product} disabled={!ed} onCommit={(v) => u({ product: v })} />
          <TextField label="Kunde / Auftraggeber" value={p.customer} disabled={!ed} onCommit={(v) => u({ customer: v })} />
          <div className="sm:col-span-2"><TextField label="Ausgangslage" multiline rows={2} value={p.reason} disabled={!ed} onCommit={(v) => u({ reason: v })} /></div>
          <div className="sm:col-span-2"><TextField label="Projektziel (SMART)" required multiline rows={2} value={p.goal} disabled={!ed} onCommit={(v) => u({ goal: v })} /></div>
          <TextField label="Umfang – enthalten" multiline rows={2} value={p.scope} disabled={!ed} onCommit={(v) => u({ scope: v })} />
          <TextField label="Nicht enthalten" multiline rows={2} value={p.outScope} disabled={!ed} onCommit={(v) => u({ outScope: v })} />
          <div className="sm:col-span-2"><TextField label="Erfolgskennzahlen" value={p.kpis} disabled={!ed} onCommit={(v) => u({ kpis: v })} /></div>
          <TextField label="Sponsor" value={p.sponsor} disabled={!ed} onCommit={(v) => u({ sponsor: v })} />
          <PersonField label="Projektleiter" value={p.lead} disabled={!ed} onCommit={(v) => u({ lead: v })} />
          <div className="sm:col-span-2"><TextField label="Team (kommagetrennt)" value={p.team} disabled={!ed} onCommit={(v) => u({ team: v })} /></div>
          <TextField label="Start" type="date" value={p.start} disabled={!ed} onCommit={(v) => u({ start: v })} />
          <TextField label="Ende" type="date" value={p.end} disabled={!ed} onCommit={(v) => u({ end: v })} />
          <TextField label="Budget (€)" type="number" value={String(p.budget ?? '')} disabled={!ed} onCommit={(v) => u({ budget: Number(v) || null })} />
          <TextField label="Kosten Ist (€)" type="number" value={String(p.costActual ?? '')} disabled={!ed} onCommit={(v) => u({ costActual: v === '' ? null : Number(v) })} />
        </div>
      </Card>
    </>
  );
}

// ---------- Analyse: Benchmark, Stand der Technik, Patente ----------
function Analyse({ p, ed }: { p: Project; ed: boolean }) {
  const totals = benchTotals(p);
  const gaps = benchGaps(p);
  const missingCrit = suggestCriteria(p.type).filter((c) => !p.criteria.some((k) => k.name === c.name));
  const sotaS = suggestSota(p).filter((x) => !p.sota.some((y) => y.source === x.source));
  const ps = suggestPatentSearch(p);
  const [nc, setNc] = useState(''); const [ncp, setNcp] = useState('');
  const [ns, setNs] = useState({ kind: 'Fachliteratur' as SotaKind, source: '', finding: '' });
  const [np, setNp] = useState({ number: '', title: '', owner: '' });
  return (
    <>
      <Card title="Benchmark" icon={<LuScale />} right={<span className="text-xs text-slate-500">Bewertung 1 (schlecht) – 5 (sehr gut), gewichtet</span>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm" data-testid="bench">
            <thead><tr className="text-left text-xs text-slate-500"><th className="py-1 pr-2">Kriterium</th><th className="w-16 py-1 pr-2">Gew.</th>{p.competitors.map((c) => <th key={c.id} className={cx('px-1 py-1 text-center', c.own && 'text-brand-700')}><div className="font-bold">{c.name}</div><div className="font-normal">{c.product}</div>{ed && !c.own && <button type="button" onClick={() => actP.remove(p.id, 'competitors', c.id)} className="text-[10px] text-red-600 underline">entfernen</button>}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {p.criteria.map((k) => (
                <tr key={k.id}>
                  <td className="py-1.5 pr-2"><div className="font-semibold">{k.name}</div>{k.unit && <div className="text-[10.5px] text-slate-500">{k.unit}</div>}</td>
                  <td className="pr-2"><select aria-label={`Gewicht ${k.name}`} value={k.weight} disabled={!ed} onChange={(e) => actP.upsert(p.id, 'criteria', { id: k.id, weight: Number(e.target.value) })} className="rounded border border-slate-300 px-1 py-0.5 text-sm">{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select></td>
                  {p.competitors.map((c) => { const v = p.scores[`${k.id}:${c.id}`]; return (
                    <td key={c.id} className="px-1 text-center"><select aria-label={`${k.name} ${c.name}`} data-score={`${k.id}:${c.id}`} value={v ?? ''} disabled={!ed} onChange={(e) => actP.setScore(p.id, k.id, c.id, Number(e.target.value))} className={cx('rounded border px-1 py-0.5 text-sm font-bold', !v ? 'border-dashed border-amber-400 text-slate-500' : v >= 4 ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : v <= 2 ? 'border-red-200 bg-red-50 text-red-800' : 'border-slate-300')}><option value="">–</option>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select></td>
                  ); })}
                </tr>
              ))}
              <tr className="bg-slate-50 font-bold"><td className="py-1.5">Gesamt (gewichtet)</td><td />{p.competitors.map((c) => { const x = totals.find((y) => y.c.id === c.id)!; const rank = totals.indexOf(x) + 1; return <td key={c.id} className="text-center">{x.pct} %<div className={cx('text-[10.5px] font-semibold', rank === 1 ? 'text-emerald-700' : 'text-slate-500')}>Rang {rank}{x.complete ? '' : ' · unvollständig'}</div></td>; })}</tr>
            </tbody>
          </table>
        </div>
        {ed && <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div className="flex gap-2"><Cell label="Neues Kriterium" value={nc} onCommit={setNc} placeholder="Neues Kriterium" /><Btn small variant="secondary" icon={<LuPlus />} onClick={() => { if (nc.trim()) { actP.upsert(p.id, 'criteria', { name: nc.trim(), weight: 3, unit: '' }); setNc(''); } }}>Kriterium</Btn></div>
          <div className="flex gap-2"><Cell label="Neues Vergleichsprodukt" value={ncp} onCommit={setNcp} placeholder="Wettbewerber / Produkt" /><Btn small variant="secondary" icon={<LuPlus />} onClick={() => { if (ncp.trim()) { actP.upsert(p.id, 'competitors', { name: ncp.trim(), product: '', own: false, note: '' }); setNcp(''); } }} data-testid="add-comp">Vergleich</Btn></div>
        </div>}
        {ed && missingCrit.length > 0 && p.criteria.length < 8 && <div className="mt-3"><AiBox><AiTag /> <span className="ml-1">Typische Kriterien für {PROJ_TYPE_LABEL[p.type]}: {missingCrit.map((c) => c.name).join(', ')}</span><Btn small variant="success" className="ml-2" icon={<LuCheck />} onClick={() => missingCrit.slice(0, 3).forEach((c) => actP.upsert(p.id, 'criteria', c))}>Prüfen &amp; 3 übernehmen</Btn></AiBox></div>}
        {gaps.length > 0 && (
          <div className="mt-4" data-testid="bench-gaps">
            <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Lücken des eigenen Produkts → Lastenheft</h3>
            <ul className="space-y-1 text-sm">{gaps.map((g) => <li key={g.k.id} className="flex flex-wrap items-center gap-2"><b>{g.k.name}</b><span className="text-slate-600">eigen {g.own || '–'} vs. {g.best.c.name} {g.best.v}</span>{ed && !p.lh && !p.reqs.some((r) => r.text.startsWith(g.k.name)) && <Btn small variant="soft" icon={<LuPlus />} onClick={() => actP.upsert(p.id, 'reqs', { cat: 'Leistung', kind: g.k.weight >= 4 ? 'muss' : 'soll', text: `${g.k.name} mindestens auf Niveau von ${g.best.c.name}`, value: g.k.unit ? `Zielwert in ${g.k.unit}` : `≥ ${g.best.v}/5`, acceptance: 'Vergleichsmessung', source: 'Benchmark', solution: '', verification: '', verifyStatus: 'offen', verifyNote: '', fmeaFunctionId: null })}>ins Lastenheft</Btn>}</li>)}</ul>
          </div>
        )}
        <div className="mt-3"><TextField label="Fazit Benchmark" multiline rows={2} value={p.benchSummary} disabled={!ed} onCommit={(v) => actP.update(p.id, { benchSummary: v })} /></div>
      </Card>

      <Card title="Stand der Technik" icon={<LuSearch />}>
        <ul className="space-y-2" data-testid="sota">
          {p.sota.map((x) => (
            <li key={x.id} className="rounded-xl border border-slate-200 p-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-2"><span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-white">{x.kind}</span><span className="font-semibold">{x.source}</span><span className="ml-auto flex">{[1, 2, 3].map((n) => <button key={n} type="button" disabled={!ed} onClick={() => actP.upsert(p.id, 'sota', { id: x.id, relevance: n as 1 | 2 | 3 })} aria-label={`Relevanz ${n}`}><LuStar className={cx(n <= x.relevance ? 'fill-amber-400 text-amber-500' : 'text-slate-500')} /></button>)}</span>{ed && <button type="button" onClick={() => actP.remove(p.id, 'sota', x.id)} aria-label="Entfernen" className="text-red-600"><LuTrash2 /></button>}</div>
              <div className="mt-1.5 grid gap-2 sm:grid-cols-2"><Cell label="Erkenntnis" multiline value={x.finding} disabled={!ed} onCommit={(v) => actP.upsert(p.id, 'sota', { id: x.id, finding: v })} placeholder="Erkenntnis" /><Cell label="Konsequenz für das Projekt" multiline value={x.consequence} disabled={!ed} onCommit={(v) => actP.upsert(p.id, 'sota', { id: x.id, consequence: v })} placeholder="Konsequenz für unser Projekt" /></div>
            </li>
          ))}
        </ul>
        {ed && <div className="mt-3 grid gap-2 sm:grid-cols-[11rem_1fr_1fr_auto] sm:items-end">
          <SelectField label="Art" value={ns.kind} options={['Norm / Richtlinie', 'Fachliteratur', 'Wettbewerb', 'Messe / Markt', 'Lieferant', 'Forschung', 'Intern / Erfahrung']} onChange={(v) => setNs({ ...ns, kind: (v || 'Fachliteratur') as SotaKind })} />
          <TextField label="Quelle" value={ns.source} onChange={(v) => setNs({ ...ns, source: v })} />
          <TextField label="Erkenntnis" value={ns.finding} onChange={(v) => setNs({ ...ns, finding: v })} />
          <Btn small variant="secondary" icon={<LuPlus />} onClick={() => { if (ns.source.trim()) { actP.upsert(p.id, 'sota', { ...ns, consequence: '', relevance: 2 }); setNs({ ...ns, source: '', finding: '' }); } }}>Aufnehmen</Btn>
        </div>}
        {ed && sotaS.length > 0 && <div className="mt-3 space-y-1.5" data-testid="sota-ai">{sotaS.map((x) => <AiBox key={x.source}><AiTag /> <b className="ml-1">{x.kind}:</b> {x.source} – <span className="text-slate-600">{x.finding}</span><Btn small variant="success" className="ml-2" icon={<LuCheck />} onClick={() => actP.upsert(p.id, 'sota', { ...x, consequence: '', relevance: 2 })}>Prüfen &amp; übernehmen</Btn></AiBox>)}<p className="text-[11px] text-slate-500">Normen-Vorschläge: Ausgabestand und Anwendbarkeit bitte prüfen.</p></div>}
        <div className="mt-3"><TextField label="Fazit Stand der Technik" multiline rows={2} value={p.sotaSummary} disabled={!ed} onCommit={(v) => actP.update(p.id, { sotaSummary: v })} /></div>
      </Card>

      <Card title="Patentrecherche" icon={<LuShieldAlert />}>
        <Notice kind="info">Die App führt das Rechercheprotokoll – recherchiert wird in den Patentdatenbanken. Eine Freedom-to-Operate-Bewertung gehört bei „möglicher Konflikt“ zum Patentanwalt.</Notice>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <TextField label="Suchbegriffe / Suchstring" value={p.patentSearch.terms} disabled={!ed} onCommit={(v) => actP.setPatentSearch(p.id, { terms: v })} />
          <TextField label="IPC-/CPC-Klassen" value={p.patentSearch.ipc} disabled={!ed} onCommit={(v) => actP.setPatentSearch(p.id, { ipc: v })} />
          <TextField label="Zeitraum ab" type="date" value={p.patentSearch.from} disabled={!ed} onCommit={(v) => actP.setPatentSearch(p.id, { from: v })} />
          <TextField label="Recherchiert am / von" value={[p.patentSearch.date, p.patentSearch.by].filter(Boolean).join(' · ')} disabled />
        </div>
        {ed && !p.patentSearch.terms && <div className="mt-2"><AiBox><AiTag /><p className="mt-1"><b>Suchbegriffe:</b> {ps.terms || '–'}<br /><b>Klassen:</b> {ps.ipc}</p><Btn small variant="success" className="mt-1" icon={<LuCheck />} onClick={() => actP.setPatentSearch(p.id, { terms: ps.terms, ipc: ps.ipc })} data-testid="patent-ai">Prüfen &amp; übernehmen</Btn></AiBox></div>}
        <div className="mt-3 text-xs font-semibold text-slate-700">Durchsuchte Datenbanken</div>
        <div className="mt-1 flex flex-wrap gap-1.5">{PATENT_DBS.map((d) => { const on = p.patentSearch.databases.includes(d.name); return (
          <span key={d.name} className={cx('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-600')}>
            <button type="button" disabled={!ed} onClick={() => actP.setPatentSearch(p.id, { databases: on ? p.patentSearch.databases.filter((x) => x !== d.name) : [...p.patentSearch.databases, d.name], date: p.patentSearch.date || todayISO(), by: p.patentSearch.by || p.lead })}>{on ? '✓ ' : ''}{d.name}</button>
            <a href={d.url} target="_blank" rel="noreferrer" aria-label={`${d.name} öffnen`}><LuExternalLink /></a>
          </span>
        ); })}</div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm" data-testid="patents">
            <thead className="text-left text-xs text-slate-500"><tr><th className="py-1 pr-2">Nummer</th><th className="pr-2">Titel / Inhaber</th><th className="pr-2">Status</th><th className="pr-2">Bewertung</th><th>Begründung</th><th /></tr></thead>
            <tbody className="divide-y divide-slate-100">{p.patents.map((x) => (
              <tr key={x.id} className={cx(x.risk === 'konflikt' && 'bg-red-50')}>
                <td className="py-1.5 pr-2 font-mono text-xs">{x.number}<div className="font-sans text-[10.5px] text-slate-500">{x.date}</div></td>
                <td className="pr-2"><div className="font-semibold">{x.title}</div><div className="text-xs text-slate-500">{x.owner}</div></td>
                <td className="pr-2"><select aria-label="Status" value={x.status} disabled={!ed} onChange={(e) => actP.upsert(p.id, 'patents', { id: x.id, status: e.target.value as typeof x.status })} className="rounded border border-slate-300 px-1 py-0.5 text-xs">{['angemeldet', 'erteilt', 'abgelaufen', 'zurückgezogen'].map((v) => <option key={v}>{v}</option>)}</select></td>
                <td className="pr-2"><select aria-label="Bewertung" value={x.risk} disabled={!ed} onChange={(e) => actP.upsert(p.id, 'patents', { id: x.id, risk: e.target.value as PatentRisk })} className={cx('rounded border px-1 py-0.5 text-xs font-semibold', x.risk === 'konflikt' ? 'border-red-400 text-red-800' : x.risk === 'pruefen' ? 'border-amber-400 text-amber-900' : 'border-slate-300')}>{(Object.keys(PATENT_RISK_LABEL) as PatentRisk[]).map((k) => <option key={k} value={k}>{PATENT_RISK_LABEL[k]}</option>)}</select></td>
                <td><Cell label="Begründung" value={x.note} disabled={!ed} onCommit={(v) => actP.upsert(p.id, 'patents', { id: x.id, note: v })} /></td>
                <td>{ed && <button type="button" onClick={() => actP.remove(p.id, 'patents', x.id)} aria-label="Entfernen" className="text-red-600"><LuTrash2 /></button>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {ed && <div className="mt-2 grid gap-2 sm:grid-cols-[10rem_1fr_12rem_auto] sm:items-end"><TextField label="Nummer" value={np.number} onChange={(v) => setNp({ ...np, number: v })} /><TextField label="Titel" value={np.title} onChange={(v) => setNp({ ...np, title: v })} /><TextField label="Inhaber" value={np.owner} onChange={(v) => setNp({ ...np, owner: v })} /><Btn small variant="secondary" icon={<LuPlus />} onClick={() => { if (np.number.trim()) { actP.upsert(p.id, 'patents', { ...np, date: '', status: 'erteilt', risk: 'pruefen', note: '', link: '' }); setNp({ number: '', title: '', owner: '' }); } }}>Treffer</Btn></div>}
        <div className="mt-3 grid gap-3 sm:grid-cols-[14rem_1fr]">
          <SelectField label="Ergebnis der Recherche" required value={p.patentSearch.conclusion} disabled={!ed} options={[{ value: 'frei', label: 'Kein Konflikt erkennbar' }, { value: 'pruefen', label: 'Einzelne Schutzrechte prüfen' }, { value: 'konflikt', label: 'Konflikt – Patentanwalt' }]} onCommit={(v) => actP.setPatentSearch(p.id, { conclusion: v as Project['patentSearch']['conclusion'] })} />
          <TextField label="Begründung / weiteres Vorgehen" value={p.patentSearch.conclusionNote} disabled={!ed} onCommit={(v) => actP.setPatentSearch(p.id, { conclusionNote: v })} />
        </div>
      </Card>
    </>
  );
}

// ---------- Lastenheft ----------
function Lastenheft({ p, ed }: { p: Project; ed: boolean }) {
  const perm = usePerm();
  const lock = !!p.lh;
  const sug = suggestReqs(p);
  const [n, setN] = useState({ cat: pickLabels('anforderungen')[0] ?? '', kind: 'muss' as ReqKind, text: '', value: '', acceptance: '' });
  const [why, setWhy] = useState('');
  const add = () => { if (n.text.trim().length < 5) return toast('Anforderung beschreiben.', 'warn'); actP.upsert(p.id, 'reqs', { ...n, source: 'Projektteam', solution: '', verification: '', verifyStatus: 'offen', verifyNote: '', fmeaFunctionId: null }); setN({ ...n, text: '', value: '', acceptance: '' }); };
  return (
    <Card title="Lastenheft – WAS und WOFÜR (Sicht Auftraggeber)" icon={<LuFileText />} right={p.lh ? <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">Freigegeben Rev. {p.lh.rev} · {fmtDate(p.lh.at)}</span> : <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">Entwurf</span>}>
      <div className="mb-3 flex flex-wrap gap-3 text-xs text-slate-600"><span><b>{p.reqs.filter((r) => r.kind === 'muss').length}</b> Muss</span><span><b>{p.reqs.filter((r) => r.kind === 'soll').length}</b> Soll</span><span><b>{p.reqs.filter((r) => r.kind === 'kann').length}</b> Kann</span><span>Muss = Ausschlusskriterium · Soll = gewichtet · Kann = Zusatznutzen</span></div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm" data-testid="lh">
          <thead className="text-left text-xs text-slate-500"><tr><th className="py-1 pr-2">Nr.</th><th className="pr-2">Kategorie</th><th className="pr-2">Art</th><th className="pr-2">Anforderung</th><th className="pr-2">Zielwert</th><th className="pr-2">Abnahmekriterium</th><th className="pr-2">Quelle</th><th /></tr></thead>
          <tbody className="divide-y divide-slate-100">{p.reqs.map((r) => (
            <tr key={r.id} data-req={r.nr} className="align-top">
              <td className="py-1.5 pr-2 font-mono text-xs font-bold">{r.nr}</td>
              <td className="pr-2"><select aria-label="Kategorie" value={r.cat} disabled={!ed || lock} onChange={(e) => actP.upsert(p.id, 'reqs', { id: r.id, cat: e.target.value })} className="w-32 rounded border border-slate-300 px-1 py-1 text-xs">{pickOptions('anforderungen', r.cat).map((c) => <option key={c}>{c}</option>)}</select></td>
              <td className="pr-2"><select aria-label="Art" value={r.kind} disabled={!ed || lock} onChange={(e) => actP.upsert(p.id, 'reqs', { id: r.id, kind: e.target.value as ReqKind })} className={cx('rounded border px-1 py-1 text-xs font-bold', r.kind === 'muss' ? 'border-red-300 text-red-800' : r.kind === 'soll' ? 'border-amber-300 text-amber-900' : 'border-slate-300')}>{(Object.keys(REQ_KIND_LABEL) as ReqKind[]).map((k) => <option key={k} value={k}>{REQ_KIND_LABEL[k]}</option>)}</select></td>
              <td className="min-w-[14rem] pr-2"><Cell label="Anforderung" multiline value={r.text} disabled={!ed || lock} onCommit={(v) => actP.upsert(p.id, 'reqs', { id: r.id, text: v })} /></td>
              <td className="pr-2"><Cell label="Zielwert" value={r.value} disabled={!ed || lock} onCommit={(v) => actP.upsert(p.id, 'reqs', { id: r.id, value: v })} className={cx(r.kind === 'muss' && !r.value.trim() && 'border-red-300')} /></td>
              <td className="pr-2"><Cell label="Abnahmekriterium" value={r.acceptance} disabled={!ed || lock} onCommit={(v) => actP.upsert(p.id, 'reqs', { id: r.id, acceptance: v })} className={cx(r.kind === 'muss' && !r.acceptance.trim() && 'border-red-300')} /></td>
              <td className="pr-2 text-xs text-slate-500">{r.source}</td>
              <td>{ed && !lock && <button type="button" onClick={() => actP.remove(p.id, 'reqs', r.id)} aria-label="Entfernen" className="text-red-600"><LuTrash2 /></button>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {ed && !lock && <div className="mt-3 grid gap-2 sm:grid-cols-[9rem_6rem_1fr_9rem_10rem_auto] sm:items-end" data-testid="lh-add">
        <SelectField label="Kategorie" value={n.cat} options={pickOptions('anforderungen', n.cat)} onChange={(v) => setN({ ...n, cat: v || (pickLabels('anforderungen')[0] ?? '') })} />
        <SelectField label="Art" value={n.kind} options={(Object.keys(REQ_KIND_LABEL) as ReqKind[]).map((k) => ({ value: k, label: REQ_KIND_LABEL[k] }))} onChange={(v) => setN({ ...n, kind: (v || 'muss') as ReqKind })} />
        <TextField label="Anforderung" value={n.text} onChange={(v) => setN({ ...n, text: v })} />
        <TextField label="Zielwert" value={n.value} onChange={(v) => setN({ ...n, value: v })} />
        <TextField label="Abnahmekriterium" value={n.acceptance} onChange={(v) => setN({ ...n, acceptance: v })} />
        <Btn small variant="secondary" icon={<LuPlus />} onClick={add}>Aufnehmen</Btn>
      </div>}
      {ed && !lock && sug.length > 0 && <div className="mt-3 space-y-1.5" data-testid="lh-ai"><p className="text-xs font-semibold text-slate-600">KI-Vorschläge aus Benchmark-Lücken, Normen im Stand der Technik und Projektauftrag:</p>{sug.map((r) => <AiBox key={r.text}><AiTag /> <b className="ml-1">{REQ_KIND_LABEL[r.kind]} · {r.cat}:</b> {r.text} <span className="text-slate-600">– Ziel {r.value}, Abnahme: {r.acceptance} ({r.source})</span><Btn small variant="success" className="ml-2" icon={<LuCheck />} onClick={() => actP.upsert(p.id, 'reqs', r)}>Prüfen &amp; übernehmen</Btn></AiBox>)}</div>}
      <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
        {!p.lh ? <Btn variant="success" icon={<LuCircleCheck />} disabled={!perm.approve || p.reqs.length === 0 || p.reqs.some((r) => r.kind === 'muss' && (!r.value.trim() || !r.acceptance.trim()))} onClick={() => { actP.release(p.id, 'lh'); toast('Lastenheft freigegeben und eingefroren.'); }} data-testid="lh-release">Lastenheft freigeben (QM-Leitung)</Btn>
          : <><span className="font-mono text-[11px] text-slate-500">SHA-256 {p.lh.hash.slice(0, 20)}… · {p.lh.by}</span><div className="ml-auto flex flex-wrap items-end gap-2"><TextField label="Änderungsgrund für neue Revision" value={why} onChange={setWhy} disabled={!perm.approve} /><Btn variant="secondary" icon={<LuUndo2 />} disabled={!perm.approve || why.trim().length < 5} onClick={() => { actP.revise(p.id, 'lh', why); setWhy(''); }}>Neue Revision</Btn></div></>}
        <Btn variant="secondary" icon={<LuPrinter />} onClick={() => go(`/projekte/${p.id}/druck/lastenheft`)}>Lastenheft drucken</Btn>
      </div>
      {!perm.approve && !p.lh && <p className="mt-1 text-xs text-slate-500">Freigabe durch QM-Leitung. Muss-Anforderungen brauchen Zielwert und Abnahmekriterium.</p>}
    </Card>
  );
}

// ---------- Pflichtenheft ----------
function Pflichtenheft({ p, ed }: { p: Project; ed: boolean }) {
  const perm = usePerm();
  const lockPh = !!p.ph;
  const [why, setWhy] = useState('');
  const verifyPhase = p.phase >= 4;
  if (!p.lh) return <Card title="Pflichtenheft" icon={<LuFileText />}><Notice kind="warn">Das Pflichtenheft baut auf dem freigegebenen Lastenheft auf – erst das Lastenheft fertigstellen und freigeben.</Notice></Card>;
  const missing = p.reqs.filter((r) => r.kind !== 'kann' && (!r.solution.trim() || !r.verification.trim()));
  return (
    <Card title="Pflichtenheft – WIE und WOMIT (Sicht Auftragnehmer)" icon={<LuFileText />} right={p.ph ? <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">Freigegeben Rev. {p.ph.rev}</span> : <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">{missing.length} offen</span>}>
      <p className="mb-3 text-xs text-slate-600">Jede Anforderung aus dem Lastenheft (Rev. {p.lh.rev}) bekommt die Lösung und den Nachweis. Der Nachweis wird in der Umsetzungsphase abgehakt – daraus entsteht der Verifizierungsplan.</p>
      <ul className="space-y-2" data-testid="ph">
        {p.reqs.map((r) => (
          <li key={r.id} data-ph={r.nr} className={cx('rounded-2xl border p-3', r.kind !== 'kann' && (!r.solution.trim() || !r.verification.trim()) ? 'border-amber-300' : 'border-slate-200')}>
            <div className="flex flex-wrap items-center gap-2 text-xs"><span className="font-mono font-bold">{r.nr}</span><span className={cx('rounded px-1.5 py-0.5 font-bold', r.kind === 'muss' ? 'bg-red-100 text-red-800' : r.kind === 'soll' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-600')}>{REQ_KIND_LABEL[r.kind]}</span><span className="text-slate-500">{r.cat}</span>{r.fmeaFunctionId && <span className="rounded bg-violet-100 px-1.5 py-0.5 font-bold text-violet-800">in FMEA</span>}</div>
            <div className="mt-1 text-sm font-semibold text-slate-900">{r.text} <span className="font-normal text-slate-600">– {r.value || 'kein Zielwert'}{r.acceptance ? ` · Abnahme: ${r.acceptance}` : ''}</span></div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Cell label={`Lösung ${r.nr}`} multiline value={r.solution} disabled={!ed || lockPh} onCommit={(v) => actP.upsert(p.id, 'reqs', { id: r.id, solution: v })} placeholder="Lösung / technisches Konzept" />
              <Cell label={`Nachweis ${r.nr}`} multiline value={r.verification} disabled={!ed || lockPh} onCommit={(v) => actP.upsert(p.id, 'reqs', { id: r.id, verification: v })} placeholder="Nachweis (Prüfung, Test, Bericht)" />
            </div>
            {ed && !lockPh && !r.verification.trim() && <div className="mt-1.5"><AiBox><AiTag /> <span className="ml-1">Nachweis: {suggestVerification(r)}</span><Btn small variant="success" className="ml-2" icon={<LuCheck />} onClick={() => actP.upsert(p.id, 'reqs', { id: r.id, verification: suggestVerification(r) })} data-testid="ver-ai">Prüfen &amp; übernehmen</Btn></AiBox></div>}
            {(verifyPhase || r.verifyStatus !== 'offen') && (
              <div className="mt-2 grid gap-2 rounded-xl bg-slate-50 p-2 sm:grid-cols-[11rem_1fr]">
                <select aria-label={`Nachweis-Status ${r.nr}`} value={r.verifyStatus} disabled={!ed} onChange={(e) => actP.upsert(p.id, 'reqs', { id: r.id, verifyStatus: e.target.value as VerifyStatus })} className={cx('rounded-lg border px-2 py-1 text-sm font-semibold', r.verifyStatus === 'erfuellt' ? 'border-emerald-400 text-emerald-800' : r.verifyStatus === 'nicht' ? 'border-red-400 text-red-800' : 'border-slate-300')}>{(Object.keys(VERIFY_LABEL) as VerifyStatus[]).map((k) => <option key={k} value={k}>{VERIFY_LABEL[k]}</option>)}</select>
                <Cell label={`Nachweis-Ergebnis ${r.nr}`} value={r.verifyNote} disabled={!ed} onCommit={(v) => actP.upsert(p.id, 'reqs', { id: r.id, verifyNote: v })} placeholder="Ergebnis, Prüfbericht-Nr., Datum" />
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
        {!p.ph ? <Btn variant="success" icon={<LuCircleCheck />} disabled={!perm.approve || missing.length > 0} onClick={() => { actP.release(p.id, 'ph'); toast('Pflichtenheft freigegeben.'); }} data-testid="ph-release">Pflichtenheft freigeben (QM-Leitung)</Btn>
          : <><span className="font-mono text-[11px] text-slate-500">SHA-256 {p.ph.hash.slice(0, 20)}…</span><div className="ml-auto flex flex-wrap items-end gap-2"><TextField label="Änderungsgrund" value={why} onChange={setWhy} disabled={!perm.approve} /><Btn variant="secondary" icon={<LuUndo2 />} disabled={!perm.approve || why.trim().length < 5} onClick={() => { actP.revise(p.id, 'ph', why); setWhy(''); }}>Neue Revision</Btn></div></>}
        <Btn variant="secondary" icon={<LuPrinter />} onClick={() => go(`/projekte/${p.id}/druck/pflichtenheft`)}>Pflichtenheft drucken</Btn>
      </div>
      {!p.ph && missing.length > 0 && <p className="mt-1 text-xs text-amber-800">Noch ohne Lösung/Nachweis: {missing.map((r) => r.nr).join(', ')}</p>}
    </Card>
  );
}

// ---------- Projektplan / Aktionsplan ----------
function Plan({ p, ed }: { p: Project; ed: boolean }) {
  const [nt, setNt] = useState({ title: '', owner: '', start: todayISO(), end: addDays(14) });
  const [nm, setNm] = useState({ name: '', due: addDays(30), owner: '' });
  const tpl = useMemo(() => planTemplate(p), [p]);
  const rows: { id: string; kind: 'head' | 'bar' | 'ms'; label: ReactNode; sub?: string; start?: string; end?: string; due?: string; progress?: number; done?: boolean; late?: boolean }[] = [];
  PHASES[p.cls].forEach((ph, i) => {
    const ts = p.tasks.filter((t) => t.phase === i).sort((a, b) => a.start.localeCompare(b.start));
    const ms = p.milestones.filter((m) => (m.gate ?? -1) === i);
    if (!ts.length && !ms.length) return;
    rows.push({ id: 'h' + i, kind: 'head', label: `${i + 1} · ${ph.name}` });
    ts.forEach((t) => rows.push({ id: t.id, kind: 'bar', label: `${t.nr} ${t.title}`, sub: t.owner || 'ohne Verantwortlichen', start: t.start, end: t.end, progress: t.progress, done: !!t.doneAt, late: taskLate(t) }));
    ms.forEach((m) => rows.push({ id: m.id, kind: 'ms', label: `◆ ${m.name}`, sub: m.owner, due: m.due, done: !!m.doneAt, late: msLate(m) }));
  });
  const orphanMs = p.milestones.filter((m) => m.gate === null);
  orphanMs.forEach((m) => rows.push({ id: m.id, kind: 'ms', label: `◆ ${m.name}`, sub: m.owner, due: m.due, done: !!m.doneAt, late: msLate(m) }));
  const conflicts = p.tasks.flatMap((t) => depConflicts(t, p.tasks).map((d) => ({ t, d })));
  return (
    <>
      <Card title={p.cls === 'A' ? 'Projektplan (Gantt)' : 'Aktionsplan (Zeitplan)'} icon={<LuChartGantt />}>
        {rows.length ? <Gantt rows={rows} extra={[{ start: p.start, end: p.end }]} /> : <Empty>Noch keine Arbeitspakete oder Meilensteine.</Empty>}
        {conflicts.length > 0 && <div className="mt-3"><Notice kind="warn">Abhängigkeit verletzt: {conflicts.map(({ t, d }) => `${t.nr} startet vor Ende von ${d.nr}`).join(' · ')}</Notice></div>}
        {ed && p.tasks.length < 3 && <div className="mt-3"><AiBox><AiTag /><p className="mt-1">Vorlage für {p.cls}-Projekte: <b>{tpl.milestones.length} Meilensteine</b> ({tpl.milestones.map((m) => m.name).join(', ')}) und <b>{tpl.tasks.length} Arbeitspakete</b>, verteilt über {fmtDate(p.start)} – {fmtDate(p.end)}, mit Vorgängern verkettet.</p><Btn small variant="success" className="mt-1.5" icon={<LuCheck />} onClick={() => actP.applyPlan(p.id)} data-testid="plan-ai">Prüfen &amp; übernehmen</Btn></AiBox></div>}
      </Card>
      <Card title={`Meilensteine (${p.milestones.length})`} icon={<LuFlag />}>
        <ul className="space-y-1.5" data-testid="milestones">
          {[...p.milestones].sort((a, b) => a.due.localeCompare(b.due)).map((m) => { const open = p.tasks.filter((t) => t.milestoneId === m.id && !t.doneAt).length; return (
            <li key={m.id} data-ms={m.name} className={cx('grid items-center gap-2 rounded-xl border p-2 sm:grid-cols-[auto_1fr_9rem_12rem_8rem_auto]', m.doneAt ? 'border-emerald-200 bg-emerald-50/40' : msLate(m) ? 'border-red-300 bg-red-50/50' : 'border-slate-200')}>
              <span className={cx('h-3.5 w-3.5 rotate-45', m.doneAt ? 'bg-emerald-500' : msLate(m) ? 'bg-red-600' : 'bg-amber-500')} />
              <Cell label="Meilenstein" value={m.name} disabled={!ed} onCommit={(v) => actP.upsert(p.id, 'milestones', { id: m.id, name: v })} />
              <Cell label="Termin" type="date" value={m.due} disabled={!ed} onCommit={(v) => actP.upsert(p.id, 'milestones', { id: m.id, due: v })} />
              <Cell label="Verantwortlich" list="pj-people" value={m.owner} disabled={!ed} onCommit={(v) => actP.upsert(p.id, 'milestones', { id: m.id, owner: v })} />
              <select aria-label="Phase" value={m.gate ?? ''} disabled={!ed} onChange={(e) => actP.upsert(p.id, 'milestones', { id: m.id, gate: e.target.value === '' ? null : Number(e.target.value) })} className="rounded-lg border border-slate-200 px-1 py-1 text-xs"><option value="">ohne Phase</option>{PHASES[p.cls].map((ph, i) => <option key={i} value={i}>{i + 1} {ph.short}</option>)}</select>
              <div className="flex items-center gap-1.5">{open > 0 && !m.doneAt && <span className="text-[10.5px] text-slate-500">{open} offen</span>}<Btn small variant={m.doneAt ? 'secondary' : 'success'} icon={<LuCheck />} disabled={!ed} onClick={() => actP.toggleMilestone(p.id, m.id)}>{m.doneAt ? 'Offen' : 'Erreicht'}</Btn>{ed && <button type="button" onClick={() => actP.remove(p.id, 'milestones', m.id)} aria-label="Entfernen" className="text-red-600"><LuTrash2 /></button>}</div>
            </li>
          ); })}
        </ul>
        {ed && <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_10rem_12rem_auto] sm:items-end"><TextField label="Neuer Meilenstein" value={nm.name} onChange={(v) => setNm({ ...nm, name: v })} /><TextField label="Termin" type="date" value={nm.due} onChange={(v) => setNm({ ...nm, due: v })} /><PersonField label="Verantwortlich" value={nm.owner} onChange={(v) => setNm({ ...nm, owner: v })} /><Btn small variant="secondary" icon={<LuPlus />} onClick={() => { if (nm.name.trim()) { actP.upsert(p.id, 'milestones', { ...nm, owner: nm.owner || p.lead, gate: p.phase, criteria: '', doneAt: null }); setNm({ ...nm, name: '' }); } }}>Meilenstein</Btn></div>}
      </Card>
      <Card title={`${p.cls === 'A' ? 'Arbeitspakete' : 'Maßnahmen'} (${p.tasks.length})`} icon={<LuCheck />}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm" data-testid="tasks">
            <thead className="text-left text-xs text-slate-500"><tr><th className="py-1 pr-2">Nr.</th><th className="pr-2">{p.cls === 'A' ? 'Arbeitspaket' : 'Maßnahme'}</th><th className="pr-2">Verantwortlich</th><th className="pr-2">Start</th><th className="pr-2">Ende</th><th className="pr-2">Fortschritt</th><th className="pr-2">Vorgänger</th><th className="pr-2">Meilenstein</th><th /></tr></thead>
            <tbody className="divide-y divide-slate-100">{[...p.tasks].sort((a, b) => a.start.localeCompare(b.start)).map((t) => <TaskRow key={t.id} p={p} t={t} ed={ed} />)}</tbody>
          </table>
        </div>
        {ed && <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_12rem_9rem_9rem_auto] sm:items-end" data-testid="task-add"><TextField label={p.cls === 'A' ? 'Neues Arbeitspaket' : 'Neue Maßnahme'} value={nt.title} onChange={(v) => setNt({ ...nt, title: v })} /><PersonField label="Verantwortlich" value={nt.owner} onChange={(v) => setNt({ ...nt, owner: v })} /><TextField label="Start" type="date" value={nt.start} onChange={(v) => setNt({ ...nt, start: v })} /><TextField label="Ende" type="date" value={nt.end} onChange={(v) => setNt({ ...nt, end: v })} /><Btn small variant="secondary" icon={<LuPlus />} onClick={() => { if (nt.title.trim().length < 3 || !nt.owner.trim() || nt.end < nt.start) return toast('Titel, Verantwortlichen und gültige Termine angeben.', 'warn'); actP.upsert(p.id, 'tasks', { ...nt, progress: 0, dependsOn: [], milestoneId: null, phase: p.phase, doneAt: null, note: '' }); setNt({ ...nt, title: '' }); }}>Aufnehmen</Btn></div>}
      </Card>
    </>
  );
}

function TaskRow({ p, t, ed }: { p: Project; t: ProjTask; ed: boolean }) {
  const late = taskLate(t), behind = !t.doneAt && plannedPct(t) - t.progress >= 25;
  const conf = depConflicts(t, p.tasks);
  return (
    <tr data-task-row={t.nr} className={cx('align-middle', t.doneAt ? 'bg-emerald-50/40' : late ? 'bg-red-50/50' : '')}>
      <td className="py-1.5 pr-2 font-mono text-xs font-bold">{t.nr}</td>
      <td className="min-w-[13rem] pr-2"><Cell label="Titel" value={t.title} disabled={!ed} onCommit={(v) => actP.upsert(p.id, 'tasks', { id: t.id, title: v })} className={cx(t.doneAt && 'line-through')} /></td>
      <td className="w-44 pr-2"><Cell label="Verantwortlich" list="pj-people" value={t.owner} disabled={!ed} onCommit={(v) => actP.upsert(p.id, 'tasks', { id: t.id, owner: v })} className={cx(!t.owner && 'border-red-300')} /></td>
      <td className="w-36 pr-2"><Cell label="Start" type="date" value={t.start} disabled={!ed} onCommit={(v) => actP.upsert(p.id, 'tasks', { id: t.id, start: v })} className={cx(conf.length > 0 && 'border-amber-400')} /></td>
      <td className="w-36 pr-2"><Cell label="Ende" type="date" value={t.end} disabled={!ed} onCommit={(v) => v >= t.start ? actP.upsert(p.id, 'tasks', { id: t.id, end: v }) : toast('Ende vor Start.', 'warn')} className={cx(late && 'border-red-400 text-red-800')} /></td>
      <td className="w-32 pr-2"><div className="flex items-center gap-1.5"><input type="range" min={0} max={100} step={10} aria-label={`Fortschritt ${t.nr}`} value={t.doneAt ? 100 : t.progress} disabled={!ed || !!t.doneAt} onChange={() => {}} onMouseUp={(e) => actP.upsert(p.id, 'tasks', { id: t.id, progress: Number((e.target as HTMLInputElement).value) })} onTouchEnd={(e) => actP.upsert(p.id, 'tasks', { id: t.id, progress: Number((e.target as HTMLInputElement).value) })} onKeyUp={(e) => actP.upsert(p.id, 'tasks', { id: t.id, progress: Number((e.target as HTMLInputElement).value) })} className="w-16" /><span className={cx('text-xs font-bold', behind ? 'text-amber-700' : 'text-slate-700')} title={`Soll heute: ${plannedPct(t)} %`}>{t.doneAt ? 100 : t.progress} %</span></div></td>
      <td className="w-32 pr-2"><select aria-label="Vorgänger" value={t.dependsOn[0] ?? ''} disabled={!ed} onChange={(e) => actP.upsert(p.id, 'tasks', { id: t.id, dependsOn: e.target.value ? [e.target.value] : [] })} className={cx('w-28 rounded-lg border px-1 py-1 text-xs', conf.length ? 'border-amber-400' : 'border-slate-200')}><option value="">–</option>{p.tasks.filter((x) => x.id !== t.id).map((x) => <option key={x.id} value={x.id}>{x.nr}</option>)}</select></td>
      <td className="w-36 pr-2"><select aria-label="Meilenstein" value={t.milestoneId ?? ''} disabled={!ed} onChange={(e) => actP.upsert(p.id, 'tasks', { id: t.id, milestoneId: e.target.value || null })} className="w-32 rounded-lg border border-slate-200 px-1 py-1 text-xs"><option value="">–</option>{p.milestones.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></td>
      <td className="whitespace-nowrap"><Btn small variant={t.doneAt ? 'secondary' : 'success'} icon={<LuCheck />} disabled={!ed} onClick={() => actP.toggleTask(p.id, t.id)} data-testid="task-done">{t.doneAt ? 'Offen' : 'Erledigt'}</Btn>{ed && <button type="button" onClick={() => actP.remove(p.id, 'tasks', t.id)} aria-label="Entfernen" className="ml-1 text-red-600"><LuTrash2 /></button>}</td>
    </tr>
  );
}

// ---------- FMEA & Risiken ----------
function FmeaTab({ p, ed }: { p: Project; ed: boolean }) {
  const s = useStore((x) => x);
  const docs = s.fmeaDocs.filter((d) => p.fmeaDocIds.includes(d.id));
  const rows = withRule(s.fmea.filter((r) => p.fmeaDocIds.includes(r.docId)), s.fmeaDocs);
  const high = rows.filter(isApHigh).sort(byApDesc);
  const pending = p.reqs.filter((r) => !r.fmeaFunctionId && r.kind !== 'kann' && !['Kosten', 'Termine'].includes(r.cat));
  const [link, setLink] = useState('');
  return (
    <>
      <Card title="Verknüpfte FMEA" icon={<LuLink />}>
        {docs.length === 0 ? <p className="text-sm text-slate-600">Noch keine FMEA verknüpft. {p.type === 'produkt' || p.type === 'kunde' ? 'Für Produktentwicklungen wird eine Design-FMEA angelegt' : 'Für Prozesse/Anlagen wird eine Prozess-FMEA angelegt'} – Ziel, Umfang, Kunde, Produkt und Termine werden aus dem Projektauftrag übernommen.</p> : (
          <ul className="space-y-2" data-testid="pj-fmea">{docs.map((d) => { const rr = rows.filter((r) => r.docId === d.id); return (
            <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 p-3"><span className="rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold text-white">{d.type === 'dfmea' ? 'D-FMEA' : 'P-FMEA'}</span><Link to={`/fmea/${d.id}/s1`} className="font-semibold text-brand-700 hover:underline">{d.nr} · {d.title}</Link><span className="text-xs text-slate-500">{d.functions.length} Funktionen · {rr.length} Fehlerketten · {rr.filter(isApHigh).length} mit AP hoch</span><Ampel status={d.status} /></li>
          ); })}</ul>
        )}
        {ed && <div className="mt-3 flex flex-wrap items-end gap-2">
          <Btn icon={<LuPlus />} onClick={() => { const id = actP.createFmea(p.id); if (id) toast('FMEA angelegt und mit dem Projekt verknüpft.'); }} data-testid="fmea-create">{p.type === 'produkt' || p.type === 'kunde' ? 'Design-FMEA anlegen' : 'Prozess-FMEA anlegen'}</Btn>
          <div className="w-64"><SelectField label="… oder vorhandene FMEA verknüpfen" value={link} options={s.fmeaDocs.filter((d) => !p.fmeaDocIds.includes(d.id)).map((d) => ({ value: d.id, label: `${d.nr} · ${d.title}` }))} onChange={setLink} /></div>
          <Btn variant="secondary" icon={<LuLink />} disabled={!link} onClick={() => { actP.linkFmea(p.id, link); setLink(''); }}>Verknüpfen</Btn>
        </div>}
      </Card>
      {p.reqs.length > 0 && (
        <Card title="Anforderungen ↔ FMEA-Funktionen" icon={<LuTarget />}>
          {ed && pending.length > 0 && docs.length > 0 && <AiBox><AiTag /> <span className="ml-1">{pending.length} technische Muss-/Soll-Anforderungen sind noch nicht in der FMEA: {pending.map((r) => r.nr).join(', ')}. Übernahme als Funktion mit Zielwert/Abnahme als Anforderung – Fehlerketten dann in der FMEA ergänzen.</span><Btn small variant="success" className="ml-2" icon={<LuCheck />} onClick={() => { const n = actP.reqsToFmea(p.id); if (n) toast(`${n} Funktionen in die FMEA übernommen.`); }} data-testid="reqs-fmea">Prüfen &amp; übernehmen</Btn></AiBox>}
          <ul className="mt-2 space-y-1 text-sm">{p.reqs.filter((r) => r.kind !== 'kann').map((r) => { const fn = docs.flatMap((d) => d.functions.map((f) => ({ d, f }))).find((x) => x.f.id === r.fmeaFunctionId); const n = fn ? rows.filter((x) => x.functionId === fn.f.id).length : 0; return (
            <li key={r.id} className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs font-bold">{r.nr}</span><span className="min-w-0 flex-1">{r.text}</span>{fn ? <Link to={`/fmea/${fn.d.id}/s3`} className={cx('rounded px-1.5 py-0.5 text-[11px] font-bold', n ? 'bg-violet-100 text-violet-800' : 'bg-amber-100 text-amber-900')}>{n ? `${n} Fehlerkette${n === 1 ? '' : 'n'}` : 'Funktion ohne Fehlerkette'}</Link> : ['Kosten', 'Termine'].includes(r.cat) ? <span className="text-[11px] text-slate-500">kein FMEA-Thema</span> : <span className="rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-bold text-red-800">nicht in FMEA</span>}</li>
          ); })}</ul>
        </Card>
      )}
      <Card title={`Hohe Risiken (Aufgabenpriorität hoch): ${high.length}`} icon={<LuShieldAlert />}>
        {high.length === 0 ? <p className="text-sm text-slate-500">Keine Fehlerkette mit hoher Aufgabenpriorität.</p> : <ul className="space-y-1.5 text-sm" data-testid="pj-risks">{high.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-2"><span className="rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-bold text-white" title={`Bedeutung ${r.b} · Auftreten ${r.a} · Entdeckung ${r.e}`}>AP hoch</span><span className="min-w-0 flex-1">{r.failureMode || r.effect} – {r.cause}</span><span className={cx('text-xs', r.measure ? 'text-slate-600' : 'font-bold text-red-700')}>{r.measure ? `${r.measure} · ${r.owner} · ${fmtDate(r.due)}` : 'Maßnahme fehlt'}</span></li>)}</ul>}
      </Card>
    </>
  );
}

// ---------- Abschluss ----------
function Closing({ p, ed }: { p: Project; ed: boolean }) {
  return (
    <>
      <Card title="Projektabschluss" icon={<LuCircleCheck />}>
        <div className="grid gap-3">
          <TextField label="Ergebnis / Abschlussbericht" multiline rows={3} value={p.closeNote} disabled={!ed} onCommit={(v) => actP.update(p.id, { closeNote: v })} placeholder="Ziel erreicht? Abweichungen? Übergabe an wen?" />
          <TextField label="Lessons Learned – was machen wir beim nächsten Projekt gleich / anders?" required multiline rows={4} value={p.lessons} disabled={!ed} onCommit={(v) => actP.update(p.id, { lessons: v })} />
          <div className="grid gap-3 sm:grid-cols-2"><TextField label="Budget (€)" value={String(p.budget ?? '')} disabled /><TextField label="Kosten Ist (€)" type="number" value={String(p.costActual ?? '')} disabled={!ed} onCommit={(v) => actP.update(p.id, { costActual: v === '' ? null : Number(v) })} /></div>
        </div>
        <p className="mt-2 text-xs text-slate-500">Lessons Learned fließen bei neuen Projekten in den Stand der Technik („Intern / Erfahrung“) und in FMEA-Vorlagen ein.</p>
      </Card>
      {p.status === 'aktiv' && p.phase < lastPhase(p) && <Notice kind="info">Abschluss ist erst nach Gate {lastPhase(p)} möglich – aktuelle Phase: {PHASES[p.cls][p.phase].name}.</Notice>}
      {p.status === 'aktiv' && p.phase >= lastPhase(p) && <GateCard p={p} />}
      <ClosureCard key={p.id} refType="projekt" id={p.id} nr={p.nr} closed={p.status === 'abgeschlossen'} />
    </>
  );
}

/** Rechte Spalte: nächste Schritte aus der Gate-Prüfung + Gesundheit + Fristen des Teams */
function ProjectAi({ p, tab }: { p: Project; tab: Tab }) {
  const s = useStore((x) => x);
  const open = p.status === 'aktiv' ? gateChecks(p, s).filter((c) => !c.ok) : [];
  const h = health(p);
  const lateT = p.tasks.filter((t) => taskLate(t));
  return (
    <Card tone="ai" title="KI-Assistent: Projektsteuerung" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
      <ul className="space-y-2.5 text-xs" data-testid="pj-ai">
        {open.length > 0 && <li><b>Bis zum nächsten Gate fehlt:</b><ul className="mt-1 list-disc space-y-0.5 pl-4">{open.map((c) => <li key={c.label}>{c.label}</li>)}</ul></li>}
        {h.reasons.length > 0 && <li><b className={h.status === 'offen' ? 'text-red-700' : 'text-amber-800'}>{h.label}:</b> {h.reasons.join(' · ')}</li>}
        {lateT.length > 0 && <li><b>Überfällige Pakete:</b> {lateT.map((t) => `${t.nr} (${t.owner || 'ohne Verantw.'})`).join(', ')} – Ursache klären, neuen Termin nur mit Begründung.</li>}
        {tab === 'analyse' && <li className="text-slate-600">Tipp: Benchmark-Lücken mit hoher Gewichtung werden zu Muss-Anforderungen, Normen aus dem Stand der Technik ebenfalls – im Lastenheft als KI-Vorschlag.</li>}
        {tab === 'pflichtenheft' && <li className="text-slate-600">Tipp: Der Nachweis je Anforderung ist später der Verifizierungsplan – in der Umsetzung wird er abgehakt (Gate 5).</li>}
        {tab === 'fmea' && <li className="text-slate-600">Tipp: Erst Funktionen aus dem Lastenheft übernehmen, dann in der FMEA je Funktion Fehlerarten, Folgen und Ursachen bewerten. Maßnahmen aus der FMEA landen im Maßnahmen-Cockpit.</li>}
        {open.length === 0 && p.status === 'aktiv' && <li className="font-semibold text-emerald-800">Gate-Prüfung vollständig – Entscheidung möglich.</li>}
      </ul>
    </Card>
  );
}

// =====================================================================================================
// Druckansichten: Projektsteckbrief, Lastenheft, Pflichtenheft
// =====================================================================================================
const TH = 'border border-slate-300 bg-brand-700 px-2 py-1 text-left font-semibold text-white';
const TD = 'border border-slate-300 px-2 py-1 align-top';
export function ProjectPrint({ id, doc }: { id: string; doc: 'steckbrief' | 'lastenheft' | 'pflichtenheft' }) {
  const s = useStore((x) => x);
  const p = s.projects.find((x) => x.id === id);
  if (!p) return <Empty>Projekt nicht gefunden.</Empty>;
  const rel = doc === 'lastenheft' ? p.lh : doc === 'pflichtenheft' ? p.ph : null;
  const draft = doc !== 'steckbrief' && !rel;
  const title = doc === 'lastenheft' ? 'Lastenheft' : doc === 'pflichtenheft' ? 'Pflichtenheft' : 'Projektsteckbrief';
  const no = doc === 'steckbrief' ? p.nr : `${p.nr}-${doc === 'lastenheft' ? 'LH' : 'PH'}`;
  return (
    <PrintDoc docType={title} docNo={no} title={p.title} subtitle={<>{p.cls}-Projekt · {PROJ_TYPE_LABEL[p.type]}{p.product ? ` · ${p.product}` : ''}</>}
      status={doc === 'steckbrief' ? (p.status === 'abgeschlossen' ? 'freigegeben' : 'entwurf') : rel ? 'freigegeben' : 'entwurf'} rev={rel?.rev ?? (doc === 'steckbrief' ? `Phase ${p.phase + 1}` : 1)}
      created={{ by: p.lead, at: p.createdAt }} released={rel ? { by: rel.by, at: rel.at, hash: rel.hash } : doc === 'steckbrief' && p.gates.length ? { by: p.gates[p.gates.length - 1].passedBy, at: p.gates[p.gates.length - 1].passedAt } : null}
      classification={doc === 'steckbrief' ? 'Intern' : 'Vertraulich'} back={{ to: `/projekte/${p.id}/${doc === 'steckbrief' ? 'uebersicht' : doc}`, label: 'Zurück zum Projekt' }}
      entity={{ type: 'projekt', id: p.id }} auditAppendix={doc !== 'steckbrief'}
      meta={[['Projektklasse / Art', `${p.cls}-Projekt · ${PROJ_TYPE_LABEL[p.type]}`], ['Produkt / Anlage', p.product || '–'], ['Kunde / Auftraggeber', p.customer || '–'], ['Projektleiter / Sponsor', `${p.lead} / ${p.sponsor}`], ['Team', p.team || '–'], ['Laufzeit', `${fmtDate(p.start)} – ${fmtDate(p.end)}`], ['Budget', p.budget ? `${p.budget.toLocaleString('de-AT')} €` : '–'], ['Aktuelle Phase', PHASES[p.cls][p.phase].name]]}
      signatures={doc === 'steckbrief' ? [{ role: 'Projektleiter', name: p.lead, at: null }, { role: 'Sponsor / Auftraggeber', name: p.sponsor, at: p.gates[0]?.passedAt ?? null, electronic: !!p.gates[0] }] : [{ role: doc === 'lastenheft' ? 'Erstellt (Auftraggeber-Seite)' : 'Erstellt (Projektleiter)', name: p.lead, at: null }, { role: 'Freigegeben', name: rel?.by ?? null, at: rel?.at ?? null, electronic: !!rel }]}>
        {doc === 'steckbrief' && <>
          {[['Ausgangslage', p.reason], ['Projektziel', p.goal], ['Umfang – enthalten', p.scope], ['Nicht enthalten', p.outScope], ['Erfolgskennzahlen', p.kpis]].map(([k, v]) => <div key={k} className="avoid-break mb-2"><h2 className="text-sm font-bold text-brand-900">{k}</h2><p className="whitespace-pre-wrap">{v || '–'}</p></div>)}
          <h2 className="mb-1 mt-3 text-sm font-bold text-brand-900">Phasen & Meilensteine</h2>
          <table className="w-full border-collapse"><thead><tr><th className={TH}>Meilenstein</th><th className={TH}>Termin</th><th className={TH}>Verantwortlich</th><th className={TH}>Status</th></tr></thead><tbody>{[...p.milestones].sort((a, b) => a.due.localeCompare(b.due)).map((m) => <tr key={m.id}><td className={TD}>{m.name}</td><td className={TD}>{fmtDate(m.due)}</td><td className={TD}>{m.owner}</td><td className={TD}>{m.doneAt ? `erreicht ${fmtDate(m.doneAt)}` : msLate(m) ? 'ÜBERFÄLLIG' : 'offen'}</td></tr>)}</tbody></table>
          <p className="mt-2">Aktuelle Phase: <b>{PHASES[p.cls][p.phase].name}</b> · Fortschritt {progressOf(p)} % · Status {health(p).label}</p>
          {p.lessons && <p className="mt-2"><b>Lessons Learned:</b> {p.lessons}</p>}
        </>}
        {doc !== 'steckbrief' && <>
          {doc === 'lastenheft' && <p className="mb-2">Das Lastenheft beschreibt die Gesamtheit der Anforderungen des Auftraggebers (WAS und WOFÜR). Muss = Ausschlusskriterium, Soll = gewichtete Anforderung, Kann = Zusatznutzen.</p>}
          {doc === 'pflichtenheft' && <p className="mb-2">Das Pflichtenheft beschreibt die Umsetzung (WIE und WOMIT) und den Nachweis je Anforderung des Lastenhefts{p.lh ? ` (Rev. ${p.lh.rev})` : ''}.</p>}
          <table className="w-full border-collapse"><thead><tr><th className={TH}>Nr.</th><th className={TH}>Art</th><th className={TH}>Kategorie</th><th className={TH}>Anforderung</th><th className={TH}>Zielwert</th>{doc === 'lastenheft' ? <><th className={TH}>Abnahmekriterium</th><th className={TH}>Quelle</th></> : <><th className={TH}>Lösung</th><th className={TH}>Nachweis</th><th className={TH}>Ergebnis</th></>}</tr></thead>
            <tbody>{p.reqs.map((r: ProjReq) => <tr key={r.id} className="avoid-break"><td className={TD}>{r.nr}</td><td className={TD}>{REQ_KIND_LABEL[r.kind]}</td><td className={TD}>{r.cat}</td><td className={TD}>{r.text}</td><td className={TD}>{r.value}</td>{doc === 'lastenheft' ? <><td className={TD}>{r.acceptance}</td><td className={TD}>{r.source}</td></> : <><td className={TD}>{r.solution}</td><td className={TD}>{r.verification}</td><td className={TD}>{VERIFY_LABEL[r.verifyStatus]}{r.verifyNote ? ` – ${r.verifyNote}` : ''}</td></>}</tr>)}</tbody></table>
        </>}
    </PrintDoc>
  );
}
