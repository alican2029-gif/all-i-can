import { AI_SHORT, aiMode, remoteAi } from '../lib/aiBackend';
import { PersonField } from '../components/PersonField';
import { useMemo, useState } from 'react';
import { countInFirstReview, officialDefects, reviewNote } from '../lib/firstReviewLogic';
import { useReviewCtx } from '../lib/firstReviewStore';
import { LuArrowRight, LuBookOpen, LuChartColumn, LuCheck, LuFileSpreadsheet, LuListChecks, LuLoader, LuPlus, LuRefreshCw, LuSave, LuShieldCheck, LuSparkles, LuTrash2, LuTriangleAlert, LuUpload, LuX } from 'react-icons/lu';
import { type Defect, type Delivery, type FaultEntry, type Improvement, type ParetoItem, type ParetoRelease, type ParetoSheet, type ParetoSnapRow } from '../types';
import { act, useStore } from '../lib/store';
import { actCatalog, actPareto, actRelease, escalate, releaseHash, releaseId } from '../lib/paretoStore';
import { bestMatch, variants } from '../lib/faultCatalog';
import {
  DELIVERY_FIELDS, DELIVERY_TEMPLATE, IMPROVEMENTS, PERIOD_LABEL, UNASSIGNED, UNASSIGNED_LABEL, computePareto, isAggregateGroup, defectGroup, fmtN, fmtPct, forecast, forecastOf, impLabel, itemComplete, mapDeliveryHeader, parseQuarter,
  VERDICT_LABEL, effectiveness, sheetId, statDate, suggestFor, type Basis, type Effect, type CountMode, type ParetoResult, type ParetoRow, type Period,
} from '../lib/paretoLogic';
import { barBox, chartWidth } from '../lib/paretoChartLogic';
import { download, parseCsv, parseDate } from '../lib/pruefLogic';
import { exportFormPa01 } from '../lib/paretoExport';
import { fileName } from '../lib/brand';
import { go, Link } from '../lib/router';
import { cx, fmtDate, todayISO } from '../lib/util';
import { toast } from '../lib/toast';
import { erpName } from '../lib/masterData';
import { Redirect } from '../components/Redirect';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Collapsible, Empty, LinkBtn, LockBanner, Notice, SelectField, Stat, TextField } from '../components/ui';
import { pickLabels, pickOptions, restTypeLabel } from '../lib/picklists';
import { articleHits, groupOfArticleNo, hitLabel } from '../lib/articles';

const STEPS: [string, string, string] = [
  'Produkt-Pareto: Welche Fehlerbilder verursachen bei einer Produktgruppe die meisten Reklamationen – je Quartal und Jahr, mit echter Reklamationsquote aus den Liefermengen.',
  'Jahr, Quartal und Produktgruppe wählen, Liefermengen aus dem ERP als CSV laden. Für die Top 5 musst du Maßnahme, Verbesserungsstufe, Verursacher, Status, Verantwortlich und Frist festlegen.',
  'Die Reklamationen kommen automatisch aus Modul 1 (nach Lieferdatum, ohne Kulanz / verrechnete Fälle). Vollständige Top-5-Maßnahmen landen im Maßnahmen-Cockpit, die Vorrausschau fürs Folgejahr rechnet sich selbst, Export in die Original-Vorlage FB-PA-01.',
];
const Y = new Date().getFullYear();
const TONE: Record<string, string> = { green: 'bg-emerald-100 text-emerald-800 border-emerald-300', amber: 'bg-amber-100 text-amber-900 border-amber-300', red: 'bg-red-100 text-red-800 border-red-300' };
const impTone = (v: Improvement | null | undefined) => IMPROVEMENTS.find((x) => x.v === v)?.tone;

type Sug = { measure: string; imp: Improvement; cause: string; status: 'offen' | 'abgeschlossen'; why: string };

export function ParetoPage({ param }: { param?: string }) {
  if (param === 'katalog') return <Redirect to="/fehlerbilder" />;
  return <ParetoMain param={param} />;
}

/** Freigegebenen Stand in die normale Ergebnisform bringen (Meldungen per ID nachschlagen). */
function fromSnap(r: ParetoRelease, defects: Defect[]): ParetoResult {
  const byId = new Map(defects.map((d) => [d.id, d]));
  const row = (x: ParetoSnapRow | null): ParetoRow | null => (x ? { ...x, defects: x.ids.map((id) => byId.get(id)).filter(Boolean) as Defect[] } : null);
  return { rows: r.snap.rows.map((x) => row(x)!), rest: row(r.snap.rest), kGoodwill: row(r.snap.kGoodwill), kCharged: row(r.snap.kCharged), total: r.snap.total, totalAll: r.snap.totalAll, quarters: r.snap.quarters, year: r.snap.year, usedCreatedAt: 0, defects: r.snap.defectIds.map((id) => byId.get(id)).filter(Boolean) as Defect[] };
}
const periodEnd = (y: number, p: Period) => (p === 'J' ? `${y}-12-31` : new Date(Date.UTC(y, Number(p[1]) * 3, 0)).toISOString().slice(0, 10));

