// 360-Grad-Akte (Paket 1.2): gemeinsames Layout für Artikel und Lieferanten.
// Wer sieht sie: alle mit Zugriff auf Artikelstamm bzw. Lieferanten (Fehlerkosten nur mit Recht „kosten“). Tablet: Lesen, große Kacheln.
// Ohne Klick sichtbar (Top-4): Gesamtampel, offene Fehler, offene 8D, höchste offene AP – dazu Fehlerkosten und letzte Prüfung.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { LuArrowLeft, LuBadgeCheck, LuClipboardCheck, LuFileWarning, LuFlaskConical, LuInfo, LuPackageCheck, LuPrinter, LuRuler, LuShieldCheck, LuWrench } from 'react-icons/lu';
import { OrgMark } from '../components/OrgMark';
import { Wordmark } from '../components/Logo';
import { usePrintRunning, brandLine } from '../components/PrintDoc';
import { Btn, Card, Empty, Stat } from '../components/ui';
import { featureOn } from '../lib/featureLogic';
import { akteEur, akteOfArticle, akteOfSupplier, akteOpenPoints, TIMELINE_LABEL, type Akte, type AkteBadge, type AkteGroup, type AkteRow, type TimelineKind, type Tone } from '../lib/akteLogic';
import { s8dKpiText } from '../lib/supplierRequestLogic';
import { useS8d, loadS8d } from '../lib/supplierRequestStore';
import { eurKpi } from '../lib/qualityCost';
import { APP, orgLine } from '../lib/brand';
import { currentName } from '../lib/auth';
import { canAccess, usePerm } from '../lib/perm';
import { go, Link } from '../lib/router';
import { useStore } from '../lib/store';
import { cx, fmtDate, todayISO } from '../lib/util';

