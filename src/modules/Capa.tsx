import { useMemo, useState } from 'react';
import { LuCheck, LuListChecks, LuTriangleAlert } from 'react-icons/lu';
import { act, measureState, useStore } from '../lib/store';
import { escalationLabel } from '../lib/picklists';
import { allMeasures } from '../lib/measureSource';
import { usePerm } from '../lib/perm';
import { Link } from '../lib/router';
import { cx, fmtDate, todayISO } from '../lib/util';
import { isOverdue } from '../lib/pruefLogic';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty, Hint, LockBanner, Stat } from '../components/ui';
import { MeasureBadges, MeasureExtras } from '../components/MeasureExtras';
import { KIND_LABEL, dueVerifications, kindOf, mayComplete, verifyClosed } from '../lib/measureVerifyLogic';
import type { MeasureKind } from '../types';

const STEPS: [string, string, string] = [
  'Zentrale Übersicht aller Maßnahmen aus 8D-Reports (D5/D7), der Prozess-FMEA, dem Produkt-Pareto, dem Shopfloor-Meeting und aus Audit-Feststellungen – eine Liste statt vieler Excel-Tabellen.',
  'Hier wird nichts doppelt eingegeben: Maßnahmen entstehen im 8D bzw. in der FMEA. Im Cockpit hakst du sie ab, sobald sie erledigt sind.',
  'Überfällige Maßnahmen werden automatisch eskaliert: bis 7 Tage Erinnerung, bis 14 Tage Eskalation an die QM-Leitung, danach an die Geschäftsleitung.',
];