function ParetoMain({ param }: { param?: string }) {
  const role = useStore((s) => s.role);
  const allDefects = useStore((s) => s.defects);
  const rc = useReviewCtx();
  // Paket 5.3a: Meldungen in der Erstprüfung zählen für alle (auch QM) nicht – Hinweis „zzgl. n in Erstprüfung“
  const defects = useMemo(() => officialDefects(allDefects, rc.flagOn), [allDefects, rc.flagOn]);
  const inReviewN = countInFirstReview(allDefects, rc.flagOn, rc.viewer.qm ? undefined : rc.viewer.depts);
  const deliveries = useStore((s) => s.deliveries);
  const groups = useStore((s) => s.productGroups);
  const sheets = useStore((s) => s.paretoSheets);
  const measures = useStore((s) => s.measures);
  useStore((s) => s.settings);
  const cat = useStore((s) => s.faultCatalog);
  const releases = useStore((s) => s.paretoReleases);
  const [view, setView] = useState<'frei' | 'aktuell'>('frei');
  const [reason, setReason] = useState('');
  const [verify, setVerify] = useState<boolean | null>(null);
  const [py, pg] = param ? [Number(param.split('-')[0]), param.split('-').slice(1).join('-')] : [0, ''];
  const years = useMemo(() => Array.from(new Set([Y, ...defects.filter((d) => d.origin === 'reklamation').map((d) => Number(statDate(d).slice(0, 4))), ...deliveries.map((d) => d.year)])).sort((a, b) => b - a), [defects, deliveries]);
  const [year, setYear] = useState(py || Y);
  const [period, setPeriod] = useState<Period>('J');
  const known = useMemo(() => new Set(groups.map((g) => g.code)), [groups]);
  const [group, setGroup] = useState(pg || groups[0]?.code || UNASSIGNED);
  const [basis, setBasis] = useState<Basis>('reklamation');
  const [mode, setMode] = useState<CountMode>('stk');
  const [sel, setSel] = useState<string | null>(null);
  const [sugs, setSugs] = useState<Record<string, Sug>>({});
  const [busy, setBusy] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const live = useMemo(() => computePareto(defects, deliveries, { year, period, group, basis, mode, known }, cat), [defects, deliveries, year, period, group, basis, mode, cat, known]);
  const liveSheet = sheets.find((s) => s.id === sheetId(year, group));
  const rels = releases.filter((r) => r.id === releaseId(year, period, group)).sort((a, b) => b.version - a.version);
  const rel = rels[0];
  const frozen = !!rel && view === 'frei';
  const res = useMemo(() => (frozen ? fromSnap(rel!, defects) : live), [frozen, rel, defects, live]);
  const sheet = frozen ? rel!.snap.sheet ?? undefined : liveSheet;
  const canEdit = (role === 'bearbeiter' || role === 'leitung') && !frozen && group !== UNASSIGNED;
  const eff = useMemo(() => effectiveness(defects, deliveries, liveSheet, measures, cat, basis, todayISO()), [defects, deliveries, liveSheet, measures, cat, basis]);
  const added = rel ? live.defects.filter((d) => !rel.snap.defectIds.includes(d.id)) : [];
  const removed = rel ? rel.snap.defectIds.filter((id) => !live.defects.some((d) => d.id === id)).length : 0;
  const issues = useMemo(() => { const v = variants(cat, defects.filter((d) => d.origin === 'reklamation')); const pr = defects.filter((d) => d.fehlerbildProposal && !d.fehlerbild); return { v: v.length, p: pr.length }; }, [cat, defects]);
  const fc = forecast(res, sheet);
  const top = res.rows.filter((r) => r.top);
  const done = top.filter((r) => itemComplete(sheet?.items[r.key])).length;
  const allClosed = top.length > 0 && top.every((r) => sheet?.items[r.key]?.status === 'abgeschlossen' && itemComplete(sheet?.items[r.key]));
  const status = rel ? 'freigegeben' : !top.length ? 'offen' : done < top.length ? 'offen' : allClosed ? 'in_pruefung' : 'in_arbeit';
  const uncat = live.rows.filter((r) => r.uncat).length;
  const checks = [
    { ok: !isAggregateGroup(group), t: 'Eine Produktgruppe gewählt (eine Auswertung je Produktgruppe)' },
    { ok: periodEnd(year, period) < todayISO(), t: `Zeitraum ${PERIOD_LABEL[period]} ${year} ist vorbei` },
    { ok: (period === 'J' ? live.year.delStk : live.quarters[Number(period[1]) - 1]?.delStk ?? 0) > 0, t: 'Liefermengen für den Zeitraum geladen' },
    { ok: uncat === 0, t: 'Alle Fehlerbilder im Katalog (keine Schreibvarianten)' },
    { ok: live.rows.filter((r) => r.top).every((r) => itemComplete(liveSheet?.items[r.key])), t: 'Top 5 vollständig bewertet' },
  ];
  const groupName = group === 'alle' ? 'Alle Produktgruppen' : group === UNASSIGNED ? UNASSIGNED_LABEL : `${groups.find((g) => g.code === group)?.name ?? group} (${group})`;
  const counts = useMemo(() => { const m: Record<string, number> = {}; defects.forEach((d) => { if (d.origin === 'reklamation' && statDate(d).startsWith(String(year))) { const g = defectGroup(d, known); m[g] = (m[g] ?? 0) + 1; } }); return m; }, [defects, year, known]);

  /** Export: freigegebener Stand (revisionssicher) – sonst nur als ENTWURF */
  const exportX = async () => {
    const fromRel = !!rel && frozen;
    const yearDel = fromRel ? rel!.snap.deliveries.map(([q, aufnr, qty, artnr], i) => ({ id: String(i), year, q: q as 1 | 2 | 3 | 4, aufnr, qty, artnr, group })) : deliveries.filter((d) => d.year === year && (group === 'alle' || d.group === group));
    const b = await exportFormPa01({ year, period, group, groupName, res, sheet, deliveries: yearDel, groups, mode, draft: !fromRel, release: fromRel ? { version: rel!.version, by: rel!.by, at: rel!.releasedAt, hash: rel!.hash } : undefined });
    download(`${fileName('Produkt-Pareto', group, year, period !== 'J' && period, fromRel ? `V${rel!.version}` : 'ENTWURF')}.xlsx`, b, b.type);
    toast(fromRel ? `Excel aus freigegebener Version ${rel!.version} exportiert.` : 'Als ENTWURF exportiert – nicht freigegeben.');
  };

  const runAi = async () => {
    const todo = top.filter((t) => !itemComplete(sheet?.items[t.key]));
    if (!todo.length) { toast('Alle Top-5-Fehler sind bereits bewertet.'); return; }
    setBusy(true);
    try {
      let out: Record<string, Sug> = {};
      if (aiMode() !== 'sim') {
        try {
          const j = await remoteAi({ app: 'ALL I CAN', action: 'pareto_top5', language: 'de', group: groupName, year, items: todo.map((t) => ({ key: t.key, count: t.n, descriptions: t.defects.slice(0, 8).map((d) => d.description) })) }) as { suggestions?: unknown[] };
          for (const x of (j.suggestions ?? []) as { key: string; measure: string; improvement: number; cause: string; status?: string }[]) {
            if (todo.some((t) => t.key === x.key) && [0, 25, 50, 75, 100].includes(Number(x.improvement))) out[x.key] = { measure: x.measure, imp: Number(x.improvement) as Improvement, cause: x.cause, status: x.status === 'abgeschlossen' ? 'abgeschlossen' : 'offen', why: `Vorschlag der KI (${AI_SHORT[aiMode()]}).` };
          }
        } catch { out = {}; }
      }
      if (!Object.keys(out).length) { await new Promise((r) => setTimeout(r, 600)); todo.forEach((t) => { const s = suggestFor(t.key, t.defects); out[t.key] = { measure: s.measure, imp: s.imp, cause: s.cause, status: s.status, why: s.why }; }); }
      setSugs(out);
      toast(`${Object.keys(out).length} KI-Vorschläge – in der Top-5-Tabelle prüfen.`);
    } finally { setBusy(false); }
  };

  return (
    <ToolFrame title="Produkt-Pareto & Quartalsauswertung" icon={<LuChartColumn />} steps={STEPS} subtitle={<>{groupName} · {year} · {PERIOD_LABEL[period]}</>}
      status={status} statusLabel={group === UNASSIGNED ? 'Nur Ansicht – ohne Produktgruppe' : rel ? `Freigegeben V${rel.version}${frozen ? '' : ' · Ansicht: aktueller Stand'}` : !top.length ? 'Keine Reklamationen' : done < top.length ? `Top 5: ${done}/${top.length} bewertet` : allClosed ? 'Bereit zur Freigabe' : 'Top 5 bewertet – Maßnahmen laufen'}
      onExport={() => window.print()}
      headerExtra={<Btn variant="secondary" icon={<LuFileSpreadsheet />} data-testid="export-pareto" disabled={!res.totalAll} onClick={exportX}>{rel && frozen ? `Excel exportieren (V${rel.version})` : 'Excel als Entwurf exportieren'}</Btn>}
      audit={{ type: 'pareto', id: sheetId(year, group) }}
      ai={
        <Card tone="ai" title="ALL I CAN KI-Assistent" icon={<LuSparkles className="text-amber-500" />} right={<span className={cx('rounded-full px-2 py-0.5 text-xs font-bold', aiMode() !== 'sim' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600')}>{AI_SHORT[aiMode()]}</span>}>
          <p className="mb-3 text-xs text-slate-600">Liest die Fehlerbeschreibungen der noch nicht bewerteten Top-5-Fehler und schlägt je Fehlerbild eine Maßnahme, die Verbesserungsstufe und den Verursacher vor. Vorschläge erscheinen als <b>Entwurf</b> in der Tabelle.</p>
          <Btn variant="soft" data-testid="ai-top5" disabled={!canEdit || busy || !top.length} onClick={runAi} icon={busy ? <LuLoader className="animate-spin" /> : <LuSparkles />} className="!justify-start">Top 5 Fehler analysieren & Maßnahmen vorschlagen</Btn>
          {Object.keys(sugs).length > 0 && <p className="mt-2 text-xs text-amber-800">{Object.keys(sugs).length} Vorschläge offen – je Zeile „Prüfen & übernehmen“, dann Verantwortlich/Frist ergänzen und speichern.</p>}
        </Card>
      }
      banner={role === 'leser' ? <LockBanner>Rolle <b>Leser</b>: Auswertung im Lese-Modus.</LockBanner> : undefined}>

      <div data-pareto-print><style>{'@media print{[data-pareto-print] table{min-width:0 !important}[data-pareto-print] .overflow-x-auto{overflow:visible !important}[data-pareto-print] .pareto-svg{width:100% !important;height:auto !important}[data-pareto-print] table{width:100% !important}[data-pareto-print] td,[data-pareto-print] th{white-space:normal !important;overflow-wrap:anywhere;font-size:10px !important;padding-top:2px !important;padding-bottom:2px !important}[data-pareto-print] button,[data-pareto-print] input,[data-pareto-print] select,[data-pareto-print] textarea{display:none !important}}'}</style>
      {/* Filterleiste */}
      <div className="no-print z-20 -mx-1 rounded-2xl lg:sticky lg:top-[57px] border border-slate-200 bg-white/90 p-3 shadow-sm backdrop-blur" data-testid="filterbar">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <Sel label="Jahr" value={String(year)} onChange={(v) => setYear(Number(v))} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
          <Sel label="Quartal" value={period} onChange={(v) => setPeriod(v as Period)} options={(Object.keys(PERIOD_LABEL) as Period[]).map((p) => ({ value: p, label: PERIOD_LABEL[p] }))} />
          <Sel label="Produktgruppe" value={group} onChange={(v) => { setGroup(v); setSel(null); setSugs({}); }} options={[{ value: 'alle', label: 'Alle Produktgruppen' }, ...(counts[UNASSIGNED] || group === UNASSIGNED ? [{ value: UNASSIGNED, label: `${UNASSIGNED_LABEL}${counts[UNASSIGNED] ? ` · ${counts[UNASSIGNED]}` : ''}` }] : []), ...[...groups].sort((a, b) => (counts[b.code] ?? 0) - (counts[a.code] ?? 0)).map((g) => ({ value: g.code, label: `${g.name} (${g.code})${g.active === false ? ' – deaktiviert' : ''}${counts[g.code] ? ` · ${counts[g.code]}` : ''}` }))]} />
          <Sel label="Basis" value={basis} onChange={(v) => setBasis(v as Basis)} options={[{ value: 'reklamation', label: 'Kundenreklamationen' }, { value: 'alle', label: 'Alle Meldungen (inkl. intern)' }]} />
          <Sel label="Zählweise" value={mode} onChange={(v) => setMode(v as CountMode)} options={[{ value: 'stk', label: 'Stück (betroffene Menge)' }, { value: 'anzahl', label: 'Anzahl Meldungen' }]} />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {canEdit && <Btn small variant="soft" icon={<LuUpload />} data-testid="open-import" onClick={() => setShowImport(!showImport)}>Liefermengen importieren</Btn>}
          <LinkBtn to="/fehlerbilder" small variant="soft" icon={<LuBookOpen aria-hidden />} data-testid="to-catalog">Fehlerbild-Katalog{issues.v + issues.p > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-xs font-bold text-amber-950">{issues.v + issues.p}</span>}</LinkBtn>
          {rel && (
            <span className="ml-auto inline-flex rounded-full bg-slate-100 p-0.5 text-xs font-semibold" role="group" aria-label="Ansicht">
              <button type="button" onClick={() => setView('frei')} data-testid="view-frei" className={cx('rounded-full px-3 py-1', frozen ? 'bg-white shadow' : 'text-slate-500')}>Freigegeben V{rel.version}</button>
              <button type="button" onClick={() => setView('aktuell')} data-testid="view-aktuell" className={cx('rounded-full px-3 py-1', !frozen ? 'bg-white shadow' : 'text-slate-500')}>Aktueller Stand{added.length ? ` (+${added.length})` : ''}</button>
            </span>
          )}
          {sheet && <span className="self-center text-xs text-slate-500">Folgetermin {sheet.followUp ? fmtDate(sheet.followUp) : '–'}</span>}
        </div>
      </div>

      {inReviewN > 0 && <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="review-note"><b>{reviewNote(inReviewN)}:</b> interne Meldungen warten auf die Erstprüfung ihrer Abteilung und zählen hier, in der Freigabe und in den Kennzahlen erst nach der Freigabe.</p>}
      {group === UNASSIGNED && <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="unassigned-note"><b>Nicht zugeordnet:</b> Meldungen ohne (gültige) Produktgruppe. Sie zählen in „Alle Produktgruppen“ mit, aber in keiner einzelnen Gruppe. Nur Ansicht: Bewertung, Liefermengen und Freigabe gibt es je Produktgruppe – die Produktgruppe in der jeweiligen Meldung nachtragen, dann wandert sie in ihre Gruppe.</p>}
      {group === 'alle' && (() => { const n = live.defects.filter((d) => defectGroup(d, known) === UNASSIGNED).length; return n > 0 ? <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="unassigned-hint">Davon <b>{n}</b> {n === 1 ? 'Meldung' : 'Meldungen'} ohne Produktgruppe – einzeln unter „{UNASSIGNED_LABEL}“ auswählbar.</p> : null; })()}

      {showImport && canEdit && <DeliveryImport year={year} group={group} onDone={() => setShowImport(false)} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={mode === 'stk' ? 'Reklamierte Elemente' : 'Reklamationen'} value={<span data-testid="kpi-total">{fmtN(res.total)}</span>} sub={`${res.rows.length} Fehlerbilder${res.kGoodwill || res.kCharged ? ` · + ${(res.kGoodwill?.n ?? 0) + (res.kCharged?.n ?? 0)} (Kulanz/verrechnet)` : ''}`} />
        <Stat label="Gelieferte Elemente" value={fmtN(period === 'J' ? res.year.delStk : res.quarters[Number(period[1]) - 1].delStk)} sub={`${fmtN(period === 'J' ? res.year.delKom : res.quarters[Number(period[1]) - 1].delKom)} Kommissionen`} tone={res.year.delStk ? 'plain' : 'amber'} />
        <Stat label="Reklamationsquote (Stk.)" value={fmtPct(period === 'J' ? res.year.quoteStk : res.quarters[Number(period[1]) - 1].quoteStk, 2)} tone={sheet?.limit != null && (res.year.quoteStk ?? 0) > sheet.limit ? 'red' : 'plain'} sub={sheet?.limit != null ? `Soll ≤ ${fmtPct(sheet.limit, 2)}` : 'Soll-Limit unten festlegen'} />
        <Stat label="Vorrausschau Folgejahr" value={fmtPct(fc.expQuote, 2)} tone={fc.gain != null && fc.gain > 0 ? 'green' : 'plain'} sub={fc.gain != null ? `erwartete Verbesserung ${fmtPct(fc.gain, 2)}` : `${fmtN(fc.expected, 1)} Elemente erwartet`} />
      </div>
      {frozen && <Notice kind="ok"><b>Freigegebener Stand V{rel!.version}</b> vom {fmtDate(rel!.releasedAt)} ({rel!.by}) – eingefroren, ändert sich nicht mehr.{added.length + removed > 0 && <> Seitdem: <b data-testid="nachmeldungen">{added.length} Nachmeldungen</b> (+{fmtN(added.reduce((a, d) => a + Math.max(1, d.qty ?? 1), 0))} Stk.){removed ? `, ${removed} entfallen` : ''} – sichtbar unter „Aktueller Stand“.</>}</Notice>}
      {!frozen && uncat > 0 && <Notice kind="warn">{uncat} Fehlerbilder sind nicht im Katalog (Schreibvarianten) – sie verfälschen die Rangfolge. <Link to="/fehlerbilder" className="font-semibold underline">Im Katalog bereinigen</Link></Notice>}
      {res.usedCreatedAt > 0 && <Notice kind="warn">{res.usedCreatedAt} Meldungen ohne Lieferdatum – dort wird ersatzweise das Meldedatum verwendet. Laut Auswertungsregel zählt das Lieferdatum.</Notice>}
      {!res.year.delStk && group !== UNASSIGNED && <Notice kind="warn">Für {groupName} {year} sind keine Liefermengen geladen – ohne sie gibt es keine Reklamationsquote. „Liefermengen importieren“ (CSV aus {erpName()}).</Notice>}

      <Card title={<>Pareto-Diagramm <span className="ml-1 text-xs font-normal text-slate-500">absteigend · Top 5 rot · kumulierte Linie</span></>} icon={<LuChartColumn />}>
        {res.rows.length === 0 && !res.rest ? <Empty>Keine Reklamationen für diese Auswahl.</Empty> : <ParetoChart res={res} sel={sel} onSel={(k) => setSel(sel === k ? null : k)} />}
        {sel && <DrillDown keyName={sel} rows={[...res.rows, ...(res.rest ? [res.rest] : [])]} onClose={() => setSel(null)} />}
      </Card>

      <Card title={<>Top 5 – Maßnahmen-Pflicht <span className={cx('ml-2 rounded-full px-2 py-0.5 text-xs font-bold', done === top.length && top.length ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700')} data-testid="top5-progress">{done}/{top.length} vollständig</span></>} icon={<LuListChecks />}>
        {top.length === 0 ? <Empty>Keine Fehlerbilder.</Empty> : (
          <><table className="print-only w-full border-collapse text-[11px]" data-testid="top5-print"><thead><tr>{['#', 'Fehlerbild', 'Maßnahme', 'Verbesserung', 'Verursacher', 'Status', 'Verantwortlich', 'Frist'].map((h) => <th key={h} className="border border-slate-500 px-1.5 py-1 text-left">{h}</th>)}</tr></thead>
            <tbody>{top.map((r, i) => { const it = sheet?.items[r.key]; return <tr key={r.key} className="avoid-break"><td className="border border-slate-400 px-1.5 py-1">{i + 1}</td><td className="border border-slate-400 px-1.5 py-1 font-semibold">{r.key} ({fmtN(r.n)})</td><td className="border border-slate-400 px-1.5 py-1">{it?.measure || '–'}</td><td className="border border-slate-400 px-1.5 py-1">{it?.improvement != null ? `${it.improvement} %` : '–'}</td><td className="border border-slate-400 px-1.5 py-1">{it?.cause || '–'}</td><td className="border border-slate-400 px-1.5 py-1">{it?.status || '–'}</td><td className="border border-slate-400 px-1.5 py-1">{it?.owner || '–'}</td><td className="border border-slate-400 px-1.5 py-1">{it?.due ? fmtDate(it.due) : '–'}</td></tr>; })}</tbody></table>
          <div className="no-print space-y-3" data-testid="top5">
            {top.map((r, i) => <TopRow key={`${sheetId(year, group)}-${r.key}`} rank={i + 1} row={r} year={year} group={group} item={sheet?.items[r.key]} sug={sugs[r.key]} onSugDone={() => setSugs((s) => { const n = { ...s }; delete n[r.key]; return n; })} canEdit={canEdit} capa={measures.find((m) => m.id === sheet?.items[r.key]?.measureId)} />)}
          </div></>
        )}
        {top.length > 0 && done < top.length && <div className="mt-3"><Notice kind="err">Pflicht: Für jeden der Top-5-Fehler Maßnahme, Verbesserungsstufe, Verursacher, Status, Verantwortlich und Frist festlegen. Erst dann ist der Export kein Entwurf mehr.</Notice></div>}
      </Card>

      <div className="no-print"><EffectCard eff={eff} year={year} group={group} canEdit={(role === 'bearbeiter' || role === 'leitung') && !isAggregateGroup(group)} /></div>

      <div className="no-print">
      <Card title="Abschluss & Freigabe (revisionssicher)" icon={<LuShieldCheck />}>
        {rels.length > 0 && (
          <ul className="mb-3 space-y-1 text-sm" data-testid="releases">
            {rels.map((r) => <li key={r.version} className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">V{r.version}</span>{fmtDate(r.releasedAt)} · {r.by} · {r.snap.defectIds.length} Meldungen · SHA-256 <span className="font-mono text-xs">{r.hash.slice(0, 16)}…</span>{r.reason && <span className="text-xs text-slate-500">– {r.reason}</span>}</li>)}
          </ul>
        )}
        {rel && <div className="mb-3 flex flex-wrap items-center gap-2"><Btn small variant="secondary" icon={<LuShieldCheck />} data-testid="verify-release" onClick={() => setVerify(releaseHash(rel) === rel.hash)}>Prüfsumme prüfen</Btn>{verify !== null && <span className={cx('text-xs font-semibold', verify ? 'text-emerald-700' : 'text-red-600')}>{verify ? 'Stimmt – Stand unverändert seit Freigabe.' : 'Stimmt NICHT – Stand wurde verändert!'}</span>}</div>}
        <ul className="space-y-1 text-sm" data-testid="release-checks">
          {checks.map((c) => <li key={c.t} className={cx('flex items-center gap-2', c.ok ? 'text-emerald-800' : 'text-red-700')}>{c.ok ? <LuCheck /> : <LuX />}{c.t}</li>)}
        </ul>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {rel && <div className="min-w-[240px] flex-1"><TextField label="Begründung für neue Version (Pflicht)" value={reason} onChange={setReason} disabled={role !== 'leitung'} placeholder="z. B. 4 Nachmeldungen zu Q3-Lieferungen" /></div>}
          <Btn variant="success" icon={<LuShieldCheck />} data-testid="release" disabled={role !== 'leitung' || checks.some((c) => !c.ok) || (!!rel && !reason.trim())}
            onClick={() => { const r = actRelease.release({ year, period, group, basis, mode, res: live, sheet: liveSheet, deliveries: deliveries.filter((d) => d.year === year && d.group === group) }, reason); toast(r.msg, r.ok ? 'ok' : 'warn'); if (r.ok) { setReason(''); setView('frei'); setVerify(null); } }}>
            {rel ? 'Neue Version freigeben' : `${PERIOD_LABEL[period]} abschließen & freigeben`}
          </Btn>
        </div>
        <p className="mt-2 text-xs text-slate-500">Nur die QM-Leitung gibt frei. Der Stand wird mit Prüfsumme eingefroren; der Excel-Export kommt dann aus dieser Version. Nachmeldungen verändern ihn nicht, sondern erscheinen als Differenz.</p>
      </Card>
      </div>

      <Card title="Pareto-Tabelle">
        <ParetoTable res={res} sheet={sheet} year={year} group={group} canEdit={canEdit} />
      </Card>

      <Card title={`Quartalsauswertung ${year} (immer Gesamtjahr)`}>
        <QuarterBlock res={res} limit={sheet?.limit ?? null} />
      </Card>

      <Card title="Zusammenfassung & Besprechung">
        <div className="grid gap-3 sm:grid-cols-3">
          <Info k="Reklamationsquote Kommission" v={fmtPct(res.year.quoteKom, 2)} />
          <Info k="Reklamationsquote Elemente [Stk.]" v={fmtPct(res.year.quoteStk, 2)} />
          <Info k="Zu erwartende Rückläufer Folgejahr [Stk.]" v={`${fmtN(fc.expected, 1)} · ${fmtPct(fc.expQuote, 2)}`} />
          <Info k="Erwartete Verbesserung (Elemente)" v={fmtPct(fc.gain, 2)} />
          <p className="print-only text-sm sm:col-span-3">Soll / festgelegtes Limit: <b>{sheet?.limit != null ? `${String(sheet.limit).replace('.', ',')} %` : '–'}</b> · Folgetermin: <b>{sheet?.followUp ? fmtDate(sheet.followUp) : '–'}</b>{sheet?.comment ? <> · Kommentar: {sheet.comment}</> : null}</p>
          <div className="no-print contents">
          <TextField label="Soll / festgelegtes Limit [%]" value={sheet?.limit != null ? String(sheet.limit).replace('.', ',') : ''} disabled={!canEdit || isAggregateGroup(group)} onCommit={(v) => actPareto.setMeta(year, group, { limit: v.trim() ? Number(v.replace(',', '.')) : null })} placeholder="z. B. 1,5" />
          <TextField label="Folgetermin" type="date" value={sheet?.followUp ?? ''} disabled={!canEdit || isAggregateGroup(group)} onCommit={(v) => actPareto.setMeta(year, group, { followUp: v })} />
          <div className="sm:col-span-3"><TextField label="Kommentar" multiline rows={2} value={sheet?.comment ?? ''} disabled={!canEdit || isAggregateGroup(group)} onCommit={(v) => actPareto.setMeta(year, group, { comment: v })} /></div>
          </div>
        </div>
        {isAggregateGroup(group) && <p className="mt-2 text-xs text-slate-500">Bewertung, Limit und Folgetermin werden je Produktgruppe geführt (eine Auswertung je Produktgruppe). Wähle oben eine Produktgruppe.</p>}
      </Card>

      <div className="no-print"><DeliveriesCard year={year} group={group} canEdit={canEdit} />
      <GroupsCard /></div>
      </div>
    </ToolFrame>
  );
}

const Sel = ({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => (
  <label className="block text-xs font-semibold text-slate-500">{label}
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm font-semibold text-slate-900">{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
  </label>
);
const Info = ({ k, v }: { k: string; v: string }) => <div className="rounded-2xl bg-slate-50 p-3"><div className="text-xs font-semibold text-slate-500">{k}</div><div className="text-lg font-bold text-slate-900">{v}</div></div>;

// ---- Diagramm (SVG) -------------------------------------------------------------------------
function ParetoChart({ res, sel, onSel }: { res: ParetoResult; sel: string | null; onSel: (k: string) => void }) {
  const bars = [...res.rows, ...(res.rest ? [res.rest] : [])];
  const W = chartWidth(bars.length); const H = 330; const PAD = 76; const L = 44; const R = 46; const T = 16; const B = 112;
  const iw = W - L - R; const ih = H - T - B; const bw = iw / bars.length;
  const max = Math.max(1, ...bars.map((b) => b.n));
  const ticks = Array.from(new Set(Array.from({ length: 5 }, (_, i) => Math.round((max * (i + 1)) / 5))));
  const y = (v: number) => T + ih - (v / max) * ih;
  const yp = (p: number) => T + ih - (p / 100) * ih;
  const pts = bars.map((b, i) => `${L + i * bw + bw / 2},${yp(b.cumPct)}`).join(' ');
  return (
    <div className="-mx-2 overflow-x-auto px-2" data-testid="pareto-chart">
      <svg viewBox={`${-PAD} 0 ${W + PAD} ${H}`} width={W + PAD} height={H} role="img" aria-label="Pareto-Diagramm" className="pareto-svg max-w-none">
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#cbd5e1" /><text x={L - 6} y={y(t) + 4} fontSize="10" textAnchor="end" fill="#3f3f46">{t}</text></g>)}
        {[0, 20, 40, 60, 80, 100].map((p) => <text key={p} x={W - R + 6} y={yp(p) + 4} fontSize="10" fill="#3f3f46">{p} %</text>)}
        <line x1={L} x2={W - R} y1={yp(80)} y2={yp(80)} stroke="#52525b" strokeDasharray="5 4" strokeOpacity=".7" />
        <text x={W - R - 4} y={yp(80) - 4} fontSize="10" textAnchor="end" fill="#3f3f46">80 %</text>
        {bars.map((b, i) => {
          const { x, w } = barBox(i, bars.length, iw, L);
          const fill = b.top ? '#dc2626' : b === res.rest ? '#71717a' : '#52525b';
          return (
            <g key={b.key} onClick={() => onSel(b.key)} className="cursor-pointer" data-bar={b.key}>
              <rect x={x} y={y(b.n)} width={w} height={T + ih - y(b.n)} rx="5" fill={fill} opacity={sel && sel !== b.key ? 0.35 : 1} />
              <text x={x + w / 2} y={y(b.n) - 5} fontSize="11" fontWeight="700" textAnchor="middle" fill="#0f172a">{fmtN(b.n)}</text>
              <text transform={`translate(${x + w / 2},${T + ih + 10}) rotate(-38)`} fontSize="10.5" textAnchor="end" fill={b.top ? '#991b1b' : '#334155'} fontWeight={b.top ? 700 : 400}>{b.key.length > 26 ? b.key.slice(0, 25) + '…' : b.key}</text>
            </g>
          );
        })}
        <polyline points={pts} fill="none" stroke="#18181b" strokeWidth="2.5" />
        {bars.map((b, i) => <circle key={b.key} cx={L + i * bw + bw / 2} cy={yp(b.cumPct)} r="3.5" fill="#fff" stroke="#18181b" strokeWidth="2" />)}
        <line x1={L} x2={L} y1={T} y2={T + ih} stroke="#52525b" /><line x1={L} x2={W - R} y1={T + ih} y2={T + ih} stroke="#52525b" />
      </svg>
      <p className="no-print mt-1 text-xs text-slate-500">Balken antippen = zugehörige Meldungen anzeigen. Graue Säule = Sonstiges / Einzelfehler (wird nicht gerankt). Kulanz und verrechnete Reklamationen sind nicht enthalten.</p>
    </div>
  );
}

function DrillDown({ keyName, rows, onClose }: { keyName: string; rows: ParetoRow[]; onClose: () => void }) {
  const r = rows.find((x) => x.key === keyName);
  if (!r) return null;
  return (
    <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3" data-testid="drilldown">
      <div className="mb-2 flex items-center justify-between"><b className="text-sm">{keyName} · {r.cases} Meldungen</b><button type="button" onClick={onClose} aria-label="schließen" className="rounded-full p-1 hover:bg-slate-200"><LuX /></button></div>
      <ul className="max-h-60 space-y-1 overflow-y-auto text-xs">
        {r.defects.map((d: Defect) => <li key={d.id}><Link to={`/fehler/${d.id}`} className="font-semibold text-brand-700 underline">{d.nr}</Link> · Lieferung {fmtDate(statDate(d))} · {d.qty ?? 1} Stk. · {d.batch} – {d.description.slice(0, 90)}</li>)}
      </ul>
    </div>
  );
}

// ---- Top-5-Zeile mit Pflichtfeldern ----------------------------------------------------------
function TopRow({ rank, row, year, group, item, sug, onSugDone, canEdit, capa }: { rank: number; row: ParetoRow; year: number; group: string; item?: ParetoItem; sug?: Sug; onSugDone: () => void; canEdit: boolean; capa?: { done: boolean; due: string } }) {
  const init = { measure: item?.measure ?? '', improvement: item?.improvement ?? null, cause: item?.cause ?? '', status: item?.status ?? '', owner: item?.owner ?? '', due: item?.due ?? '' };
  const [f, setF] = useState(init);
  const [tried, setTried] = useState(false);
  const [fromAi, setFromAi] = useState(false);
  const dirty = JSON.stringify(f) !== JSON.stringify(init);
  const locked = !canEdit || isAggregateGroup(group);
  const miss = { measure: f.measure.trim().length < 5, improvement: f.improvement == null, cause: !f.cause.trim(), status: !f.status, owner: !f.owner.trim(), due: !f.due };
  const complete = !Object.values(miss).some(Boolean);
  const save = () => {
    setTried(true);
    if (!complete) { toast('Bitte alle Pflichtfelder der Zeile ausfüllen.', 'warn'); return; }
    const r = actPareto.saveItem(year, group, row.key, f, { aiAccepted: fromAi });
    setFromAi(false);
    if (r.msg) toast(r.msg);
  };
  const err = (k: keyof typeof miss) => tried && miss[k] ? 'Pflichtfeld' : false;
  const ok = itemComplete(item);
  return (
    <div className={cx('rounded-2xl border p-3', ok && !dirty ? 'border-emerald-200 bg-emerald-50/30' : 'border-red-200 bg-red-50/30')} data-top={rank}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-red-600 text-sm font-extrabold text-white">{rank}</span>
        <b className="text-sm text-slate-900">{row.key}</b>
        <span className="text-xs text-slate-600">{fmtN(row.n)} · {fmtPct(row.pct)} · kumuliert {fmtPct(row.cumPct)}</span>
        <span className="ml-auto text-xs text-slate-600">Vorrausschau: <b>{fmtN(forecastOf(row.n, f.improvement), 2)}</b></span>
        {capa && <span className={cx('rounded-full px-2 py-0.5 text-xs font-bold', capa.done ? 'bg-emerald-100 text-emerald-800' : capa.due < todayISO() ? 'bg-red-600 text-white' : 'bg-brand-50 text-brand-800')}>CAPA {capa.done ? 'erledigt' : capa.due < todayISO() ? 'überfällig' : 'offen'}</span>}
      </div>
      {sug && !locked && (
        <div data-suggestion className="mb-2 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/70 p-2.5 text-sm">
          <span className="rounded bg-amber-200 px-1.5 py-0.5 text-xs font-extrabold uppercase tracking-wide text-amber-900">KI-Vorschlag (ungeprüft)</span>
          <p className="mt-1">{sug.measure}</p>
          <p className="text-xs text-slate-600">Verbesserung {sug.imp} % ({impLabel(sug.imp)}) · Verursacher: {sug.cause} · Status: {sug.status}</p>
          <p className="text-xs text-slate-500">{sug.why}</p>
          <div className="mt-1.5 flex gap-2">
            <Btn small variant="success" icon={<LuCheck />} data-testid={`ai-accept-${rank}`} onClick={() => { setF({ ...f, measure: sug.measure, improvement: sug.imp, cause: sug.cause, status: sug.status }); setFromAi(true); onSugDone(); toast('Übernommen – Verantwortlich und Frist ergänzen, dann speichern.'); }}>Prüfen & übernehmen</Btn>
            <Btn small variant="secondary" icon={<LuX />} onClick={onSugDone}>Verwerfen</Btn>
          </div>
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2"><TextField label="Maßnahme eingeleitet" required value={f.measure} onChange={(v) => setF({ ...f, measure: v })} disabled={locked} error={err('measure')} /></div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-slate-700">Verbesserung / Fehler-Vermeidung <span className="text-red-600">*</span>
            <select aria-label={`Verbesserung ${rank}`} value={f.improvement ?? ''} disabled={locked} onChange={(e) => setF({ ...f, improvement: e.target.value === '' ? null : (Number(e.target.value) as Improvement) })} className={cx('mt-1 w-full rounded-xl border px-3 py-2.5 text-sm', f.improvement != null ? TONE[impTone(f.improvement)!] : err('improvement') ? 'border-red-400' : 'border-slate-200')}>
              <option value="">– Stufe wählen –</option>
              {IMPROVEMENTS.map((x) => <option key={x.v} value={x.v}>{x.v} % – {x.label}</option>)}
            </select>
          </label>
        </div>
        <TextField label="Verursacher" required list="causes" value={f.cause} onChange={(v) => setF({ ...f, cause: v })} disabled={locked} error={err('cause')} />
        <SelectField label="Status" required value={f.status} placeholder="– wählen –" options={[{ value: 'offen', label: 'offen' }, { value: 'abgeschlossen', label: 'abgeschlossen' }]} onChange={(v) => setF({ ...f, status: v as ParetoItem['status'] })} disabled={locked} error={err('status')} />
        <PersonField label="Verantwortlich" required value={f.owner} onChange={(v) => setF({ ...f, owner: v })} disabled={locked} error={err('owner')} placeholder="Name (Abteilung)" />
        <TextField label="Fällig bis" required type="date" value={f.due} onChange={(v) => setF({ ...f, due: v })} disabled={locked} error={err('due')} />
        <div className="flex items-end sm:col-span-2 lg:col-span-4">
          {!locked && <Btn icon={<LuSave />} disabled={!dirty} data-testid={`save-top-${rank}`} onClick={save} className="w-full justify-center sm:w-auto">{ok ? 'Änderung speichern' : 'Speichern → Maßnahmen-Cockpit'}</Btn>}
        </div>
      </div>
      <datalist id="causes">{pickLabels('ursachen').map((c) => <option key={c} value={c} />)}</datalist>
    </div>
  );
}

// ---- Tabelle wie FB-PA-01 --------------------------------------------------------------------
function ParetoTable({ res, sheet, year, group, canEdit }: { res: ParetoResult; sheet?: ParetoSheet; year: number; group: string; canEdit: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const all = [...res.rows, ...(res.rest ? [{ ...res.rest, rest: true }] : [])] as (ParetoRow & { rest?: boolean })[];
  return (
    <div className="-mx-2 overflow-x-auto px-2">
      <table className="w-full min-w-[860px] text-left text-sm [&_td.font-mono]:whitespace-nowrap" data-testid="pareto-table">
        <thead><tr className="border-b text-xs uppercase tracking-wide text-slate-500"><th className="py-2 pr-2">lfd. Nr.</th><th className="pr-2">Fehler</th><th className="pr-2 text-right">Anzahl</th><th className="pr-2 text-right">kumuliert</th><th className="pr-2 text-right">kum. %</th><th className="pr-2">Maßnahme eingeleitet</th><th className="pr-2">Verbesserung</th><th className="pr-2">Verursacher</th><th className="pr-2">Status</th><th className="pr-2 text-right">Vorrausschau</th></tr></thead>
        <tbody>
          {all.map((r, i) => {
            const it = sheet?.items[r.key];
            const t = impTone(it?.improvement);
            return [
              <tr key={r.key} className={cx('border-b border-slate-100', r.top && 'bg-red-50/50')}>
                <td className="py-1.5 pr-2 font-semibold">{r.rest ? 'X' : i + 1}</td>
                <td className="pr-2"><span className={r.top ? 'font-semibold text-red-800' : ''}>{r.key}</span>
                  {!r.top && !r.rest && canEdit && !isAggregateGroup(group) && <button type="button" className="ml-2 text-xs font-semibold text-brand-700 underline" onClick={() => setOpen(open === r.key ? null : r.key)}>{open === r.key ? 'schließen' : 'bewerten'}</button>}</td>
                <td className="pr-2 text-right font-mono">{fmtN(r.n)}</td>
                <td className="pr-2 text-right font-mono">{fmtN(r.cum)}</td>
                <td className="pr-2 text-right font-mono">{fmtPct(r.cumPct)}</td>
                <td className="max-w-[240px] truncate pr-2 text-xs" title={it?.measure}>{it?.measure || (r.top ? <span className="font-semibold text-red-600">fehlt</span> : '')}</td>
                <td className="pr-2">{it?.improvement != null && <span className={cx('rounded-full border px-2 py-0.5 text-xs font-bold', TONE[t!])}>{it.improvement} %</span>}</td>
                <td className="pr-2 text-xs">{it?.cause}</td>
                <td className="pr-2 text-xs">{it?.status}</td>
                <td className="pr-2 text-right font-mono">{fmtN(forecastOf(r.n, it?.improvement), 2)}</td>
              </tr>,
              open === r.key ? <tr key={r.key + '-edit'}><td colSpan={10} className="py-2"><TopRow rank={i + 1} row={r} year={year} group={group} item={it} onSugDone={() => undefined} canEdit={canEdit} /></td></tr> : null,
            ];
          })}
          {[res.kCharged && ['A', res.kCharged], res.kGoodwill && ['B', res.kGoodwill]].filter(Boolean).map((x) => {
            const [l, r] = x as [string, ParetoRow];
            return <tr key={l} className="border-b border-slate-100 text-slate-500"><td className="py-1.5 pr-2 font-semibold">{l}</td><td className="pr-2">{r.key}</td><td className="pr-2 text-right font-mono">{fmtN(r.n)}</td><td colSpan={7} className="pr-2 text-xs">nicht bewertet (nicht in Zusammenfassung und Vorrausschau)</td></tr>;
          })}
          <tr className="font-bold"><td /><td className="py-2">SUMME (bewertet)</td><td className="text-right font-mono">{fmtN(res.total)}</td><td colSpan={6} /><td className="text-right font-mono">{fmtN(forecast(res, sheet).expected, 2)}</td></tr>
        </tbody>
      </table>
      <p className="mt-1 text-xs text-slate-500">Vorrausschau = (100 − Verbesserung) × Anzahl / 100 (Spalte O der Vorlage). Ohne Bewertung bleibt die volle Fehlerzahl stehen.</p>
    </div>
  );
}

function QuarterBlock({ res, limit }: { res: ParetoResult; limit: number | null }) {
  const cols = [...res.quarters.map((q) => ({ k: `Q${q.q}`, ...q })), { k: 'Gesamt', ...res.year }];
  const max = Math.max(limit ?? 0, ...res.quarters.map((q) => q.quoteStk ?? 0), 0.01);
  return (
    <div className="grid gap-4">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm [&_td+td]:pl-3 [&_td]:whitespace-nowrap" data-testid="quarters">
          <thead><tr className="border-b text-xs uppercase text-slate-500"><th className="py-1.5 text-left" />{cols.map((c) => <th key={c.k} className="text-right">{c.k}</th>)}</tr></thead>
          <tbody>
            {([['Gelieferte Kommissionen', 'delKom'], ['Gelieferte Elemente [Stk.]', 'delStk'], ['Reklamationen [Kommissionen]', 'kom'], ['Reklamationen [Stk. Elemente]', 'stk']] as const).map(([l, k]) => (
              <tr key={k} className="border-b border-slate-100"><td className="py-1.5 pr-2 text-xs">{l}</td>{cols.map((c) => <td key={c.k} className="text-right font-mono">{fmtN(c[k])}</td>)}</tr>
            ))}
            <tr className="border-b border-slate-100 font-semibold"><td className="py-1.5 pr-2 text-xs">Reklamationsquote Kommission</td>{cols.map((c) => <td key={c.k} className="text-right font-mono">{fmtPct(c.quoteKom, 2)}</td>)}</tr>
            <tr className="font-semibold"><td className="py-1.5 pr-2 text-xs">Reklamationsquote Elemente</td>{cols.map((c) => <td key={c.k} className={cx('text-right font-mono', limit != null && (c.quoteStk ?? 0) > limit && 'text-red-600')}>{fmtPct(c.quoteStk, 2)}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <svg viewBox="0 0 300 170" className="w-full max-w-md" role="img" aria-label="Reklamationsquote je Quartal">
        {res.quarters.map((q, i) => { const h = ((q.quoteStk ?? 0) / max) * 120; return <g key={q.q}><rect x={30 + i * 66} y={140 - h} width="40" height={h} rx="5" fill={limit != null && (q.quoteStk ?? 0) > limit ? '#dc2626' : '#52525b'} /><text x={50 + i * 66} y={135 - h} fontSize="10" textAnchor="middle" fontWeight="700">{fmtPct(q.quoteStk, 2)}</text><text x={50 + i * 66} y={156} fontSize="11" textAnchor="middle" fill="#475569">Q{q.q}</text></g>; })}
        {limit != null && <><line x1="20" x2="290" y1={140 - (limit / max) * 120} y2={140 - (limit / max) * 120} stroke="#dc2626" strokeDasharray="4 3" /><text x="290" y={136 - (limit / max) * 120} fontSize="9" textAnchor="end" fill="#dc2626">Soll {fmtPct(limit, 2)}</text></>}
        <line x1="20" x2="290" y1="140" y2="140" stroke="#94a3b8" />
      </svg>
    </div>
  );
}

// ---- Liefermengen ---------------------------------------------------------------------------
function DeliveryImport({ year, group, onDone }: { year: number; group: string; onDone: () => void }) {
  const groups = useStore((s) => s.productGroups);
  const [rows, setRows] = useState<string[][] | null>(null);
  const [map, setMap] = useState<ReturnType<typeof mapDeliveryHeader>>({});
  const [fg, setFg] = useState(group === 'alle' ? '' : group);
  const [fy, setFy] = useState(String(year));
  const [fq, setFq] = useState('');
  const [replace, setReplace] = useState(true);
  const load = (t: string) => { const r = parseCsv(t); setMap(mapDeliveryHeader(r[0] ?? [])); setRows(r.slice(1)); };
  const parsed = useMemo(() => {
    if (!rows) return [];
    return rows.map((r) => {
      const get = (k: keyof typeof map) => (map[k] !== undefined ? (r[map[k]!] ?? '').trim() : '');
      const date = parseDate(get('date'));
      const q = parseQuarter(get('quarter')) ?? (date ? (Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4 : null) ?? (fq ? Number(fq) as 1 | 2 | 3 | 4 : null);
      const y = Number(get('year')) || (date ? Number(date.slice(0, 4)) : Number(fy));
      // Produktgruppe: Spalte der Datei, sonst über die Artikelnummer aus dem Artikelstamm, sonst die für die Datei gewählte
      return { year: y, q, aufnr: get('aufnr'), qty: Number(get('qty').replace(',', '.')) || 0, artnr: get('artnr'), group: (get('group') || groupOfArticleNo(get('artnr')) || fg).toUpperCase() };
    });
  }, [rows, map, fg, fy, fq]);
  const bad = parsed.filter((r) => !r.q || !r.group || !r.aufnr || !groups.some((g) => g.code === r.group));
  const viaStamm = map.group === undefined ? parsed.filter((r) => groupOfArticleNo(r.artnr)).length : 0;
  const needGroup = map.group === undefined && viaStamm < parsed.length;
  const summary = Object.entries(parsed.reduce<Record<string, { n: number; s: number }>>((a, r) => { const k = `${r.group || '?'} · ${r.q ?? '?'}Q/${r.year}`; a[k] = { n: (a[k]?.n ?? 0) + 1, s: (a[k]?.s ?? 0) + r.qty }; return a; }, {})) as [string, { n: number; s: number }][];
  return (
    <Card title={`Liefermengen importieren (CSV aus ${erpName()})`} icon={<LuUpload />} right={<button type="button" onClick={onDone} aria-label="schließen" className="rounded-full p-1 hover:bg-slate-100"><LuX /></button>}>
      <p className="mb-2 text-xs text-slate-600">Spalten werden über die Überschrift erkannt: {DELIVERY_FIELDS.map((f) => f.label).join(', ')}. Wie im Blatt „Liefermenge“: eine Zeile je Auftrag (aufnr, SummeMengeBoard, Artnr).</p>
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-brand-600 px-4 py-2 text-sm font-semibold text-white"><LuFileSpreadsheet /> CSV auswählen<input type="file" accept=".csv,text/csv,.txt" className="hidden" data-testid="del-file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) load(await f.text()); }} /></label>
        <Btn small variant="secondary" onClick={() => load(DELIVERY_TEMPLATE)}>Beispiel laden</Btn>
        <Btn small variant="secondary" onClick={() => download('Vorlage_Liefermengen.csv', '﻿' + DELIVERY_TEMPLATE, 'text/csv')}>Vorlage herunterladen</Btn>
      </div>
      {rows && (
        <div className="mt-3 space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            {map.group === undefined && <SelectField label={needGroup ? 'Produktgruppe für diese Datei' : 'Produktgruppe (aus dem Artikelstamm)'} required={needGroup} value={fg} hint={viaStamm ? `${viaStamm} von ${parsed.length} Zeilen über die Artikelnummer zugeordnet` : undefined} options={groups.filter((g) => g.active !== false).map((g) => ({ value: g.code, label: `${g.name} (${g.code})` }))} onChange={setFg} error={needGroup && !fg && 'Datei hat keine Spalte Produktgruppe und nicht alle Artikelnummern stehen im Artikelstamm'} />}
            {map.year === undefined && map.date === undefined && <TextField label="Jahr" value={fy} onChange={setFy} />}
            {map.quarter === undefined && map.date === undefined && <SelectField label="Quartal für diese Datei" required value={fq} options={['1', '2', '3', '4'].map((q) => ({ value: q, label: `${q}Q` }))} onChange={setFq} error={!fq && 'Keine Spalte Quartal/Lieferdatum'} />}
          </div>
          <ul className="text-xs text-slate-700" data-testid="del-summary">{summary.map(([k, v]) => <li key={k}>{k}: <b>{v.n}</b> Aufträge · <b>{fmtN(v.s)}</b> Elemente</li>)}</ul>
          {bad.length > 0 && <Notice kind="err">{bad.length} Zeilen ohne gültiges Quartal, Auftragsnummer oder bekannte Produktgruppe – Import gesperrt.</Notice>}
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Vorhandene Mengen für dieselbe Gruppe/Quartal ersetzen (sonst ergänzen, Dubletten werden übersprungen)</label>
          <Btn icon={<LuUpload />} disabled={!parsed.length || bad.length > 0} data-testid="del-import" onClick={() => { const n = actPareto.importDeliveries(parsed as Omit<Delivery, 'id'>[], replace); toast(`${n} Liefermengen-Zeilen importiert.`); onDone(); }}>{parsed.length} Zeilen importieren</Btn>
        </div>
      )}
    </Card>
  );
}

function DeliveriesCard({ year, group, canEdit }: { year: number; group: string; canEdit: boolean }) {
  const all = useStore((s) => s.deliveries);
  const list = all.filter((d) => d.year === year && (group === 'alle' || d.group === group));
  const qs = [1, 2, 3, 4].map((q) => { const l = list.filter((d) => d.q === q); return { q, n: l.length, s: l.reduce((a, d) => a + d.qty, 0) }; });
  return (
    <Collapsible title={`Liefermengen ${group === 'alle' ? 'alle Gruppen' : group === UNASSIGNED ? UNASSIGNED_LABEL : group} ${year} – ${fmtN(list.length)} Aufträge`}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{qs.map((q) => <Info key={q.q} k={`${q.q}Q · ${fmtN(q.n)} Aufträge`} v={`${fmtN(q.s)} Stk.`} />)}</div>
      {canEdit && list.length > 0 && <div className="mt-3"><Btn small variant="secondary" icon={<LuTrash2 />} onClick={() => { if (window.confirm(`${list.length} Liefermengen-Zeilen löschen?`)) actPareto.clearDeliveries(year, group); }}>Diese Liefermengen löschen</Btn></div>}
    </Collapsible>
  );
}

/** Produktgruppen werden im Artikelstamm gepflegt (eine Quelle für die ganze App) – hier nur der Überblick mit Link */
function GroupsCard() {
  const groups = useStore((s) => s.productGroups);
  return (
    <Collapsible title={`Produktgruppen (${groups.filter((x) => x.active !== false).length} aktiv)`}>
      <p className="text-xs text-slate-600" data-testid="product-groups-link">Produktgruppen, Produkte und Varianten pflegst du zentral im <Link to="/artikel" className="font-semibold text-brand-700 underline">Artikelstamm</Link>. Deaktivierte Gruppen bleiben in Meldungen, Liefermengen und Auswertungen erhalten.</p>
    </Collapsible>
  );
}


// ---- C: Regelkreis Wirksamkeit -------------------------------------------------------------
const VERDICT_TONE: Record<string, string> = { wirksam: 'bg-emerald-100 text-emerald-800', teilweise: 'bg-amber-100 text-amber-900', nicht_wirksam: 'bg-red-600 text-white', laufend: 'bg-slate-100 text-slate-600', warten: 'bg-sky-50 text-sky-800', keine_basis: 'bg-slate-100 text-slate-600' };
function EffectCard({ eff, year, group, canEdit }: { eff: Effect[]; year: number; group: string; canEdit: boolean }) {
  const sheet = useStore((s) => s.paretoSheets.find((x) => x.id === sheetId(year, group)));
  const analyses = useStore((s) => s.analyses);
  if (isAggregateGroup(group)) return null;
  const f = (n: number | null) => (n == null ? '–' : n.toFixed(2).replace('.', ','));
  return (
    <Card title="Regelkreis: Haben die Maßnahmen gewirkt?" icon={<LuRefreshCw />}>
      <p className="mb-3 text-xs text-slate-600">Vergleicht je Fehlerbild die Fehlerrate vor der Umsetzung mit der Rate in den abgeschlossenen Quartalen danach (nach Lieferdatum, je 100 gelieferte Elemente). Soll = Basis × (100 − Verbesserungsstufe) / 100.</p>
      {eff.length === 0 ? <Empty>Noch keine bewerteten Fehlerbilder für {group} {year}.</Empty> : (
        <div className="-mx-2 overflow-x-auto px-2">
          <table className="w-full min-w-[720px] text-left text-sm" data-testid="effects">
            <thead><tr className="border-b text-xs uppercase text-slate-500"><th className="py-2 pr-2">Fehlerbild</th><th className="pr-2">Umgesetzt</th><th className="pr-2 text-right">Vorher</th><th className="pr-2 text-right">Soll</th><th className="pr-2 text-right">Nachher</th><th className="pr-2">Ergebnis</th><th /></tr></thead>
            <tbody>
              {eff.map((e) => {
                const it = sheet?.items[e.key];
                const an = e.last ? analyses.find((a) => a.defectId === e.last!.id) : undefined;
                return (
                  <tr key={e.key} className="border-b border-slate-100 align-top" data-effect={e.key}>
                    <td className="py-2 pr-2 font-semibold">{e.key}<div className="text-xs font-normal text-slate-500">{it?.measure}</div></td>
                    <td className="pr-2 text-xs">{e.doneAt ? fmtDate(e.doneAt) : '–'}</td>
                    <td className="pr-2 text-right font-mono text-xs">{f(e.base)}<div className="text-xs text-slate-500">{e.baseQs.join(', ')}</div></td>
                    <td className="pr-2 text-right font-mono text-xs">{f(e.expected)}</td>
                    <td className="pr-2 text-right font-mono text-xs">{f(e.actual)}<div className="text-xs text-slate-500">{e.followQs.join(', ')}</div></td>
                    <td className="pr-2"><span data-verdict={e.verdict} className={cx('whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-extrabold', VERDICT_TONE[e.verdict])}>{VERDICT_LABEL[e.verdict]}</span>{it?.escalatedAt && <div className="mt-1 text-xs font-semibold text-red-700">eskaliert {fmtDate(it.escalatedAt)}</div>}</td>
                    <td className="whitespace-nowrap">
                      {canEdit && (e.verdict === 'nicht_wirksam' || e.verdict === 'teilweise') && !it?.escalatedAt && <Btn small variant="danger" icon={<LuTriangleAlert />} data-testid={`escalate-${e.key}`} onClick={() => { const r = escalate(year, group, e.key, `vorher ${f(e.base)}, Soll ${f(e.expected)}, nachher ${f(e.actual)}`); toast(r.msg, r.ok ? 'ok' : 'warn'); }}>Eskalieren</Btn>}
                      {canEdit && it?.escalatedAt && e.last && <Btn small variant="soft" icon={<LuArrowRight />} data-testid={`analysis-${e.key}`} onClick={() => { const a = an ?? act.startAnalysis(e.last!.id); toast(an ? `Analyse ${a.nr} geöffnet.` : `Ursachenanalyse ${a.nr} gestartet – Daten aus ${e.last!.nr} übernommen.`); go(`/analyse/${a.id}`); }}>{an ? 'Analyse öffnen' : 'Ursachenanalyse starten'}</Btn>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-slate-500">Hinweis: Reklamationen kommen oft Wochen nach der Lieferung – ein frisch abgeschlossenes Quartal kann noch Nachmeldungen bekommen.</p>
    </Card>
  );
}

// ---- A: Fehlerbild-Katalog & Bereinigung -----------------------------------------------------
export function FaultCatalogPage() {
  const role = useStore((s) => s.role);
  const cat = useStore((s) => s.faultCatalog);
  const defects = useStore((s) => s.defects);
  const groups = useStore((s) => s.productGroups);
  const canEdit = role === 'bearbeiter' || role === 'leitung';
  const [g, setG] = useState(groups[0]?.code ?? '');
  const vs = useMemo(() => variants(cat, defects), [cat, defects]);
  const props = defects.filter((d) => d.fehlerbildProposal && !d.fehlerbild);
  const uses = useMemo(() => { const m: Record<string, number> = {}; defects.forEach((d) => { const e = cat.find((x) => (x.group === '*' || x.group === d.productGroup) && [x.name, ...x.aliases].some((a) => a.toLowerCase() === (d.fehlerbild ?? '').toLowerCase())); if (e) m[e.id] = (m[e.id] ?? 0) + 1; }); return m; }, [cat, defects]);
  const list = cat.filter((e) => e.group === '*' || e.group === g);
  const [nn, setNn] = useState({ name: '', scope: 'grp', errorType: '' });
  const stamm = useStore((s) => s);
  const arts = articleHits(stamm, { includeProducts: true }).filter((h) => h.groupCode === g && h.active);
  const scopeLabel = (e: FaultEntry) => {
    if (e.group === '*') return 'alle Gruppen';
    const h = e.variantId ? arts.find((x) => x.ref.variantId === e.variantId) ?? articleHits(stamm, { includeProducts: true }).find((x) => x.ref.variantId === e.variantId)
      : e.productId ? articleHits(stamm, { includeProducts: true }).find((x) => x.kind === 'produkt' && x.ref.productId === e.productId) : undefined;
    return h ? `${e.variantId ? 'nur Variante' : 'nur Produkt'} ${hitLabel(h)}` : e.productId ? `${e.group} (Artikel nicht mehr im Stamm)` : e.group;
  };
  const scopeOpts = [{ value: 'grp', label: `nur ${g}` }, { value: '*', label: 'alle Gruppen' },
    ...arts.filter((h) => h.kind === 'produkt').map((h) => ({ value: `p:${h.ref.productId}`, label: `nur Produkt ${h.name}${articleHits(stamm).some((x) => x.ref.productId === h.ref.productId && x.kind === 'variante') ? ' (alle Varianten)' : ''}` })),
    ...arts.filter((h) => h.kind === 'variante').map((h) => ({ value: `v:${h.ref.variantId}`, label: `nur Variante ${hitLabel(h)}` }))];
  return (
    <ToolFrame title="Fehlerbild-Katalog" icon={<LuBookOpen />} steps={[
      'Einheitliche Fehlerbilder je Produktgruppe – nur so zählt das Pareto richtig („Gehäuse verkratzt“ und „Gehäuse zerkratzt“ sind derselbe Fehler).',
      'Die QM pflegt den Katalog, entscheidet über Vorschläge aus der Erfassung und führt Schreibvarianten zusammen. Die KI schlägt die passende Zuordnung vor.',
      'In der Fehleraufnahme ist nur noch der Katalog wählbar. Zusammengeführte Varianten werden zu Aliasen – alte und neue Meldungen zählen ab sofort richtig.',
    ]} audit={{ type: 'pareto', id: 'katalog' }}
      ai={<Card tone="ai" title="KI-Bereinigung" icon={<LuSparkles className="text-amber-500" />}><p className="text-xs text-slate-600">Für jede Schreibvariante und jeden Vorschlag berechnet die KI den passenden Katalogeintrag (Wortstämme, Fachbegriffe, Varianten). Übernommen wird nur mit „Prüfen & übernehmen“.</p><p className="mt-2 text-xs"><b>{vs.length}</b> Varianten · <b>{props.length}</b> Vorschläge offen</p></Card>}
      banner={!canEdit ? <LockBanner>Nur Bearbeiter (QS) und QM-Leitung pflegen den Katalog.</LockBanner> : undefined}>

      <Card title={<>Vorschläge aus der Erfassung <span className="ml-1 text-xs font-normal text-slate-500">{props.length} offen</span></>}>
        {props.length === 0 ? <Empty>Keine offenen Vorschläge.</Empty> : <ul className="space-y-2" data-testid="proposals">{props.map((d) => <ProposalRow key={d.id} d={d} cat={cat} canEdit={canEdit} />)}</ul>}
      </Card>

      <Card title={<>Schreibvarianten bereinigen <span className="ml-1 text-xs font-normal text-slate-500">{vs.length} gefunden</span></>}>
        {vs.length === 0 ? <Empty>Alle erfassten Fehlerbilder passen zum Katalog. 🎉</Empty> : (
          <ul className="space-y-2" data-testid="variants">
            {vs.map((v) => <VariantRow key={v.group + v.text} v={v} cat={cat} canEdit={canEdit} />)}
          </ul>
        )}
      </Card>

      <Card title="Katalog" right={<select aria-label="Produktgruppe Katalog" value={g} onChange={(e) => setG(e.target.value)} className="max-w-[10rem] truncate rounded-lg border border-slate-200 px-2 py-1 text-sm sm:max-w-none">{groups.map((x) => <option key={x.code} value={x.code}>{x.name} ({x.code})</option>)}</select>}>
        <div className="-mx-2 overflow-x-auto px-2">
          <table className="w-full min-w-[640px] text-left text-sm" data-testid="catalog">
            <thead><tr className="border-b text-xs uppercase text-slate-500"><th className="py-2 pr-2">Fehlerbild</th><th className="pr-2">Gilt für</th><th className="pr-2">Varianten (Komma-getrennt)</th><th className="pr-2 text-right">Meldungen</th><th>aktiv</th></tr></thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id} className={cx('border-b border-slate-100', !e.active && 'opacity-50')}>
                  <td className="py-1.5 pr-2 font-semibold">{e.name}<div className="text-xs font-normal text-slate-500">{e.errorType}</div></td>
                  <td className="pr-2 text-xs">{scopeLabel(e)}</td>
                  <td className="pr-2"><AliasInput e={e} disabled={!canEdit} /></td>
                  <td className="pr-2 text-right font-mono text-xs">{uses[e.id] ?? 0}</td>
                  <td><input type="checkbox" aria-label={`${e.name} aktiv`} checked={e.active} disabled={!canEdit} onChange={(x) => actCatalog.update(e.id, { active: x.target.checked })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {canEdit && (
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_220px_200px_auto] sm:items-end">
            <TextField label="Neues Fehlerbild" value={nn.name} onChange={(v) => setNn({ ...nn, name: v })} placeholder="kurz, eindeutig, z. B. „Deckelschraube abgerissen“" />
            <SelectField label="Gilt für" value={nn.scope} placeholder="" options={scopeOpts} onChange={(v) => setNn({ ...nn, scope: v })} hint="Produkt/Variante: nur bei diesem Artikel wählbar" />
            <SelectField label="Fehlerart" value={nn.errorType} options={pickOptions('fehlerarten', nn.errorType)} onChange={(v) => setNn({ ...nn, errorType: v })} />
            <Btn icon={<LuPlus />} onClick={() => { const sc = nn.scope; const vh = sc.startsWith('v:') ? arts.find((h) => h.ref.variantId === sc.slice(2)) : undefined;
              const r = actCatalog.add({ group: sc === '*' ? '*' : g, name: nn.name, errorType: nn.errorType, productId: sc.startsWith('p:') ? sc.slice(2) : vh?.ref.productId, variantId: vh?.ref.variantId }); toast(r.msg, r.ok ? 'ok' : 'warn'); if (r.ok) setNn({ name: '', scope: 'grp', errorType: '' }); }}>Anlegen</Btn>
          </div>
        )}
      </Card>
    </ToolFrame>
  );
}

function AliasInput({ e, disabled }: { e: FaultEntry; disabled: boolean }) {
  const [v, setV] = useState(e.aliases.join(', '));
  return <input aria-label={`Varianten ${e.name}`} value={v} disabled={disabled} onChange={(x) => setV(x.target.value)} onBlur={() => actCatalog.update(e.id, { aliases: v.split(',').map((a) => a.trim()).filter(Boolean) })} className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs disabled:border-transparent" />;
}

function VariantRow({ v, cat, canEdit }: { v: ReturnType<typeof variants>[number]; cat: FaultEntry[]; canEdit: boolean }) {
  const [pick, setPick] = useState(v.match?.entry.id ?? '');
  const opts = cat.filter((e) => e.active && (e.group === '*' || !v.group || e.group === v.group));
  return (
    <li className="rounded-2xl border border-slate-200 p-3" data-variant={v.text}>
      <div className="flex flex-wrap items-center gap-2"><b className="text-sm">„{v.text}“</b><span className="text-xs text-slate-500">{v.group || '–'} · {v.ids.length} Meldungen</span></div>
      {v.match && canEdit && (
        <div data-suggestion className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/70 p-2 text-sm">
          <span className="rounded bg-amber-200 px-1.5 py-0.5 text-xs font-extrabold uppercase text-amber-900">KI-Vorschlag (ungeprüft)</span>
          gleich wie <b>{v.match.entry.name}</b> <span className="text-xs text-slate-500">({Math.round(v.match.score * 100)} %)</span>
          <Btn small variant="success" icon={<LuCheck />} data-testid="merge-ai" onClick={() => { actCatalog.merge(v.text, v.ids, v.match!.entry.id, true); toast(`Zusammengeführt mit „${v.match!.entry.name}“.`); }}>Prüfen & übernehmen</Btn>
        </div>
      )}
      {canEdit && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select aria-label={`Zuordnen ${v.text}`} value={pick} onChange={(e) => setPick(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 text-sm"><option value="">– Katalogeintrag wählen –</option>{opts.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
          <Btn small variant="secondary" disabled={!pick} onClick={() => { actCatalog.merge(v.text, v.ids, pick, false); toast('Zusammengeführt.'); }}>Zusammenführen</Btn>
          <Btn small variant="secondary" icon={<LuPlus />} onClick={() => { const r = actCatalog.add({ group: v.group || '*', name: v.text, errorType: restTypeLabel() }); toast(r.ok ? 'Als neues Fehlerbild aufgenommen.' : r.msg, r.ok ? 'ok' : 'warn'); }}>Als neues Fehlerbild</Btn>
        </div>
      )}
    </li>
  );
}

function ProposalRow({ d, cat, canEdit }: { d: Defect; cat: FaultEntry[]; canEdit: boolean }) {
  const m = bestMatch(cat, `${d.fehlerbildProposal} ${d.description}`, d.productGroup);
  const [name, setName] = useState(d.fehlerbildProposal ?? '');
  const [pick, setPick] = useState('');
  const opts = cat.filter((e) => e.active && (e.group === '*' || e.group === d.productGroup));
  return (
    <li className="rounded-2xl border border-slate-200 p-3" data-proposal={d.nr}>
      <div className="text-sm"><Link to={`/fehler/${d.id}`} className="font-semibold text-brand-700 underline">{d.nr}</Link> · {d.productGroup} · Vorschlag: <b>„{d.fehlerbildProposal}“</b></div>
      <p className="text-xs text-slate-500">{d.description}</p>
      {canEdit && m && m.score >= 0.5 && (
        <div data-suggestion className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/70 p-2 text-sm">
          <span className="rounded bg-amber-200 px-1.5 py-0.5 text-xs font-extrabold uppercase text-amber-900">KI-Vorschlag (ungeprüft)</span> passt zu <b>{m.entry.name}</b> ({Math.round(m.score * 100)} %)
          <Btn small variant="success" icon={<LuCheck />} onClick={() => { const r = actCatalog.resolveProposal(d.id, { entryId: m.entry.id }); toast(r.msg, r.ok ? 'ok' : 'warn'); }}>Prüfen & übernehmen</Btn>
        </div>
      )}
      {canEdit && (
        <div className="mt-2 grid gap-2 xl:grid-cols-2">
          <div className="flex min-w-0 items-end gap-2"><div className="min-w-0 flex-1"><TextField label="Als neues Fehlerbild" value={name} onChange={setName} /></div><Btn small icon={<LuPlus />} data-testid={`accept-proposal-${d.nr}`} onClick={() => { const r = actCatalog.resolveProposal(d.id, { newName: name, group: d.productGroup }); toast(r.msg, r.ok ? 'ok' : 'warn'); }}>Aufnehmen</Btn></div>
          <div className="flex min-w-0 items-end gap-2"><select aria-label="bestehendem zuordnen" value={pick} onChange={(e) => setPick(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-slate-200 px-2 py-2 text-sm"><option value="">– bestehendem zuordnen –</option>{opts.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select><Btn small variant="secondary" disabled={!pick} onClick={() => { const r = actCatalog.resolveProposal(d.id, { entryId: pick }); toast(r.msg, r.ok ? 'ok' : 'warn'); }}>Zuordnen</Btn></div>
        </div>
      )}
    </li>
  );
}