const TONE: Record<Tone, string> = {
  red: 'bg-red-50 text-red-800 ring-red-200', amber: 'bg-amber-50 text-amber-900 ring-amber-200',
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-200', slate: 'bg-slate-100 text-slate-700 ring-slate-200',
};
const AMPEL = {
  rot: { text: 'Rot', cls: 'bg-red-50 text-red-800 ring-red-300', dot: 'bg-red-600', hint: 'Handlungsbedarf' },
  gelb: { text: 'Gelb', cls: 'bg-amber-50 text-amber-900 ring-amber-300', dot: 'bg-amber-500', hint: 'Offene Punkte' },
  gruen: { text: 'Grün', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-300', dot: 'bg-emerald-600', hint: 'Unauffällig' },
} as const;
/** Art der Ereignisse: Symbol + Beschriftung (nie nur Farbe); die Farben sind bewusst keine Ampelfarben */
const KIND: Record<TimelineKind, { icon: ReactNode; cls: string }> = {
  fehler: { icon: <LuFileWarning />, cls: 'bg-slate-200 text-slate-800' },
  '8d': { icon: <LuFlaskConical />, cls: 'bg-brand-100 text-brand-700' },
  massnahme: { icon: <LuWrench />, cls: 'bg-violet-100 text-violet-800' },
  wirksamkeit: { icon: <LuBadgeCheck />, cls: 'bg-teal-100 text-teal-800' },
  wareneingang: { icon: <LuPackageCheck />, cls: 'bg-sky-100 text-sky-800' },
  massprotokoll: { icon: <LuRuler />, cls: 'bg-indigo-100 text-indigo-800' },
  audit: { icon: <LuClipboardCheck />, cls: 'bg-fuchsia-100 text-fuchsia-800' },
};

const Chip = ({ b }: { b: AkteBadge }) => <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1', TONE[b.tone])}>{b.text}</span>;

export function AmpelPill({ a }: { a: Akte }) {
  if (a.empty) return <span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-sm font-bold text-slate-700 ring-1 ring-slate-200" data-testid="akte-ampel" data-level="leer"><span className="h-2.5 w-2.5 rounded-full bg-slate-400" aria-hidden />Noch keine Daten</span>;
  const m = AMPEL[a.ampel.level];
  return <span className={cx('inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-bold ring-1', m.cls)} data-testid="akte-ampel" data-level={a.ampel.level}><span className={cx('h-2.5 w-2.5 rounded-full', m.dot)} aria-hidden />Ampel {m.text} · {m.hint}</span>;
}

/** Zeile einer Detail-Gruppe */
function RowItem({ r, costs }: { r: AkteRow; costs?: boolean }) {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5 text-sm" data-testid="akte-row">
      {r.to ? <Link to={r.to} className="inline-flex min-h-12 items-center font-semibold text-brand-700 hover:underline sm:min-h-0">{r.nr}</Link> : <span className="font-semibold text-slate-600">{r.nr}</span>}
      <span className="min-w-0 [overflow-wrap:anywhere]">{r.title}</span>
      {r.date && <span className="text-xs text-slate-500">{fmtDate(r.date)}</span>}
      {costs && r.amount !== undefined && <b className="tabular-nums">{akteEur(r.amount)}</b>}
      {r.badges.map((b) => <Chip key={b.text} b={b} />)}
      {r.meta.map((m) => <span key={m} className="text-xs text-slate-500">{m}</span>)}
      {r.via && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-700" title="Gilt für diesen Artikel über eine übergeordnete Ebene">{r.via}</span>}
      {r.byText && <span className="text-xs text-slate-500" title="Kein fester Verweis – über den gespeicherten Text zugeordnet">über Text zugeordnet</span>}
    </li>
  );
}

function Group({ g, costs }: { g: AkteGroup; costs: boolean }) {
  const open = g.rows.filter((r) => r.badges.some((b) => b.tone === 'red' || b.tone === 'amber')).length;
  const sum = g.key === 'costs' ? g.rows.reduce((a, r) => a + (r.amount ?? 0), 0) : 0;
  return (
    <details className="group rounded-2xl border border-slate-200 bg-white" data-testid={`akte-${g.key}`}>
      <summary className="flex min-h-12 cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm font-semibold text-slate-900">
        <span>{g.label}</span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">{g.rows.length}</span>
        {g.key === 'costs' && costs && <span className="text-xs font-normal text-slate-600">Summe {akteEur(sum)}</span>}
        {g.key !== 'costs' && open > 0 && <span className="text-xs font-normal text-slate-600">davon {open} offen</span>}
      </summary>
      <div className="border-t border-slate-100 px-4 pb-3">
        <ul className="divide-y divide-slate-100">{g.rows.slice(0, 50).map((r) => <RowItem key={r.id} r={r} costs={costs} />)}</ul>
        {g.rows.length > 50 && <p className="pt-2 text-xs text-slate-500">Die neuesten 50 von {g.rows.length} Einträgen – weitere im jeweiligen Werkzeug.</p>}
      </div>
    </details>
  );
}

function Timeline({ a }: { a: Akte }) {
  const [all, setAll] = useState(false);
  const list = all ? a.timeline : a.timeline.slice(0, 12);
  if (!a.timeline.length) return null;
  return (
    <Card title="Zeitleiste" icon={<LuClipboardCheck />} right={<span className="text-xs text-slate-500">{a.timeline.length} Ereignisse · neueste zuerst</span>}>
      <ol className="relative ml-4 space-y-3 border-l-2 border-slate-200 pl-6" data-testid="akte-timeline">
        {list.map((e) => (
          <li key={e.id} className="relative">
            <span className={cx('absolute -left-[2.35rem] top-0 flex h-7 w-7 items-center justify-center rounded-full text-base ring-4 ring-white', KIND[e.kind].cls)} aria-hidden>{KIND[e.kind].icon}</span>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-xs font-semibold text-slate-500">{fmtDate(e.date)}</span>
              <span className={cx('rounded-full px-2 py-0.5 text-xs font-semibold', KIND[e.kind].cls)}>{TIMELINE_LABEL[e.kind]}</span>
              {e.to ? <Link to={e.to} className="inline-flex min-h-12 min-w-0 items-center text-sm font-semibold text-slate-900 hover:text-brand-700 hover:underline [overflow-wrap:anywhere] sm:min-h-0" data-testid="akte-event">{e.title}</Link> : <span className="min-w-0 text-sm font-semibold text-slate-600 [overflow-wrap:anywhere]" data-testid="akte-event">{e.title}</span>}
              {e.sub && <Chip b={{ text: e.sub, tone: e.tone }} />}
            </div>
          </li>
        ))}
      </ol>
      {a.timeline.length > 12 && <div className="mt-3"><Btn small variant="secondary" onClick={() => setAll(!all)}>{all ? 'Weniger anzeigen' : `Alle ${a.timeline.length} Ereignisse zeigen`}</Btn></div>}
    </Card>
  );
}

/** Kopf mit Gesamtampel und Kennzahlen – Basis für Akte, Teaser und Druck */
function Kpis({ a, costs }: { a: Akte; costs: boolean }) {
  const k = a.kpis;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3" data-testid="akte-kpis">
      <Stat label="Offene Fehler" value={k.openDefects} tone={k.blockedOpen ? 'red' : k.openDefects ? 'amber' : 'green'} sub={k.blockedOpen ? `${k.blockedOpen} gesperrt · ${k.defectsTotal} gesamt` : `${k.defectsTotal} gesamt`} />
      <Stat label="Offene 8D" value={k.openReports} tone={k.openReports ? 'amber' : 'green'} sub={k.openMeasures ? `${k.openMeasures} Maßnahmen offen${k.overdueMeasures ? `, ${k.overdueMeasures} überfällig` : ''}` : 'keine offenen Maßnahmen'} />
      {costs && <Stat label="Fehlerkosten 12 Monate" value={eurKpi(k.costs12m)} title={akteEur(k.costs12m)} sub={`gesamt ${eurKpi(k.costsTotal)}`} />}
      <Stat label="Letzte Prüfung" value={k.lastCheck ? fmtDate(k.lastCheck.date) : '–'} sub={k.lastCheck?.label ?? 'noch keine Prüfung erfasst'} to={k.lastCheck?.to} />
      {a.kind === 'lieferant' && a.s8d && <Stat label="Lieferanten-8D (12 Monate)" value={s8dKpiText(a.s8d).value} sub={s8dKpiText(a.s8d).sub} />}
      {a.kind === 'artikel' && <Stat label="Höchste offene AP" value={k.topAp ? k.topAp.label : '–'} tone={k.topAp ? (k.topAp.ap === 'H' ? 'red' : k.topAp.ap === 'M' ? 'amber' : 'green') : 'plain'}
        sub={k.topAp ? `${k.topAp.fmeaNr}, ${k.topAp.text}${k.topAp.via ? ` · ${k.topAp.via}` : ''}` : 'keine FMEA zugeordnet'} to={k.topAp?.to} />}
    </div>
  );
}

