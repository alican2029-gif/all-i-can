import { useMemo, useState, type ReactNode } from 'react';
import { LuArrowLeft, LuCalendarClock, LuCheck, LuCircleCheck, LuClipboardCheck, LuClipboardList, LuFileText, LuGrid3X3, LuLightbulb, LuPlay, LuPlus, LuPrinter, LuSend, LuShieldCheck, LuSparkles, LuTriangleAlert, LuUndo2, LuUsers, LuX } from 'react-icons/lu';
import { AUDIT_EXEC_LABEL, AUDIT_KIND_LABEL, AUDIT_STATUS_LABEL, AUDIT_TEAM_ROLE_LABEL, EVENT_LABEL, EXTERN_LABEL, FINDING_LABEL, RATING_LABEL, type AuditEventType, type AuditExecMode, type AuditFinding, type AuditTeamRole, type AuditKind, type AuditQuestion, type AuditRating, type ExternType, type FindingKind, type QAudit } from '../types';
import { getState, useStore } from '../lib/store';
import { reklamationDefects } from '../lib/officialFiguresLogic';
import { usePerm } from '../lib/perm';
import { go, Link } from '../lib/router';
import { cx, fmtDate, fmtDateTime, addDays, todayISO } from '../lib/util';
import { plural } from '../lib/plural';
import { toast } from '../lib/toast';
import { savedNr, trackNr, useNrPending } from '../lib/db/adapter';
import { useActionLock } from '../components/useActionLock';
import { actA, teamCtx } from '../lib/auditStore';
import { EXEC_CONF_TEXT, INDEPENDENCE_LABEL, MIN_EXCEPTION, ROLE_HINT, TEAM_ROLES, conflictText, conflictsFor, execLine, execNeedsConfirm, safeHttpLink, teamRows, type Independence, type TeamRow } from '../lib/auditTeamLogic';
import { AREAS, CHAPTERS, GUIDE, PREP_TIPS, SYSTEM_COUNT, areaCounts, departmentSheet, processQuestions, productQuestions, systemQuestions } from '../lib/auditCatalog';
import { AUDIT_AMPEL, GRADE_TEXT, auditOrphan, auditableProcs, chapterTitle, coverage, procOfAudit, daysUntil, evidenceFor, findingDraft, measureDraft, previousFindings, reportBlockers, score, timeline, yearOf } from '../lib/auditLogic';
import { personKey } from '../lib/tasks';
import { Redirect } from '../components/Redirect';
import { ToolFrame } from '../components/ToolFrame';
import { PrintDoc } from '../components/PrintDoc';
import { PersonField } from '../components/PersonField';
import { Ampel, Btn, Card, Empty, LockBanner, Notice, SelectField, Stat, TextField } from '../components/ui';
import { SupplierPicker } from '../components/SupplierPicker';
import { isSupplierAudit } from '../lib/supplierAudit';
import { checklistOf, resolveSupplier } from '../lib/suppliers';
import { Jahresplan } from './AuditJahresplan';

const STEPS: [string, string, string] = [
  'Interne Audits nach ISO 9001:2026 (Systemaudit), Prozess- und Produktaudits sowie externe Audits (Zertifizierung, Kunde) planen, durchführen und dokumentieren – mit Mehrjahres-Auditprogramm und allen Terminen (Rezertifizierung, Kundenaudits, Reklamationsfristen).',
  'Audit anlegen (Art, Termin, Auditor, Umfang) – die App stellt die Fragen aus dem Katalog zusammen. Je Frage bewerten (konform / Verbesserungspotenzial / Neben- / Hauptabweichung) und den Nachweis notieren. Abweichungen bekommen Ursache, Maßnahme, Verantwortlichen und Frist.',
  'Abweichungen werden automatisch zu Feststellungen, Maßnahmen landen im Maßnahmen-Cockpit und in „Meine Aufgaben“ der Verantwortlichen. Der Bericht entsteht automatisch, die QM-Leitung gibt ihn frei (SHA-256), das Auditprogramm zeigt die Abdeckung über die Jahre.',
];
/** Hinweis zum Geräte-Diktat (Tastatur-Mikrofon des Geräts; die App nimmt kein Audio auf) */
const DICTATE_TIP = 'Tipp: Sie können per Tastatur-Mikrofon diktieren. Bitte keine Personennamen oder Kundendaten diktieren und Text vor dem Speichern prüfen.';
const KIND_ICON: Record<AuditKind, string> = { system: 'ISO', prozess: 'PRZ', produkt: 'PRD', extern: 'EXT' };
const RATING_CLS: Record<Exclude<AuditRating, ''>, string> = { ok: 'border-emerald-600 bg-emerald-700 text-white', vp: 'border-sky-600 bg-sky-700 text-white', neben: 'border-amber-500 bg-amber-500 text-amber-950', haupt: 'border-red-600 bg-red-600 text-white', na: 'border-slate-500 bg-slate-500 text-white' };
const FIND_CLS: Record<FindingKind, string> = { haupt: 'bg-red-600 text-white', neben: 'bg-amber-500 text-amber-950', vp: 'bg-sky-700 text-white', positiv: 'bg-emerald-700 text-white' };

const TERMINE_STEPS: [string, string, string] = [
  'Alle festen Termine und Fristen des Managementsystems an einem Ort: Rezertifizierung und Überwachungsaudit, Umstellung ISO 9001:2026, Kundenaudits, Reklamationsfristen der Kunden (z. B. 8D bis D4) und die Managementbewertung.',
  'Art, Datum/Frist, Titel und Verantwortliche Person eintragen – bei Reklamationsfristen mit dem 8D-Report verknüpfen. Geplante interne Audits erscheinen automatisch.',
  'Der Countdown zeigt, was überschritten (rot) oder in 14 Tagen fällig (gelb) ist. Jeder Termin landet in „Meine Aufgaben“ der Verantwortlichen; die Freigabe der Managementbewertung hakt ihren Termin selbst ab. Alles im Audit-Trail.',
];

/** Vorbelegung für „Neues Audit“ aus KI-Vorschlägen (Auditprogramm-Lücken) */
let draftChapters: string[] | null = null;
/** Vorbelegung „Lieferantenaudit planen“ aus der Lieferanten-Akte (AP 3e) */
let draftSupplier: { id: string; name: string } | null = null;
export function planSupplierAudit(id: string, name: string) { draftSupplier = { id, name }; draftChapters = null; go('/audit/neu'); }

export function AuditPage({ param }: { param?: string }) {
  if (!param) return <Cockpit />;
  if (param === 'programm') return <Programm />;
  if (param === 'jahresplan') return <Jahresplan tabs={<Tabs cur="jahresplan" />} />;
  if (param === 'termine') return <Redirect to="/termine" />;
  if (param === 'katalog') return <Katalog />;
  if (param === 'neu') return <NewAudit />;
  return <AuditDetail id={param} />;
}