export function CapaPage() {
  const perm = usePerm();
  const measures = useStore(allMeasures);
  const reports = useStore((s) => s.reports);
  const analyses = useStore((s) => s.analyses);
  const fmea = useStore((s) => s.fmea);
  const sfm = useStore((s) => s.sfmPoints);
  const audits = useStore((s) => s.audits);
  const risks = useStore((s) => s.risks);
  const reviews = useStore((s) => s.reviews);
  const suppliers = useStore((s) => s.suppliers);
  const lpaRuns = useStore((x) => x.lpaRuns);
  const liveSessions = useStore((x) => x.liveSessions);
  const lateOrders = useStore((s) => s.orders.filter((o) => isOverdue(o, todayISO())));
  const [f, setF] = useState<'offen' | 'ueberfaellig' | 'erledigt' | 'alle'>('offen');
  const [owner, setOwner] = useState('');
  const [kind, setKind] = useState<MeasureKind | ''>('');

  const enriched = useMemo(() => measures.map((m) => ({ m, st: measureState(m) })), [measures]);
  const open = enriched.filter((x) => !x.m.done);
  const overdue = open.filter((x) => x.st.overdue);
  const done = enriched.filter((x) => x.m.done);
  const owners = Array.from(new Set(measures.map((m) => m.owner))).sort();
  const verifyDue = dueVerifications(measures, todayISO());

  const rows = enriched
    .filter((x) => (f === 'offen' ? !x.m.done : f === 'ueberfaellig' ? x.st.overdue : f === 'erledigt' ? x.m.done : true))
    .filter((x) => !owner || x.m.owner === owner)
    .filter((x) => !kind || kindOf(x.m) === kind)
    .sort((a, b) => (b.st.days - a.st.days) || a.m.due.localeCompare(b.m.due));

  const ref = (m: (typeof measures)[number]) => {
    if (m.refType === 'analysis') { const a = analyses.find((x) => x.id === m.refId); return { label: a ? a.nr : 'Analyse', to: a ? `/analyse/${a.id}` : '/analyse' }; }
    if (m.refType === '8d') { const r = reports.find((x) => x.id === m.refId); return r ? { label: r.nr, to: `/8d/${r.id}` } : { label: '8D', to: '/8d' }; }
    if (m.refType === 'audit') { const a = audits.find((x) => x.id === m.refId); return { label: a ? a.nr : 'Audit', to: a ? `/audit/${a.id}` : '/audit' }; }
    if (m.refType === 'sfm') { const p = sfm.find((x) => x.id === m.refId); return { label: p ? `Shopfloor ${p.nr}` : 'Shopfloor', to: p ? `/sfm/${p.id}` : '/sfm' }; }
    if (m.refType === 'lieferant') { const x = (suppliers ?? []).find((y) => y.id === m.refId); return { label: x ? x.name : 'Lieferant', to: x ? `/lieferanten/${x.id}` : '/lieferanten' }; }
    if (m.refType === 'workshop') { const x = (liveSessions ?? []).find((y) => y.id === m.refId); return { label: x ? `${x.kind === 'qa' ? 'Q&A' : 'Workshop'} ${x.nr}` : 'Workshop', to: '/live' }; }
    if (m.refType === 'lpa') { const x = (lpaRuns ?? []).find((y) => y.id === m.refId); return { label: x ? x.nr : 'LPA', to: x ? `/lpa/${x.id}` : '/lpa' }; }
    if (m.refType === 'pareto') { const [y, g] = m.refId.split('-'); return { label: `Pareto ${g} ${y}`, to: `/pareto/${m.refId}` }; }
    if (m.refType === 'risiko') { const r = (risks ?? []).find((x) => x.id === m.refId); return { label: r ? r.nr : 'Risiko', to: r ? `/risiken/matrix/${r.id}` : '/risiken' }; }
    if (m.refType === 'review') { const r = (reviews ?? []).find((x) => x.id === m.refId); return { label: r ? r.nr : 'Managementbewertung', to: r ? `/managementbewertung/${r.id}` : '/managementbewertung' }; }
    const fr = fmea.find((x) => x.id === m.refId);
    return { label: fr ? `FMEA ${fr.nr}` : 'FMEA', to: fr ? `/fmea/${fr.docId}/s6` : '/fmea' };
  };

  return (
    <ToolFrame
      title="Maßnahmen-Cockpit (CAPA)"
      icon={<LuListChecks />}
      subtitle={<>Alle offenen Maßnahmen aus 8D, FMEA, Pareto, Shopfloor und Audits mit Eskalation (CAPA <Hint term="capa" className="ml-1 align-middle" />)</>}
      steps={STEPS}
      onExport={() => window.print()}
      banner={!perm.editCapa ? <LockBanner>Für deine Rolle ist das Cockpit nur lesbar.</LockBanner> : undefined}
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Offen" value={open.length} tone="amber" />
        <Stat label="Nachprüfung fällig" value={verifyDue.length} tone={verifyDue.length ? 'red' : 'green'} />
        <Stat label="Überfällig" value={overdue.length} tone={overdue.length ? 'red' : 'green'} />
        <Stat label="Erledigt" value={done.length} tone="green" />
        <Stat label="Erledigungsquote" value={`${measures.length ? Math.round((done.length / measures.length) * 100) : 0} %`} />
      </div>

      {overdue.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border-2 border-red-300 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-800" role="alert" data-testid="escalation">
          <LuTriangleAlert className="mt-0.5 shrink-0 text-lg" />
          <div>{overdue.length} Maßnahme{overdue.length === 1 ? ' ist' : 'n sind'} überfällig – Eskalation aktiv.
            <ul className="mt-1 text-xs font-medium">{overdue.map((x) => <li key={x.m.id}>• {x.m.title} ({x.m.owner}, {x.st.days} Tage): {escalationLabel(x.st.level)}</li>)}</ul>
          </div>
        </div>
      )}

      {verifyDue.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border-2 border-amber-300 bg-amber-50 px-3 py-2.5 text-sm font-semibold text-amber-900" role="status" data-testid="verify-due">
          <LuTriangleAlert className="mt-0.5 shrink-0 text-lg" />
          <div>{verifyDue.length} Wirksamkeitsprüfung{verifyDue.length === 1 ? ' ist' : 'en sind'} fällig – Ergebnis „wirksam“ oder „nicht wirksam“ eintragen.
            <ul className="mt-1 text-xs font-medium">{verifyDue.map((m) => <li key={m.id}>• {m.title} ({m.owner || '–'}, Termin {fmtDate(m.verifyDue)})</li>)}</ul>
          </div>
        </div>
      )}

      {lateOrders.length > 0 && (
        <Card title="Überfällige Prüfaufträge (Wareneingang)" icon={<LuTriangleAlert className="text-red-600" />}>
          <ul className="space-y-1.5 text-sm" data-testid="late-orders">
            {lateOrders.map((o) => <li key={o.id} className="flex flex-wrap items-center gap-2"><span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">Kat. {o.cat}</span><Link to={`/pruef/${o.id}`} className="font-semibold text-brand-700 underline">{o.nr}</Link> {o.article} <span className="text-xs text-red-700">Frist {fmtDate(o.due)}</span></li>)}
          </ul>
        </Card>
      )}

      <Card>
        <div className="no-print mb-3 flex flex-wrap items-center gap-2">
          <div className="flex gap-1.5" role="group" aria-label="Filter">
            {([['offen', 'Offen'], ['ueberfaellig', 'Überfällig'], ['erledigt', 'Erledigt'], ['alle', 'Alle']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setF(k)} className={cx('rounded-full border px-3 py-1.5 text-xs font-bold', f === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{l}</button>
            ))}
          </div>
          <select value={kind} onChange={(e) => setKind(e.target.value as MeasureKind | '')} aria-label="Nach Maßnahmentyp filtern" className="ml-auto rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm" data-testid="kind-filter">
            <option value="">Alle Typen</option>{(Object.keys(KIND_LABEL) as MeasureKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
          <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Nach Verantwortlichem filtern" className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm">
            <option value="">Alle Verantwortlichen</option>{owners.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </div>

        {rows.length === 0 ? <Empty>Keine Maßnahmen in dieser Ansicht.</Empty> : (
          <ul className="space-y-2" data-testid="capa-list">
            {rows.map(({ m, st }) => {
              const r = ref(m);
              return (
                <li key={m.id} data-measure={m.id} className={cx('flex flex-wrap items-center gap-3 rounded-xl border p-3', m.done ? 'border-emerald-200 bg-emerald-50/40' : st.overdue ? (st.level >= 2 ? 'border-red-400 bg-red-50' : 'border-red-300 bg-red-50/60') : 'border-slate-200 bg-white')}>
                  <div className="min-w-[220px] flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-bold text-white">{m.phase}</span>
                      <Link to={r.to} className="font-bold text-brand-700 underline">{r.label}</Link>
                      {m.refType === '8d' && (() => { const rep = reports.find((x) => x.id === m.refId); const x = rep?.supplierId ? (suppliers ?? []).find((y) => y.id === rep.supplierId) : undefined; return x ? <Link to={`/lieferanten/${x.id}`} className="font-semibold text-slate-700 underline" data-testid="capa-supplier">Lieferant {x.name}</Link> : null; })()}
                      {st.overdue && <span className="rounded bg-red-600 px-1.5 py-0.5 font-bold text-white">ÜBERFÄLLIG {st.days} T</span>}
                      {m.done && <span className="rounded bg-emerald-700 px-1.5 py-0.5 font-bold text-white">ERLEDIGT {fmtDate(m.doneAt)}</span>}
                      <MeasureBadges m={m} />
                    </div>
                    <div className={cx('mt-1 text-sm font-semibold', m.done ? 'text-slate-500 line-through' : 'text-slate-900')}>{m.title}</div>
                    {st.overdue && <div className="mt-0.5 text-[11px] font-bold text-red-700">{escalationLabel(st.level)}</div>}
                  </div>
                  <div className="text-sm"><div className="text-[11px] font-semibold uppercase text-slate-500">Verantwortlich</div>{m.owner}</div>
                  <div className="text-sm"><div className="text-[11px] font-semibold uppercase text-slate-500">Frist</div>{fmtDate(m.due)}</div>
                  <Btn small variant={m.done ? 'secondary' : 'success'} icon={<LuCheck />} disabled={!perm.editCapa || (!m.done && !mayComplete(m)) || (m.done && verifyClosed(m))}
                    title={!m.done && !mayComplete(m) ? 'Eine Änderung gilt erst nach der Freigabe als erledigt.' : m.done && verifyClosed(m) ? 'Die Wirksamkeit ist geprüft – die Maßnahme bleibt erledigt.' : undefined}
                    onClick={() => act.toggleMeasure(m.id)}>{m.done ? 'Wieder öffnen' : 'Erledigt'}</Btn>
                  <MeasureExtras m={m} canEdit={perm.editCapa} canApprove={perm.approve} />
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </ToolFrame>
  );
}
