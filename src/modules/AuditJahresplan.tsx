// Audit-Jahresplan (Paket 2.4b): Plan-Einträge mit Verschieben/Stornieren (Grund), Auditdichte mit „Basis: …“, Belastungskalender.
// Sieht: alle mit Zugriff auf Audits; ändern: Bearbeiter+; Ausnahmen bei der Unabhängigkeit: nur mit Freigabe-Recht (Vier-Augen am Server).
// Tablet: große Trefferflächen (≥ 44 px) und Tabellen mit Scrollbereich; Handy (390 px): Karten statt Tabelle.
import { useMemo, useState, type ReactNode } from 'react';
import { LuCalendarClock, LuCalendarRange, LuPlay, LuPlus, LuUndo2, LuX } from 'react-icons/lu';
import { AUDIT_INTERVAL_LABEL, AUDIT_KIND_LABEL, AUDIT_TEAM_ROLE_LABEL, PLAN_STATUS_LABEL, type AuditInterval, type AuditKind, type AuditPlanItem, type AuditTeamRole } from '../types';
import { useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { Link, go } from '../lib/router';
import { cx, fmtDateTime } from '../lib/util';
import { auditableProcs } from '../lib/auditLogic';
import { MIN_EXCEPTION, TEAM_ROLES, conflictText, conflictsFor } from '../lib/auditTeamLogic';
import { LOAD_LABEL, LOAD_RED, LOAD_YELLOW, MIN_REASON, WEEKEND_NOTE, bySchedule, calEntries, calRoleLabel, clashFor, conflictLine, isWeekend, loadByPerson, monthCounts, movedBadge, planYears, termText, yearDays, type CalEntry } from '../lib/auditPlanLogic';
import { INTERVALS, effectiveInterval } from '../lib/auditDensityLogic';
import { actP, densityOf } from '../lib/auditPlanStore';
import { teamCtx } from '../lib/auditStore';
import { ToolFrame } from '../components/ToolFrame';
import { PersonField } from '../components/PersonField';
import { Btn, Card, Collapsible, Empty, Notice, SelectField, Stat, TextField } from '../components/ui';

const NAME_NOTE = 'Fehler und FMEA werden dem Prozess über den Namen zugeordnet (Fehlerort, Team, Prozessschritt).';
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const LVL_CLS = { ok: 'bg-slate-50 text-slate-700', gelb: 'bg-amber-100 text-amber-900 ring-1 ring-amber-300', rot: 'bg-red-100 text-red-800 ring-1 ring-red-300' } as const;
const LVL_WORD = { ok: '', gelb: 'hoch', rot: 'sehr hoch' } as const;
const STATUS_CLS: Record<AuditPlanItem['status'], string> = { geplant: 'bg-brand-50 text-brand-800', storniert: 'bg-slate-200 text-slate-700', uebernommen: 'bg-emerald-100 text-emerald-900' };
const intervalOptions = INTERVALS.map((i) => ({ value: i, label: AUDIT_INTERVAL_LABEL[i] }));
const kindOptions = (Object.keys(AUDIT_KIND_LABEL) as AuditKind[]).map((k) => ({ value: k, label: AUDIT_KIND_LABEL[k] }));

const STEPS: [string, string, string] = [
  'Jahresplan: Audits für das Jahr einplanen – grob genügt (Prozess, Zeitraum, Leitung). Die empfohlene Häufigkeit zeigt, woraus sie sich ergibt („Basis: …“).',
  'Verschieben und Stornieren verlangen einen Grund (ab 15 Zeichen) und bleiben mit Datum und Person in der Historie – nichts wird gelöscht. Ein verschobener Eintrag bleibt „Geplant“.',
  'Belastungskalender: Audit-Tage je Person und Monat (Leitung und Co-Auditor, Mo–Fr). Beim Start als Audit wird die Unabhängigkeit zuerst geprüft.',
];

const Chip = ({ children, cls }: { children: ReactNode; cls: string }) => <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold', cls)}>{children}</span>;
const endOf = (start: string, end: string) => (end && end >= start ? end : start);

export function Jahresplan({ tabs }: { tabs: ReactNode }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const plan = s.auditPlan ?? [];
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [view, setView] = useState<'plan' | 'last'>('plan');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const entries = useMemo(() => calEntries(plan, s.audits), [plan, s.audits]);
  const loads = useMemo(() => loadByPerson(entries, year), [entries, year]);
  const items = plan.filter((p) => p.planYear === year && (showDone || p.status === 'geplant')).slice().sort(bySchedule);
  const hidden = plan.filter((p) => p.planYear === year).length - items.length;
  const openCount = plan.filter((p) => p.planYear === year && p.status === 'geplant').length;
  const movedCount = plan.filter((p) => p.planYear === year && p.status === 'geplant' && p.movedFrom).length;
  const redMonths = loads.reduce((n, l) => n + l.levels.filter((x) => x === 'rot').length, 0);
  const yellowMonths = loads.reduce((n, l) => n + l.levels.filter((x) => x === 'gelb').length, 0);
  const clashes = loads.reduce((n, l) => n + l.conflicts.length, 0);
  const ed = perm.editAudit;

  return (
    <ToolFrame title="Audit-Jahresplan" icon={<LuCalendarRange />} subtitle="Planjahr · Verschieben und Stornieren mit Grund · Auditdichte · Belastungskalender" steps={STEPS}
      status={redMonths || clashes ? 'in_arbeit' : 'freigegeben'} statusLabel={redMonths || clashes ? 'Belastung oder Zeitkonflikt prüfen' : 'Plan im Rahmen'} onExport={() => window.print()}>
      {tabs}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="plan-stats">
        <Stat label={`Offen ${year}`} value={openCount} />
        <Stat label="Davon verschoben" value={movedCount} />
        <Stat label="Monate mit hoher Last" value={`${yellowMonths + redMonths}`} />
        <Stat label="Doppelt belegte Tage" value={clashes} />
      </div>
      <div className="no-print flex flex-wrap items-center gap-2">
        {planYears(plan, thisYear).map((y) => <button key={y} type="button" onClick={() => setYear(y)} aria-pressed={year === y} data-testid={`plan-year-${y}`} className={cx('min-h-[44px] rounded-full border px-4 text-sm font-bold', year === y ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{y}</button>)}
        <span className="mx-1 h-6 w-px bg-slate-300" aria-hidden />
        {([['plan', 'Plan'], ['last', 'Belastung']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} data-testid={`plan-view-${k}`} className={cx('min-h-[44px] rounded-full border px-4 text-sm font-bold', view === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{l}</button>)}
        {ed && <Btn className="ml-auto" icon={<LuPlus />} onClick={() => { setAdding(true); setView('plan'); }} data-testid="plan-add-open">Audit einplanen</Btn>}
      </div>

      {view === 'plan' && (
        <>
          {adding && ed && <AddPlan year={year} entries={entries} onDone={(id) => { setAdding(false); if (id) setOpen(id); }} />}
          {items.length === 0 && !adding && <Empty>Für {year} ist noch nichts eingeplant.{ed ? ' Mit „Audit einplanen“ den ersten Eintrag anlegen – grob genügt.' : ''}</Empty>}
          <ul className="space-y-3" data-testid="plan-list">
            {items.map((p) => <PlanRow key={p.id} p={p} entries={entries} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} />)}
          </ul>
          {(hidden > 0 || showDone) && <button type="button" className="text-sm font-semibold text-brand-700 underline" onClick={() => setShowDone(!showDone)} data-testid="plan-show-done">{showDone ? 'Übernommene und stornierte ausblenden' : `${hidden} übernommene oder stornierte Einträge anzeigen`}</button>}
        </>
      )}
      {view === 'last' && <Belastung year={year} entries={entries} />}
    </ToolFrame>
  );
}

// ---------------------------------------------------------------------------------------------------
function DensityBox({ p }: { p: Pick<AuditPlanItem, 'kind' | 'processId' | 'productGroup'> }) {
  const d = densityOf(p);
  return <p className="rounded-2xl bg-slate-50 p-3 text-xs text-slate-700" data-testid="plan-density">{d.basis.text} {NAME_NOTE}</p>;
}

function AddPlan({ year, entries, onDone }: { year: number; entries: CalEntry[]; onDone: (id?: string) => void }) {
  const s = useStore((x) => x);
  const [f, setF] = useState({ kind: 'prozess' as AuditKind, processId: '', productGroup: '', title: '', start: `${year}-03-01`, end: '', lead: '', auditee: '' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const procs = auditableProcs(s.mapProcesses);
  const proc = procs.find((p) => p.id === f.processId);
  const gname = s.productGroups.find((g) => g.code === f.productGroup)?.name ?? f.productGroup;
  const auto = f.kind === 'prozess' && proc ? `Prozessaudit ${proc.name}` : f.kind === 'produkt' && f.productGroup ? `Produktaudit ${gname}` : f.kind === 'system' ? 'Systemaudit' : f.kind === 'extern' ? 'Externes Audit' : '';
  const end = f.end || f.start;
  const [tried, setTried] = useState(false);
  const clash = f.lead.trim() && f.start && end >= f.start ? clashFor(entries, [f.lead], f.start, end) : [];
  const dens = f.kind === 'prozess' || f.kind === 'produkt' ? { kind: f.kind, processId: f.processId || null, productGroup: f.productGroup } : { kind: f.kind, processId: null, productGroup: '' };
  const save = () => {
    setTried(true);
    const it = actP.create({ kind: f.kind, title: f.title || auto, processId: f.kind === 'prozess' || f.kind === 'system' ? f.processId || null : null, productGroup: f.kind === 'produkt' ? f.productGroup : undefined, start: f.start, end, lead: f.lead, auditee: f.auditee });
    if (it) onDone(it.id);
  };
  return (
    <Card title="Audit einplanen" icon={<LuCalendarClock />} id="plan-add">
      <div className="space-y-3" data-testid="plan-add">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Art" value={f.kind} options={kindOptions} onChange={(v) => set('kind', v as AuditKind)} />
          {(f.kind === 'prozess' || f.kind === 'system') && <SelectField label={f.kind === 'prozess' ? 'Prozess' : 'Prozess (optional)'} value={f.processId} options={procs.map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => set('processId', v)} required={f.kind === 'prozess'} error={tried && f.kind === 'prozess' && !f.processId && 'Prozess wählen'} />}
          {f.kind === 'produkt' && <SelectField label="Produktgruppe" value={f.productGroup} options={s.productGroups.map((g) => ({ value: g.code, label: g.name }))} onChange={(v) => set('productGroup', v)} required error={tried && !f.productGroup && 'Produktgruppe wählen'} />}
          <TextField label="Titel" value={f.title} onChange={(v) => set('title', v)} placeholder={auto || 'z. B. Prozessaudit Montage'} maxLength={200} />
          <TextField label="Beginn" type="date" value={f.start} onChange={(v) => set('start', v)} required />
          <TextField label="Ende (leer = eintägig)" type="date" value={f.end} onChange={(v) => set('end', v)} min={f.start} />
          <PersonField label="Leitender Auditor (kann später ergänzt werden)" value={f.lead} onChange={(v) => set('lead', v)} periodDate={f.start} />
          <TextField label="Auditierte / Ansprechpartner" value={f.auditee} onChange={(v) => set('auditee', v)} maxLength={500} />
        </div>
        {isWeekend(f.start) && <Notice kind="info">{WEEKEND_NOTE}.</Notice>}
        {clash.length > 0 && <Notice kind="warn">Zeitkonflikt: {clash[0].person} ist {clash.length === 1 ? 'zeitgleich' : 'in ' + clash.length + ' Einträgen zeitgleich'} bei „{clash[0].entry.title}“ ({termText(clash[0].entry.start, clash[0].entry.end)}) eingeplant.</Notice>}
        <DensityBox p={dens} />
        <div className="flex gap-2"><Btn onClick={save} data-testid="plan-add-save">Einplanen</Btn><Btn variant="secondary" onClick={() => onDone()}>Abbrechen</Btn></div>
      </div>
    </Card>
  );
}

function PlanRow({ p, entries, open, onToggle }: { p: AuditPlanItem; entries: CalEntry[]; open: boolean; onToggle: () => void }) {
  const eff = effectiveInterval(p);
  const moved = movedBadge(p);
  const weekend = p.start && (isWeekend(p.start) || isWeekend(p.end));
  return (
    <li className="rounded-3xl border border-black/[0.04] bg-white shadow-card" data-testid={`plan-row-${p.id}`} data-status={p.status}>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900"><span className={p.status === 'storniert' ? 'line-through' : ''}>{p.title}</span>
            <Chip cls={STATUS_CLS[p.status]}>{PLAN_STATUS_LABEL[p.status]}</Chip>
            {moved && p.status === 'geplant' && <Chip cls="bg-amber-100 text-amber-900"><span data-testid="plan-moved">{moved}</span></Chip>}
          </p>
          <p className="text-xs text-slate-600">{termText(p.start, p.end)} · {AUDIT_KIND_LABEL[p.kind]} · Leitung {p.lead || 'offen'}{eff ? ` · ${AUDIT_INTERVAL_LABEL[eff]}${p.override ? ' (eigene Vorgabe)' : ''}` : ''}</p>
          {weekend && p.status === 'geplant' && <p className="text-xs text-slate-600">{WEEKEND_NOTE}.</p>}
        </div>
        {p.auditId && <Link to={`/audit/${p.auditId}`} className="text-sm font-semibold text-brand-700 underline" data-testid="plan-audit-link">Zum Audit</Link>}
        <Btn variant="secondary" small onClick={onToggle} aria-expanded={open} data-testid="plan-open">{open ? 'Schließen' : 'Öffnen'}</Btn>
      </div>
      {open && <PlanDetail p={p} entries={entries} />}
    </li>
  );
}

function PlanDetail({ p, entries }: { p: AuditPlanItem; entries: CalEntry[] }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const ed = perm.editAudit && p.status === 'geplant';
  const [mv, setMv] = useState({ start: p.start, end: p.end, reason: '' });
  const [cx_, setCx] = useState('');
  const [mode, setMode] = useState<'' | 'move' | 'cancel' | 'start'>('');
  const [member, setMember] = useState({ person: '', role: 'co_auditor' as AuditTeamRole });
  const [ov, setOv] = useState({ interval: (p.override ?? '') as AuditInterval | '', reason: p.overrideReason });
  const [exc, setExc] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const people = [p.lead, ...p.members.filter((m) => !m.removed).map((m) => m.person)].filter(Boolean);
  const clash = mode === 'move' && mv.start && mv.end >= mv.start ? clashFor(entries, people, mv.start, mv.end, `plan:${p.id}`) : [];
  const memberConf = member.person.trim() && member.role !== 'betreuer' ? conflictsFor(member.person, { processId: p.processId ?? undefined, auditee: p.auditee }, teamCtx(s)) : [];
  const check = mode === 'start' ? actP.startCheck(p.id) : [];
  const conflicted = check.filter((r) => r.conflicts.length);
  const startAudit = async () => {
    setBusy(true);
    try {
      const a = await actP.start(p.id, { leadReason: exc.lead, memberReasons: Object.fromEntries(conflicted.filter((r) => r.role !== 'lead').map((r) => [r.person, exc[r.person] ?? ''])) });
      if (a) go(`/audit/${a.id}`);
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4 border-t border-slate-100 px-4 py-4" data-testid="plan-detail">
      {p.status === 'storniert' && <Notice kind="info">Storniert: {p.cancelReason}</Notice>}
      {p.status === 'uebernommen' && <Notice kind="ok">Als Audit übernommen – der Eintrag ist festgehalten.</Notice>}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Titel" value={p.title} disabled={!ed} onCommit={(v) => actP.update(p.id, { title: v })} maxLength={200} />
        <PersonField label="Leitender Auditor" value={p.lead} disabled={!ed} onCommit={(v) => actP.update(p.id, { lead: v })} periodDate={p.start} />
        <TextField label="Auditierte / Ansprechpartner" value={p.auditee} disabled={!ed} onCommit={(v) => actP.update(p.id, { auditee: v })} maxLength={500} />
        <div className="text-sm"><p className="text-xs font-semibold text-slate-600">Termin</p><p className="font-bold text-slate-900" data-testid="plan-term">{termText(p.start, p.end)}</p>{p.movedFrom && <p className="text-xs text-slate-600">{movedBadge(p)}</p>}</div>
      </div>

      <Collapsible title="Auditdichte – wie oft sollte das auditiert werden?" defaultOpen={!!p.basis}>
        <div className="space-y-3">
          <p className="text-sm font-semibold text-slate-900">Empfohlen: {p.recommended ? AUDIT_INTERVAL_LABEL[p.recommended] : '–'}{p.basis?.thin ? ' (Standardwert)' : ''}</p>
          <p className="rounded-2xl bg-slate-50 p-3 text-xs text-slate-700" data-testid="plan-basis">{p.basis?.text ?? 'Noch keine Berechnung.'} {NAME_NOTE}</p>
          {ed && <Btn variant="soft" small onClick={() => actP.refreshDensity(p.id)} data-testid="plan-density-refresh">Neu berechnen</Btn>}
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Eigene Vorgabe (z. B. Kunde oder Management)" value={ov.interval} disabled={!ed} placeholder="– Empfehlung gilt –" options={intervalOptions} onChange={(v) => setOv((x) => ({ ...x, interval: v as AuditInterval | '' }))} />
            {ov.interval && <TextField label={`Grund (mindestens ${MIN_REASON} Zeichen)`} value={ov.reason} disabled={!ed} onChange={(v) => setOv((x) => ({ ...x, reason: v }))} multiline rows={2} />}
          </div>
          {ed && (ov.interval !== (p.override ?? '') || (ov.interval && ov.reason !== p.overrideReason)) && <Btn small onClick={() => actP.setOverride(p.id, ov.interval, ov.reason)} data-testid="plan-override-save">Vorgabe speichern</Btn>}
          {p.override && <p className="text-xs text-slate-700">Eigene Vorgabe: {AUDIT_INTERVAL_LABEL[p.override]} – Grund: „{p.overrideReason}“</p>}
        </div>
      </Collapsible>

      <div className="space-y-2" data-testid="plan-members">
        <p className="text-sm font-bold text-slate-900">Geplantes Team</p>
        {p.members.filter((m) => !m.removed).length === 0 && <p className="text-xs text-slate-600">Noch niemand eingeplant. Fachexperte, Beobachter und Betreuer zählen nicht zur Belastung.</p>}
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
          {p.members.filter((m) => !m.removed).map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2 p-3 text-sm"><span className="font-bold">{m.person}</span><Chip cls="bg-slate-100 text-slate-700">{AUDIT_TEAM_ROLE_LABEL[m.role]}</Chip>
              {ed && <button type="button" aria-label={`${m.person} entfernen`} className="ml-auto min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 p-2 text-slate-700 hover:bg-slate-50" onClick={() => actP.removeMember(p.id, m.id)}><LuX /></button>}</li>
          ))}
        </ul>
        {ed && (
          <div className="grid gap-3 sm:grid-cols-3">
            <PersonField label="Person aufnehmen" value={member.person} onChange={(v) => setMember((x) => ({ ...x, person: v }))} />
            <SelectField label="Rolle" value={member.role} options={TEAM_ROLES.map((x) => ({ value: x, label: AUDIT_TEAM_ROLE_LABEL[x] }))} onChange={(v) => setMember((x) => ({ ...x, role: v as AuditTeamRole }))} />
            <div className="flex items-end"><Btn icon={<LuPlus />} disabled={!member.person.trim()} onClick={() => { if (actP.addMember(p.id, member.person, member.role)) setMember({ person: '', role: member.role }); }} data-testid="plan-member-add">Aufnehmen</Btn></div>
            {memberConf.length > 0 && <div className="sm:col-span-3"><Notice kind="warn">{member.person.trim()}: {conflictText(memberConf)}. Das lässt sich einplanen, beim Start als Audit braucht es dann eine begründete Ausnahme (Freigabe-Recht) oder die Rolle „Betreuer“.</Notice></div>}
          </div>
        )}
      </div>

      {ed && (
        <div className="flex flex-wrap gap-2" data-testid="plan-actions">
          <Btn icon={<LuPlay />} onClick={() => setMode(mode === 'start' ? '' : 'start')} data-testid="plan-start-open">Als Audit starten</Btn>
          <Btn variant="secondary" icon={<LuCalendarClock />} onClick={() => setMode(mode === 'move' ? '' : 'move')} data-testid="plan-move-open">Verschieben</Btn>
          <Btn variant="danger" icon={<LuUndo2 />} onClick={() => setMode(mode === 'cancel' ? '' : 'cancel')} data-testid="plan-cancel-open">Stornieren</Btn>
        </div>
      )}
      {mode === 'move' && ed && (
        <div className="space-y-3 rounded-2xl border border-slate-200 p-3" data-testid="plan-move">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Neuer Beginn" type="date" value={mv.start} onChange={(v) => setMv((x) => ({ ...x, start: v }))} />
            <TextField label="Neues Ende" type="date" value={mv.end} onChange={(v) => setMv((x) => ({ ...x, end: v }))} min={mv.start} />
          </div>
          <TextField label={`Grund (mindestens ${MIN_REASON} Zeichen)`} value={mv.reason} onChange={(v) => setMv((x) => ({ ...x, reason: v }))} multiline rows={2} />
          {clash.length > 0 && <Notice kind="warn">Zeitkonflikt: {clash[0].person} ist dann zeitgleich bei „{clash[0].entry.title}“ ({termText(clash[0].entry.start, clash[0].entry.end)}) eingeplant.</Notice>}
          <div className="flex gap-2"><Btn onClick={() => { if (actP.move(p.id, mv.start, mv.end, mv.reason)) setMode(''); }} data-testid="plan-move-save">Verschieben</Btn><Btn variant="secondary" onClick={() => setMode('')}>Abbrechen</Btn></div>
        </div>
      )}
      {mode === 'cancel' && ed && (
        <div className="space-y-3 rounded-2xl border border-red-200 p-3" data-testid="plan-cancel">
          <TextField label={`Grund für das Stornieren (mindestens ${MIN_REASON} Zeichen)`} value={cx_} onChange={setCx} multiline rows={2} />
          <p className="text-xs text-slate-600">Der Eintrag bleibt mit Grund erhalten und zählt nicht mehr in den Belastungskalender.</p>
          <div className="flex gap-2"><Btn variant="danger" onClick={() => { if (actP.cancel(p.id, cx_)) setMode(''); }} data-testid="plan-cancel-save">Stornieren</Btn><Btn variant="secondary" onClick={() => setMode('')}>Abbrechen</Btn></div>
        </div>
      )}
      {mode === 'start' && ed && (
        <div className="space-y-3 rounded-2xl border border-slate-200 p-3" data-testid="plan-start">
          <p className="text-sm font-bold text-slate-900">Unabhängigkeit vor dem Anlegen</p>
          {!p.lead.trim() && <Notice kind="warn">Für den Start fehlt der Leitende Auditor.</Notice>}
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
            {check.map((r) => (
              <li key={`${r.role}:${r.person}`} className="space-y-2 p-3 text-sm" data-testid="plan-check-row">
                <p><b>{r.person}</b> · {r.role === 'lead' ? 'Leitung' : calRoleLabel(r.role)} · {r.conflicts.length ? <span className="font-semibold text-red-800">Konflikt: {conflictText(r.conflicts)}</span> : <span className="text-emerald-800">unabhängig</span>}</p>
                {r.conflicts.length > 0 && (perm.approve
                  ? <TextField label={`Begründete Ausnahme (mindestens ${MIN_EXCEPTION} Zeichen)`} value={exc[r.role === 'lead' ? 'lead' : r.person] ?? ''} onChange={(v) => setExc((x) => ({ ...x, [r.role === 'lead' ? 'lead' : r.person]: v }))} multiline rows={2} />
                  : <Notice kind="warn">Andere Person wählen oder eine Person mit Freigabe-Recht trägt eine begründete Ausnahme ein.</Notice>)}
              </li>
            ))}
          </ul>
          <div className="flex gap-2"><Btn onClick={startAudit} disabled={busy || !p.lead.trim()} data-testid="plan-start-go">Audit anlegen</Btn><Btn variant="secondary" onClick={() => setMode('')}>Abbrechen</Btn></div>
        </div>
      )}

      <Collapsible title={`Verlauf (${p.events.length})`}>
        <ul className="space-y-1.5 text-xs" data-testid="plan-history">
          {p.events.slice().reverse().map((e) => (
            <li key={e.id}><b>{e.kind === 'angelegt' ? 'Angelegt' : e.kind === 'verschoben' ? 'Verschoben' : e.kind === 'storniert' ? 'Storniert' : 'Als Audit übernommen'}</b> · {fmtDateTime(e.at)} · {e.by || '–'}
              {e.kind === 'verschoben' && e.oldStart && e.newStart ? ` · ${termText(e.oldStart, endOf(e.oldStart, e.oldEnd ?? ''))} → ${termText(e.newStart, endOf(e.newStart, e.newEnd ?? ''))}` : ''}
              {e.reason ? ` · „${e.reason}“` : ''}</li>
          ))}
        </ul>
      </Collapsible>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
function Belastung({ year, entries }: { year: number; entries: CalEntry[] }) {
  const loads = useMemo(() => loadByPerson(entries, year), [entries, year]);
  const counts = useMemo(() => monthCounts(entries, year), [entries, year]);
  const list = entries.filter((e) => e.start.startsWith(String(year)) || e.end.startsWith(String(year))).slice().sort((a, b) => a.start.localeCompare(b.start));
  return (
    <div className="space-y-4" data-testid="plan-last">
      <Card title={`Belastung ${year}: Audit-Tage je Person und Monat`} icon={<LuCalendarRange />}>
        <div className="space-y-3">
          <p className="text-xs text-slate-700" data-testid="plan-last-rule">Gezählt werden Leitung und Co-Auditor an Werktagen (Mo–Fr); jeder Tag zählt einmal, auch bei Überschneidung. Gelb ab {LOAD_YELLOW}, rot ab {LOAD_RED} Audit-Tagen pro Monat. Fachexperte, Beobachter und Betreuer werden angezeigt (Zahl in Klammern), zählen aber nicht. Feiertage sind nicht hinterlegt.</p>
          {loads.length === 0 && <Empty>Noch keine Personen in Plänen oder Audits für {year}.</Empty>}
          {loads.length > 0 && (
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] border-separate border-spacing-1 text-sm" data-testid="plan-last-table">
                <thead><tr><th className="text-left text-xs font-semibold text-slate-500">Person</th>{MONTHS.map((m) => <th key={m} className="text-center text-xs font-semibold text-slate-500">{m}</th>)}<th className="text-center text-xs font-semibold text-slate-500">Summe</th></tr></thead>
                <tbody>
                  {loads.map((l) => (
                    <tr key={l.key} data-testid="plan-last-row">
                      <td className="pr-2 text-sm font-semibold text-slate-900">{l.name}</td>
                      {l.months.map((n, i) => <td key={i} title={`${MONTHS[i]}: ${n} Audit-Tage – ${LOAD_LABEL[l.levels[i]]}`} data-level={l.levels[i]} className={cx('rounded-lg px-1 py-1.5 text-center text-xs font-bold', LVL_CLS[l.levels[i]])}>{n || l.support[i] ? <>{n || '·'}{LVL_WORD[l.levels[i]] && <span className="block text-[11px] font-semibold">{LVL_WORD[l.levels[i]]}</span>}{l.support[i] > 0 && <span className="block text-[11px] font-normal">({l.support[i]})</span>}</> : ''}</td>)}
                      <td className="text-center text-xs font-bold text-slate-700">{yearDays(l)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <ul className="space-y-2 md:hidden" data-testid="plan-last-cards">
            {loads.map((l) => (
              <li key={l.key} className="rounded-2xl border border-slate-200 p-3 text-sm"><p className="font-bold text-slate-900">{l.name} · {yearDays(l)} {yearDays(l) === 1 ? 'Tag' : 'Tage'}</p>
                <p className="mt-1 flex flex-wrap gap-1.5">{l.months.map((n, i) => (n || l.support[i]) ? <span key={i} data-level={l.levels[i]} className={cx('rounded-lg px-2 py-1 text-xs font-bold', LVL_CLS[l.levels[i]])}>{MONTHS[i]} {n}{LVL_WORD[l.levels[i]] ? ` · ${LVL_WORD[l.levels[i]]}` : ''}{l.support[i] ? ` (${l.support[i]})` : ''}</span> : null)}</p></li>
            ))}
          </ul>
          {loads.some((l) => l.conflicts.length) && (
            <div className="space-y-1.5" data-testid="plan-conflicts">
              {loads.filter((l) => l.conflicts.length).map((l) => <Notice key={l.key} kind="warn"><b>{l.name}:</b> {conflictLine(l)}</Notice>)}
            </div>
          )}
          {loads.some((l) => l.weekendEntries.length) && <Notice kind="info">{WEEKEND_NOTE}: {loads.filter((l) => l.weekendEntries.length).map((l) => `${l.name} (${l.weekendEntries.map((e) => e.title).join(', ')})`).join('; ')}.</Notice>}
        </div>
      </Card>
      <Card title="Geplant und echt im Überblick" icon={<LuCalendarClock />}>
        <p className="mb-2 flex flex-wrap gap-1.5 text-[11px] text-slate-600" aria-label="Audits je Monat">{counts.map((c, i) => (c.plan || c.audit) ? <span key={i} className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold">{MONTHS[i]}: {c.audit} echt · {c.plan} geplant</span> : null)}</p>
        {list.length === 0 ? <p className="text-sm text-slate-600">Keine Einträge in {year}.</p> : (
          <ul className="space-y-2" data-testid="plan-entries">
            {list.map((e) => (
              <li key={e.key} className={cx('rounded-2xl border p-3 text-sm', e.source === 'plan' ? 'border-dashed border-brand-300 bg-white' : 'border-slate-300 bg-slate-50')} data-source={e.source}>
                <p className="flex flex-wrap items-center gap-2 font-bold text-slate-900">{e.title}<Chip cls={e.source === 'plan' ? 'bg-brand-50 text-brand-800' : 'bg-slate-200 text-slate-800'}>{e.source === 'plan' ? 'Plan' : `Audit ${e.nr ?? ''}`}</Chip>{e.moved && <Chip cls="bg-amber-100 text-amber-900">verschoben</Chip>}</p>
                <p className="text-xs text-slate-600">{termText(e.start, e.end)}{(isWeekend(e.start) || isWeekend(e.end)) ? ` · ${WEEKEND_NOTE}` : ''}</p>
                <p className="text-xs text-slate-700">{e.persons.map((p) => `${p.name} (${calRoleLabel(p.role)}${p.counts ? '' : ', zählt nicht'})`).join(' · ') || 'noch ohne Personen'}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