function Tabs({ cur }: { cur: string }) {
  const t: [string, string, ReactNode][] = [['', 'Übersicht', <LuShieldCheck key="a" />], ['programm', 'Auditprogramm', <LuGrid3X3 key="b" />], ['jahresplan', 'Jahresplan', <LuCalendarClock key="c" />], ['katalog', 'Fragen & Leitfaden', <LuLightbulb key="d" />]];
  return (
    <nav className="no-print -mt-1 flex flex-wrap gap-1.5" aria-label="Audit-Bereiche" data-testid="audit-tabs">
      {t.map(([k, l, i]) => <Link key={k} to={`/audit${k ? '/' + k : ''}`} className={cx('inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-semibold', cur === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-brand-400')}>{i}{l}</Link>)}
    </nav>
  );
}

// =====================================================================================================
// Übersicht
// =====================================================================================================
function Cockpit() {
  const perm = usePerm();
  const s = useStore((x) => x);
  const Y = new Date().getFullYear();
  const [kind, setKind] = useState<AuditKind | ''>('');
  const [year, setYear] = useState<number | 0>(Y);
  const visible = s.audits.filter((a) => !perm.seeOnlyReleased || a.status === 'abgeschlossen');
  const list = visible.filter((a) => (!kind || a.kind === kind) && (!year || yearOf(a) === year)).sort((a, b) => a.date.localeCompare(b.date));
  const thisYear = visible.filter((a) => yearOf(a) === Y);
  const openF = s.audits.flatMap((a) => a.findings.filter((f) => !f.closedAt && (f.kind === 'haupt' || f.kind === 'neben')).map((f) => ({ a, f })));
  const auditM = s.measures.filter((m) => m.refType === 'audit' && !m.done);
  const lateM = auditM.filter((m) => m.due < todayISO());
  const tl = timeline(s).filter((t) => !t.done);
  const rez = s.auditEvents.filter((e) => e.type === 'rezertifizierung' && !e.done).sort((a, b) => a.date.localeCompare(b.date))[0];
  const ext = tl.filter((t) => ['rezertifizierung', 'ueberwachung', 'kundenaudit', 'reklamation'].includes(t.kind))[0];
  const years = Array.from(new Set(s.audits.map(yearOf))).sort();

  return (
    <ToolFrame title="Audits" icon={<LuShieldCheck />} subtitle="Systemaudit ISO 9001:2026 · Prozessaudit · Produktaudit · externe Audits · Auditprogramm" steps={STEPS}
      status={lateM.length || tl.some((t) => t.date < todayISO()) ? 'offen' : openF.length ? 'in_arbeit' : 'freigegeben'} statusLabel={lateM.length ? `${plural(lateM.length, 'Maßnahme', 'Maßnahmen')} überfällig` : openF.length ? `${plural(openF.length, 'Feststellung', 'Feststellungen')} offen` : 'Alles im Plan'}
      onExport={() => window.print()} headerExtra={perm.editAudit && <Btn icon={<LuPlus />} onClick={() => { draftChapters = null; go('/audit/neu'); }} data-testid="audit-new">Neues Audit</Btn>}
      ai={<PlanningAi />}
      audit={{ type: 'qaudit', id: '*' }}
    >
      <Tabs cur="" />
      {rez && (
        <div className="flex flex-wrap items-center gap-4 rounded-3xl border-2 border-brand-300 bg-gradient-to-r from-brand-50 to-white px-5 py-4" data-testid="rezert">
          <div className="text-center"><div className="text-4xl font-extrabold text-brand-700">{daysUntil(rez.date)}</div><div className="text-[11px] font-bold uppercase text-slate-500">Tage</div></div>
          <div className="min-w-0 flex-1"><div className="text-xs font-bold uppercase tracking-wide text-brand-700">Nächste Rezertifizierung</div><div className="font-semibold text-slate-900">{rez.title}</div><div className="text-xs text-slate-600">{fmtDate(rez.date)} · verantwortlich {rez.owner}{rez.note ? ` · ${rez.note}` : ''}</div></div>
          <Link to="/audit/programm" className="text-sm font-semibold text-brand-700 hover:underline">Abdeckung prüfen →</Link>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={`Audits ${Y}`} value={thisYear.length} sub={`${thisYear.filter((a) => a.status === 'abgeschlossen').length} abgeschlossen · ${thisYear.filter((a) => a.status !== 'abgeschlossen').length} offen`} to="/audit/programm" />
        <Stat label="Offene Abweichungen" value={openF.length} tone={openF.some((x) => x.f.kind === 'haupt') ? 'red' : openF.length ? 'amber' : 'green'} sub={`${openF.filter((x) => x.f.kind === 'haupt').length} Haupt · ${openF.filter((x) => x.f.kind === 'neben').length} Neben`} />
        <Stat label="Audit-Maßnahmen überfällig" value={lateM.length} tone={lateM.length ? 'red' : 'green'} sub={`${auditM.length} offen im Cockpit`} to="/capa" />
        <Stat label="Nächster externer Termin" value={ext ? `${daysUntil(ext.date)} T` : '–'} tone={ext && daysUntil(ext.date) < 0 ? 'red' : ext && daysUntil(ext.date) <= 7 ? 'amber' : 'plain'} sub={ext ? ext.title : 'keiner geplant'} to="/termine" />
      </div>

      <Card title="Nächste Termine" icon={<LuCalendarClock />} right={<Link to="/termine" className="text-xs font-semibold text-brand-700 hover:underline">Alle Termine →</Link>}>
        <ul className="space-y-1.5 text-sm" data-testid="next-dates">
          {tl.filter((t) => daysUntil(t.date) <= 60).slice(0, 7).map((t) => { const d = daysUntil(t.date); return (
            <li key={t.id} className="flex flex-wrap items-center gap-2">
              <span className={cx('w-20 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] font-bold', d < 0 ? 'bg-red-600 text-white' : d <= 7 ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700')}>{d < 0 ? `${-d} T über` : d === 0 ? 'heute' : `in ${d} T`}</span>
              <span className="text-xs text-slate-500">{fmtDate(t.date)}</span>
              <Link to={t.to} className="min-w-0 flex-1 truncate font-medium text-slate-800 hover:underline">{t.title}</Link>
              <span className="text-xs text-slate-500">{t.owner}</span>
            </li>
          ); })}
          {tl.filter((t) => daysUntil(t.date) <= 60).length === 0 && <li className="text-slate-500">Keine Termine in den nächsten 60 Tagen.</li>}
        </ul>
      </Card>

      <Card>
        <div className="no-print mb-3 flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Auditart">
            {(['', 'system', 'prozess', 'produkt', 'extern'] as const).map((k) => <button key={k} type="button" onClick={() => setKind(k)} className={cx('rounded-full border px-3 py-1.5 text-xs font-bold', kind === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{k ? AUDIT_KIND_LABEL[k].replace(' ISO 9001:2026', '') : 'Alle'}</button>)}
          </div>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Jahr" className="ml-auto rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"><option value={0}>Alle Jahre</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
        </div>
        {list.length === 0 ? <Empty>Keine Audits in dieser Ansicht.</Empty> : (
          <ul className="space-y-2" data-testid="audit-list">
            {list.map((a) => { const sc = score(a); const op = a.findings.filter((f) => !f.closedAt && f.kind !== 'positiv' && f.kind !== 'vp').length; return (
              <li key={a.id} data-audit={a.nr} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 transition hover:border-brand-300">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-[10px] font-extrabold text-brand-800">{KIND_ICON[a.kind]}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]"><Link to={`/audit/${a.id}`} className="font-bold text-brand-700 hover:underline">{a.nr}</Link><span className="text-slate-500">{a.kind === 'extern' ? EXTERN_LABEL[a.externType ?? 'kunde'] : AUDIT_KIND_LABEL[a.kind]}</span><span className="text-slate-500">· {fmtDate(a.date)} · {a.lead}</span></div>
                  <Link to={`/audit/${a.id}`} className="block truncate text-sm font-semibold text-slate-900 hover:underline">{a.title}</Link>
                </div>
                <div className="text-right text-xs">{sc.pct !== null && <div className="font-bold text-slate-800">{sc.pct} %{a.kind !== 'extern' ? ` · ${sc.grade}` : ''}</div>}<div className="text-slate-500">{plural(a.findings.length, 'Feststellung', 'Feststellungen')}{op ? ` · ${op} offen` : ''}</div></div>
                <Ampel status={AUDIT_AMPEL[a.status]} label={AUDIT_STATUS_LABEL[a.status]} />
              </li>
            ); })}
          </ul>
        )}
      </Card>

      {openF.length > 0 && (
        <Card title="Offene Abweichungen aus allen Audits" icon={<LuTriangleAlert />}>
          <ul className="space-y-1.5 text-sm" data-testid="open-findings">
            {openF.map(({ a, f }) => { const m = f.measureId ? s.measures.find((x) => x.id === f.measureId) : undefined; return (
              <li key={f.id} className="flex flex-wrap items-center gap-2"><span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold', FIND_CLS[f.kind])}>{FINDING_LABEL[f.kind]}</span><Link to={`/audit/${a.id}`} className="font-semibold text-brand-700 hover:underline">{f.nr}</Link><span className="min-w-0 flex-1 truncate">{f.text}</span><span className={cx('text-xs', m && !m.done && m.due < todayISO() ? 'font-bold text-red-700' : 'text-slate-500')}>{m ? `${m.owner} · ${fmtDate(m.due)}${m.done ? ' · Maßnahme erledigt → Wirksamkeit prüfen' : ''}` : 'Maßnahme fehlt'}</span></li>
            ); })}
          </ul>
        </Card>
      )}
    </ToolFrame>
  );
}

/** Rechte Spalte: KI-Auditplanung – Lücken im 3-Jahres-Zyklus, neue 2026-Themen */
function PlanningAi() {
  const s = useStore((x) => x);
  const perm = usePerm();
  const Y = new Date().getFullYear();
  const gaps = coverage(s.audits, [Y - 2, Y - 1, Y, Y + 1], 'system').filter((r) => r.gap).map((r) => r.row);
  const pGaps = coverage(s.audits, [Y - 2, Y - 1, Y, Y + 1], 'prozess', [], s.mapProcesses).filter((r) => r.gap).map((r) => r.label);
  const new26 = systemQuestions([]).filter((q) => q.new2026).map((q) => q.ref);
  const notYet = Array.from(new Set(new26)).filter((ref) => !s.audits.some((a) => a.kind === 'system' && yearOf(a) >= Y && a.chapters.some((c) => ref === c || ref.startsWith(c + '.'))));
  return (
    <Card tone="ai" title="KI-Assistent: Auditplanung" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
      <p className="mb-3 text-xs text-slate-600">Prüft das Auditprogramm gegen den 3-Jahres-Zertifizierungszyklus – Vorschläge werden erst nach deinem Klick zum Audit-Entwurf.</p>
      <div className="space-y-3 text-xs" data-testid="plan-ai">
        <div className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2.5">
          <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-900">KI-Vorschlag (ungeprüft)</span>
          <p className="mt-1"><b>Normkapitel ohne Audit im Zyklus:</b> {gaps.length ? gaps.join(', ') : 'keine – vollständig abgedeckt'}</p>
          {gaps.length > 0 && perm.editAudit && <Btn small variant="success" className="mt-1.5" icon={<LuCheck />} onClick={() => { draftChapters = gaps; go('/audit/neu'); }} data-testid="plan-gaps">Prüfen &amp; als Audit planen</Btn>}
        </div>
        {pGaps.length > 0 && <div className="rounded-xl border border-slate-200 bg-white p-2.5"><b>Prozesse ohne Prozessaudit im Zyklus:</b> {pGaps.join(', ')}</div>}
        {notYet.length > 0 && (
          <div className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2.5">
            <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-900">KI-Vorschlag (ungeprüft)</span>
            <p className="mt-1"><b>Neue Schwerpunkte ISO 9001:2026 noch nicht intern auditiert:</b> {notYet.join(', ')} – vor dem Umstellungs-/Rezertifizierungsaudit abdecken.</p>
            {perm.editAudit && <Btn small variant="success" className="mt-1.5" icon={<LuCheck />} onClick={() => { draftChapters = notYet; go('/audit/neu'); }}>Prüfen &amp; als Audit planen</Btn>}
          </div>
        )}
      </div>
    </Card>
  );
}

// =====================================================================================================
// Auditprogramm (Mehrjahresmatrix)
// =====================================================================================================
function Programm() {
  const s = useStore((x) => x);
  const Y = new Date().getFullYear();
  const [kind, setKind] = useState<'system' | 'prozess' | 'produkt'>('system');
  const years = [Y - 2, Y - 1, Y, Y + 1];
  const groups = Array.from(new Set([...s.audits.filter((a) => a.kind === 'produkt').map((a) => a.productGroup ?? ''), ...reklamationDefects(s).map((d) => d.productGroup ?? '')])).filter(Boolean).sort();
  const rows = coverage(s.audits, years, kind, groups, s.mapProcesses);
  const gaps = rows.filter((r) => r.gap);
  const gName = (c: string) => s.productGroups.find((g) => g.code === c)?.name ?? c;
  return (
    <ToolFrame title="Auditprogramm" icon={<LuGrid3X3 />} subtitle="Abdeckung von Normkapiteln, Prozessen und Produkten über die Jahre (3-Jahres-Zertifizierungszyklus)" steps={STEPS} onExport={() => window.print()}
      status={gaps.length ? 'offen' : 'freigegeben'} statusLabel={gaps.length ? `${gaps.length} Lücken im Zyklus` : 'Zyklus abgedeckt'} ai={<PlanningAi />}>
      <Tabs cur="programm" />
      <Card>
        <div className="no-print mb-3 flex flex-wrap items-center gap-1.5">
          {(['system', 'prozess', 'produkt'] as const).map((k) => <button key={k} type="button" onClick={() => setKind(k)} className={cx('rounded-full border px-3 py-1.5 text-xs font-bold', kind === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{k === 'system' ? 'Normkapitel ISO 9001:2026' : k === 'prozess' ? 'Prozesse' : 'Produktgruppen'}</button>)}
          <span className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-slate-600"><span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-emerald-500" />auditiert</span><span className="flex items-center gap-1"><span className="h-3 w-3 rounded border-2 border-brand-500" />geplant</span><span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-red-100 ring-1 ring-red-300" />Lücke im Zyklus</span></span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-separate border-spacing-1 text-sm" data-testid="program-matrix">
            <thead><tr><th className="text-left text-xs font-semibold text-slate-500">{kind === 'system' ? 'Kapitel' : kind === 'prozess' ? 'Prozess' : 'Produktgruppe'}</th>{years.map((y) => <th key={y} className={cx('w-24 text-center text-xs font-bold', y === Y ? 'text-brand-700' : 'text-slate-500')}>{y}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => [
                kind === 'system' && (i === 0 || rows[i - 1].chapter !== r.chapter) && <tr key={'h' + r.chapter}><td colSpan={5} className="pt-2 text-xs font-bold uppercase tracking-wide text-slate-500">{r.chapter} · {chapterTitle(r.chapter)}</td></tr>,
                <tr key={r.row} data-gap={r.gap ? '1' : undefined} data-orphan={r.orphan ? '1' : undefined}>
                  <td className={cx('rounded-lg px-2 py-1 font-medium', r.gap ? 'bg-red-50 text-red-800' : r.orphan ? 'text-slate-400' : 'text-slate-800')}>{kind === 'produkt' ? `${r.row} · ${gName(r.row)}` : r.label}{r.gap && <span className="ml-2 text-[10px] font-bold uppercase">Lücke</span>}{r.orphan && <span className="ml-2 text-[10px] font-semibold">nicht mehr in der Landkarte</span>}</td>
                  {years.map((y) => { const c = r.cells[y]; return (
                    <td key={y} className={cx('h-8 rounded-lg text-center text-[10.5px] font-bold', c.state === 'done' ? 'bg-emerald-700 text-white' : c.state === 'planned' ? 'border-2 border-brand-500 text-brand-700' : 'bg-slate-50')}>
                      {c.audits.map((a) => <Link key={a.id} to={`/audit/${a.id}`} className="block hover:underline" title={a.title}>{a.nr.slice(-3)}</Link>)}
                    </td>
                  ); })}
                </tr>,
              ])}
            </tbody>
          </table>
        </div>
        {kind === 'prozess' && <p className="mt-3 text-xs text-slate-500">Zeilen = aktive Prozesse der <Link to="/struktur" className="text-brand-700 underline">Prozesslandkarte</Link>. Grau: ältere Audits, deren Prozess nicht mehr in der Landkarte steht – sie zählen nicht als Lücke.{!auditableProcs(s.mapProcesses).length && <b className="text-amber-800"> Noch keine Prozesse in der Landkarte angelegt.</b>}</p>}
        {kind === 'system' && <p className="mt-3 text-xs text-slate-500">Basis: {SYSTEM_COUNT} Leitfragen in {CHAPTERS.length} Kapiteln. Ein Kapitel gilt als abgedeckt, wenn es im Audit-Umfang lag oder Fragen dazu bewertet wurden. Externe Audits mit Kapitelbezug zählen mit.</p>}
      </Card>
    </ToolFrame>
  );
}

// =====================================================================================================
// Termine
// =====================================================================================================
export function TerminePage() {
  const perm = usePerm();
  const s = useStore((x) => x);
  const tl = timeline(s);
  const [f, setF] = useState({ type: 'kundenaudit' as AuditEventType, title: '', date: addDays(30), owner: '', note: '', reportId: '' });
  const reports = s.reports;
  const add = () => {
    if (f.title.trim().length < 4 || !f.date || !f.owner.trim()) { toast('Titel, Datum und Verantwortlichen angeben.', 'warn'); return; }
    actA.addEvent({ type: f.type, title: f.title.trim(), date: f.date, owner: f.owner.trim(), note: f.note.trim(), reportId: f.reportId || null, auditId: null });
    setF({ ...f, title: '', note: '', reportId: '' });
    toast('Termin angelegt – erscheint in „Meine Aufgaben“ des Verantwortlichen.');
  };
  const open = tl.filter((t) => !t.done);
  const done = tl.filter((t) => t.done);
  return (
    <ToolFrame title="Termine & Fristen" icon={<LuCalendarClock />} subtitle="Rezertifizierung, Überwachung, Umstellung ISO 9001:2026, Kundenaudits, Reklamationsfristen, Managementbewertung" steps={TERMINE_STEPS} onExport={() => window.print()}
      status={open.some((t) => t.date < todayISO()) ? 'offen' : 'in_arbeit'} statusLabel={`${open.filter((t) => t.date < todayISO()).length} überschritten`} audit={{ type: 'qaudit', id: 'termine' }}>
      <Card title="Offene Termine" icon={<LuCalendarClock />}>
        <ul className="space-y-2" data-testid="events">
          {open.map((t) => { const d = daysUntil(t.date); const e = s.auditEvents.find((x) => x.id === t.id); return (
            <li key={t.id} className={cx('flex flex-wrap items-center gap-3 rounded-2xl border p-3', d < 0 ? 'border-red-300 bg-red-50/50' : d <= 14 ? 'border-amber-200 bg-amber-50/40' : 'border-slate-200 bg-white')}>
              <div className="w-16 shrink-0 text-center"><div className={cx('text-xl font-extrabold', d < 0 ? 'text-red-700' : 'text-slate-900')}>{d < 0 ? -d : d}</div><div className="text-[10px] font-bold uppercase text-slate-500">{d < 0 ? 'T über' : 'Tage'}</div></div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{t.kind === 'audit' ? 'Internes Audit' : EVENT_LABEL[t.kind as AuditEventType]} · {fmtDate(t.date)}</div>
                <Link to={t.to} className="font-semibold text-slate-900 hover:underline">{t.title}</Link>
                <div className="text-xs text-slate-500">{t.owner}{e?.note ? ` · ${e.note}` : ''}{e?.reportId ? ' · verknüpft mit 8D' : ''}</div>
              </div>
              {!t.auto && <Btn small variant="success" icon={<LuCheck />} disabled={!perm.editAudit} onClick={() => actA.toggleEvent(t.id)}>Erledigt</Btn>}
            </li>
          ); })}
        </ul>
      </Card>
      {perm.editAudit && (
        <Card title="Termin anlegen" icon={<LuPlus />}>
          <div className="grid gap-3 sm:grid-cols-2" data-testid="event-form">
            <SelectField label="Art" required value={f.type} options={(Object.keys(EVENT_LABEL) as AuditEventType[]).map((k) => ({ value: k, label: EVENT_LABEL[k] }))} onChange={(v) => setF({ ...f, type: (v || 'sonstiges') as AuditEventType })} />
            <TextField label="Datum / Frist" type="date" required value={f.date} onChange={(v) => setF({ ...f, date: v })} />
            <TextField label="Titel" required value={f.title} onChange={(v) => setF({ ...f, title: v })} placeholder={f.type === 'reklamation' ? 'z. B. Kunde X: 8D-Bericht D1–D4' : 'z. B. Kundenaudit Firma X'} />
            <PersonField label="Verantwortlich" required value={f.owner} onChange={(v) => setF({ ...f, owner: v })} periodDate={f.date} />
            {f.type === 'reklamation' && <SelectField label="Verknüpfter 8D-Report" value={f.reportId} options={reports.map((r) => ({ value: r.id, label: `${r.nr} · ${r.title || r.d1Partner}` }))} onChange={(v) => setF({ ...f, reportId: v })} placeholder="– keiner –" />}
            <TextField label="Notiz" value={f.note} onChange={(v) => setF({ ...f, note: v })} />
          </div>
          <Btn className="mt-3" icon={<LuPlus />} onClick={add}>Termin anlegen</Btn>
        </Card>
      )}
      {done.length > 0 && <Card title="Erledigte Termine" icon={<LuCircleCheck />}><ul className="space-y-1 text-sm text-slate-600">{done.map((t) => <li key={t.id}>{fmtDate(t.date)} · {t.title} {perm.editAudit && <button type="button" className="ml-2 text-xs text-brand-700 underline" onClick={() => actA.toggleEvent(t.id)}>wieder öffnen</button>}</li>)}</ul></Card>}
    </ToolFrame>
  );
}

// =====================================================================================================
// Fragenkatalog & Leitfaden
// =====================================================================================================
function Katalog() {
  const [kind, setKind] = useState<'system' | 'prozess' | 'produkt'>('system');
  const [ch, setCh] = useState('');
  const [area, setArea] = useState('');
  const [only26, setOnly26] = useState(false);
  const [view, setView] = useState<'auditor' | 'abteilung'>('auditor');
  const [dept, setDept] = useState<string>(AREAS[0]);
  const counts = useMemo(() => areaCounts(), []);
  const sheet = departmentSheet(dept);
  const qs = kind === 'system' ? systemQuestions(ch ? [ch] : [], area || undefined).filter((q) => !only26 || q.new2026) : kind === 'prozess' ? processQuestions() : productQuestions();
  return (
    <ToolFrame title="Fragen & Leitfaden" icon={<LuLightbulb />} subtitle="Leitfragen je Normkapitel und Bereich, Hilfestellung für Auditoren" steps={STEPS} onExport={() => window.print()} exportLabel="Checkliste drucken">
      <Tabs cur="katalog" />
      <div className="no-print flex flex-wrap gap-1.5" role="tablist" aria-label="Sicht">
        {([['auditor', 'Sicht für Auditoren'], ['abteilung', 'Sicht für Abteilungen (Vorbereitungsblatt)']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} data-testid={`katalog-view-${k}`} className={cx('rounded-full border px-3 py-1.5 text-xs font-bold', view === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{l}</button>)}
      </div>
      {view === 'abteilung' ? (
        <Card title={`Vorbereitungsblatt: ${dept}`} icon={<LuClipboardList />}>
          <div className="no-print mb-3 flex flex-wrap items-center gap-2">
            <label className="text-xs font-semibold text-slate-700">Abteilung <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Abteilung" data-testid="dept-select" className="ml-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">{AREAS.map((a) => <option key={a} value={a}>{a} ({counts[a]})</option>)}</select></label>
            <span className="text-xs text-slate-600">Was wird in dieser Abteilung gefragt – und was sollte bereitliegen?</span>
          </div>
          <div className="avoid-break mb-4 rounded-2xl border border-brand-200 bg-brand-50 p-4" data-testid="prep-tips">
            <h3 className="mb-1.5 text-sm font-bold text-slate-900">So bereiten Sie sich vor</h3>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-800">{PREP_TIPS.map((t) => <li key={t}>{t}</li>)}</ol>
          </div>
          <p className="mb-2 hidden text-xs print:block">Bereich: <b>{dept}</b> · Audit-Termin: ____________ · Ansprechpartner: ____________________</p>
          {sheet.chapters.length ? sheet.chapters.map((c) => (
            <section key={c.ch} className="mb-4" data-testid={`prep-ch-${c.ch}`}>
              <h3 className="mb-1 text-sm font-bold text-slate-900">{c.ch} {c.title}</h3>
              <table className="w-full border-collapse text-sm"><thead><tr className="text-left text-xs text-slate-700"><th className="w-14 border border-slate-300 px-2 py-1">Punkt</th><th className="border border-slate-300 px-2 py-1">Das wird gefragt</th><th className="w-2/5 border border-slate-300 px-2 py-1">Das wird gern gezeigt</th><th className="w-12 border border-slate-300 px-2 py-1">Bereit</th></tr></thead>
                <tbody>{c.items.map((q) => <tr key={q.id} className="avoid-break align-top"><td className="border border-slate-300 px-2 py-1 font-bold">{q.ref}</td><td className="border border-slate-300 px-2 py-1">{q.text}</td><td className="border border-slate-300 px-2 py-1 text-slate-800">{q.evidence}</td><td className="border border-slate-300 px-2 py-1 text-center">☐</td></tr>)}</tbody></table>
            </section>
          )) : <Empty>Für diese Abteilung sind keine Fragen hinterlegt.</Empty>}
          <p className="mt-2 text-[11px] text-slate-600">Dieselben Fragen wie im Systemaudit – kein eigener Katalog. Die Hinweise für Auditoren sehen Sie in der Sicht für Auditoren.</p>
        </Card>
      ) : <>
      <Card title="Auditor-Leitfaden" icon={<LuClipboardCheck />}>
        <div className="grid gap-4 md:grid-cols-2">{GUIDE.map((g) => <div key={g.phase}><h3 className="mb-1 text-sm font-bold text-slate-900">{g.phase}</h3><ul className="list-disc space-y-0.5 pl-5 text-sm text-slate-700">{g.items.map((i) => <li key={i}>{i}</li>)}</ul></div>)}</div>
      </Card>
      <Card>
        <div className="no-print mb-3 flex flex-wrap items-center gap-2">
          {(['system', 'prozess', 'produkt'] as const).map((k) => <button key={k} type="button" onClick={() => setKind(k)} className={cx('rounded-full border px-3 py-1.5 text-xs font-bold', kind === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{k === 'system' ? 'Systemaudit ISO 9001:2026' : k === 'prozess' ? 'Prozessaudit' : 'Produktaudit'}</button>)}
          {kind === 'system' && <>
            <select value={ch} onChange={(e) => setCh(e.target.value)} aria-label="Kapitel" className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"><option value="">Alle Kapitel</option>{CHAPTERS.map((c) => <option key={c.ch} value={c.ch}>{c.ch} {c.title}</option>)}</select>
            <select value={area} onChange={(e) => setArea(e.target.value)} aria-label="Bereich" className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"><option value="">Alle Bereiche</option>{AREAS.map((a) => <option key={a}>{a}</option>)}</select>
            <label className="flex items-center gap-1.5 text-xs font-semibold"><input type="checkbox" checked={only26} onChange={(e) => setOnly26(e.target.checked)} data-testid="only26" /> nur neu in 2026</label>
          </>}
          <span className="ml-auto text-xs text-slate-500">{qs.length} Fragen</span>
        </div>
        <ol className="space-y-2" data-testid="catalog">{qs.map((q) => <li key={q.id} className="avoid-break rounded-xl border border-slate-200 p-3 text-sm"><div className="flex flex-wrap items-center gap-1.5"><span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10.5px] font-bold text-white">{q.ref}</span>{q.new2026 && <span className="rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold text-white">NEU 2026</span>}{q.areas.length > 0 && <span className="text-[11px] text-slate-500">{q.areas.length === AREAS.length ? 'alle Bereiche' : q.areas.join(' · ')}</span>}</div><div className="mt-1 font-semibold text-slate-900">{q.text}</div><div className="mt-0.5 text-xs text-slate-600"><b>Worauf achten:</b> {q.hint}</div>{q.evidence && <div className="text-xs text-slate-500"><b>Typische Nachweise:</b> {q.evidence}</div>}</li>)}</ol>
        <p className="mt-3 text-[11px] text-slate-500">Eigene Leitfragen, keine Wiedergabe des Normtexts. Kapitelstruktur ISO 9001:2026 (veröffentlicht 16.09.2026). Prozess- und Produktaudit angelehnt an die Logik von VDA 6.3 / 6.5 – für Kundenaudits nach VDA bitte den Original-Fragenkatalog verwenden.</p>
      </Card>
      </>}
    </ToolFrame>
  );
}

// =====================================================================================================
// Auditteam & Durchführung (Paket 2.4a): Rollen je Person, Unabhängigkeit, Ausnahme, Durchführungsart
// =====================================================================================================
const INDEP_CLS: Record<Independence, string> = {
  ok: 'bg-emerald-100 text-emerald-900', hinweis: 'bg-sky-100 text-sky-900', ausnahme: 'bg-amber-100 text-amber-900', selbst: 'bg-amber-200 text-amber-950', konflikt: 'bg-red-100 text-red-800',
};
function IndepChip({ r }: { r: TeamRow }) {
  return <span data-testid={`indep-${r.status}`} className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold', INDEP_CLS[r.status])}>{INDEPENDENCE_LABEL[r.status]}</span>;
}

function TeamCard({ a }: { a: QAudit }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const rows = teamRows(a, teamCtx(s));
  const frozen = a.status === 'bericht' || a.status === 'abgeschlossen';
  const ed = perm.editAudit && !frozen;
  const [person, setPerson] = useState('');
  const [role, setRole] = useState<AuditTeamRole>('co_auditor');
  const [reason, setReason] = useState('');
  const [exFor, setExFor] = useState<string | null>(null);
  const [exText, setExText] = useState('');
  const typedConflicts = person.trim() && role !== 'betreuer' ? conflictsFor(person, { processId: a.processId, auditee: a.auditee, findings: a.findings }, teamCtx(s)) : [];
  const add = () => { if (actA.addMember(a.id, person, role, typedConflicts.length ? reason : '')) { setPerson(''); setReason(''); } };
  const exec = a.exec;
  const setE = (patch: Parameters<typeof actA.setExec>[1]) => actA.setExec(a.id, patch);
  const legacy = a.teamRules === false;
  return (
    <Card title="Auditteam & Durchführung" icon={<LuUsers />} id="auditteam">
      <div className="space-y-3">
        {frozen && <Notice kind="info">{a.status === 'abgeschlossen' ? 'Freigegeben – Team und Durchführung sind festgehalten.' : 'Der Bericht ist eingereicht – Team, Leitung und Durchführung sind gesperrt. Zum Ändern den Bericht zuerst zurückgeben.'}</Notice>}
        {legacy && <p className="text-xs text-slate-600">Dieses Audit ist vor den Teamrollen entstanden: Rollen sind freiwillig, alte Angaben bleiben unverändert.</p>}
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200" data-testid="team-list">
          {rows.length === 0 && <li className="p-3 text-sm text-slate-500">Noch keine Leitung eingetragen.</li>}
          {rows.map((r) => {
            const id = r.role === 'lead' ? 'lead' : (r.id as string);
            const m = r.id ? a.teamMembers?.find((x) => x.id === r.id) : undefined;
            return (
              <li key={id} className="space-y-1 p-3" data-testid={`team-row-${r.role}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">{r.person}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">{r.label}</span>
                  <IndepChip r={r} />
                  {ed && m && <SelectField label="" value={m.role} options={TEAM_ROLES.map((x) => ({ value: x, label: AUDIT_TEAM_ROLE_LABEL[x] }))} onChange={(v) => actA.setMemberRole(a.id, m.id, v as AuditTeamRole)} />}
                  {ed && m && <button type="button" aria-label={`${r.person} aus dem Team entfernen`} className="ml-auto rounded-xl border border-slate-300 p-2 text-slate-700 hover:bg-slate-50" onClick={() => actA.removeMember(a.id, m.id)} data-testid="team-remove"><LuX /></button>}
                </div>
                {r.conflicts.length > 0 && <p className="text-xs text-slate-700">{r.role === 'betreuer' ? 'Hinweis' : 'Konflikt'}: {conflictText(r.conflicts)}.</p>}
                {r.exception && (r.exception.reason.trim().length >= MIN_EXCEPTION) && (
                  <p className="text-xs text-slate-700" data-testid="team-exception">{r.exception.self ? 'Selbst-Ausnahme' : 'Ausnahme'} durch {r.exception.by || '–'}{r.exception.at ? ` am ${fmtDateTime(r.exception.at)}` : ''}: „{r.exception.reason}“{r.exception.self ? ' – einzige Person mit Freigabe-Recht, kein Vier-Augen-Prinzip möglich.' : ''}</p>
                )}
                {ed && perm.approve && r.role !== 'betreuer' && (exFor === id ? (
                  <div className="space-y-2 pt-1">
                    <TextField label={`Begründung der Ausnahme (mindestens ${MIN_EXCEPTION} Zeichen; leer = Ausnahme aufheben)`} value={exText} onChange={setExText} multiline rows={2} />
                    <div className="flex gap-2"><Btn onClick={() => { if (actA.setException(a.id, id, exText)) { setExFor(null); setExText(''); } }} data-testid="exception-save">Ausnahme speichern</Btn><Btn variant="secondary" onClick={() => setExFor(null)}>Abbrechen</Btn></div>
                  </div>
                ) : (r.conflicts.length > 0 || r.exception) && <button type="button" className="text-xs font-semibold text-brand-700 underline" onClick={() => { setExFor(id); setExText(r.exception?.reason ?? ''); }} data-testid="exception-open">{r.exception ? 'Ausnahme ändern oder aufheben' : 'Ausnahme eintragen'}</button>)}
              </li>
            );
          })}
        </ul>
        {a.team.trim() && <p className="text-xs text-slate-600">Weitere Beteiligte (Freitext): {a.team}</p>}
        {ed && (
          <div className="grid gap-3 sm:grid-cols-3" data-testid="team-add">
            <PersonField label="Person aufnehmen" value={person} onChange={setPerson} testId="team-person" />
            <SelectField label="Rolle" value={role} options={TEAM_ROLES.map((x) => ({ value: x, label: AUDIT_TEAM_ROLE_LABEL[x] }))} onChange={(v) => setRole(v as AuditTeamRole)} hint={ROLE_HINT[role]} />
            <div className="flex items-end"><Btn icon={<LuPlus />} onClick={add} disabled={!person.trim()} data-testid="team-add-btn">Aufnehmen</Btn></div>
            {typedConflicts.length > 0 && (
              <div className="sm:col-span-3">
                <Notice kind="warn">{person.trim()} ist in dieser Rolle nicht unabhängig: {conflictText(typedConflicts)}. {perm.approve ? 'Mit begründeter Ausnahme ist die Aufnahme möglich; sonst die Rolle „Betreuer“ wählen oder eine andere Person.' : 'Bitte eine andere Person oder die Rolle „Betreuer“ wählen, oder eine Person mit Freigabe-Recht um eine begründete Ausnahme bitten.'}</Notice>
                {perm.approve && <div className="mt-2"><TextField label={`Begründung der Ausnahme (mindestens ${MIN_EXCEPTION} Zeichen)`} value={reason} onChange={setReason} multiline rows={2} /></div>}
              </div>
            )}
          </div>
        )}
        <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2" data-testid="exec-block">
          <SelectField label="Durchführung" value={exec?.mode ?? ''} placeholder="– nicht festgelegt –" disabled={!ed} options={(Object.keys(AUDIT_EXEC_LABEL) as AuditExecMode[]).map((m) => ({ value: m, label: AUDIT_EXEC_LABEL[m] }))} onChange={(v) => v && setE({ mode: v as AuditExecMode })} />
          {exec && exec.mode !== 'remote' && <TextField label="Ort" value={exec.location} disabled={!ed} onCommit={(v) => setE({ location: v })} maxLength={200} />}
          {exec && exec.mode !== 'vor_ort' && <TextField label="Link zur Besprechung (https://…)" value={exec.link} disabled={!ed} onCommit={(v) => setE({ link: v })} maxLength={300} error={!!exec.link && !safeHttpLink(exec.link) && 'Link mit https:// oder http://'} hint="Nur als Text gespeichert." />}
          {exec && execNeedsConfirm(exec) && (
            <label className="flex items-start gap-2 rounded-2xl border border-slate-200 p-3 text-sm sm:col-span-2">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-brand-600" checked={exec.confChecked} disabled={!ed} onChange={(e) => setE({ confChecked: e.target.checked })} data-testid="exec-conf-detail" />
              <span>{EXEC_CONF_TEXT}{exec.confChecked && exec.confBy && <span className="mt-1 block text-xs text-slate-600">Bestätigt von {exec.confBy}{exec.confAt ? ` am ${fmtDateTime(exec.confAt)}` : ''}.</span>}{!exec.confChecked && a.status !== 'abgeschlossen' && <span className="mt-1 block text-xs font-semibold text-amber-800">Ohne Bestätigung lässt sich das Audit nicht starten.</span>}</span>
            </label>
          )}
        </div>
      </div>
    </Card>
  );
}

// =====================================================================================================
// Neues Audit
// =====================================================================================================
function NewAudit() {
  const perm = usePerm();
  const s = useStore((x) => x);
  const Y = new Date().getFullYear();
  const [kind, setKind] = useState<AuditKind>(draftSupplier ? 'extern' : 'system');
  const [f, setF] = useState(() => ({ title: draftChapters ? `Systemaudit Kapitel ${draftChapters.join(', ')}` : '', date: addDays(21), endDate: '', lead: '', team: '', auditee: '', execMode: 'vor_ort' as AuditExecMode, execLocation: '', execLink: '', execConf: false, leadReason: '', chapters: draftChapters ?? [] as string[], procId: '', productGroup: '', article: '', sample: '5', externType: (draftSupplier ? 'lieferant' : 'kunde') as ExternType, body: draftSupplier?.name ?? '', supplierId: draftSupplier?.id as string | undefined }));
  const supplierAudit = kind === 'extern' && f.externType === 'lieferant';
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [tried, setTried] = useState(false);
  const procs = auditableProcs(s.mapProcesses);
  const areaProcs = procs.filter((p) => p.auditAreas.length);
  const proc = procs.find((p) => p.id === f.procId && (kind === 'prozess' || p.auditAreas.length));
  const areas = kind === 'system' && proc ? proc.auditAreas : undefined;
  const count = kind === 'system' ? systemQuestions(f.chapters, areas).length : kind === 'prozess' ? processQuestions().length : kind === 'produkt' ? productQuestions().length : supplierAudit ? checklistOf().filter((x) => x.active).length : f.chapters.length ? systemQuestions(f.chapters).length : 0;
    const leadConflicts = f.lead.trim() ? conflictsFor(f.lead, { processId: (kind === 'prozess' || kind === 'system') && proc ? proc.id : undefined, auditee: f.auditee }, teamCtx(s)) : [];
  const autoTitle = kind === 'prozess' && proc ? `Prozessaudit ${proc.name}` : kind === 'produkt' && f.productGroup ? `Produktaudit ${s.productGroups.find((g) => g.code === f.productGroup)?.name ?? f.productGroup}` : supplierAudit ? `Lieferantenaudit${f.body ? ' ' + f.body : ''}` : kind === 'extern' ? `${EXTERN_LABEL[f.externType]}${f.body ? ' – ' + f.body : ''}` : f.chapters.length ? `Systemaudit Kapitel ${f.chapters.join(', ')}` : proc ? `Systemaudit ${proc.name}` : '';
  const err = { title: tried && !(f.title || autoTitle).trim() && 'Titel angeben', lead: tried && !f.lead.trim() && 'Auditor angeben', exec: tried && execNeedsConfirm({ mode: f.execMode, location: '', link: '', confChecked: f.execConf, confBy: '', confAt: '' }) && !f.execConf && 'Hinweis zur Vertraulichkeit bestätigen', execLink: !!f.execLink.trim() && !safeHttpLink(f.execLink) && 'Link mit https:// oder http://', scope: tried && ((kind === 'system' && !f.chapters.length && !proc) || (kind === 'prozess' && !proc) || (kind === 'produkt' && !f.productGroup) || (kind === 'extern' && !f.body.trim())) && 'Umfang festlegen' };
  const save = () => {
    setTried(true);
    if (!(f.title || autoTitle).trim() || !f.lead.trim() || ((kind === 'system' && !f.chapters.length && !proc) || (kind === 'prozess' && !proc) || (kind === 'produkt' && !f.productGroup) || (kind === 'extern' && !f.body.trim()))) { toast('Bitte die markierten Felder ausfüllen.', 'warn'); return; }
    if ((f.execMode !== 'vor_ort' && !f.execConf) || (f.execMode !== 'vor_ort' && f.execLink.trim() && !safeHttpLink(f.execLink)) || (leadConflicts.length && f.leadReason.trim().length < MIN_EXCEPTION)) { toast(leadConflicts.length && f.leadReason.trim().length < MIN_EXCEPTION ? 'Interessenkonflikt der Leitung: andere Person wählen oder Ausnahme begründen (Freigabe-Recht).' : 'Bitte die markierten Felder ausfüllen.', 'warn'); return; }
    const a = actA.create({ kind, title: f.title || autoTitle, date: f.date, endDate: f.endDate || undefined, lead: f.lead, team: f.team, auditee: f.auditee, chapters: f.chapters, processId: (kind === 'prozess' || kind === 'system') && proc ? proc.id : undefined, areas, process: (kind === 'prozess' || kind === 'system') && proc ? proc.name : undefined, productGroup: f.productGroup || undefined, article: f.article, sample: kind === 'produkt' ? Number(f.sample) || null : null, externType: kind === 'extern' ? f.externType : undefined, body: kind === 'extern' ? f.body : undefined, exec: { mode: f.execMode, location: f.execLocation, link: f.execLink, confChecked: f.execConf }, leadExceptionReason: leadConflicts.length ? f.leadReason : '', supplierId: supplierAudit ? f.supplierId : undefined });
    if (!a) return;
    draftChapters = null; draftSupplier = null;
    trackNr('audits', a.id);
    void savedNr('audits', () => getState().audits.find((x) => x.id === a.id)?.nr, a.nr).then((nr) => toast(`${nr} geplant – erscheint im Auditprogramm und in „Meine Aufgaben“ von ${a.lead}.`)).catch(() => undefined);
    go(`/audit/${a.id}`);
  };
  if (!perm.editAudit) return <ToolFrame title="Neues Audit" icon={<LuPlus />} steps={STEPS}><LockBanner>Audits planen dürfen Bearbeiter und QM-Leitung.</LockBanner></ToolFrame>;
  const toggleCh = (c: string) => set('chapters', f.chapters.includes(c) ? f.chapters.filter((x) => x !== c) : [...f.chapters, c]);
  return (
    <ToolFrame title="Neues Audit planen" icon={<LuPlus />} steps={STEPS} back={{ to: '/audit', label: 'Zur Übersicht' }} status="offen" statusLabel="Planung">
      {draftChapters && <Notice kind="info">Vorbelegt aus dem KI-Vorschlag (Lücken im Auditprogramm) – bitte prüfen.</Notice>}
      <Card title="1 · Art des Audits" icon={<LuShieldCheck />}>
        <div className="grid gap-2 sm:grid-cols-4" role="radiogroup" data-testid="kind-pick">
          {(['system', 'prozess', 'produkt', 'extern'] as AuditKind[]).map((k) => <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cx('rounded-2xl border-2 p-3 text-left text-sm', kind === k ? 'border-brand-600 bg-brand-50' : 'border-slate-200 bg-white hover:border-slate-300')}><div className="font-bold text-slate-900">{AUDIT_KIND_LABEL[k]}</div><div className="mt-0.5 text-xs text-slate-500">{k === 'system' ? 'Normkapitel oder Bereich' : k === 'prozess' ? 'Ein Prozess, Turtle-Fragen' : k === 'produkt' ? 'Stichprobe fertiger Produkte' : 'Zertifizierer, Kunde, Lieferant'}</div></button>)}
        </div>
      </Card>
      <Card title="2 · Umfang" icon={<LuGrid3X3 />}>
        {kind === 'system' && <>
          <div className="mb-2 text-xs font-semibold text-slate-700">Normkapitel {err.scope && <span className="text-red-600">– {err.scope}</span>}</div>
          <div className="flex flex-wrap gap-1.5">{CHAPTERS.map((c) => <button key={c.ch} type="button" onClick={() => toggleCh(c.ch)} aria-pressed={f.chapters.includes(c.ch)} className={cx('rounded-full border px-3 py-1.5 text-xs font-semibold', f.chapters.includes(c.ch) ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-600')}>{c.ch} {c.title}</button>)}</div>
          {f.chapters.some((c) => c.includes('.')) && <p className="mt-2 text-xs text-slate-600">Einzelkapitel: {f.chapters.filter((c) => c.includes('.')).join(', ')} <button type="button" className="text-brand-700 underline" onClick={() => set('chapters', f.chapters.filter((c) => !c.includes('.')))}>entfernen</button></p>}
          <div className="mt-3 max-w-sm"><SelectField label="… oder Bereichsaudit (Prozess der Landkarte)" value={proc ? f.procId : ''} options={areaProcs.map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => set('procId', v)} placeholder="– kein Bereichsaudit –" hint={proc ? `Fragen-Bereiche: ${proc.auditAreas.join(', ')}` : areaProcs.length ? undefined : 'Kein Prozess mit Fragen-Bereichen – in der Prozesslandkarte unter „Prozess bearbeiten“ hinterlegen.'} /></div>
        </>}
        {kind === 'prozess' && <div className="max-w-sm"><SelectField label="Prozess (aus der Prozesslandkarte)" required value={proc ? f.procId : ''} options={procs.map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => set('procId', v)} error={err.scope} hint={procs.length ? undefined : 'Noch keine Prozesse – zuerst in der Prozesslandkarte anlegen.'} /></div>}
        {kind === 'produkt' && <div className="grid gap-3 sm:grid-cols-3"><SelectField label="Produktgruppe" required value={f.productGroup} options={s.productGroups.filter((g) => g.active !== false || g.code === f.productGroup).map((g) => ({ value: g.code, label: `${g.code} · ${g.name}${g.active === false ? ' (deaktiviert)' : ''}` }))} onChange={(v) => set('productGroup', v)} error={err.scope} /><TextField label="Artikel / Ausführung" value={f.article} onChange={(v) => set('article', v)} /><TextField label="Stichprobe (Stk.)" type="number" min="1" value={f.sample} onChange={(v) => set('sample', v)} /></div>}
        {kind === 'extern' && <div className="grid gap-3 sm:grid-cols-2"><SelectField label="Art" required value={f.externType} options={(Object.keys(EXTERN_LABEL) as ExternType[]).map((k) => ({ value: k, label: EXTERN_LABEL[k] }))} onChange={(v) => set('externType', (v || 'kunde') as ExternType)} />{supplierAudit
          ? <SupplierPicker label="Lieferant" required value={f.body} supplierId={f.supplierId} onChange={(v, sid) => setF((x) => ({ ...x, body: v, supplierId: sid }))} error={err.scope || undefined} testId="audit-supplier" hint="Aus dem Lieferantenstamm – nur dann zählt das Ergebnis in der A/B/C-Bewertung." />
          : <TextField label="Zertifizierer / Kunde" required value={f.body} onChange={(v) => set('body', v)} error={err.scope} />}
          {supplierAudit ? <p className="text-xs text-slate-500 sm:col-span-2">Fragen aus der <Link to="/lieferanten/checkliste" className="font-semibold text-brand-700 underline">Audit-Checkliste der Firma</Link>. Abweichungen gehen beim Einreichen automatisch ins Maßnahmen-Cockpit; der Erfüllungsgrad des freigegebenen Audits fließt in die A/B/C-Bewertung des Lieferanten.</p> : <><p className="text-xs text-slate-500 sm:col-span-2">Bei externen Audits erfasst du die Feststellungen aus dem Bericht des Auditors. Optional Kapitel wählen, damit das Audit im Programm mitzählt:</p><div className="flex flex-wrap gap-1.5 sm:col-span-2">{CHAPTERS.map((c) => <button key={c.ch} type="button" onClick={() => toggleCh(c.ch)} className={cx('rounded-full border px-3 py-1 text-xs font-semibold', f.chapters.includes(c.ch) ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-600')}>{c.ch}</button>)}</div></>}</div>}
        <p className="mt-3 text-sm font-semibold text-brand-800" data-testid="q-count">{count} Fragen werden aus {supplierAudit ? 'der Lieferanten-Checkliste' : 'dem Katalog'} übernommen{kind === 'system' && f.chapters.length ? ` (davon ${systemQuestions(f.chapters, areas).filter((q) => q.new2026).length} mit Schwerpunkt ISO 9001:2026)` : ''}.</p>
      </Card>
      <Card title="3 · Termin & Team" icon={<LuCalendarClock />}>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Titel" required value={f.title} onChange={(v) => set('title', v)} placeholder={autoTitle || 'z. B. Systemaudit Kapitel 8'} hint={!f.title && autoTitle ? `leer = „${autoTitle}“` : undefined} error={err.title} />
          <TextField label="Datum" type="date" required value={f.date} onChange={(v) => set('date', v)} min={`${Y - 3}-01-01`} />
          <TextField label="Ende (nur bei mehrtägigem Audit)" type="date" value={f.endDate} onChange={(v) => set('endDate', v)} min={f.date} error={!!f.endDate && f.endDate < f.date && 'Ende vor Beginn'} />
          <PersonField label="Leitender Auditor" required value={f.lead} onChange={(v) => set('lead', v)} periodDate={f.date} error={err.lead || (leadConflicts.length > 0 && !f.leadReason.trim() && `Interessenkonflikt: ${conflictText(leadConflicts)}`)} />
          <TextField label="Weitere Beteiligte (Freitext, optional)" value={f.team} onChange={(v) => set('team', v)} hint="Rollen je Person (Co-Auditor, Fachexperte, Beobachter, Betreuer) mit Unabhängigkeitsprüfung folgen nach dem Anlegen im Audit." />
          <TextField label="Auditierte / Ansprechpartner" value={f.auditee} onChange={(v) => set('auditee', v)} />
          {leadConflicts.length > 0 && (
            <div className="sm:col-span-2" data-testid="lead-conflict">
              <Notice kind="warn">Die Leitung scheint nicht unabhängig zu sein: {conflictText(leadConflicts)}. {perm.approve ? 'Als Person mit Freigabe-Recht können Sie eine Ausnahme begründen – sie wird im Audit-Trail, im Bericht und im Siegel festgehalten.' : 'Bitte eine andere Person wählen oder eine Person mit Freigabe-Recht um eine begründete Ausnahme bitten.'}</Notice>
              {perm.approve && <div className="mt-2"><TextField label={`Begründung der Ausnahme (mindestens ${MIN_EXCEPTION} Zeichen)`} value={f.leadReason} onChange={(v) => set('leadReason', v)} multiline rows={2} error={tried && f.leadReason.trim().length < MIN_EXCEPTION && 'Begründung nötig'} /></div>}
            </div>
          )}
          <SelectField label="Durchführung" value={f.execMode} options={(Object.keys(AUDIT_EXEC_LABEL) as AuditExecMode[]).map((m) => ({ value: m, label: AUDIT_EXEC_LABEL[m] }))} onChange={(v) => v && setF((x) => ({ ...x, execMode: v as AuditExecMode, execConf: false }))} />
          {f.execMode !== 'remote' && <TextField label="Ort (z. B. Halle, Raum, Standort)" value={f.execLocation} onChange={(v) => set('execLocation', v)} maxLength={200} />}
          {f.execMode !== 'vor_ort' && <TextField label="Link zur Besprechung (https://…)" value={f.execLink} onChange={(v) => set('execLink', v)} maxLength={300} error={err.execLink || undefined} hint="Wird nur als Text gespeichert und gedruckt." />}
          {execNeedsConfirm({ mode: f.execMode, location: '', link: '', confChecked: false, confBy: '', confAt: '' }) && (
            <label className="flex items-start gap-2 rounded-2xl border border-slate-200 p-3 text-sm sm:col-span-2" data-testid="exec-conf">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-brand-600" checked={f.execConf} onChange={(e) => set('execConf', e.target.checked)} />
              <span>{EXEC_CONF_TEXT}{err.exec && <span className="mt-1 block text-xs font-semibold text-red-700">{err.exec}</span>}</span>
            </label>
          )}
        </div>
      </Card>
      <div className="flex flex-wrap gap-2"><Btn icon={<LuCheck />} onClick={save} data-testid="audit-save">Audit planen</Btn><Btn variant="secondary" onClick={() => go('/audit')}>Abbrechen</Btn></div>
    </ToolFrame>
  );
}

// =====================================================================================================
// Audit durchführen
// =====================================================================================================
function AuditDetail({ id }: { id: string }) {
  const perm = usePerm();
  const s = useStore((x) => x);
  const a = s.audits.find((x) => x.id === id);
  const [filter, setFilter] = useState<'alle' | 'offen' | 'abw'>('alle');
  const lock = useActionLock();
  const nrPending = useNrPending(id);
  if (!a) return <ToolFrame title="Audit" icon={<LuShieldCheck />} steps={STEPS} back={{ to: '/audit', label: 'Zur Übersicht' }}><Empty>Audit nicht gefunden.</Empty></ToolFrame>;
  if (perm.seeOnlyReleased && a.status !== 'abgeschlossen') return <ToolFrame title="Audit" icon={<LuShieldCheck />} steps={STEPS} back={{ to: '/audit', label: 'Zur Übersicht' }}><Empty>Dieser Auditbericht ist noch nicht freigegeben.</Empty></ToolFrame>;
  const sc = score(a);
  const locked = a.status === 'abgeschlossen' || a.status === 'bericht';
  const ed = perm.editAudit && !locked;
  const blockers = reportBlockers(a);
  const qs = a.questions.filter((q) => filter === 'alle' || (filter === 'offen' ? !a.answers[q.id]?.rating : ['neben', 'haupt', 'vp'].includes(a.answers[q.id]?.rating ?? '')));
  const chapters = Array.from(new Set(qs.map((q) => q.chapter)));

  return (
    <ToolFrame
      title={`${nrPending ? 'Nummer wird vergeben …' : a.nr} · ${a.title}`} icon={<LuShieldCheck />}
      subtitle={`${a.kind === 'extern' ? EXTERN_LABEL[a.externType ?? 'kunde'] + (a.body ? ' – ' + a.body : '') : AUDIT_KIND_LABEL[a.kind]} · ${fmtDate(a.date)} · Auditor ${a.lead}${a.scope ? ' · ' + a.scope : ''}`}
      steps={STEPS} status={AUDIT_AMPEL[a.status]} statusLabel={AUDIT_STATUS_LABEL[a.status]}
      onExport={() => go(`/audit/${a.id}/bericht`)} exportLabel="Bericht / PDF"
      headerExtra={a.status === 'geplant' && perm.editAudit && <Btn icon={<LuPlay />} onClick={() => actA.start(a.id)} data-testid="audit-start">Audit starten</Btn>}
      back={{ to: '/audit', label: 'Zur Übersicht' }}
      banner={a.status === 'abgeschlossen' ? <Notice kind="ok">Freigegeben am {fmtDateTime(a.releasedAt)} durch {a.releasedBy} · SHA-256 {a.hash.slice(0, 16)}… – Feststellungen werden bis zum Nachweis der Wirksamkeit weiter verfolgt.</Notice> : a.status === 'bericht' ? <Notice kind="info">Bericht liegt zur Freigabe bei der QM-Leitung – Checkliste ist gesperrt.</Notice> : !perm.editAudit ? <LockBanner>Nur Lesen.</LockBanner> : undefined}
      ai={<AuditAi a={a} />}
      audit={{ type: 'qaudit', id: a.id }}
    >
      <Card title="Auditplan" icon={<LuCalendarClock />}>
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField label="Titel" value={a.title} disabled={!ed} onCommit={(v) => actA.update(a.id, { title: v })} />
          <TextField label="Datum" type="date" value={a.date} disabled={!ed} onCommit={(v) => actA.update(a.id, { date: v })} />
          <TextField label="Ende (nur bei mehrtägigem Audit)" type="date" value={a.endDate ?? ''} disabled={!ed} min={a.date} onCommit={(v) => actA.update(a.id, { endDate: v })} />
          <PersonField label="Leitender Auditor" value={a.lead} disabled={!ed} onCommit={(v) => actA.update(a.id, { lead: v })} periodDate={a.date} />
          <TextField label="Weitere Beteiligte (Freitext)" value={a.team} disabled={!ed} onCommit={(v) => actA.update(a.id, { team: v })} />
          <TextField label="Auditierte / Ansprechpartner" value={a.auditee} disabled={!ed} onCommit={(v) => actA.update(a.id, { auditee: v })} />
          {a.kind === 'produkt' && <TextField label="Stichprobe (Stk.)" type="number" value={String(a.sample ?? '')} disabled={!ed} onCommit={(v) => actA.update(a.id, { sample: Number(v) || null })} />}
          {a.kind === 'extern' && !isSupplierAudit(a) && <TextField label="Zertifizierer / Kunde" value={a.body ?? ''} disabled={!ed} onCommit={(v) => actA.update(a.id, { body: v })} />}
          {isSupplierAudit(a) && <div><SupplierPicker label="Lieferant" value={a.body ?? ''} supplierId={a.supplierId} disabled={!perm.editAudit || a.status !== 'geplant'} onChange={(v, sid) => actA.setSupplier(a.id, v, sid)} testId="audit-supplier" hint={a.status !== 'geplant' ? 'fest ab Start des Audits' : undefined} />
            {resolveSupplier(a.body, a.supplierId) && <Link to={`/lieferanten/${resolveSupplier(a.body, a.supplierId)!.id}`} className="mt-1 inline-block text-xs font-semibold text-brand-700">Lieferanten-Akte öffnen</Link>}</div>}
        </div>
      </Card>

      <TeamCard a={a} />

      {a.questions.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Bewertet" value={`${sc.rated} / ${sc.total}`} tone={sc.rated === sc.total ? 'green' : 'amber'} />
          <Stat label="Erfüllungsgrad" value={sc.pct === null ? '–' : `${sc.pct} %`} sub={GRADE_TEXT[sc.grade]} tone={sc.grade === 'A' ? 'green' : sc.grade === 'B' ? 'amber' : sc.grade === 'C' ? 'red' : 'plain'} />
          <Stat label="Abweichungen" value={sc.haupt + sc.neben} tone={sc.haupt ? 'red' : sc.neben ? 'amber' : 'green'} sub={`${sc.haupt} Haupt · ${sc.neben} Neben`} />
          <Stat label={a.kind === 'produkt' ? 'Fehlerpunkte / Teil' : 'Verbesserungspotenziale'} value={a.kind === 'produkt' ? (sc.defectPointsPerPart ?? '–') : sc.vp} sub={a.kind === 'produkt' ? 'A = 10, B = 5, C = 1 je Teil der Stichprobe' : undefined} />
        </div>
      )}

      {a.questions.length > 0 && (
        <Card title="Checkliste" icon={<LuClipboardCheck />} right={
          <div className="no-print flex gap-1">{([['alle', 'Alle'], ['offen', 'Offen'], ['abw', 'Abweichungen']] as const).map(([k, l]) => <button key={k} type="button" onClick={() => setFilter(k)} className={cx('rounded-full border px-2.5 py-1 text-[11px] font-bold', filter === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{l}</button>)}</div>
        }>
          <div className="mb-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${sc.total ? (sc.rated / sc.total) * 100 : 0}%` }} /></div>
          {ed && <p className="no-print -mt-1 mb-3 text-[11px] text-slate-500" data-testid="dictate-tip">{DICTATE_TIP}</p>}
          {chapters.map((c) => (
            <div key={c} className="mb-4">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">{/^\d+$/.test(c) ? `${c} · ${chapterTitle(c)}` : c === 'Prozess' ? 'Prozess (Turtle)' : c === 'Produkt' ? 'Produktmerkmale' : c}</h3>
              <ul className="space-y-2">{qs.filter((q) => q.chapter === c).map((q) => <QuestionCard key={q.id} a={a} q={q} canEdit={ed} />)}</ul>
            </div>
          ))}
          {ed && <AddQuestion id={a.id} />}
        </Card>
      )}

      <Card title={`Feststellungen (${a.findings.length})`} icon={<LuTriangleAlert />}>
        {a.findings.length === 0 ? <p className="text-sm text-slate-500">Noch keine Feststellungen. Abweichungen und Verbesserungspotenziale aus der Checkliste erscheinen hier automatisch.</p> : (
          <ul className="space-y-3" data-testid="findings">{a.findings.map((f) => <FindingCard key={f.id} a={a} f={f} />)}</ul>
        )}
        {perm.editAudit && a.status !== 'abgeschlossen' && <AddFinding id={a.id} external={a.kind === 'extern'} />}
      </Card>

      <Card title="Abschluss & Bericht" icon={<LuFileText />}>
        <div className="grid gap-3">
          <TextField label="Stärken / positive Eindrücke" multiline rows={2} value={a.strengths} disabled={!ed} onCommit={(v) => actA.update(a.id, { strengths: v })} />
          <TextField label="Gesamtbewertung / Zusammenfassung" required multiline rows={3} value={a.summary} disabled={!ed} onCommit={(v) => actA.update(a.id, { summary: v })} />
          {ed && !a.summary.trim() && sc.rated > 0 && <SummaryHint a={a} />}
        </div>
        {a.status !== 'abgeschlossen' && (blockers.length ? <ul className="mt-3 space-y-1 text-sm" data-testid="report-blockers">{blockers.map((b) => <li key={b} className="flex items-center gap-2 text-red-700"><LuX className="shrink-0" />{b}</li>)}</ul> : <div className="mt-3"><Notice kind="ok">Vollständig – der Bericht kann zur Freigabe.</Notice></div>)}
        <div className="mt-3 flex flex-wrap gap-2">
          {(a.status === 'durchfuehrung' || a.status === 'geplant') && <Btn icon={<LuSend />} disabled={!perm.editAudit || blockers.length > 0 || lock.cooling} onClick={() => lock.run(() => actA.submit(a.id) && toast('Bericht zur Freigabe eingereicht.'))} data-testid="audit-submit">Bericht zur Freigabe einreichen</Btn>}
          {a.status === 'bericht' && <><Btn variant="success" icon={<LuCircleCheck />} disabled={!perm.approve || lock.cooling} onClick={() => lock.run(() => { actA.release(a.id); toast('Auditbericht freigegeben und eingefroren.'); })} data-testid="audit-release">Freigeben (QM-Leitung)</Btn><BackBtn id={a.id} can={perm.approve} /></>}
          <Btn variant="secondary" icon={<LuPrinter />} onClick={() => go(`/audit/${a.id}/bericht`)} data-testid="audit-report">Bericht ansehen / drucken</Btn>
        </div>
      </Card>
    </ToolFrame>
  );
}

function QuestionCard({ a, q, canEdit }: { a: QAudit; q: AuditQuestion; canEdit: boolean }) {
  const s = useStore((x) => x);
  const ans = a.answers[q.id] ?? { rating: '', evidence: '', note: '' };
  const [open, setOpen] = useState(false);
  const ev = open ? evidenceFor(q.ref, s) : [];
  const prev = open ? previousFindings(s.audits, q.ref, a.id) : [];
  return (
    <li data-q={q.ref} className={cx('rounded-2xl border p-3', ans.rating === 'haupt' ? 'border-red-300 bg-red-50/40' : ans.rating === 'neben' ? 'border-amber-300 bg-amber-50/40' : ans.rating ? 'border-slate-200 bg-white' : 'border-dashed border-slate-300 bg-white')}>
      <div className="flex flex-wrap items-center gap-1.5"><span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10.5px] font-bold text-white">{q.ref}</span>{q.new2026 && <span className="rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold text-white">NEU 2026</span>}<button type="button" onClick={() => setOpen(!open)} className="ml-auto text-[11px] font-semibold text-brand-700 hover:underline" data-testid="q-help">{open ? 'Hilfe ausblenden' : 'Hilfe & Nachweise aus der App'}</button></div>
      <div className="mt-1 text-sm font-semibold text-slate-900">{q.text}</div>
      {open && (
        <div className="mt-2 space-y-1.5 rounded-xl bg-slate-50 p-2.5 text-xs text-slate-700" data-testid="q-helpbox">
          <div><b>Worauf achten:</b> {q.hint}</div>
          {q.evidence && <div><b>Typische Nachweise:</b> {q.evidence}</div>}
          {ev.length > 0 && <div><b className="text-brand-800">Aus der App:</b><ul className="list-disc pl-4">{ev.map((e) => <li key={e}>{e}</li>)}</ul></div>}
          {prev.length > 0 && <div><b className="text-amber-800">Frühere Feststellungen:</b><ul className="list-disc pl-4">{prev.map(({ audit, f }) => <li key={f.id}><Link to={`/audit/${audit.id}`} className="font-semibold text-brand-700 underline">{f.nr}</Link> ({fmtDate(audit.date)}): {f.text}{f.closedAt ? ' – wirksam geschlossen' : ' – noch offen!'}</li>)}</ul></div>}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-1" role="radiogroup" aria-label={`Bewertung ${q.ref}`}>
        {(['ok', 'vp', 'neben', 'haupt', 'na'] as const).map((r) => <button key={r} type="button" role="radio" aria-checked={ans.rating === r} disabled={!canEdit} onClick={() => actA.answer(a.id, q.id, { rating: ans.rating === r ? '' : r })} data-rate={r} className={cx('rounded-full border px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-70', ans.rating === r ? RATING_CLS[r] : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400')}>{RATING_LABEL[r]}</button>)}
      </div>
      {(ans.rating || canEdit) && (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <TextField label={ans.rating === 'neben' || ans.rating === 'haupt' ? 'Nachweis (Pflicht bei Abweichung)' : 'Nachweis – was wurde gesehen?'} value={ans.evidence} disabled={!canEdit} onCommit={(v) => actA.answer(a.id, q.id, { evidence: v })} error={(ans.rating === 'neben' || ans.rating === 'haupt') && !ans.evidence.trim() && 'Nachweis eintragen'} placeholder={q.evidence} hint={canEdit && ans.rating ? DICTATE_TIP : undefined} />
          <TextField label="Notiz / Beobachtung" value={ans.note} disabled={!canEdit} onCommit={(v) => actA.answer(a.id, q.id, { note: v })} />
        </div>
      )}
    </li>
  );
}

function AddQuestion({ id }: { id: string }) {
  const [ref, setRef] = useState(''); const [t, setT] = useState('');
  return (
    <div className="mt-2 grid gap-2 rounded-2xl border border-dashed border-slate-300 p-3 sm:grid-cols-[8rem_1fr_auto] sm:items-end">
      <TextField label="Bezug" value={ref} onChange={setRef} placeholder="z. B. 8.5.1" />
      <TextField label="Zusatzfrage" value={t} onChange={setT} placeholder="Eigene Frage des Auditors" />
      <Btn small variant="secondary" icon={<LuPlus />} onClick={() => { actA.addQuestion(id, ref, t); setRef(''); setT(''); }}>Aufnehmen</Btn>
    </div>
  );
}

function FindingCard({ a, f }: { a: QAudit; f: AuditFinding }) {
  const perm = usePerm();
  const s = useStore((x) => x);
  const m = f.measureId ? s.measures.find((x) => x.id === f.measureId) : undefined;
  const ed = perm.editAudit && !f.closedAt && (a.status === 'geplant' || a.status === 'durchfuehrung' || (a.status === 'abgeschlossen' && !f.measureId));
  const q = f.qid ? a.questions.find((x) => x.id === f.qid) : undefined;
  const draft = q ? findingDraft(q, a.answers[q.id] ?? { rating: '', evidence: '', note: '' }) : '';
  const md = q && f.kind !== 'positiv' ? measureDraft(q, f.kind) : null;
  const needsMeasure = f.kind === 'haupt' || f.kind === 'neben';
  const [eff, setEff] = useState('');
  const u = (p: Parameters<typeof actA.updateFinding>[2]) => actA.updateFinding(a.id, f.id, p);
  return (
    <li data-finding={f.nr} className={cx('rounded-2xl border p-3', f.closedAt ? 'border-emerald-200 bg-emerald-50/30' : f.kind === 'haupt' ? 'border-red-300' : f.kind === 'neben' ? 'border-amber-300' : 'border-slate-200')}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-bold text-slate-900">{f.nr}</span>
        <span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold', FIND_CLS[f.kind])}>{FINDING_LABEL[f.kind]}</span>
        <span className="text-slate-500">Bezug {f.ref}</span>
        {a.kind === 'produkt' && f.kind !== 'positiv' && f.kind !== 'vp' && <select value={f.defectClass ?? ''} disabled={!ed} onChange={(e) => u({ defectClass: e.target.value as AuditFinding['defectClass'] })} aria-label="Fehlerklasse" className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px]"><option value="">Fehlerklasse</option><option value="A">A – kritisch (10)</option><option value="B">B – Hauptfehler (5)</option><option value="C">C – Nebenfehler (1)</option></select>}
        {f.closedAt && <span className="rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-white">WIRKSAM GESCHLOSSEN {fmtDate(f.closedAt)}</span>}
        {ed && !f.measureId && !f.qid && <button type="button" onClick={() => actA.removeFinding(a.id, f.id)} className="ml-auto text-[11px] text-red-700 underline">entfernen</button>}
      </div>
      <div className="mt-2 grid gap-2">
        <TextField label="Feststellung (Forderung – Nachweis – Abweichung)" multiline rows={2} value={f.text} disabled={!ed} onCommit={(v) => u({ text: v })} hint={ed ? DICTATE_TIP : undefined} />
        {ed && draft && draft !== f.text && (
          <div data-suggestion className="flex flex-wrap items-start gap-2 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2 text-xs">
            <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-900">KI-Vorschlag (ungeprüft)</span>
            <span className="min-w-0 flex-1">{draft}</span>
            <Btn small variant="success" icon={<LuCheck />} onClick={() => u({ text: draft })} data-testid="finding-ai">Prüfen &amp; übernehmen</Btn>
          </div>
        )}
        {f.kind !== 'positiv' && <>
          <div className="grid gap-2 sm:grid-cols-2">
            <TextField label="Ursache" value={f.cause} disabled={!ed} onCommit={(v) => u({ cause: v })} placeholder={md?.cause} />
            <TextField label={needsMeasure ? 'Korrekturmaßnahme (Pflicht)' : 'Maßnahme (optional)'} value={f.measure} disabled={!ed || !!f.measureId && !perm.editCapa} onCommit={(v) => u({ measure: v })} placeholder={md?.measure} error={needsMeasure && a.status !== 'geplant' && !f.measure.trim() && !f.measureId && 'Maßnahme festlegen'} />
          </div>
          {ed && md && !f.measure.trim() && (
            <div data-suggestion className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2 text-xs"><span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-900">KI-Vorschlag</span><span className="min-w-0 flex-1">{md.measure}</span><Btn small variant="success" icon={<LuCheck />} onClick={() => u({ measure: md.measure, cause: f.cause || md.cause })} data-testid="measure-ai">Prüfen &amp; übernehmen</Btn></div>
          )}
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <PersonField label="Verantwortlich" value={f.owner} disabled={!ed} onCommit={(v) => u({ owner: v })} />
            <TextField label="Frist" type="date" value={f.due} disabled={!ed} onCommit={(v) => u({ due: v })} />
            {m ? <Link to="/capa" className={cx('inline-flex min-h-[40px] items-center rounded-full px-3 text-xs font-bold', m.done ? 'bg-emerald-100 text-emerald-800' : m.due < todayISO() ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900')} data-testid="finding-measure-state">{m.done ? `Maßnahme erledigt ${fmtDate(m.doneAt)}` : m.due < todayISO() ? 'Maßnahme überfällig' : 'Maßnahme im Cockpit'}</Link>
              : <Btn variant="primary" disabled={!perm.editAudit || !f.measure.trim() || !f.owner.trim() || !f.due} onClick={() => actA.pushMeasure(a.id, f.id)} data-testid="finding-push">Ins Maßnahmen-Cockpit</Btn>}
          </div>
          {!f.closedAt && (a.status === 'abgeschlossen' || a.kind === 'extern') && (
            <div className="grid gap-2 rounded-xl bg-slate-50 p-2 sm:grid-cols-[1fr_auto] sm:items-end">
              <TextField label="Wirksamkeit – woran erkannt? (Schließen durch QM-Leitung)" value={eff} onChange={setEff} disabled={!perm.approve} placeholder="z. B. Stichprobe 10 Arbeitsplätze ohne Befund" />
              <Btn small variant="success" icon={<LuCircleCheck />} disabled={!perm.approve || (needsMeasure && !m?.done) || eff.trim().length < 3} onClick={() => actA.closeFinding(a.id, f.id, eff)} data-testid="finding-close">Wirksam – schließen</Btn>
            </div>
          )}
          {f.effective && <p className="text-xs text-emerald-800"><b>Wirksamkeit:</b> {f.effective}</p>}
        </>}
      </div>
    </li>
  );
}

function AddFinding({ id, external }: { id: string; external: boolean }) {
  const [kind, setKind] = useState<FindingKind>(external ? 'neben' : 'positiv');
  const [ref, setRef] = useState(''); const [t, setT] = useState('');
  return (
    <div className="mt-3 grid gap-2 rounded-2xl border border-dashed border-slate-300 p-3 sm:grid-cols-[11rem_7rem_1fr_auto] sm:items-end" data-testid="add-finding">
      <SelectField label="Art" value={kind} options={(Object.keys(FINDING_LABEL) as FindingKind[]).map((k) => ({ value: k, label: FINDING_LABEL[k] }))} onChange={(v) => setKind((v || 'neben') as FindingKind)} />
      <TextField label="Bezug" value={ref} onChange={setRef} placeholder="z. B. 7.1.5" />
      <TextField label={external ? 'Feststellung laut externem Bericht' : 'Feststellung'} value={t} onChange={setT} hint={DICTATE_TIP} />
      <Btn small variant="secondary" icon={<LuPlus />} onClick={() => { if (t.trim().length < 5) return toast('Feststellung beschreiben.', 'warn'); actA.addFinding(id, kind, ref, t); setT(''); setRef(''); }}>Erfassen</Btn>
    </div>
  );
}

function BackBtn({ id, can }: { id: string; can: boolean }) {
  const [r, setR] = useState(''); const [o, setO] = useState(false);
  if (!o) return <Btn variant="secondary" icon={<LuUndo2 />} disabled={!can} onClick={() => setO(true)}>Zurück an Auditor</Btn>;
  return <span className="flex flex-wrap items-end gap-2"><TextField label="Grund" value={r} onChange={setR} /><Btn small variant="secondary" disabled={r.trim().length < 3} onClick={() => { actA.back(id, r); setO(false); }}>Zurückgeben</Btn></span>;
}

function SummaryHint({ a }: { a: QAudit }) {
  const sc = score(a);
  const strong = a.questions.filter((q) => a.answers[q.id]?.rating === 'ok').map((q) => q.ref);
  const text = `${AUDIT_KIND_LABEL[a.kind]} am ${fmtDate(a.date)}: ${sc.rated} von ${sc.total} Fragen bewertet, Erfüllungsgrad ${sc.pct ?? '–'} %${a.kind !== 'extern' && sc.pct !== null ? ` (${GRADE_TEXT[sc.grade]})` : ''}. ${sc.haupt + sc.neben ? `${sc.haupt} Haupt- und ${sc.neben} Nebenabweichung${sc.neben === 1 ? '' : 'en'} – Korrekturmaßnahmen sind im Maßnahmen-Cockpit terminiert.` : 'Keine Abweichungen.'}${sc.vp ? ` ${sc.vp} Verbesserungspotenzial${sc.vp === 1 ? '' : 'e'}.` : ''} ${strong.length ? `Gut umgesetzt u. a.: ${strong.slice(0, 4).join(', ')}.` : ''}`.trim();
  return (
    <div data-suggestion className="flex flex-wrap items-start gap-2 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2 text-xs">
      <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-900">KI-Vorschlag (ungeprüft)</span>
      <span className="min-w-0 flex-1">{text}</span>
      <Btn small variant="success" icon={<LuCheck />} onClick={() => actA.update(a.id, { summary: text })} data-testid="summary-ai">Prüfen &amp; übernehmen</Btn>
    </div>
  );
}

/** Rechte Spalte im Audit: Vorbereitung aus Daten der App */
function AuditAi({ a }: { a: QAudit }) {
  const s = useStore((x) => x);
  const proc = procOfAudit(a, s.mapProcesses);
  const area = a.process ?? a.scope;
  const sameProc = (x: QAudit) => (a.processId ? x.processId === a.processId : !!a.process && x.process === a.process);
  const sameSupplier = (x: QAudit) => isSupplierAudit(a) && isSupplierAudit(x) && (a.supplierId ? x.supplierId === a.supplierId : !!a.body && x.body === a.body);
  const prev = s.audits.filter((x) => x.id !== a.id && x.kind === a.kind && (sameProc(x) || sameSupplier(x) || (a.productGroup && x.productGroup === a.productGroup) || (a.kind === 'system' && x.chapters.some((c) => a.chapters.includes(c))))).sort((x, y) => y.date.localeCompare(x.date))[0];
  const sfm = s.sfmPoints.filter((p) => !p.closedAt && area && (proc?.locations.includes(p.area) || p.area === area || p.area.startsWith(area.split(' ')[0])));
  const rk = a.productGroup ? reklamationDefects(s).filter((d) => d.productGroup === a.productGroup) : [];
  const openPrev = prev?.findings.filter((f) => !f.closedAt && f.kind !== 'positiv') ?? [];
  return (
    <Card tone="ai" title="KI-Assistent: Vorbereitung" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
      <ul className="space-y-2 text-xs" data-testid="audit-ai">
        <li><b>Letztes vergleichbares Audit:</b> {prev ? <><Link to={`/audit/${prev.id}`} className="font-semibold text-brand-700 underline">{prev.nr}</Link> ({fmtDate(prev.date)}) – {plural(prev.findings.length, 'Feststellung', 'Feststellungen')}{openPrev.length ? <span className="font-bold text-red-700">, {openPrev.length} noch offen – unbedingt nachprüfen!</span> : ', alle geschlossen'}</> : 'keines – Erstaudit'}</li>
        {sfm.length > 0 && <li><b>Offene Shopfloor-Punkte im Bereich ({sfm.length}):</b> {sfm.slice(0, 3).map((p) => <Link key={p.id} to={`/sfm/${p.id}`} className="block text-brand-700 hover:underline">{p.nr} {p.title}</Link>)}</li>}
        {rk.length > 0 && <li><b>Kundenreklamationen der Produktgruppe:</b> {rk.length} – Fehlerbilder als Prüfschwerpunkt nehmen: {Array.from(new Set(rk.map((d) => d.fehlerbild || d.errorType))).slice(0, 4).join(', ')}</li>}
        {a.questions.some((q) => q.new2026) && <li><b>ISO 9001:2026:</b> {a.questions.filter((q) => q.new2026).length} Fragen mit neuen Schwerpunkten (Qualitätskultur, Ethik, Risiken/Chancen getrennt, Änderungsplanung, Klima).</li>}
        <li className="text-slate-500">Bei jeder Frage unter „Hilfe & Nachweise aus der App“ stehen passende Kennzahlen und frühere Feststellungen. Feststellungstexte und Maßnahmen schlägt die KI direkt in der Feststellung vor.</li>
      </ul>
    </Card>
  );
}

// =====================================================================================================
// Bericht (Druckansicht)
// =====================================================================================================
const TH = 'border border-slate-300 bg-brand-700 px-2 py-1 text-left font-semibold text-white';
const TD = 'border border-slate-300 px-2 py-1 align-top';
export function AuditReport({ id }: { id: string }) {
  const perm = usePerm();
  const s = useStore((x) => x);
  const a = s.audits.find((x) => x.id === id);
  const answeredQs = useMemo(() => a?.questions ?? [], [a]);
  if (!a) return <Empty>Audit nicht gefunden.</Empty>;
  if (perm.seeOnlyReleased && a.status !== 'abgeschlossen') return <Empty>Dieser Auditbericht ist noch nicht freigegeben.</Empty>;
  const sc = score(a);
  const draft = a.status !== 'abgeschlossen';
  return (
    <PrintDoc docType={a.kind === 'extern' ? 'Auditbericht (extern)' : 'Auditbericht'} docNo={a.nr} title={a.title} subtitle={<>{a.kind === 'extern' ? EXTERN_LABEL[a.externType ?? 'kunde'] : AUDIT_KIND_LABEL[a.kind]} · Auditdatum {fmtDate(a.date)}{a.endDate && a.endDate > a.date ? ` – ${fmtDate(a.endDate)}` : ''}</>}
      status={a.status === 'abgeschlossen' ? 'freigegeben' : a.status === 'bericht' ? 'in_pruefung' : 'entwurf'}
      created={{ by: a.lead, at: a.createdAt }} released={a.releasedAt ? { by: a.releasedBy, at: a.releasedAt, hash: a.hash } : null}
      classification="Intern – Weitergabe an Zertifizierer/Kunden nach Freigabe" back={{ to: `/audit/${a.id}`, label: 'Zurück zum Audit' }}
      entity={{ type: 'qaudit', id: a.id }} auditAppendix
      meta={[['Auditart', a.kind === 'extern' ? `${EXTERN_LABEL[a.externType ?? 'kunde']}${a.body ? ' – ' + a.body : ''}` : AUDIT_KIND_LABEL[a.kind]], ['Auditdatum', a.endDate && a.endDate > a.date ? `${fmtDate(a.date)} – ${fmtDate(a.endDate)}` : fmtDate(a.date)], ['Grundlage', isSupplierAudit(a) ? 'Audit-Checkliste Lieferanten der Firma' : a.kind === 'system' || a.kind === 'extern' ? 'ISO 9001:2026' + (a.chapters.length ? ` – Kapitel ${a.chapters.join(', ')}` : '') : a.kind === 'prozess' ? `Prozess ${a.process}${auditOrphan(a, s.mapProcesses) ? ' – nicht mehr in der Prozesslandkarte' : ''} (Turtle-Leitfragen)` : `Produktgruppe ${a.productGroup}${a.article ? ' – ' + a.article : ''}${a.sample ? `, Stichprobe ${a.sample} Stk.` : ''}`], ['Leitender Auditor', a.lead], ['Auditteam', a.team || '–'], ['Auditierte', a.auditee || '–'], ...(a.exec ? [['Durchführung', execLine(a.exec)] as [string, string]] : [])]}
      signatures={[{ role: 'Leitender Auditor', name: a.lead, at: a.status === 'geplant' ? null : a.date }, { role: 'Auditierter Bereich (zur Kenntnis)', name: a.auditee || null, at: null }, { role: 'Freigegeben', name: a.releasedBy || null, at: a.releasedAt || null, electronic: !!a.releasedAt }]}>
        {(a.exec || (a.teamMembers ?? []).some((m) => !m.removed) || a.leadException) && (
          <div className="mb-3 avoid-break" data-testid="print-team">
            <h2 className="mb-1 text-sm font-bold text-brand-900">Auditteam und Durchführung</h2>
            {a.exec && execNeedsConfirm(a.exec) && <p className="mb-1">Vertraulichkeit ({AUDIT_EXEC_LABEL[a.exec.mode]}): {a.exec.confChecked ? `bestätigt${a.exec.confBy ? ` von ${a.exec.confBy}` : ''}` : 'nicht bestätigt'}.</p>}
            <table className="w-full border-collapse"><thead><tr><th className={TH}>Person</th><th className={TH}>Rolle</th><th className={TH}>Unabhängigkeit</th></tr></thead>
              <tbody>{teamRows(a, teamCtx(s)).map((r) => <tr key={r.person + r.role} className="avoid-break"><td className={TD}>{r.person}</td><td className={TD}>{r.label}</td><td className={TD}>{r.exception && r.exception.reason.trim().length >= MIN_EXCEPTION ? `${r.exception.self ? 'Selbst-Ausnahme' : 'Ausnahme'}: ${r.exception.reason} (${r.exception.by || '–'})` : r.role === 'betreuer' ? 'Person der auditierten Seite' : r.conflicts.length ? `Hinweis: ${conflictText(r.conflicts)}` : 'unabhängig'}</td></tr>)}</tbody></table>
          </div>
        )}
        <h2 className="mb-1 text-sm font-bold text-brand-900">1 · Ergebnis</h2>
        <p className="mb-1">{sc.pct !== null && <>Erfüllungsgrad <b>{sc.pct} %</b>{a.kind !== 'extern' ? ` – ${GRADE_TEXT[sc.grade]}` : ''} · </>}{sc.haupt} Hauptabweichung(en) · {sc.neben} Nebenabweichung(en) · {sc.vp} Verbesserungspotenzial(e) · {sc.positiv} positive Feststellung(en){a.kind === 'produkt' && sc.defectPointsPerPart !== null ? ` · ${sc.defectPointsPerPart} Fehlerpunkte je Teil` : ''}</p>
        {a.summary && <p className="mb-2 whitespace-pre-wrap"><b>Zusammenfassung:</b> {a.summary}</p>}
        {a.strengths && <p className="mb-3 whitespace-pre-wrap"><b>Stärken:</b> {a.strengths}</p>}
        <h2 className="mb-1 mt-3 text-sm font-bold text-brand-900">2 · Feststellungen und Maßnahmen</h2>
        {a.findings.length === 0 ? <p>Keine Feststellungen.</p> : (
          <table className="mb-3 w-full border-collapse"><thead><tr><th className={TH}>Nr.</th><th className={TH}>Art</th><th className={TH}>Bezug</th><th className={TH}>Feststellung</th><th className={TH}>Ursache / Maßnahme</th><th className={TH}>Verantw. / Frist</th><th className={TH}>Status</th></tr></thead>
            <tbody>{a.findings.map((f) => { const m = f.measureId ? s.measures.find((x) => x.id === f.measureId) : undefined; return <tr key={f.id} className="avoid-break"><td className={TD}>{f.nr}</td><td className={TD}>{FINDING_LABEL[f.kind]}{f.defectClass ? ` (${f.defectClass})` : ''}</td><td className={TD}>{f.ref}</td><td className={TD}>{f.text}</td><td className={TD}>{f.cause && <div><i>Ursache:</i> {f.cause}</div>}{f.measure}</td><td className={TD}>{f.owner}{f.due ? ` · ${fmtDate(f.due)}` : ''}</td><td className={TD}>{f.closedAt ? `wirksam ${fmtDate(f.closedAt)}` : m ? (m.done ? 'Maßnahme erledigt' : 'offen') : f.kind === 'positiv' ? '–' : 'offen'}</td></tr>; })}</tbody></table>
        )}
        {answeredQs.length > 0 && <>
          <h2 className="mb-1 mt-3 text-sm font-bold text-brand-900">3 · Checkliste</h2>
          <table className="w-full border-collapse"><thead><tr><th className={TH + ' w-14'}>Bezug</th><th className={TH}>Frage</th><th className={TH + ' w-28'}>Bewertung</th><th className={TH}>Nachweis / Notiz</th></tr></thead>
            <tbody>{answeredQs.map((q) => { const x = a.answers[q.id]; return <tr key={q.id} className="avoid-break"><td className={TD}>{q.ref}</td><td className={TD}>{q.text}</td><td className={TD}>{x?.rating ? RATING_LABEL[x.rating as Exclude<AuditRating, ''>] : 'nicht bewertet'}</td><td className={TD}>{[x?.evidence, x?.note].filter(Boolean).join(' – ')}</td></tr>; })}</tbody></table>
        </>}
    </PrintDoc>
  );
}
