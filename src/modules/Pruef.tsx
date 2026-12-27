import { useMemo, useRef, useState, type ReactNode } from 'react';
import { LuArrowRight, LuCheck, LuFileBadge, LuCircleAlert, LuFileDown, LuFileSpreadsheet, LuLoader, LuPackageCheck, LuPlus, LuRuler, LuScanLine, LuSparkles, LuTable, LuTriangleAlert, LuUpload, LuX } from 'react-icons/lu';
import { PHASE_LABEL, STAGE_LABEL, type Dept, type Lagerort, type PruefAuftrag, type PruefKat, type PruefPhase, type RoutingRule, type StorageLocation, type ArticleRef } from '../types';
import { actM, allLocations, deptLabel, departments, erpName, isStoreDept, locations, locOf } from '../lib/masterData';
import { useStore } from '../lib/store';
import { actP, type NewOrder } from '../lib/pruefStore';
import { SKIP_CATS, SKIP_EVERY, skipLot } from '../lib/quality';
import { CSV_FIELDS, CSV_TEMPLATE, KAT_ORDER, ampelOf, download, isOpen, isOverdue, mapHeader, mayAct, nextStep, normPlace, parseCsv, parseDate, parseLagerort, placeFor, protocolSummary, ruleOf, targetFor, toCsv, type CsvKey } from '../lib/pruefLogic';
import { areaLabelFor, usePerm, useLager } from '../lib/perm';
import { go, Link } from '../lib/router';
import { cx, fmtDate, fmtDateTime, todayISO } from '../lib/util';
import { toast } from '../lib/toast';
import { Redirect } from '../components/Redirect';
import { ToolFrame } from '../components/ToolFrame';
import { Ampel, Btn, Card, Empty, LockBanner, Notice, SelectField, Stat, TextField } from '../components/ui';
import { ArticlePicker } from '../components/ArticlePicker';
import { SupplierPicker } from '../components/SupplierPicker';
import { refForText } from '../lib/articles';
import { featureOn } from '../lib/featureLogic';
import { CertGateBox, OrderCertCard, ZeugnissePage } from './Zeugnisse';


const STEPS_NO_LAGER: [string, string, string] = [
  'Ersetzt Prüf-Mails: Jede prüfpflichtige Lieferung bekommt eine Prüfkategorie (A–S) und eine zuständige Abteilung. Die Wareneingangsprüfung läuft ohne Lagerplatz-Verwaltung.',
  'Einkauf wählt die Kategorie statt nur „Prüfpflichtig“ (oder Import aus dem ERP). Danach erledigt jede Abteilung nur ihren Schritt: Wareneingang bestätigen, Prüfling anfordern oder liefern, prüfen, abschließen.',
  'Die App leitet die Aufgabe automatisch an die nächste Abteilung weiter, überwacht Fristen, legt bei n.i.O. eine gesperrte Fehlermeldung an, verknüpft Sonderfälle mit dem 8D und protokolliert jeden Schritt revisionssicher.',
];
const STEPS_LAGER: [string, string, string] = [
  'Ersetzt Prüf-Mails und Sammel-Prüfplätze: Jede prüfpflichtige Lieferung bekommt eine Prüfkategorie (A–S), einen eindeutigen Prüflagerplatz und eine zuständige Abteilung.',
  'Einkauf wählt die Kategorie statt nur „Prüfpflichtig“ (oder Import aus dem ERP). Danach erledigt jede Abteilung nur ihren Schritt: buchen/scannen, Prüfling anfordern oder liefern, prüfen, umbuchen.',
  'Die App leitet die Aufgabe automatisch an die nächste Abteilung weiter, überwacht Fristen, legt bei n.i.O. eine gesperrte Fehlermeldung an, verknüpft Sonderfälle mit dem 8D und protokolliert jeden Schritt revisionssicher.',
];
const useSteps = () => (useLager() ? STEPS_LAGER : STEPS_NO_LAGER);
/** Name des Moduls: ohne Lagerteil „Wareneingangsprüfung“ */

const DEPT_CHIP: Record<string, string> = { QS: 'bg-brand-50 text-brand-800', TE: 'bg-violet-50 text-violet-800', WE: 'bg-amber-50 text-amber-900', LO: 'bg-emerald-50 text-emerald-800', EK: 'bg-slate-100 text-slate-700' };
export const DeptChip = ({ d }: { d: Dept | null | undefined }) => d ? <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-bold', DEPT_CHIP[d] ?? 'bg-sky-50 text-sky-800')} title={deptLabel(d)}>{d}</span> : <span className="text-xs text-slate-500">–</span>;
export const KatBadge = ({ k }: { k: PruefKat }) => <span className={cx('inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm font-extrabold', k === 'S' ? 'bg-red-600 text-white' : k === 'X' ? 'bg-slate-200 text-slate-600' : 'bg-brand-600 text-white')} title={`Kategorie ${k}`}>{k}</span>;

function useCtx() {
  const role = useStore((s) => s.role);
  const dept = useStore((s) => s.dept ?? 'QS');
  const rules = useStore((s) => s.routingRules);
  const locs = useStore((s) => allLocations(s));
  useStore((s) => s.departments);
  return { role, dept, rules, locs };
}

// =========================================================================================
export function PruefPage({ param, sub, sub2 }: { param?: string; sub?: string; sub2?: string }) {
  if (param === 'zeugnisse') return <ZeugnissePage sub={sub} sub2={sub2} />;
  if (param === 'neu') return <NewOrderPage />;
  if (param === 'import') return <ImportPage />;
  if (param === 'matrix') return <Redirect to="/pruefregeln" />;
  if (param) return <OrderDetail id={param} />;
  return <Overview />;
}