/** Volle Akte: Kopf, Zeitleiste, aufklappbare Gruppen (nur mit Inhalt). `actions` = Aktionen des jeweiligen Werkzeugs. */
export function AkteView({ a, printTo, backTo, backLabel, actions }: { a: Akte; printTo: string; backTo: string; backLabel: string; actions?: ReactNode }) {
  const perm = usePerm();
  const costs = canAccess(perm.role, 'kosten');
  const groups = a.groups.filter((g) => g.rows.length > 0 && (costs || g.key !== 'costs'));
  return (
    <div className="space-y-4" data-testid="akte">
      <Card title={<span className="[overflow-wrap:anywhere]">{a.kind === 'artikel' ? 'Artikel-Akte' : 'Lieferanten-Akte'}: {a.title}</span>} icon={<LuShieldCheck />}
        right={<Btn small className="shrink-0 whitespace-nowrap" icon={<LuPrinter />} onClick={() => go(printTo)} data-testid="akte-print">Druckansicht / PDF</Btn>}>
        {a.subtitle && <p className="mb-3 text-sm text-slate-600">{a.subtitle}</p>}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <AmpelPill a={a} />
          {a.ampel.reasons.map((r) => <span key={r} className="text-xs text-slate-600">{r}</span>)}
          {a.ampel.level === 'gruen' && !a.empty && <span className="text-xs text-slate-600">keine offenen Punkte</span>}
        </div>
        <Kpis a={a} costs={costs} />
        {a.unassigned && <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-500" data-testid="akte-unassigned"><LuInfo className="mt-0.5 shrink-0" />{a.unassigned.text}</p>}
      </Card>
      {a.empty ? <Empty>Zu diesem Eintrag gibt es noch keine Datensätze – keine Fehler, Prüfungen, Maßnahmen oder FMEA.</Empty> : (
        <>
          <Timeline a={a} />
          <div className="space-y-2" data-testid="akte-groups">{groups.map((g) => <Group key={g.key} g={g} costs={costs} />)}</div>
        </>
      )}
      {actions}
      <div><Link to={backTo} className="inline-flex min-h-12 items-center gap-1 text-xs font-semibold text-brand-700 sm:min-h-0"><LuArrowLeft /> {backLabel}</Link></div>
    </div>
  );
}

/** Kompakte Zusammenfassung mit Absprung in die Akte (z. B. in der Lieferanten-Detailseite) */
export function AkteTeaser({ a, to }: { a: Akte; to: string }) {
  const k = a.kpis;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3" data-testid="akte-teaser">
      <AmpelPill a={a} />
      <span className="text-sm text-slate-700">{k.openDefects} offene Fehler · {k.openReports} offene 8D · {k.openMeasures} offene Maßnahmen</span>
      <Btn className="ml-auto" onClick={() => go(to)} data-testid="akte-open">360-Grad-Akte öffnen</Btn>
    </div>
  );
}