// ---- Übersicht / Abteilungs-Dashboard -----------------------------------------------------
function Overview() {
  const perm = usePerm();
  const lager = useLager();
  const zeugnis = useStore((s) => featureOn(s.features, 'zeugnis'));
  const STEPS = useSteps();
  const { role, dept, rules, locs } = useCtx();
  const orders = useStore((s) => s.orders);
  const today = todayISO();
  const [filter, setFilter] = useState<'alle' | Dept>('alle');
  const [done, setDone] = useState(false);
  const withStep = useMemo(() => orders.map((o) => ({ o, step: nextStep(o, ruleOf(rules, o.cat), locOf(locs, o.lagerort), lager), rule: ruleOf(rules, o.cat) })), [orders, rules, locs, lager]);
  const mine = withStep.filter((x) => x.step.dept === dept && isOpen(x.o));
  const list = withStep.filter((x) => (done ? !isOpen(x.o) : isOpen(x.o)) && (filter === 'alle' || x.step.dept === filter || x.rule.dept === filter));
  const overdue = withStep.filter((x) => isOverdue(x.o, today)).length;
  const sonder = withStep.filter((x) => x.o.cat === 'S' && isOpen(x.o)).length;
  const rebook = withStep.filter((x) => x.o.stage === 'abgeschlossen').length;
  const canCreate = role === 'bearbeiter' || role === 'leitung';
  const [scan, setScan] = useState('');

  const find = () => {
    const t = normPlace(scan);
    const hit = orders.find((o) => normPlace(o.nr) === t || normPlace(o.orderNo) === t || normPlace(o.articleNo) === t && isOpen(o));
    if (hit) go(`/pruef/${hit.id}`); else toast('Kein offener Prüfauftrag zu dieser Nummer gefunden.', 'warn');
    setScan('');
  };

  return (
    <ToolFrame
      title={lager ? 'Prüf-Routing (Wareneingang)' : 'Wareneingangsprüfung'} icon={<LuPackageCheck />} steps={STEPS}
      subtitle={lager ? 'Wareneingang → Prüfplatz → Prüfstelle → Umbuchung · Verantwortungsmatrix A–S' : 'Wareneingang → Prüfstelle → Prüfergebnis · Verantwortungsmatrix A–S'}
      onExport={() => window.print()}
      headerExtra={<>
        {canCreate && <Btn icon={<LuPlus />} onClick={() => go('/pruef/neu')} data-testid="new-order">Neuer Prüfauftrag</Btn>}
        {canCreate && <Btn variant="secondary" icon={<LuUpload />} onClick={() => go('/pruef/import')}>Import aus {erpName()}</Btn>}
        {zeugnis && <Btn variant="secondary" icon={<LuFileBadge />} onClick={() => go('/pruef/zeugnisse')} data-testid="open-certs">Zeugnisse</Btn>}
        <Btn variant="secondary" icon={<LuTable />} onClick={() => go('/pruefregeln')}>{areaLabelFor('pruefregeln', lager)}</Btn>
      </>}
      banner={role === 'leser' ? <LockBanner>Rolle <b>Leser</b>: nur Ansicht.</LockBanner> : undefined}
    >
      <div className={cx('grid grid-cols-2 gap-3', lager ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
        <Stat label={`Meine Aufgaben (${dept})`} value={<span data-testid="my-count">{mine.length}</span>} tone={mine.length ? 'amber' : 'green'} sub={deptLabel(dept)} />
        <Stat label="Überfällig" value={overdue} tone={overdue ? 'red' : 'green'} sub="Prüffrist überschritten" />
        <Stat label="Sonderfälle (8D)" value={sonder} tone={sonder ? 'red' : 'plain'} sub="Kategorie S offen" />
        {lager && <Stat label="Umbuchung offen" value={rebook} tone={rebook ? 'amber' : 'plain'} sub="Prüfung fertig" />}
      </div>

      {isStoreDept(dept) && role !== 'leser' && (
        <Card title="Scannen" icon={<LuScanLine />}>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (scan.trim()) find(); }}>
            <input value={scan} onChange={(e) => setScan(e.target.value)} aria-label="Bestellnummer oder Prüfauftrag scannen" placeholder="Bestellnummer, Artikelnummer oder PA-Nr. scannen …" className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-base" />
            <Btn type="submit" icon={<LuArrowRight />}>Öffnen</Btn>
          </form>
          <p className="mt-1.5 text-[11px] text-slate-500">Handscanner arbeiten wie eine Tastatur (Eingabe + Enter) – kein Zusatzgerät-Treiber nötig.</p>
        </Card>
      )}

      <Card title={<>Meine Aufgaben · {deptLabel(dept)}</>} icon={<LuCheck />} right={<span className="text-[11px] text-slate-500">Abteilung laut Benutzerkonto</span>}>
        {mine.length === 0 ? <Empty>Keine offenen Aufgaben für {deptLabel(dept)}. 🎉</Empty> : (
          <ul className="space-y-2" data-testid="my-tasks">
            {mine.map(({ o, step }) => (
              <li key={o.id}>
                <Link to={`/pruef/${o.id}`} className={cx('flex items-center gap-3 rounded-2xl border p-3.5 transition hover:shadow-md', o.cat === 'S' ? 'border-red-300 bg-red-50/60' : isOverdue(o, today) ? 'border-red-200 bg-white' : 'border-slate-200 bg-white')}>
                  <KatBadge k={o.cat} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-900">{o.article}</div>
                    <div className="text-[13px] font-medium text-brand-800">{step.label}</div>
                    <div className="text-[11px] text-slate-500">{o.nr} · {o.supplier} · Bestellung {o.orderNo}{o.due ? ` · Frist ${fmtDate(o.due)}` : ''}{isOverdue(o, today) && <b className="text-red-600"> · überfällig</b>}</div>
                  </div>
                  <LuArrowRight className="shrink-0 text-slate-500" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Alle Prüfaufträge" right={
        <div className="no-print flex flex-wrap gap-1.5">
          {lager && <Btn small variant="secondary" icon={<LuFileDown />} onClick={() => download(`Umbuchungsliste_${today}.csv`, toCsv([['Prüfauftrag', 'Bestellnummer', 'Artikelnummer', 'Bezeichnung', 'Von Lagerplatz', 'Nach Lagerplatz', 'Ergebnis', 'Prüfhaken'], ...orders.filter((o) => o.stage === 'abgeschlossen').map((o) => [o.nr, o.orderNo, o.articleNo, o.article, o.bookedPlace, o.finalPlace, o.result === 'nio' ? 'n.i.O.' : 'i.O.', ruleOf(rules, o.cat).keepHook ? 'bleibt' : 'entfernen'])]), 'text/csv')}>Umbuchungsliste für {erpName()}</Btn>}
        </div>}>
        <div className="no-print mb-3 flex flex-wrap items-center gap-1.5">
          {(['alle', ...departments().map((d) => d.code).filter((c) => c === 'WE' || rules.some((r) => r.dept === c) || locs.some((l) => l.dept === c))] as ('alle' | Dept)[]).map((k) => (
            <button key={k} type="button" onClick={() => setFilter(k)} className={cx('rounded-full border px-3 py-1.5 text-xs font-bold', filter === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-200 bg-white text-slate-600')}>{k === 'alle' ? 'Alle' : deptLabel(k)}</button>
          ))}
          <span className="mx-1 h-5 w-px bg-slate-200" />
          <button type="button" onClick={() => setDone(!done)} className={cx('rounded-full border px-3 py-1.5 text-xs font-bold', done ? 'border-slate-700 bg-slate-700 text-white' : 'border-slate-200 bg-white text-slate-600')}>{done ? 'Erledigte' : 'Offene'}</button>
        </div>
        {list.length === 0 ? <Empty>Keine Einträge.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm" data-testid="orders">
              <thead><tr className="border-b text-[11px] uppercase tracking-wide text-slate-500"><th className="py-2 pr-2">Kat.</th><th className="pr-2">Prüfauftrag / Artikel</th>{lager && <th className="pr-2">Prüfplatz</th>}<th className="pr-2">Stand</th><th className="pr-2">Jetzt dran</th><th className="pr-2">Frist</th></tr></thead>
              <tbody>
                {list.map(({ o, step, rule }) => (
                  <tr key={o.id} className="cursor-pointer border-b border-slate-100 hover:bg-slate-50" onClick={() => go(`/pruef/${o.id}`)} data-order={o.nr}>
                    <td className="py-2 pr-2"><KatBadge k={o.cat} /></td>
                    <td className="pr-2"><div className="font-semibold text-slate-900"><Link to={`/pruef/${o.id}`} className="rounded underline-offset-2 hover:underline">{o.article}</Link></div><div className="text-[11px] text-slate-500">{o.nr} · {o.supplier}{o.source === 'erp' ? ` · aus ${erpName()}` : ''}</div></td>
                    {lager && <td className="pr-2 font-mono text-xs">{o.bookedPlace || placeFor(rule, locOf(locs, o.lagerort)) || '–'}</td>}
                    <td className="pr-2"><Ampel status={ampelOf(o)} label={STAGE_LABEL[o.stage].split(' – ')[0]} /></td>
                    <td className="pr-2"><DeptChip d={step.dept} /></td>
                    <td className={cx('pr-2 text-xs', isOverdue(o, today) ? 'font-bold text-red-600' : 'text-slate-600')}>{o.due ? fmtDate(o.due) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {!perm.editAnalysis && role === 'melder' && <Notice>Als <b>Melder</b> ({deptLabel(dept)}) erledigst du {lager ? 'Buchen, Liefern und Umbuchen' : 'Wareneingang bestätigen, Liefern und Abschließen'}. Prüfentscheidungen trifft die QS/TE.</Notice>}
    </ToolFrame>
  );
}

// ---- KI-Kategorievorschlag (Entwurf) ------------------------------------------------------
function suggestCat(text: string): { cat: PruefKat; why: string } | null {
  const t = text.toLowerCase();
  const serie = /serie|nachlieferung|lieferung \d|laufend/.test(t);
  if (/8d|reklamation|sonderprüfung/.test(t)) return { cat: 'S', why: 'Hinweis auf laufenden 8D / Reklamation → Sonderprüfung.' };
  if (/pulver|gepulvert|7016|beschicht/.test(t) && /strangpress|profil|schiene|langware/.test(t)) return serie ? { cat: 'G', why: 'Gepulverte Strangpress-Langware in Serie.' } : { cat: 'D', why: 'Gepulverte Strangpress-Langware (Optik/Beschichtung) im Musterstadium.' };
  if (/strangpress|extrusion|profil|schiene|langware/.test(t)) return /neu(es)? ?(bauteil|teil)|geändert/.test(t) ? { cat: serie ? 'F' : 'A', why: 'Neues/geändertes Bauteil.' } : serie ? { cat: 'X', why: 'Strangpress/Extrusion in Serie mit Folgewerkzeug/Neulieferant – bereits in Musterphase freigegeben.' } : { cat: 'C', why: 'Strangpress-/Extrusionsprofil mit Folgewerkzeug oder neuem Lieferanten.' };
  if (/spritzguss|druckguss|stanz|biege|guss/.test(t)) return /neu(es)? ?(bauteil|teil)|geändert/.test(t) ? { cat: serie ? 'F' : 'A', why: 'Neues/geändertes Bauteil.' } : { cat: serie ? 'E' : 'B', why: 'Spritzguss/Druckguss/Stanz-/Biegeteil mit Folgewerkzeug oder neuem Lieferanten.' };
  if (/neu(es)? ?(bauteil|teil)|geändert|änderung/.test(t)) return { cat: serie ? 'F' : 'A', why: 'Neues oder geändertes Bauteil.' };
  return null;
}

function CatAi({ text, onApply, disabled }: { text: string; onApply: (k: PruefKat) => void; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [s, setS] = useState<{ cat: PruefKat; why: string } | null | 'none'>(null);
  return (
    <Card tone="ai" title="ALL I CAN KI-Assistent" icon={<LuSparkles className="text-amber-500" />}>
      <p className="mb-3 text-xs text-slate-600">Schlägt anhand von Bezeichnung und Bemerkung eine Prüfkategorie vor. Der Vorschlag ist ein <b>Entwurf</b> – die Entscheidung trifft der Einkauf bzw. die QS.</p>
      <Btn variant="soft" disabled={disabled || busy || !text.trim()} icon={busy ? <LuLoader className="animate-spin" /> : <LuSparkles />} onClick={async () => { setBusy(true); await new Promise((r) => setTimeout(r, 400)); setS(suggestCat(text) ?? 'none'); setBusy(false); }}>Kategorie vorschlagen</Btn>
      {s === 'none' && <p className="mt-3 text-xs text-slate-500">Kein eindeutiger Hinweis im Text – bitte anhand der Matrix wählen.</p>}
      {s && s !== 'none' && (
        <div data-suggestion className="mt-3 rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 p-3">
          <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Vorschlag (ungeprüft)</span>
          <p className="mt-1.5 text-sm"><b>Kategorie {s.cat}</b> – {s.why}</p>
          <div className="mt-2 flex gap-2">
            <Btn small variant="success" icon={<LuCheck />} onClick={() => { onApply(s.cat); setS(null); toast('Kategorie übernommen – bitte prüfen.'); }}>Prüfen & übernehmen</Btn>
            <Btn small variant="secondary" icon={<LuX />} onClick={() => setS(null)}>Verwerfen</Btn>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---- Kategorie-Auswahl (statt „Prüfpflichtig“-Haken) --------------------------------------
function CatPicker({ value, onChange, rules, disabled }: { value: PruefKat | ''; onChange: (k: PruefKat) => void; rules: RoutingRule[]; disabled?: boolean }) {
  const lager = useLager();
  // ohne Lagerteil gibt es den Hochregal-Fluss (Kategorie H) nicht zur Auswahl; vorhandene Aufträge bleiben unberührt
  const phases: PruefPhase[] = lager ? ['muster', 'serie', 'hochregal', 'laufend', 'sonder'] : ['muster', 'serie', 'laufend', 'sonder'];
  return (
    <div className="space-y-3" role="radiogroup" aria-label="Prüfkategorie">
      {phases.map((ph) => (
        <div key={ph}>
          <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">{PHASE_LABEL[ph]}</div>
          <div className="grid gap-1.5">
            {KAT_ORDER.map((k) => ruleOf(rules, k)).filter((r) => r.phase === ph).map((r) => (
              <button key={r.cat} type="button" role="radio" aria-checked={value === r.cat} disabled={disabled} data-cat={r.cat} onClick={() => onChange(r.cat)}
                className={cx('flex items-start gap-3 rounded-2xl border p-3 text-left transition', value === r.cat ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-200' : 'border-slate-200 bg-white hover:border-slate-300', disabled && 'opacity-60')}>
                <KatBadge k={r.cat} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-slate-800">{r.scenario}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">{r.dept ? <>Zuständig: <b>{deptLabel(r.dept)}</b>{lager && <> · Prüfplatz {r.suffix}</>}</> : <b className="text-slate-600">Keine Prüfung</b>}</span>
                </span>
                {value === r.cat && <LuCheck className="mt-1 text-brand-700" />}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- Neuer Prüfauftrag -------------------------------------------------------------------
function NewOrderPage() {
  const { role, rules } = useCtx();
  const lager = useLager();
  const STEPS = useSteps();
  const reports = useStore((s) => s.reports);
  const openReports = reports.filter((r) => r.status !== 'freigegeben');
  const [f, setF] = useState<{ cat: PruefKat | ''; orderNo: string; articleNo: string; article: string; articleRef?: ArticleRef; supplier: string; supplierId?: string; qty: string; unit: string; expected: string; lagerort: Lagerort | ''; reportId: string; note: string }>({ cat: '', orderNo: '', articleNo: '', article: '', supplier: '', qty: '', unit: 'Stk', expected: '', lagerort: '', reportId: '', note: '' });
  const [tried, setTried] = useState(false);
  const allowed = role === 'bearbeiter' || role === 'leitung';
  const rule = f.cat ? ruleOf(rules, f.cat) : null;
  const err = {
    cat: !f.cat && 'Bitte Prüfkategorie wählen – der Haken „Prüfpflichtig“ allein reicht nicht.',
    orderNo: !f.orderNo.trim() && 'Pflichtfeld', article: !f.article.trim() && 'Pflichtfeld', articleNo: !f.articleNo.trim() && 'Pflichtfeld', supplier: !f.supplier.trim() && 'Pflichtfeld',
    lagerort: lager && !f.lagerort && 'Pflichtfeld – bestimmt den Prüflagerplatz (Präfix des Lagerorts)',
    reportId: f.cat === 'S' && !f.reportId && 'Sonderfall S braucht die Verknüpfung zum laufenden 8D-Report.',
  };
  const ok = !Object.values(err).some(Boolean);
  const save = () => {
    setTried(true);
    if (!ok) { toast('Bitte Pflichtfelder ergänzen.', 'warn'); return; }
    // Ohne Lagerteil ist die Spalte lagerort (Datenbank: Pflicht) mit dem ersten aktiven Lagerort belegt; er hat dann keine Wirkung
    const lagerort = (lager ? f.lagerort : (locations()[0]?.code ?? '')) as Lagerort;
    if (!lagerort) { toast('Es ist kein aktiver Lagerort hinterlegt – bitte Host/Admin unter Verwaltung → Stammdaten einen Lagerort anlegen.', 'warn'); return; }
    const [o] = actP.addOrders([{ cat: f.cat as PruefKat, orderNo: f.orderNo.trim(), articleNo: f.articleNo.trim(), article: f.article.trim(), articleRef: f.articleRef, supplier: f.supplier.trim(), supplierId: f.supplierId, qty: f.qty ? Number(f.qty.replace(',', '.')) : null, unit: f.unit, expected: f.expected, lagerort, reportId: f.reportId || null, note: f.note.trim() }]);
    toast(rule?.flow === 'keine' ? 'Angelegt – keine Prüfung nötig.' : lager ? `Angelegt – Wareneingang bucht auf ${placeFor(rule!, locOf(allLocations(), f.lagerort))}.` : 'Angelegt – Wareneingang bestätigt die Lieferung.');
    go(`/pruef/${o.id}`);
  };
  const e = (k: keyof typeof err) => (tried ? err[k] : false);

  return (
    <ToolFrame title="Neuer Prüfauftrag" icon={<LuPackageCheck />} steps={STEPS} back={{ to: '/pruef', label: lager ? 'Prüf-Routing' : 'Wareneingangsprüfung' }}
      ai={<CatAi text={`${f.article} ${f.note}`} disabled={!allowed} onApply={(k) => setF({ ...f, cat: k })} />}>
      {!allowed && <LockBanner>Prüfaufträge legen Einkauf, QS oder TE (Rolle Bearbeiter) an.</LockBanner>}
      <Card title="Bestellung">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Bestellnummer" required value={f.orderNo} onChange={(v) => setF({ ...f, orderNo: v })} error={e('orderNo')} disabled={!allowed} />
          <ArticlePicker label="Artikelnummer" required show="nr" live value={f.articleNo} articleRef={f.articleRef} error={e('articleNo')} disabled={!allowed} testId="po-article"
            onPick={(h) => setF({ ...f, articleNo: h.articleNo, article: h.name, articleRef: h.ref })} onText={(t) => setF({ ...f, articleNo: t, articleRef: refForText(t) })} />
          <TextField label="Bezeichnung" required value={f.article} onChange={(v) => setF({ ...f, article: v })} error={e('article')} disabled={!allowed} placeholder="z. B. Präzisionsstahlrohr R-40, 6000 mm" />
          <SupplierPicker label="Lieferant" required live value={f.supplier} supplierId={f.supplierId} error={e('supplier')} disabled={!allowed} testId="po-supplier"
            onChange={(name, supplierId) => setF((x) => ({ ...x, supplier: name, supplierId }))} />
          <div className="grid grid-cols-[1fr_90px] gap-2"><TextField label="Menge" value={f.qty} onChange={(v) => setF({ ...f, qty: v })} disabled={!allowed} /><TextField label="Einheit" value={f.unit} onChange={(v) => setF({ ...f, unit: v })} disabled={!allowed} /></div>
          <TextField label="Liefertermin" type="date" value={f.expected} onChange={(v) => setF({ ...f, expected: v })} disabled={!allowed} />
          {lager && <SelectField label="Lagerort" required value={f.lagerort} options={locations().map((l) => ({ value: l.code, label: `${l.name} (${l.code})` }))} onChange={(v) => setF({ ...f, lagerort: v as Lagerort })} error={e('lagerort')} disabled={!allowed} />}
          <TextField label="Bemerkung" value={f.note} onChange={(v) => setF({ ...f, note: v })} disabled={!allowed} placeholder="z. B. Folgewerkzeug, neuer Lieferant, Serienlieferung …" />
        </div>
      </Card>
      <Card title="Prüfkategorie (statt Haken „Prüfpflichtig“)" right={tried && err.cat ? <span className="text-xs font-semibold text-red-600">{err.cat}</span> : undefined}>
        <CatPicker value={f.cat} onChange={(k) => setF({ ...f, cat: k })} rules={rules} disabled={!allowed} />
        {f.cat === 'S' && (
          <div className="mt-3"><SelectField label="Verknüpfter 8D-Report" required value={f.reportId} options={openReports.map((r) => ({ value: r.id, label: `${r.nr} – ${r.title || r.d2Problem.slice(0, 60)}` }))} onChange={(v) => setF({ ...f, reportId: v })} error={e('reportId')} disabled={!allowed} placeholder={openReports.length ? '– offenen 8D wählen –' : 'kein offener 8D vorhanden'} /></div>
        )}
      </Card>
      {rule && (
        <Notice kind={rule.flow === 'keine' ? 'warn' : 'ok'}>
          {rule.flow === 'keine' ? <><b>Keine Prüfung:</b> {rule.note}</> : <>
            {!lager ? <><b>So läuft es automatisch:</b> {rule.flow === 'qs_bestellt' ? `${rule.dept} fordert Prüfling an (Länge/Anzahl) → Wareneingang liefert` : `Wareneingang liefert an Prüfstelle ${rule.dept}`} → Prüfung ({rule.dueDays} Tage Frist) → Ergebnis i.O. / n.i.O.{rule.keepHook ? ' · Prüfhaken bleibt gesetzt' : ' · Prüfhaken wird danach entfernt'}.</> : <><b>So läuft es automatisch:</b> Wareneingang bucht auf <b className="font-mono">{f.lagerort ? placeFor(rule, locOf(allLocations(), f.lagerort)) : `…${rule.suffix}`}</b> → {rule.flow === 'qs_bestellt' ? `${rule.dept} fordert Prüfling an (Länge/Anzahl) → Wareneingang liefert` : rule.flow === 'hochregal' ? 'Lager-Team lagert aus und prüft' : `Wareneingang liefert an Prüfstelle ${rule.dept}`} → Prüfung ({rule.dueDays} Tage Frist) → Umbuchung auf {f.lagerort ? targetFor(locOf(allLocations(), f.lagerort), true) : 'Freigabeplatz'}{rule.keepHook ? ' · Prüfhaken bleibt gesetzt' : ' · Prüfhaken wird danach entfernt'}.</>}
            {rule.note && <div className="mt-1">{rule.note}</div>}
          </>}
        </Notice>
      )}
      <div className="flex justify-end"><Btn icon={<LuCheck />} onClick={save} disabled={!allowed} data-testid="save-order">Prüfauftrag anlegen</Btn></div>
    </ToolFrame>
  );
}

// ---- Detail mit „Jetzt dran“-Aktion ------------------------------------------------------
const FLOW_STAGES: Record<string, PruefAuftrag['stage'][]> = {
  standard: ['bestellt', 'eingegangen', 'an_pruefstelle', 'in_pruefung', 'abgeschlossen', 'umgebucht'],
  qs_bestellt: ['bestellt', 'eingegangen', 'angefordert', 'an_pruefstelle', 'in_pruefung', 'abgeschlossen', 'umgebucht'],
  hochregal: ['bestellt', 'eingegangen', 'in_pruefung', 'abgeschlossen', 'umgebucht'],
  keine: ['keine_pruefung'],
};
const SHORT_NO_LAGER: Record<string, string> = { eingegangen: 'Eingegangen', umgebucht: 'Abgeschlossen' };
const SHORT: Record<string, string> = { bestellt: 'Bestellt', eingegangen: 'Prüfplatz', angefordert: 'Angefordert', an_pruefstelle: 'Prüfstelle', in_pruefung: 'Prüfung', abgeschlossen: 'Ergebnis', umgebucht: 'Umgebucht', keine_pruefung: 'Keine Prüfung' };

function OrderDetail({ id }: { id: string }) {
  const lager = useLager();
  const STEPS = useSteps();
  const o = useStore((s) => s.orders.find((x) => x.id === id));
  const { role, dept, rules, locs } = useCtx();
  const reports = useStore((s) => s.reports);
  const protocol = useStore((s) => (o?.protocolId ? s.protocols.find((p) => p.id === o.protocolId) : undefined));
  const defect = useStore((s) => (o?.defectId ? s.defects.find((d) => d.id === o.defectId) : undefined));
  if (!o) return <Empty>Prüfauftrag nicht gefunden. <Link to="/pruef" className="font-semibold text-brand-700 underline">Zur Übersicht</Link></Empty>;
  const rule = ruleOf(rules, o.cat);
  const loc = locOf(locs, o.lagerort);
  const step = nextStep(o, rule, loc, lager);
  const may = mayAct(role, dept, step);
  const report = o.reportId ? reports.find((r) => r.id === o.reportId) : undefined;
  const stages = FLOW_STAGES[rule.flow];
  const cur = stages.indexOf(o.stage);
  const editable = o.stage === 'bestellt' && (role === 'bearbeiter' || role === 'leitung');

  return (
    <ToolFrame title={`${o.nr} · ${o.article}`} icon={<LuPackageCheck />} steps={STEPS} back={{ to: '/pruef', label: lager ? 'Prüf-Routing' : 'Wareneingangsprüfung' }}
      subtitle={<>{o.supplier} · Bestellung {o.orderNo} · Art.-Nr. {o.articleNo} · {o.qty ?? '–'} {o.unit}</>}
      status={ampelOf(o)} statusLabel={STAGE_LABEL[o.stage]} onExport={() => window.print()}
      banner={o.cat === 'S' ? <Notice kind="err"><b>Sonderfall – laufender 8D.</b> {report ? <>Verknüpft mit <Link to={`/8d/${report.id}`} className="font-semibold underline">{report.nr}</Link> – {report.title || report.d2Problem.slice(0, 80)}</> : 'Kein 8D verknüpft!'}</Notice> : undefined}
      audit={{ type: 'pruef', id: o.id }}
      ai={o.stage === 'bestellt' ? <CatAi text={`${o.article} ${o.note}`} disabled={!editable} onApply={(k) => actP.updateOrder(o.id, { cat: k })} /> : undefined}
    >
      {/* Fortschritt */}
      <ol className="flex flex-wrap gap-1.5" aria-label="Ablauf" data-testid="flow">
        {stages.map((st, i) => (
          <li key={st} className={cx('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold', i < cur ? 'bg-emerald-50 text-emerald-800' : i === cur ? 'bg-brand-600 text-white shadow' : 'bg-white text-slate-500 ring-1 ring-slate-200')}>
            {i < cur ? <LuCheck /> : <span className="text-[10px]">{i + 1}</span>}{lager ? SHORT[st] : (SHORT_NO_LAGER[st] ?? SHORT[st])}
          </li>
        ))}
      </ol>

      {step.action ? (
        <Card title={<>Jetzt dran: {step.dept ? deptLabel(step.dept) : '–'}</>} icon={<LuArrowRight />} className="border-brand-200 ring-1 ring-brand-100" right={<DeptChip d={step.dept} />}>
          <p className="mb-3 text-base font-semibold text-slate-900" data-testid="next-step">{step.label}</p>
          {!may.ok ? <LockBanner>{may.why}</LockBanner> : <StepAction o={o} step={step.action} place={placeFor(rule, loc)} lager={lager} rule={rule} protocolSummaryText={protocol ? protocolSummary(protocol) : null} />}
          {may.ok && role === 'leitung' && step.dept !== dept && <p className="mt-2 text-[11px] text-slate-500">Du handelst als QM-Leitung in Vertretung von {step.dept} – wird im Audit-Trail vermerkt.</p>}
        </Card>
      ) : (
        <Notice kind={o.stage === 'keine_pruefung' ? 'warn' : 'ok'}>{o.stage === 'keine_pruefung' ? <><b>Keine Prüfung nötig.</b> {rule.note}</> : <><b>Erledigt.</b> {lager ? <>Ware liegt auf {o.finalPlace}. </> : null}{rule.keepHook ? 'Prüfhaken bleibt gesetzt (fortlaufende Prüfung).' : `Prüfhaken in ${erpName()} entfernt.`}</>}</Notice>
      )}

      <SkipLotCard o={o} />

      <OrderCertCard o={o} />

      <Card title="Prüfauftrag">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <div className="mb-1 text-xs font-semibold text-slate-700">Kategorie</div>
            <div className="flex items-start gap-2 rounded-xl border border-slate-200 p-2.5"><KatBadge k={o.cat} /><div className="text-sm">{rule.scenario}<div className="text-[11px] text-slate-500">{PHASE_LABEL[rule.phase]} · zuständig {rule.dept ? deptLabel(rule.dept) : '–'}</div></div></div>
            {editable && <div className="mt-2"><SelectField label="Kategorie ändern" value={o.cat} placeholder="" options={KAT_ORDER.filter((k) => k !== 'S' || o.reportId).map((k) => ({ value: k, label: `${k} – ${ruleOf(rules, k).scenario.slice(0, 60)}` }))} onCommit={(v) => actP.updateOrder(o.id, { cat: v as PruefKat })} /></div>}
          </div>
          <div className="space-y-2 text-sm">
            {lager && <Row k="Prüflagerplatz" v={<span className="font-mono font-bold">{o.bookedPlace || placeFor(rule, loc) || '–'}</span>} />}
            {lager && <Row k="Lagerort" v={editable ? <select aria-label="Lagerort" className="rounded-lg border border-slate-200 px-2 py-1 text-sm" value={o.lagerort} onChange={(e) => actP.updateOrder(o.id, { lagerort: e.target.value as Lagerort })}>{locs.filter((l) => l.active || l.code === o.lagerort).map((l) => <option key={l.code} value={l.code}>{l.name} ({l.code})</option>)}</select> : `${loc.name} (${loc.code})`} />}
            <Row k="Liefertermin" v={fmtDate(o.expected)} />
            {o.stage !== 'bestellt' && <Row k="Termingerecht" v={<OnTimeEdit o={o} />} />}
            <Row k="Prüffrist" v={o.due ? fmtDate(o.due) : 'ab Wareneingang'} />
            <Row k="Angelegt" v={`${fmtDateTime(o.createdAt)} · ${o.requester}${o.source === 'erp' ? ` (${erpName()}-Import)` : ''}`} />
            {o.request && <Row k="QS bestellt" v={`${o.request.count} Stk.${o.request.length ? ` · ${o.request.length} mm` : ''}`} />}
            {o.result && <Row k="Ergebnis" v={<b className={o.result === 'nio' ? 'text-red-700' : 'text-emerald-700'}>{o.result === 'io' ? 'i.O.' : o.result === 'nio' ? 'n.i.O.' : 'Sonderfreigabe'}</b>} />}
            {o.resultNote && <Row k="Befund" v={o.resultNote} />}
          </div>
        </div>
        {o.note && <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">{o.note}</p>}
      </Card>

      <Card title="Verknüpfte Vorgänge">
        <ul className="space-y-2 text-sm">
          <li className="flex flex-wrap items-center gap-2"><LuRuler className="text-brand-700" /> Maßprotokoll: {protocol ? <Link to={`/mass/${protocol.id}`} className="font-semibold text-brand-700 underline">{protocol.nr} ({protocolSummary(protocol).total} Maße, {protocolSummary(protocol).nok} NON-CONFORM)</Link> : <span className="text-slate-500">keins</span>}
            {!protocol && (role === 'bearbeiter' || role === 'leitung') && ['an_pruefstelle', 'in_pruefung', 'eingegangen', 'angefordert'].includes(o.stage) && <Btn small variant="soft" icon={<LuPlus />} data-testid="create-protocol" onClick={() => { const p = actP.addProtocol(o.id); go(`/mass/${p.id}`); }}>Maßprotokoll anlegen</Btn>}</li>
          <li className="flex items-center gap-2"><LuCircleAlert className="text-red-600" /> Fehlermeldung: {defect ? <Link to={`/fehler/${defect.id}`} className="font-semibold text-brand-700 underline">{defect.nr} (gesperrt)</Link> : <span className="text-slate-500">keine</span>}</li>
          {report && <li className="flex items-center gap-2"><LuTriangleAlert className="text-red-600" /> 8D-Report: <Link to={`/8d/${report.id}`} className="font-semibold text-brand-700 underline">{report.nr}</Link></li>}
        </ul>
      </Card>
    </ToolFrame>
  );
}

/** Liefertreue (AP 3b): anzeigen, nachtragen (alle) oder korrigieren (ab Bearbeiter) */
function OnTimeEdit({ o }: { o: PruefAuftrag }) {
  const role = useStore((s) => s.role);
  const can = o.onTime === undefined || role !== 'melder';
  const set = (v: boolean) => { const r = actP.setOnTime(o.id, v); if (r.msg) toast(r.msg, r.ok ? 'ok' : 'warn'); };
  return (
    <span className="inline-flex items-center gap-2" data-testid="on-time-value">
      <b className={o.onTime === undefined ? 'text-slate-500' : o.onTime ? 'text-emerald-700' : 'text-red-700'}>{o.onTime === undefined ? 'nicht erfasst' : o.onTime ? 'Ja' : 'Nein'}</b>
      {can && ([[true, 'Ja'], [false, 'Nein']] as const).filter(([v]) => v !== o.onTime).map(([v, l]) => (
        <button key={l} type="button" onClick={() => set(v)} className="rounded-lg px-2 py-0.5 text-xs font-semibold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50" data-testid={`on-time-set-${v ? 'ja' : 'nein'}`}>{o.onTime === undefined ? `${l} eintragen` : `auf ${l} ändern`}</button>
      ))}
    </span>
  );
}

const Row = ({ k, v }: { k: string; v: ReactNode }) => <div className="flex gap-2"><span className="w-28 shrink-0 text-xs font-semibold text-slate-500">{k}</span><span className="min-w-0 flex-1">{v}</span></div>;

function StepAction({ o, step, place, rule, lager, protocolSummaryText: sm }: { o: PruefAuftrag; step: NonNullable<ReturnType<typeof nextStep>['action']>; place: string; rule: RoutingRule; lager: boolean; protocolSummaryText: ReturnType<typeof protocolSummary> | null }) {
  const role = useStore((s) => s.role);
  const [scan, setScan] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; msg: string } | null>(null);
  const [len, setLen] = useState(o.request?.length ?? '');
  const [cnt, setCnt] = useState(o.request?.count ?? '');
  const [qty, setQty] = useState(o.request ? `${o.request.count} Stk.${o.request.length ? ` à ${o.request.length} mm` : ''}` : '');
  const [note, setNote] = useState('');
  const [onTime, setOnTime] = useState<boolean | null>(null);
  const [certEx, setCertEx] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  const late = !!o.expected && todayISO() > o.expected;

  // Ohne Lagerteil: Wareneingang nur bestätigen (kein Scan). Intern wird der Soll-Platz unverändert gebucht, damit Ablauf und Datenbank gleich bleiben.
  if (step === 'buchen' && !lager) return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label="Lieferung termingerecht?" className="flex flex-wrap items-center gap-2" data-testid="on-time">
        <span className="text-sm font-semibold text-slate-700">Termingerecht geliefert? <span className="text-red-600">*</span></span>
        {([[true, 'Ja'], [false, 'Nein']] as const).map(([v, l]) => (
          <button key={l} type="button" role="radio" aria-checked={onTime === v} onClick={() => setOnTime(v)} data-testid={`on-time-${v ? 'ja' : 'nein'}`}
            className={cx('min-w-[88px] rounded-xl px-4 py-3 text-base font-bold ring-1', onTime === v ? (v ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-red-600 text-white ring-red-600') : 'bg-white text-slate-700 ring-slate-300')}>{l}</button>
        ))}
        {o.expected && <span className={cx('text-xs', late ? 'font-semibold text-amber-700' : 'text-slate-500')}>Liefertermin {fmtDate(o.expected)}{late ? ' – heute ist später' : ''}</span>}
      </div>
      {msg && <Notice kind={msg.ok ? 'ok' : 'err'}>{msg.msg}</Notice>}
      <Btn icon={<LuCheck />} data-testid="book" onClick={() => { if (onTime === null) { setMsg({ ok: false, msg: 'Bitte angeben, ob die Lieferung termingerecht kam.' }); return; } const r = actP.bookIn(o.id, place, onTime); setMsg(r); if (r.ok) toast('Wareneingang bestätigt.'); }}>Wareneingang bestätigen</Btn>
    </div>
  );
  if (step === 'buchen') return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (onTime === null) { setMsg({ ok: false, msg: 'Bitte angeben, ob die Lieferung termingerecht kam.' }); return; } const r = actP.bookIn(o.id, scan, onTime); setMsg(r); setScan(''); if (r.ok) toast(r.msg); else ref.current?.focus(); }}>
      <div className="rounded-2xl bg-slate-900 px-4 py-3 text-center text-white"><div className="text-[11px] uppercase tracking-widest text-slate-400">Soll-Lagerplatz</div><div className="font-mono text-3xl font-bold tracking-wider" data-testid="soll-place">{place}</div></div>
      <div className="flex gap-2">
        <input ref={ref} autoFocus value={scan} onChange={(e) => setScan(e.target.value)} aria-label="Lagerplatz scannen" placeholder="Lagerplatz scannen oder eintippen" className="w-full rounded-xl border border-slate-300 px-3.5 py-3 font-mono text-lg" />
        <Btn type="submit" icon={<LuScanLine />} disabled={!scan.trim()} data-testid="book">Buchen</Btn>
      </div>
      <div role="radiogroup" aria-label="Lieferung termingerecht?" className="flex flex-wrap items-center gap-2" data-testid="on-time">
        <span className="text-sm font-semibold text-slate-700">Termingerecht geliefert? <span className="text-red-600">*</span></span>
        {([[true, 'Ja'], [false, 'Nein']] as const).map(([v, l]) => (
          <button key={l} type="button" role="radio" aria-checked={onTime === v} onClick={() => setOnTime(v)} data-testid={`on-time-${v ? 'ja' : 'nein'}`}
            className={cx('min-w-[88px] rounded-xl px-4 py-3 text-base font-bold ring-1', onTime === v ? (v ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-red-600 text-white ring-red-600') : 'bg-white text-slate-700 ring-slate-300')}>{l}</button>
        ))}
        {o.expected && <span className={cx('text-xs', late ? 'font-semibold text-amber-700' : 'text-slate-500')}>Liefertermin {fmtDate(o.expected)}{late ? ' – heute ist später' : ''}</span>}
      </div>
      {msg && <Notice kind={msg.ok ? 'ok' : 'err'}>{msg.msg}</Notice>}
      <p className="text-[11px] text-slate-500">Poka-Yoke: Nur der richtige Prüfplatz wird akzeptiert – Fehlbuchungen werden verhindert und protokolliert.</p>
    </form>
  );
  if (step === 'anfordern') return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">{lager ? <>Ware liegt auf <b className="font-mono">{o.bookedPlace}</b>.</> : 'Ware ist eingegangen.'} Lege fest, was du zur Prüfung brauchst (nicht jede Lieferung braucht dieselbe Menge).</p>
      <div className="grid grid-cols-2 gap-2"><TextField label="Länge [mm] (Langware)" value={len} onChange={setLen} placeholder="z. B. 1000" /><TextField label="Anzahl [Stk.]" required value={cnt} onChange={setCnt} placeholder="z. B. 3" /></div>
      <Btn icon={<LuArrowRight />} disabled={!cnt.trim()} data-testid="request" onClick={() => { actP.requestSample(o.id, len.trim(), cnt.trim()); toast('Angefordert – Wareneingang liefert.'); }}>QS bestellt – an Wareneingang senden</Btn>
    </div>
  );
  if (step === 'liefern') return (
    <div className="space-y-3">
      <TextField label="Übergebene Menge" value={qty} onChange={setQty} placeholder="z. B. 5 Stk. / 2 Abschnitte à 500 mm" />
      <Btn icon={<LuCheck />} data-testid="handover" onClick={() => { actP.handover(o.id, qty.trim()); toast(`An Prüfstelle ${rule.dept} übergeben.`); }}>An Prüfstelle {rule.dept} übergeben</Btn>
    </div>
  );
  if (step === 'starten') return (
    <div className="flex flex-wrap gap-2">
      <Btn icon={<LuArrowRight />} data-testid="start" onClick={() => { actP.startTest(o.id); toast('Prüfung gestartet.'); }}>Prüfung starten</Btn>
      {!o.protocolId && role !== 'melder' && <Btn variant="soft" icon={<LuRuler />} onClick={() => { actP.startTest(o.id); const p = actP.addProtocol(o.id); go(`/mass/${p.id}`); }}>Starten & Maßprotokoll anlegen</Btn>}
    </div>
  );
  if (step === 'abschliessen') {
    const fin = (r: 'io' | 'nio' | 'sonder') => { const res = actP.finish(o.id, r, note, certEx); if (res.ok) { if (!lager) actP.rebook(o.id); toast(res.msg); if (res.defectId) go(`/fehler/${res.defectId}`); } else toast(res.msg, 'warn'); };
    return (
      <div className="space-y-3">
        {sm ? <Notice kind={sm.nokOpen ? 'err' : sm.complete ? 'ok' : 'warn'}>Maßprotokoll: {sm.measured}/{sm.total} gemessen · <b>{sm.nok} NON-CONFORM</b>{sm.nokOpen ? ' – i.O. gesperrt' : ''}</Notice> : <Notice>Kein Maßprotokoll verknüpft – optional über „Verknüpfte Vorgänge“ anlegen.</Notice>}
        <CertGateBox o={o} exception={certEx} onException={setCertEx} />
        <TextField label="Befund / Begründung" multiline rows={2} value={note} onChange={setNote} placeholder="Pflicht bei n.i.O. und Sonderfreigabe" />
        <div className="flex flex-wrap gap-2">
          <Btn variant="success" icon={<LuCheck />} disabled={!!sm?.nokOpen} data-testid="finish-io" onClick={() => fin('io')}>i.O. – freigeben</Btn>
          <Btn variant="danger" icon={<LuX />} data-testid="finish-nio" onClick={() => fin('nio')}>n.i.O. – sperren & Fehlermeldung</Btn>
          {role === 'leitung' && <Btn variant="warn" icon={<LuTriangleAlert />} onClick={() => fin('sonder')}>Sonderfreigabe (QM-Leitung)</Btn>}
        </div>
      </div>
    );
  }
  // umbuchen
  if (!lager) return (
    <div className="space-y-2">
      <p className="text-xs text-slate-600">{rule.keepHook ? 'Prüfhaken bleibt gesetzt (jede Lieferung wird geprüft).' : `Prüfhaken in ${erpName()} entfernen – sonst wird die nächste Lieferung wieder doppelt geprüft.`}</p>
      <Btn icon={<LuCheck />} data-testid="rebook" onClick={() => { actP.rebook(o.id); toast('Prüfauftrag abgeschlossen.'); }}>Prüfauftrag abschließen</Btn>
    </div>
  );
  return (
    <div className="space-y-2">
      <div className="rounded-2xl bg-slate-900 px-4 py-3 text-white"><div className="text-[11px] uppercase tracking-widest text-slate-400">Von → Nach</div><div className="font-mono text-lg font-bold">{o.bookedPlace} → {o.finalPlace}</div></div>
      <p className="text-xs text-slate-600">{rule.keepHook ? 'Prüfhaken bleibt gesetzt (jede Lieferung wird geprüft).' : `Nach der Umbuchung den Prüfhaken in ${erpName()} entfernen – sonst wird die nächste Lieferung wieder doppelt geprüft.`}</p>
      <Btn icon={<LuCheck />} data-testid="rebook" onClick={() => { actP.rebook(o.id); toast('Umbuchung bestätigt.'); }}>Umbuchung erledigt</Btn>
    </div>
  );
}

// ---- CSV-Import aus dem ERP -----------------------------------------------------------------
interface ImpRow { data: Partial<Record<CsvKey, string>>; cat: PruefKat | ''; lagerort: Lagerort; dup: boolean; skip: boolean }
function ImportPage() {
  const { role, rules } = useCtx();
  const lager = useLager();
  const STEPS = useSteps();
  const orders = useStore((s) => s.orders);
  const [rows, setRows] = useState<ImpRow[]>([]);
  const [info, setInfo] = useState('');
  const allowed = role === 'bearbeiter' || role === 'leitung';
  const load = (text: string) => {
    const t = parseCsv(text);
    if (t.length < 2) { setInfo('Keine Datenzeilen gefunden.'); setRows([]); return; }
    const m = mapHeader(t[0]);
    const missing = (['orderNo', 'articleNo', 'article'] as CsvKey[]).filter((k) => m[k] === undefined);
    setInfo(missing.length ? `Spalten nicht erkannt: ${missing.map((k) => CSV_FIELDS.find((f) => f.key === k)!.label).join(', ')}` : `${t.length - 1} Zeilen erkannt.`);
    setRows(t.slice(1).map((r) => {
      const data: Partial<Record<CsvKey, string>> = {};
      (Object.keys(m) as CsvKey[]).forEach((k) => { data[k] = (r[m[k]!] ?? '').trim(); });
      const c = (data.cat ?? '').toUpperCase().trim();
      const dup = orders.some((o) => o.orderNo === data.orderNo && o.articleNo === data.articleNo);
      return { data, cat: (KAT_ORDER.includes(c as PruefKat) && c !== 'S' ? c : '') as PruefKat | '', lagerort: parseLagerort(data.lagerort ?? '', allLocations()), dup, skip: dup };
    }));
  };
  const active = rows.filter((r) => !r.skip);
  const invalid = active.filter((r) => !r.cat || !r.data.orderNo || !r.data.article);
  const run = () => {
    const list: NewOrder[] = active.map((r) => ({ cat: r.cat as PruefKat, orderNo: r.data.orderNo ?? '', articleNo: r.data.articleNo ?? '', article: r.data.article ?? '', supplier: r.data.supplier ?? '', qty: r.data.qty ? Number(r.data.qty.replace(',', '.')) || null : null, unit: r.data.unit || 'Stk', expected: parseDate(r.data.expected ?? ''), lagerort: lager ? r.lagerort : (locations()[0]?.code ?? r.lagerort), note: '', reportId: null, source: 'erp' }));
    actP.addOrders(list);
    toast(`${list.length} Prüfaufträge importiert.`);
    go('/pruef');
  };
  return (
    <ToolFrame title={`Import aus ${erpName()} (CSV)`} icon={<LuUpload />} steps={STEPS} back={{ to: '/pruef', label: lager ? 'Prüf-Routing' : 'Wareneingangsprüfung' }}>
      {!allowed && <LockBanner>Import nur für Bearbeiter / QM-Leitung.</LockBanner>}
      <Card title="1. Datei wählen">
        <p className="mb-3 text-sm text-slate-600">CSV-Export der prüfpflichtigen Bestellungen aus {erpName()} (Trennzeichen ; oder ,). Spalten werden über ihre Überschrift erkannt: {CSV_FIELDS.map((f) => f.label).join(', ')}.</p>
        <div className="flex flex-wrap gap-2">
          <label className={cx('inline-flex cursor-pointer items-center gap-2 rounded-full bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white', !allowed && 'pointer-events-none opacity-50')}>
            <LuFileSpreadsheet /> CSV auswählen
            <input type="file" accept=".csv,text/csv,.txt" className="hidden" data-testid="csv-file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) load(await f.text()); }} />
          </label>
          <Btn variant="secondary" icon={<LuFileDown />} onClick={() => download('Vorlage_ERP_Import.csv', '﻿' + CSV_TEMPLATE, 'text/csv')}>Vorlage herunterladen</Btn>
          <Btn variant="secondary" disabled={!allowed} onClick={() => load(CSV_TEMPLATE)}>Beispiel laden</Btn>
        </div>
        {info && <p className="mt-2 text-xs text-slate-600" data-testid="csv-info">{info}</p>}
      </Card>
      {rows.length > 0 && (
        <Card title="2. Prüfen & Kategorie festlegen" right={<span className="text-xs text-slate-500">{active.length} von {rows.length} werden importiert</span>}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b text-[11px] uppercase text-slate-500"><th className="py-2">Import</th><th>Bestellung / Artikel</th><th>Lieferant</th><th>Kategorie</th>{lager && <><th>Lagerort</th><th>Prüfplatz</th></>}</tr></thead>
              <tbody>
                {rows.map((r, i) => {
                  const upd = (p: Partial<ImpRow>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...p } : x)));
                  const rule = r.cat ? ruleOf(rules, r.cat) : null;
                  return (
                    <tr key={i} className={cx('border-b border-slate-100', !r.skip && !r.cat && 'bg-red-50/60')} data-imp-row={i}>
                      <td className="py-2"><input type="checkbox" checked={!r.skip} onChange={(e) => upd({ skip: !e.target.checked })} aria-label="importieren" />{r.dup && <div className="text-[10px] font-semibold text-amber-700">schon vorhanden</div>}</td>
                      <td><div className="font-semibold">{r.data.article}</div><div className="text-[11px] text-slate-500">{r.data.orderNo} · {r.data.articleNo}</div></td>
                      <td className="text-xs">{r.data.supplier}</td>
                      <td><select aria-label="Kategorie" value={r.cat} onChange={(e) => upd({ cat: e.target.value as PruefKat })} className={cx('rounded-lg border px-2 py-1 text-sm', !r.cat ? 'border-red-400' : 'border-slate-200')}><option value="">– wählen –</option>{KAT_ORDER.filter((k) => k !== 'S').map((k) => <option key={k} value={k}>{k} – {ruleOf(rules, k).scenario.slice(0, 40)}</option>)}</select></td>
                      {lager && <><td><select aria-label="Lagerort" value={r.lagerort} onChange={(e) => upd({ lagerort: e.target.value as Lagerort })} className="rounded-lg border border-slate-200 px-2 py-1 text-sm">{locations().map((l) => <option key={l.code} value={l.code}>{l.code}</option>)}</select></td>
                      <td className="font-mono text-xs">{rule ? placeFor(rule, locOf(allLocations(), r.lagerort)) || 'keine Prüfung' : '–'}</td></>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">Sonderfall S wird nicht importiert, weil er manuell mit einem 8D verknüpft werden muss.</p>
          {invalid.length > 0 && <div className="mt-2"><Notice kind="err">{invalid.length} Zeilen ohne Kategorie – Poka-Yoke: Import erst möglich, wenn jede Zeile eine Kategorie hat.</Notice></div>}
          <div className="mt-3 flex justify-end"><Btn icon={<LuUpload />} disabled={!allowed || !active.length || invalid.length > 0} data-testid="do-import" onClick={run}>{active.length} Prüfaufträge importieren</Btn></div>
        </Card>
      )}
    </ToolFrame>
  );
}

// ---- Verantwortungsmatrix & Lagerplätze ---------------------------------------------------
const RULE_STEPS: [string, string, string] = [
  'Einrichtung des Prüf-Routings: Welche Prüfkategorie prüft welche Abteilung, mit welcher Frist – und auf welchen Prüf-, Frei- und Sperrplatz wird gebucht.',
  'Je Kategorie zuständige Abteilung, Prüffrist und Lagerplatz-Suffix festlegen; je Lagerort Prüfplatz-Präfix, Frei-/Sperrplatz und umbuchende Abteilung.',
  'Änderungen gelten für neue Prüfaufträge; laufende behalten ihre Regel. Ändern darf nur die QM-Leitung, jede Änderung steht im Audit-Trail.',
];

const RULE_STEPS_NO_LAGER: [string, string, string] = [
  'Einrichtung der Wareneingangsprüfung: Welche Prüfkategorie prüft welche Abteilung, mit welcher Frist.',
  'Je Kategorie zuständige Abteilung und Prüffrist festlegen.',
  'Änderungen gelten für neue Prüfaufträge; laufende behalten ihre Regel. Ändern darf nur die QM-Leitung, jede Änderung steht im Audit-Trail.',
];

export function MatrixPage() {
  const { role, rules, locs } = useCtx();
  const lager = useLager();
  const edit = role === 'leitung';
  return (
    <ToolFrame title={lager ? 'Prüfregeln & Lagerplätze' : 'Prüfregeln'} icon={<LuTable />} subtitle={lager ? 'Verantwortungsmatrix des Prüf-Routings und Lagerorte – Einrichtung, gilt für neue Prüfaufträge' : 'Verantwortungsmatrix der Wareneingangsprüfung – Einrichtung, gilt für neue Prüfaufträge'} steps={lager ? RULE_STEPS : RULE_STEPS_NO_LAGER} onExport={() => window.print()} audit={{ type: 'rule', id: '*' }}>
      {!edit && <LockBanner>Nur die QM-Leitung darf die Matrix ändern. Änderungen gelten für neue Prüfaufträge und werden protokolliert.</LockBanner>}
      <Card title="Verantwortungsmatrix">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="matrix">
            <thead><tr className="border-b text-[11px] uppercase text-slate-500"><th className="py-2 pr-2">Kat.</th><th className="pr-2">Prüfphase / Szenario</th><th className="pr-2">Verantwortlich</th>{lager && <th className="pr-2">Platz</th>}<th className="pr-2">Ablauf</th><th className="pr-2">Frist</th><th>Prüfhaken</th></tr></thead>
            <tbody>
              {KAT_ORDER.map((k) => ruleOf(rules, k)).map((r) => (
                <tr key={r.cat} className={cx('border-b border-slate-100 align-top', r.cat === 'X' && 'text-red-700')}>
                  <td className="py-2 pr-2"><KatBadge k={r.cat} /></td>
                  <td className="pr-2"><div className="text-[11px] font-semibold text-slate-500">{PHASE_LABEL[r.phase]}</div>{r.scenario}{r.note && <div className="mt-0.5 text-[11px] text-slate-500">{r.note}</div>}</td>
                  <td className="pr-2">{edit && r.flow !== 'keine' ? <select aria-label={`Verantwortlich ${r.cat}`} value={r.dept ?? ''} onChange={(e) => actP.updateRule(r.cat, { dept: e.target.value as Dept })} className="rounded-lg border border-slate-200 px-2 py-1 text-sm">{departments().map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}</select> : r.dept ? deptLabel(r.dept) : 'Keine Prüfung'}</td>
                  {lager && <td className="pr-2 font-mono text-xs">{r.suffix ? Array.from(new Set(locs.filter((l) => l.active).map((l) => l.testPrefix + r.suffix))).join(' / ') : '–'}</td>}
                  <td className="pr-2 text-xs">{r.flow === 'standard' ? 'WE liefert an Prüfstelle' : r.flow === 'qs_bestellt' ? 'Prüfstelle fordert an („QS bestellt“)' : r.flow === 'hochregal' ? (lager ? 'Lager-Team lagert aus & prüft' : 'Prüfung im Lager (Hochregal)') : '–'}</td>
                  <td className="pr-2">{edit && r.flow !== 'keine' ? <input type="number" min={1} max={30} aria-label={`Frist ${r.cat}`} value={r.dueDays} onChange={(e) => actP.updateRule(r.cat, { dueDays: Math.max(1, Number(e.target.value) || 1) })} className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-sm" /> : r.dueDays ? `${r.dueDays} T.` : '–'}</td>
                  <td className="text-xs">{r.flow === 'keine' ? 'nicht setzen' : r.keepHook ? 'bleibt gesetzt' : lager ? 'nach Umbuchung entfernen' : 'nach Prüfung entfernen'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {lager && <LocationsCard locs={locs} edit={edit} />}
    </ToolFrame>
  );
}

// ---- Lagerorte (Stammdaten je Firma) ---------------------------------------------------------
const EMPTY_LOC: StorageLocation = { code: '', name: '', kind: 'lager', testPrefix: 'PRUEF-', releasePlace: '', blockPlace: '', dept: 'LO', active: true };
function LocationsCard({ locs, edit }: { locs: StorageLocation[]; edit: boolean }) {
  const [form, setForm] = useState<{ v: StorageLocation; isNew: boolean } | null>(null);
  const set = (p: Partial<StorageLocation>) => setForm((f) => (f ? { ...f, v: { ...f.v, ...p } } : f));
  const save = () => { if (form && actM.saveLocation(form.v, form.isNew)) { toast(form.isNew ? 'Lagerort angelegt.' : 'Lagerort gespeichert.'); setForm(null); } };
  return (
    <Card title="Lagerorte & Lagerplätze" right={edit && !form ? <Btn small variant="secondary" icon={<LuPlus />} onClick={() => setForm({ v: { ...EMPTY_LOC }, isNew: true })}>Lagerort</Btn> : undefined}>
      <p className="mb-2 text-xs text-slate-600">Prüflagerplatz = Präfix + Kategorie-Suffix (z. B. <span className="font-mono">PRUEF-MP</span>). Nach der Prüfung bucht die zuständige Abteilung auf den Frei- bzw. Sperrplatz um. Lagerorte werden nie gelöscht, nur deaktiviert.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm" data-testid="locations">
          <thead><tr className="border-b text-[11px] uppercase text-slate-500"><th className="py-1.5 pr-2">Kürzel</th><th className="pr-2">Name</th><th className="pr-2">Art</th><th className="pr-2">Prüfplatz-Präfix</th><th className="pr-2">Freigabe</th><th className="pr-2">Sperre</th><th className="pr-2">Umbuchung durch</th><th /></tr></thead>
          <tbody>
            {locs.map((l) => (
              <tr key={l.code} className={cx('border-b border-slate-100', !l.active && 'text-slate-400 line-through')}>
                <td className="py-1.5 pr-2 font-mono font-bold">{l.code}</td><td className="pr-2">{l.name}</td><td className="pr-2 text-xs">{l.kind === 'hochregal' ? 'Hochregal' : 'Lager'}</td>
                <td className="pr-2 font-mono text-xs">{l.testPrefix}…</td><td className="pr-2 font-mono text-xs">{l.releasePlace}</td><td className="pr-2 font-mono text-xs">{l.blockPlace}</td><td className="pr-2 text-xs">{deptLabel(l.dept)}</td>
                <td className="text-right">{edit && <Btn small variant="secondary" onClick={() => setForm({ v: { ...l }, isNew: false })}>Bearbeiten</Btn>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {form && (
        <div className="mt-3 grid gap-3 rounded-xl border border-brand-200 bg-brand-50/40 p-3 md:grid-cols-4">
          <TextField label="Kürzel" required value={form.v.code} onChange={(v) => set({ code: v })} disabled={!form.isNew} hint="1–6 Zeichen, A–Z / 0–9" />
          <TextField label="Name" required value={form.v.name} onChange={(v) => set({ name: v })} />
          <SelectField label="Art" value={form.v.kind} options={[{ value: 'lager', label: 'Lager' }, { value: 'hochregal', label: 'Hochregal' }]} onChange={(v) => set({ kind: v as StorageLocation['kind'] })} />
          <SelectField label="Umbuchung durch" value={form.v.dept} options={departments().map((d) => ({ value: d.code, label: d.name }))} onChange={(v) => set({ dept: v })} />
          <TextField label="Prüfplatz-Präfix" value={form.v.testPrefix} onChange={(v) => set({ testPrefix: v })} />
          <TextField label="Freigabeplatz" required value={form.v.releasePlace} onChange={(v) => set({ releasePlace: v })} />
          <TextField label="Sperrplatz" required value={form.v.blockPlace} onChange={(v) => set({ blockPlace: v })} />
          {!form.isNew && <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={form.v.active} onChange={(e) => set({ active: e.target.checked })} /> aktiv</label>}
          <div className="flex gap-2 md:col-span-4"><Btn icon={<LuCheck />} onClick={save}>Speichern</Btn><Btn variant="secondary" onClick={() => setForm(null)}>Abbrechen</Btn></div>
        </div>
      )}
    </Card>
  );
}

// ---- Skip-Lot: dynamisierte Prüfung -------------------------------------------------------------
function SkipLotCard({ o }: { o: PruefAuftrag }) {
  const orders = useStore((s) => s.orders);
  const role = useStore((s) => s.role);
  const [ok, setOk] = useState(false);
  const [certEx, setCertEx] = useState('');
  if (!SKIP_CATS.has(o.cat)) return null;
  const pre = ['eingegangen', 'angefordert', 'an_pruefstelle'].includes(o.stage);
  if (!pre && !o.skipLot) return null;
  const sl = skipLot(orders, o);
  const may = role === 'bearbeiter' || role === 'leitung';
  return (
    <Card title="Dynamisierte Prüfung (Skip-Lot)" icon={<LuSparkles className="text-amber-500" />}>
      {o.skipLot ? <Notice kind="ok">Diese Lieferung wurde per Skip-Lot ohne Prüfung freigegeben.</Notice> : (
        <>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm" data-testid="skiplot">
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold">{sl.streak} Lieferungen in Folge i.O.</span>
            <span className="text-xs text-slate-600">{sl.reason}</span>
          </div>
          {sl.eligible && (
            <div data-suggestion className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-3 text-sm">
              <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Vorschlag (ungeprüft)</span>
              <p className="mt-1">Lieferant <b>{o.supplier}</b> liefert Artikel {o.articleNo} stabil. Vorschlag: <b>diese Lieferung ohne Prüfung freigeben</b>, die nächste reguläre Prüfung spätestens nach {SKIP_EVERY - 1 - sl.skippedSince} weiteren Lieferungen. Ein einziges n.i.O. setzt den Lieferanten sofort auf normale Prüfung zurück.</p>
              {may ? (
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <div className="w-full"><CertGateBox o={o} exception={certEx} onException={setCertEx} /></div>
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} data-testid="skip-check" /> Keine Auffälligkeiten an Lieferschein/Verpackung, kein offener 8D zum Lieferanten</label>
                  <Btn small variant="success" icon={<LuCheck />} disabled={!ok} data-testid="skip-accept" onClick={() => { const r = actP.skipLot(o.id, `${sl.streak} Lieferungen in Folge i.O.`, certEx); toast(r.msg, r.ok ? 'ok' : 'warn'); }}>Prüfen & übernehmen</Btn>
                </div>
              ) : <p className="mt-1 text-xs text-slate-500">Entscheidung trifft QS oder QM-Leitung.</p>}
            </div>
          )}
        </>
      )}
    </Card>
  );
}