/** Einseitige Druck-/PDF-Fassung für Kundengespräche und Audits: Kopf, Ampel, Kennzahlen, wichtigste offene Punkte, letzte Ereignisse */
export function AktePrint({ a, backTo }: { a: Akte | null; backTo: string }) {
  const company = useStore((s) => s.company);
  const perm = usePerm();
  const costs = canAccess(perm.role, 'kosten');
  const printedAt = fmtDate(todayISO());
  const org = orgLine() || company?.name || '';
  usePrintRunning(`360-Grad-Akte${a ? ` · ${a.title}` : ''}`, `${brandLine(company?.name)} · Stand ${printedAt} · ${currentName() ?? '–'} · Kopie ohne Änderungsdienst`);
  if (!a) return <Empty>Eintrag nicht gefunden.</Empty>;
  const k = a.kpis; const m = a.empty ? { text: '', cls: 'bg-slate-100 text-slate-700 ring-slate-200', dot: 'bg-slate-400', hint: 'Noch keine Daten' } : AMPEL[a.ampel.level];
  const points = akteOpenPoints(a, 8);
  const events = a.timeline.slice(0, 8);
  const T = 'border border-slate-300 px-2 py-1 align-top';
  const kv: [string, string][] = [
    ['Offene Fehler', `${k.openDefects}${k.blockedOpen ? ` (${k.blockedOpen} gesperrt)` : ''} von ${k.defectsTotal}`],
    ['Offene 8D', `${k.openReports}`],
    ['Offene Maßnahmen', `${k.openMeasures}${k.overdueMeasures ? ` (${k.overdueMeasures} überfällig)` : ''}`],
    ...(costs ? [['Fehlerkosten 12 Monate', akteEur(k.costs12m)] as [string, string]] : []),
    ['Letzte Prüfung', k.lastCheck ? `${fmtDate(k.lastCheck.date)} · ${k.lastCheck.label}` : 'noch keine erfasst'],
    ...(a.kind === 'lieferant' && a.s8d ? [['Lieferanten-8D (12 Monate)', `${s8dKpiText(a.s8d).value} · ${s8dKpiText(a.s8d).sub}`] as [string, string]] : []),
    ...(a.kind === 'artikel' ? [['Höchste offene AP', k.topAp ? `${k.topAp.label} · ${k.topAp.fmeaNr}, Zeile ${k.topAp.rowNr} (${k.topAp.text})${k.topAp.via ? ` · ${k.topAp.via}` : ''}` : 'keine FMEA zugeordnet'] as [string, string]] : []),
  ];
  return (
    <div data-print-doc>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <Link to={backTo} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"><LuArrowLeft /> Zurück zur Akte</Link>
        <div className="ml-auto"><Btn icon={<LuPrinter />} onClick={() => window.print()} data-testid="print-btn">Drucken / als PDF speichern</Btn></div>
      </div>
      <article className="paper print-area text-[11.5px] leading-snug text-slate-900" data-testid="akte-print-doc">
        <header className="mb-3 flex items-start justify-between gap-6 border-b-[3px] border-brand-700 pb-3">
          <div className="flex items-center gap-3">
            <OrgMark size={44} />
            <div className="leading-tight"><Wordmark className="text-lg" /><div className="text-[10px] font-medium text-slate-500">QM &amp; QS Suite</div>{org && <div className="mt-0.5 text-[10.5px] font-semibold text-slate-700">{org}</div>}</div>
          </div>
          <div className="text-right">
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">360-Grad-Akte · {a.kind === 'artikel' ? 'Artikel' : 'Lieferant'}</div>
            <h1 className="text-[19px] font-extrabold leading-tight text-slate-900 [overflow-wrap:anywhere]">{a.title}</h1>
            {a.subtitle && <div className="text-[11px] text-slate-600">{a.subtitle}</div>}
            <div className="text-[10.5px] text-slate-500">Stand {printedAt}</div>
          </div>
        </header>

        <section className="avoid-break mb-3 flex flex-wrap items-center gap-3">
          <span className={cx('inline-flex items-center gap-2 rounded-full px-3 py-1 text-[12px] font-extrabold ring-1', m.cls)} data-testid="akte-print-ampel"><span className={cx('h-2.5 w-2.5 rounded-full', m.dot)} aria-hidden />{a.empty ? m.hint : `Ampel ${m.text} · ${m.hint}`}</span>
          <span className="text-[11px] text-slate-700">{a.ampel.reasons.length ? a.ampel.reasons.join(' · ') : 'keine offenen Punkte'}</span>
        </section>

        <table className="avoid-break mb-3 w-full border-collapse text-[11px]"><tbody>
          {kv.map(([l, v]) => <tr key={l}><th className={cx(T, 'w-44 bg-slate-100 text-left font-semibold')}>{l}</th><td className={T}>{v}</td></tr>)}
        </tbody></table>

        <section className="avoid-break mb-3">
          <h2 className="mb-1 border-b-2 border-slate-800 pb-0.5 text-[12px] font-extrabold">Wichtigste offene Punkte</h2>
          {points.length ? <ul className="space-y-0.5">{points.map((p) => <li key={p.id} className="flex gap-2"><span className="w-28 shrink-0 font-semibold">{p.label}</span><span className="w-28 shrink-0 font-mono">{p.nr}</span><span className="min-w-0 [overflow-wrap:anywhere]">{p.title}</span></li>)}</ul> : <p>Keine offenen Punkte.</p>}
        </section>

        <section className="avoid-break mb-3">
          <h2 className="mb-1 border-b-2 border-slate-800 pb-0.5 text-[12px] font-extrabold">Letzte Ereignisse</h2>
          {events.length ? <ul className="space-y-0.5">{events.map((e) => <li key={e.id} className="flex gap-2"><span className="w-20 shrink-0">{fmtDate(e.date)}</span><span className="w-28 shrink-0 font-semibold">{TIMELINE_LABEL[e.kind]}</span><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{e.title}</span><span className="shrink-0 font-semibold">{e.sub}</span></li>)}</ul> : <p>Keine Ereignisse erfasst.</p>}
        </section>

        {a.unassigned && <p className="mb-2 text-[10px] text-slate-600">Hinweis: {a.unassigned.text}</p>}
        <p className="mt-3 border-t border-slate-300 pt-2 text-[9.5px] leading-relaxed text-slate-600">
          Auszug aus {APP} vom {printedAt}, erstellt von {currentName() ?? '–'}. Alle Angaben stammen aus den Datensätzen der Firma; jede Änderung ist im Audit-Trail nachvollziehbar. Ausgedruckte Exemplare unterliegen nicht dem Änderungsdienst.
        </p>
      </article>
    </div>
  );
}

/** Druckroute ohne Rahmen: /artikel/<Artikel>/akte/druck und /lieferanten/<Lieferant>/akte/druck */
export function AktePrintPage({ kind, id }: { kind: 'artikel' | 'lieferant'; id: string }) {
  const s = useStore((x) => x);
  const pruefOn = featureOn(s.features, 'pruef');
  const { requests, events } = useS8d();
  useEffect(() => { if (kind === 'lieferant') void loadS8d(); }, [kind]);
  const a = useMemo(() => {
    const today = todayISO();
    if (kind === 'lieferant') return akteOfSupplier(s, id, today, { pruefOn, s8d: { requests, events } });
    const prod = (s.products ?? []).find((p) => p.id === id);
    const v = (s.productVariants ?? []).find((x) => x.id === id);
    return akteOfArticle(s, v ? { productId: v.productId, variantId: v.id } : { productId: prod?.id ?? id }, today, { pruefOn });
  }, [s, kind, id, pruefOn, requests, events]);
  return <AktePrint a={a} backTo={`/${kind === 'artikel' ? 'artikel' : 'lieferanten'}/${id}/akte`} />;
}
