// Managementbewertung (ISO 9001:2026 9.3) – eigenes Werkzeug, getrennt von „Risiken & Chancen“ (6.1).
// Baut sich aus den Live-Daten aller Module (9.3.2 a–h), KI-Bewertung als Entwurf, Beschlüsse (9.3.3), Freigabe durch die Geschäftsführung.
// Takt: einmal im Jahr (Termin im Audit-Kalender); Risiken (g) und Chancen (h) liest sie getrennt aus der Risikomatrix.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  LuCalendarClock, LuCheck, LuCircleCheck, LuClipboardCheck, LuClipboardList, LuFlag, LuGavel, LuInfo, LuLightbulb, LuLock,
  LuPencil, LuPlus, LuPrinter, LuShieldAlert, LuSignature, LuSparkles, LuTriangleAlert, LuWrench,
} from 'react-icons/lu';
import type { AppState, ManagementReview } from '../types';
import { useStore } from '../lib/store';
import { canAccess, usePerm, type Area } from '../lib/perm';
import { go, Link } from '../lib/router';
import { toast } from '../lib/toast';
import { cx, fmtDate, fmtDateTime, todayISO } from '../lib/util';
import { PersonList, PersonNote } from '../components/PersonField';
import { useCurrentUser } from '../lib/auth';
import { ACTION_FROM, BAND_HEX, BAND_LABEL, type Band } from '../lib/riskLogic';
import { aiPayload, collectReviewData, defaultPeriod, measuresOfReview, reviewYears, signBlockers, type ReviewData } from '../lib/reviewLogic';
import { unknownNumbers } from '../lib/reviewPrompt';
import { aiReviewSummary, type ReviewAiResult } from '../lib/reviewAi';
import { actR, type DecisionDraft } from '../lib/riskStore';
import { ToolFrame } from '../components/ToolFrame';
import { BarList, Donut, StackBar } from '../components/MiniCharts';
import { PrintDoc, DocSection } from '../components/PrintDoc';
import { Btn, Card, Empty, Notice } from '../components/ui';
import { PulseTrend } from '../components/PulseTrend';
import { flagText, pointText, pulseOverview } from '../lib/pulseTrendLogic';

const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';

const STEPS: [string, string, string] = [
  'Die jährliche Managementbewertung (ISO 9001:2026, 9.3) ohne Word/Excel: Die Kennzahlen kommen live aus Fehleraufnahme, 8D, Audits, Prüf-Routing, Anlagen, Schulungen, Prozesslandkarte und Risiken & Chancen.',
  'Zeitraum prüfen, externe und interne Themen sowie Veränderungen bei interessierten Parteien eintragen, Bewertung erstellen (KI-Vorschlag prüfen & übernehmen), Beschlüsse mit Verantwortlichen und Termin fassen, Stellungnahme der Geschäftsführung.',
  'Beschlüsse laufen ins Maßnahmen-Cockpit und zu „Meine Aufgaben“. Die Freigabe durch die Geschäftsführung friert alle Zahlen mit SHA-256 ein und erledigt den Termin „Managementbewertung“ im Audit-Kalender.',
];

/** /managementbewertung[/<id>[/bericht]] */
export function ManagementbewertungPage({ param }: { param?: string }) {
  const s = useStore((x) => x);
  const review = pickReview(s, param);
  const missing = !!param && !review;
  const status = review?.status === 'freigegeben' ? 'freigegeben' : review ? 'in_pruefung' : 'offen';
  const statusLabel = review?.status === 'freigegeben' ? `${review.nr} freigegeben` : review ? `${review.nr} Entwurf` : 'noch nicht angelegt';
  return (
    <ToolFrame title="Managementbewertung" icon={<LuClipboardCheck />} subtitle="ISO 9001:2026 – 9.3 Managementbewertung" steps={STEPS} status={status} statusLabel={statusLabel}
      onExport={() => (review ? go(`/managementbewertung/${review.id}/bericht`) : window.print())}
      ai={<ReviewAiPanel s={s} review={review} />}
      audit={review ? { type: 'review', id: review.id } : undefined}>
      {missing ? <Empty>Managementbewertung nicht gefunden.</Empty> : <ReviewView s={s} review={review} />}
    </ToolFrame>
  );
}

/** Welche Bewertung zeigen? Ausdrücklich gewählt → offener Entwurf → keine (Live-Vorschau) */
function pickReview(s: AppState, id?: string): ManagementReview | null {
  const all = s.reviews ?? [];
  if (id) return all.find((r) => r.id === id) ?? null;
  return all.find((r) => r.status === 'entwurf') ?? null;
}

function useReviewData(s: AppState, review: ManagementReview | null): { data: ReviewData; frozen: boolean } {
  return useMemo(() => {
    if (review?.status === 'freigegeben' && review.snapshot) return { data: review.snapshot as ReviewData, frozen: true };
    const p = review ? { from: review.from, to: review.to } : defaultPeriod(s);
    return { data: collectReviewData(s, p, todayISO(), review?.id), frozen: false };
  }, [s, review]);
}

function ReviewView({ s, review }: { s: AppState; review: ManagementReview | null }) {
  const perm = usePerm();
  const { data: d, frozen } = useReviewData(s, review);
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<(ReviewAiResult & { edit: string }) | null>(null);
  const [prefill, setPrefill] = useState<{ text: string; k: number } | null>(null);
  const year = Number(d.period.to.slice(0, 4));
  const all = [...(s.reviews ?? [])].sort((a, b) => b.year - a.year);
  const draft = review?.status === 'entwurf';
  useEffect(() => { setAi(null); setPrefill(null); }, [review?.id]);
  const start = async () => {
    let r = review;
    if (!r) { r = actR.createReview(d.period); if (!r) return; go(`/managementbewertung/${r.id}`); }
    setBusy(true);
    try { const res = await aiReviewSummary(d); setAi({ ...res, edit: res.text }); } finally { setBusy(false); }
  };
  const may = (a: Area) => canAccess(s.role, a) && (!s.allowedAreas || s.allowedAreas.includes(a));
  const L = ({ to, area, children }: { to: string; area: Area; children: ReactNode }) => (may(area) ? <Link to={to} className="text-brand-700 underline">{children}</Link> : <>{children}</>);
  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-2xl font-black text-slate-900" data-testid="mr-title">Management Review {year}</h2>
            <p className="text-sm text-slate-700">Zeitraum {fmtDate(d.period.from)} – {fmtDate(d.period.to)} · Vergleich mit {fmtDate(d.prev.from)} – {fmtDate(d.prev.to)}{!review && ' · Live-Vorschau, noch nicht angelegt'}</p>
          </div>
          {!frozen && perm.editDok && <Btn icon={<LuSparkles />} disabled={busy} onClick={() => void start()} data-testid="mr-ai">{busy ? 'Analysiere …' : 'KI-Analyse starten'}</Btn>}
          {review && <Btn variant="soft" icon={<LuPrinter />} onClick={() => go(`/managementbewertung/${review.id}/bericht`)} data-testid="mr-print">Bericht</Btn>}
        </div>
        {draft && perm.editDok && <PeriodEdit r={review!} />}
        {all.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Bewertungen">{all.map((r) => <Link key={r.id} to={`/managementbewertung/${r.id}`} className={cx('rounded-full border px-2.5 py-1 text-xs font-semibold', r.id === review?.id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-800')} data-testid="mr-chip">{r.nr} · {r.status === 'freigegeben' ? 'freigegeben' : 'Entwurf'}</Link>)}</div>}
        {frozen && <Notice kind="ok"><LuLock className="mr-1 inline" aria-hidden />Freigegeben am {fmtDateTime(review!.signedAt!)} durch {review!.signedBy}. Alle Zahlen sind eingefroren (SHA-256 <span className="font-mono text-xs">{review!.hash!.slice(0, 16)}…</span>).</Notice>}
      </Card>
      <div className="grid gap-3 sm:grid-cols-2" data-testid="mr-kpis">
        <Card title="Fehler" icon={<LuTriangleAlert />}>
          <p className="mb-2 text-sm"><b className="text-2xl tabular-nums">{d.c1_customer.complaints}</b> Reklamationen{dTxt(d.c1_customer.deltaPct)} · <b className="tabular-nums">{d.c3_process.internal}</b> intern{dTxt(d.c3_process.deltaPct)}</p>
          <h4 className="mb-1 text-xs font-bold text-slate-700">Top 3 Fehlerarten</h4>
          <BarList items={d.c3_process.topTypes} color="#dc2626" testId="mr-top3" />
        </Card>
        <Card title="Instandhaltung" icon={<LuWrench />}>
          <p className="text-sm">Offene Prüfungen/Wartungen</p>
          <b className="block text-4xl font-black tabular-nums text-slate-900" data-testid="mr-maint">{d.d_resources.maintenanceDue}</b>
          <p className="mt-1 text-xs text-slate-700">{d.d_resources.machinesBlocked} von {d.d_resources.machines} Maschinen gesperrt · {d.c5_monitoring.gaugesBlocked} von {d.c5_monitoring.gauges} Prüfmitteln gesperrt</p>
        </Card>
        <Card title="Schulungen" icon={<LuCircleCheck />}>
          <Donut testId="mr-donut" center={d.d_resources.trainingQuotaPct === null ? '–' : `${d.d_resources.trainingQuotaPct.toLocaleString('de-AT')} %`} sub="gültig" parts={[{ label: 'Geschult', n: d.d_resources.trainingOk, color: '#16a34a' }, { label: 'Läuft ab', n: d.d_resources.trainingExpiring, color: '#f59e0b' }, { label: 'Fehlt / abgelaufen', n: d.d_resources.trainingMissing, color: '#dc2626' }]} />
        </Card>
        <Card title="Risiken" icon={<LuShieldAlert />}>
          <StackBar parts={(['kritisch', 'hoch', 'mittel', 'gering'] as Band[]).map((b) => ({ label: BAND_LABEL[b], n: d.e_risks[b], color: BAND_HEX[b] }))} />
          <p className="mt-2 text-xs text-slate-700">{d.e_risks.withoutAction} ohne Maßnahme ab Wert {ACTION_FROM} · {d.e_risks.mitigated} gemindert · {d.e_risks.chances} Chancen</p>
        </Card>
      </div>
      <Card title="Eingaben nach ISO 9001 9.3.2" icon={<LuClipboardList />}>
        <div className="space-y-3 text-sm" data-testid="mr-inputs">
          <Inp k="a" t="Maßnahmen aus früheren Bewertungen">{d.a_previous.review ? <>{d.a_previous.done} von {d.a_previous.decisions} Beschlüssen aus {d.a_previous.review} erledigt{d.a_previous.open.length > 0 && <ul className="mt-1 list-disc pl-5">{d.a_previous.open.map((x) => <li key={x.title} className={x.overdue ? 'text-red-700' : ''}>{x.title} – bis {fmtDate(x.due)}{x.overdue && ' (überfällig)'}</li>)}</ul>}</> : 'Keine frühere Bewertung in der App.'}</Inp>
          <Inp k="b" t="Veränderungen bei externen und internen Themen">{d.b_context.processes} Prozesse in der <L to="/struktur" area="struktur">Prozesslandkarte</L> ({d.b_context.mapState === 'aktuell' ? 'freigegeben' : d.b_context.mapState === 'geaendert' ? 'seit Freigabe geändert' : 'nicht freigegeben'}), {d.b_context.structureChanges} Strukturänderungen, {d.b_context.newRisks} neue Risiken, {d.b_context.newChances} neue Chancen. {draft ? 'Markt, Gesetze, Klima, Kunden: unten im Feld „Veränderungen bei Themen und interessierten Parteien“.' : ''}{review?.context && <p className="mt-1 italic">„{review.context}“</p>}</Inp>
          <Inp k="c" t="Veränderungen bei interessierten Parteien"><span className="text-slate-700">Wird nicht aus Daten berechnet – bitte im Feld „Veränderungen bei Themen und interessierten Parteien“ festhalten (Kunden, Mitarbeiter, Behörden, Lieferanten, Eigentümer).</span></Inp>
          <Inp k="d1" t="Kundenzufriedenheit / Reklamationen"><L to="/pareto" area="pareto">{d.c1_customer.complaints} Kundenreklamationen</L>{dTxt(d.c1_customer.deltaPct)} (Vorperiode {d.c1_customer.complaintsPrev}){d.c1_customer.byGroup.length > 0 && ` · meiste: ${d.c1_customer.byGroup.map((g) => `${g.name} ${g.n}`).join(', ')}`}. <span className="text-slate-600">Zufriedenheitsumfragen erfasst die App nicht.</span></Inp>
          <Inp k="d2" t="Qualitätsziele"><span className="text-slate-700">In der App noch nicht als Ziel/Ist erfasst – bitte in der Bewertung ergänzen.</span></Inp>
          <Inp k="d3" t="Prozessleistung und Produktkonformität"><L to="/fehler" area="fehler">{d.c3_process.internal} interne Meldungen</L>{dTxt(d.c3_process.deltaPct)} · <L to="/karten" area="karten">{d.c3_process.checks} Prüfungen an der Maschine</L>, {d.c3_process.checksNio} n.i.O.{d.c3_process.nioRatePct !== null && ` (${d.c3_process.nioRatePct.toLocaleString('de-AT')} %)`}</Inp>
          <Inp k="d4" t="Nichtkonformitäten und Korrekturmaßnahmen"><L to="/8d" area="8d">{d.c4_nc.reportsOpen} offene 8D</L>, {d.c4_nc.reportsClosed} abgeschlossen{d.c4_nc.avgDaysToClose !== null && ` (Ø ${d.c4_nc.avgDaysToClose} Tage)`} · <L to="/capa" area="capa">{d.c4_nc.measuresOpen} offene Maßnahmen</L>, davon <b className={d.c4_nc.measuresOverdue ? 'text-red-700' : ''}>{d.c4_nc.measuresOverdue} überfällig</b>, {d.c4_nc.measuresDone} im Zeitraum erledigt</Inp>
          <Inp k="d5" t="Überwachungs- und Messergebnisse (Prüfmittel)"><L to="/pruefmittel" area="pruefmittel">{d.c5_monitoring.gauges} Prüfmittel</L>, {d.c5_monitoring.gaugesBlocked} gesperrt, {d.c5_monitoring.gaugesDue} Prüfung fällig</Inp>
          <Inp k="d6" t="Auditergebnisse"><L to="/audit" area="audit">{d.c6_audits.count} Audits</L>{d.c6_audits.avgFulfilmentPct !== null && `, Ø ${d.c6_audits.avgFulfilmentPct} % Erfüllungsgrad`} · {d.c6_audits.major} Haupt-, {d.c6_audits.minor} Nebenabweichungen, {d.c6_audits.improvement} Verbesserungspotenziale · {d.c6_audits.openFindings} Abweichungen offen</Inp>
          <Inp k="d7" t="Leistung externer Anbieter"><L to="/pruef" area="pruef">{d.c7_suppliers.orders} Prüfaufträge</L>, {d.c7_suppliers.nio} n.i.O.{d.c7_suppliers.nioRatePct !== null && ` (${d.c7_suppliers.nioRatePct.toLocaleString('de-AT')} %)`}{d.c7_suppliers.worst.length > 0 && ` · auffällig: ${d.c7_suppliers.worst.map((w) => `${w.name} ${w.n}/${w.total}`).join(', ')}`}</Inp>
          <Inp k="e" t="Verbesserungsmöglichkeiten"><L to="/sfm" area="sfm">{d.f_improvement.sfmClosed} Shopfloor-Punkte geschlossen</L>, {d.f_improvement.sfmOpen} offen · <L to="/projekte" area="projekte">{d.f_improvement.projectsActive} aktive Projekte</L>, {d.f_improvement.projectsDone} abgeschlossen</Inp>
          <Inp k="f" t="Angemessenheit der Ressourcen"><L to="/anlagen" area="anlagen">{d.d_resources.machinesBlocked} gesperrte Maschinen</L>, {d.d_resources.maintenanceDue} Prüfungen/Wartungen fällig · <L to="/schulungen" area="schulungen">Pflichtqualifikationen {d.d_resources.trainingQuotaPct === null ? '–' : `${d.d_resources.trainingQuotaPct.toLocaleString('de-AT')} %`} gültig</L>, {d.d_resources.trainingMissing} fehlen, {d.d_resources.bottlenecks} Engpässe</Inp>
          <Inp k="g" t="Wirksamkeit der Maßnahmen zu Risiken"><L to="/risiken" area="risiken">{d.e_risks.risks} Risiken</L> ({d.e_risks.kritisch} kritisch, {d.e_risks.hoch} hoch) · {d.e_risks.mitigated} gemindert, {d.e_risks.effectivenessDue} Wirksamkeit offen, {d.e_risks.withoutAction} ohne Maßnahme · {d.e_risks.measuresOpen} Maßnahmen offen ({d.e_risks.measuresOverdue} überfällig)</Inp>
          <Inp k="h" t="Wirksamkeit der Maßnahmen zu Chancen">{d.e_chances ? <><L to="/risiken" area="risiken">{d.e_chances.chances} Chancen</L> · {d.e_chances.used} genutzt, {d.e_chances.inTreatment} in Umsetzung, {d.e_chances.withoutMeasure} ohne Maßnahme, {d.e_chances.effectivenessDue} Wirksamkeit offen · {d.e_chances.measuresOpen} Maßnahmen offen ({d.e_chances.measuresOverdue} überfällig)</> : <>{d.e_risks.chances} Chancen (ältere Freigabe: ohne Einzelauswertung)</>}</Inp>
        </div>
      </Card>
      {d.g_pulse ? (
        <PulseTrend key={`${review?.id ?? 'live'}-${d.period.from}-${d.period.to}`} rounds={d.g_pulse.rounds} period={d.period} frozen={frozen}
          onDraft={draft && perm.editDok ? (text) => { setPrefill({ text, k: Date.now() }); document.getElementById('mr-decisions-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); } : undefined} />
      ) : <Notice kind="info">Puls-Check: bei der Freigabe dieser Bewertung noch nicht erfasst.</Notice>}
      {review && <ReviewWork s={s} d={d} r={review} ai={ai} setAi={setAi} busy={busy} onStart={() => void start()} prefill={prefill} />}
      {!review && <Notice kind="info">Mit „KI-Analyse starten“ wird die Managementbewertung {year} als Entwurf angelegt. Bis zur Freigabe rechnen alle Zahlen live mit.</Notice>}
    </>
  );
}
const dTxt = (p: number | null) => (p === null ? '' : ` (${p > 0 ? '+' : ''}${p} %)`);
function Inp({ k, t, children }: { k: string; t: string; children: ReactNode }) {
  return <div className="grid gap-1 sm:grid-cols-[13rem_1fr]"><div className="font-semibold text-slate-900"><span className="mr-1 inline-block w-6 rounded bg-slate-100 text-center text-xs font-black text-slate-700">{k}</span>{t}</div><div className="text-slate-800">{children}</div></div>;
}

function PeriodEdit({ r }: { r: ManagementReview }) {
  const [from, setFrom] = useState(r.from);
  const [to, setTo] = useState(r.to);
  useEffect(() => { setFrom(r.from); setTo(r.to); }, [r.from, r.to]);
  return (
    <div className="mt-3 flex flex-wrap items-end gap-2 text-sm">
      <label><span className={lbl}>Zeitraum von</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} onBlur={() => actR.updateReview(r.id, { from })} className={inp} data-testid="mr-from" /></label>
      <label><span className={lbl}>bis</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} onBlur={() => actR.updateReview(r.id, { to })} className={inp} data-testid="mr-to" /></label>
    </div>
  );
}

function ReviewWork({ s, d, r, ai, setAi, busy, onStart, prefill }: { prefill: { text: string; k: number } | null; s: AppState; d: ReviewData; r: ManagementReview; ai: (ReviewAiResult & { edit: string }) | null; setAi: (x: (ReviewAiResult & { edit: string }) | null) => void; busy: boolean; onStart: () => void }) {
  const perm = usePerm();
  const draft = r.status === 'entwurf';
  const [ctx, setCtx] = useState(r.context);
  const [fb, setFb] = useState(r.feedback);
  const [own, setOwn] = useState<string | null>(null);
  const [dec, setDec] = useState<DecisionDraft>({ kind: 'verbesserung', text: '', owner: '', due: '' });
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { setCtx(r.context); setFb(r.feedback); }, [r.id, r.context, r.feedback]);
  useEffect(() => { if (prefill) setDec((x) => ({ ...x, kind: 'verbesserung', text: prefill.text })); }, [prefill]);
  const ms = measuresOfReview(s, r.id);
  // Zahlen-Prüfung läuft live mit – auch auf eigene Ergänzungen im Entwurf
  const unknown = useMemo(() => (ai ? unknownNumbers(ai.edit, aiPayload(d), reviewYears(d)) : []), [ai, d]);
  const bl = signBlockers({ ...r, feedback: fb });
  const gf = (s.orgRoles ?? []).find((x) => x.active && /geschäftsführ/i.test(x.title) && x.holder.trim());
  const me = useCurrentUser();
  const meName = me ? `${me.firstName.charAt(0)}. ${me.lastName}` : '';
  return (
    <>
      {ai && draft && (
        <section className="space-y-2 rounded-3xl border-2 border-dashed border-violet-300 bg-violet-50/50 p-4" data-testid="mr-ai-draft" aria-label="KI-Vorschlag">
          <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-violet-700 px-2.5 py-0.5 text-xs font-bold text-white">Entwurf / KI-Vorschlag</span><span className="text-sm text-slate-800">Quelle: {ai.source}</span></div>
          {ai.note && <Notice kind="warn">{ai.note}</Notice>}
          {unknown.length > 0 && <Notice kind="err" ><span data-testid="mr-unknown"><b>Zahlen ohne Beleg in den Kennzahlen:</b> {unknown.join(', ')} – bitte prüfen oder entfernen. Die KI darf nichts dazurechnen.</span></Notice>}
          <textarea value={ai.edit} onChange={(e) => setAi({ ...ai, edit: e.target.value })} rows={14} className={inp + ' leading-relaxed'} aria-label="KI-Vorschlag bearbeiten" data-testid="mr-ai-text" />
          <div className="flex flex-wrap gap-2">
            <Btn variant="success" icon={<LuCheck />} onClick={() => { if (actR.acceptSummary(r.id, ai.edit, ai.edit === ai.text ? ai.source : `${ai.source}, bearbeitet`, unknown)) { setAi(null); toast('Bewertung übernommen.'); } }} data-testid="mr-ai-take">Prüfen & übernehmen</Btn>
            <Btn variant="secondary" onClick={() => setAi(null)}>Verwerfen</Btn>
          </div>
        </section>
      )}
      <Card title="Bewertung" icon={<LuLightbulb />} right={draft && perm.editDok && !ai ? <div className="flex gap-2">{r.aiSummary && <Btn small variant="secondary" icon={<LuPencil />} onClick={() => setOwn(r.aiSummary)}>Bearbeiten</Btn>}<Btn small variant="soft" icon={<LuSparkles />} disabled={busy} onClick={onStart}>Neu analysieren</Btn></div> : undefined}>
        {own !== null ? (
          <>
            <textarea value={own} onChange={(e) => setOwn(e.target.value)} rows={12} className={inp} aria-label="Bewertung bearbeiten" />
            <div className="mt-2 flex gap-2"><Btn onClick={() => { if (actR.acceptSummary(r.id, own, 'Eigener Text')) setOwn(null); }}>Speichern</Btn><Btn variant="secondary" onClick={() => setOwn(null)}>Abbrechen</Btn></div>
          </>
        ) : r.aiSummary ? (
          <div data-testid="mr-summary">
            <div className="space-y-3 whitespace-pre-line text-[15px] leading-relaxed text-slate-900">{r.aiSummary}</div>
            <p className="mt-2 text-xs text-slate-600">Übernommen von {r.aiAcceptedBy}{r.aiAcceptedAt && ` am ${fmtDateTime(r.aiAcceptedAt)}`} · Quelle: {r.aiSource}</p>
          </div>
        ) : <Empty>Noch keine Bewertung. „KI-Analyse starten“ erstellt einen Vorschlag aus den Kennzahlen oben.</Empty>}
      </Card>
      <Card title="Veränderungen bei Themen und interessierten Parteien (9.3.2 b, c)" icon={<LuInfo />}>
        {draft && perm.editDok ? <textarea value={ctx} onChange={(e) => setCtx(e.target.value)} onBlur={() => actR.updateReview(r.id, { context: ctx })} rows={3} className={inp} placeholder="z. B. neue Norm, Klima/Hitze, Energiepreise, Fachkräftemangel · Kunde X ändert Anforderungen, neue Behördenvorgabe …" data-testid="mr-context" /> : <p className="text-sm">{r.context || '–'}</p>}
      </Card>
      <Card title="Beschlüsse (9.3.3)" icon={<LuGavel />} id="mr-decisions-card">
        {r.decisions.length ? (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" data-testid="mr-decisions">
            {r.decisions.map((x) => { const m = ms.find((y) => y.id === x.measureId); return (
              <li key={x.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-800">{x.kind === 'verbesserung' ? 'Verbesserung' : x.kind === 'aenderung' ? 'Änderung QMS' : 'Ressourcen'}</span>
                <span className="min-w-0 flex-1">{x.text}</span>
                <span className="text-xs text-slate-700">{x.owner} · {fmtDate(x.due)}{m?.done && ' · erledigt'}</span>
                {draft && perm.editDok && <button type="button" className="text-xs font-semibold text-red-700 underline" onClick={() => actR.removeDecision(r.id, x.id)}>entfernen</button>}
              </li>
            ); })}
          </ul>
        ) : <p className="text-sm text-slate-700">Noch kein Beschluss. ISO 9001 verlangt Entscheidungen zu Verbesserung, Änderungen am QMS oder Ressourcen.</p>}
        {draft && perm.editDok && (
          <div className="mt-2 grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[10rem_1fr_11rem_9rem_auto] sm:items-end">
            <label><span className={lbl}>Art</span><select value={dec.kind} onChange={(e) => setDec({ ...dec, kind: e.target.value as DecisionDraft['kind'] })} className={inp}><option value="verbesserung">Verbesserung</option><option value="aenderung">Änderung QMS</option><option value="ressource">Ressourcen</option></select></label>
            <label><span className={lbl}>Beschluss</span><input value={dec.text} onChange={(e) => setDec({ ...dec, text: e.target.value })} className={inp} data-testid="mr-dec-text" /></label>
            <label><span className={lbl}>Verantwortlich</span><input value={dec.owner} onChange={(e) => setDec({ ...dec, owner: e.target.value })} list="mr-people" className={inp} data-testid="mr-dec-owner" /><PersonNote name={dec.owner} /></label>
            <label><span className={lbl}>Termin</span><input type="date" value={dec.due} onChange={(e) => setDec({ ...dec, due: e.target.value })} className={inp} data-testid="mr-dec-due" /></label>
            <Btn icon={<LuPlus />} disabled={dec.text.trim().length < 10 || !dec.owner.trim() || !dec.due} onClick={() => { if (actR.addDecision(r.id, dec)) setDec({ kind: dec.kind, text: '', owner: '', due: '' }); }} data-testid="mr-dec-add">Beschließen</Btn>
            <PersonList id="mr-people" />
          </div>
        )}
      </Card>
      <Card title="Stellungnahme der Geschäftsführung" icon={<LuFlag />}>
        {draft && perm.approve ? <textarea value={fb} onChange={(e) => setFb(e.target.value)} onBlur={() => actR.setFeedback(r.id, fb)} rows={3} className={inp} placeholder="Wie bewertet die Geschäftsführung das QMS? Schwerpunkte, Ressourcen, Qualitätsziele für das nächste Jahr." data-testid="mr-feedback" /> : <p className="text-sm">{r.feedback || <span className="text-slate-600">{draft ? 'Schreibt die Geschäftsführung bzw. QM-Leitung.' : '–'}</span>}</p>}
      </Card>
      {draft && (
        <Card title="Freigabe" icon={<LuSignature />}>
          {bl.length > 0 && <Notice kind="warn"><b>Noch offen:</b><ul className="mt-1 list-disc pl-5" data-testid="mr-blockers">{bl.map((x) => <li key={x}>{x}</li>)}</ul></Notice>}
          {gf && meName && !gf.holder.toLowerCase().includes(meName.toLowerCase()) && <p className="mb-2 text-xs text-slate-700"><LuInfo className="mr-1 inline" aria-hidden />Im Organigramm ist <b>{gf.holder}</b> als Geschäftsführung eingetragen – die Freigabe erfolgt unter deinem Namen.</p>}
          {perm.approve ? (
            <>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-700" data-testid="mr-confirm" /><span>Ich habe die Managementbewertung gelesen und gebe sie als oberste Leitung frei. Danach sind Kennzahlen, Bewertung und Beschlüsse unveränderlich.</span></label>
              <Btn className="mt-3" variant="success" icon={<LuSignature />} disabled={!confirm || bl.length > 0} onClick={() => { if (actR.sign(r.id)) toast('Managementbewertung freigegeben.'); }} data-testid="mr-sign">Gelesen & freigegeben durch Geschäftsführung</Btn>
            </>
          ) : <p className="text-sm text-slate-700">Freigeben darf die Geschäftsführung bzw. QM-Leitung (Stufe „Bearbeiten & Freigeben“).</p>}
        </Card>
      )}
    </>
  );
}

function ReviewAiPanel({ s, review }: { s: AppState; review: ManagementReview | null }) {
  const bl = review ? signBlockers(review) : ['Bewertung noch nicht angelegt'];
  const next = s.auditEvents.filter((e) => e.type === 'managementreview' && !e.done).sort((a, b) => a.date.localeCompare(b.date))[0];
  return (
    <Card tone="ai" title={<span className="inline-flex items-center gap-2"><LuSparkles className="text-amber-600" aria-hidden /> KI-Assistent: Bewertung</span>}>
      <ul className="space-y-2 text-xs text-slate-800">
        <li><b>Datensparsam:</b> An eine KI gehen nur Kennzahlen (Anzahlen, Quoten, Fehlerarten, Lieferanten) – keine Namen von Mitarbeitenden.</li>
        <li><b>Zahlen-Prüfung:</b> Jede Zahl im KI-Text wird gegen die Kennzahlen geprüft; was dort nicht steht, wird rot markiert.</li>
        <li><b>Reihenfolge:</b> eingestellte KI (Ollama/n8n) → Server-KI (Claude, falls eingerichtet) → eingebaute Regeln.</li>
        {next && <li className="flex items-start gap-1.5"><LuCalendarClock className="mt-0.5 shrink-0" aria-hidden /><span>Termin im Audit-Kalender: <b>{next.title}</b> am {fmtDate(next.date)} – wird mit der Freigabe erledigt.</span></li>}
      </ul>
      <h3 className="mb-1 mt-3 text-xs font-bold uppercase tracking-wide text-slate-700">Bis zur Freigabe fehlt</h3>
      {review?.status === 'freigegeben' ? <p className="text-sm font-semibold text-emerald-800">Nichts – freigegeben.</p> : <ul className="list-disc pl-5 text-xs text-slate-800">{bl.map((x) => <li key={x}>{x}</li>)}</ul>}
    </Card>
  );
}

// =====================================================================================================
// Druck: Managementbewertung als gelenkter Bericht
// =====================================================================================================
export function ReviewPrint({ id }: { id: string }) {
  const s = useStore((x) => x);
  const r = (s.reviews ?? []).find((x) => x.id === id);
  const live = useMemo(() => (r && r.status !== 'freigegeben' ? collectReviewData(s, { from: r.from, to: r.to }, todayISO(), r.id) : null), [s, r]);
  if (!r) return <Empty>Managementbewertung nicht gefunden.</Empty>;
  const d = (r.status === 'freigegeben' ? r.snapshot : live) as ReviewData;
  const T = 'border border-slate-300 px-2 py-1 align-top';
  const row = (k: string, t: string, v: ReactNode) => <tr key={k}><td className={T + ' w-8 font-bold'}>{k}</td><td className={T + ' w-56 font-semibold'}>{t}</td><td className={T}>{v}</td></tr>;
  return (
    <PrintDoc docType="Managementbewertung" docNo={r.nr} title={`Managementbewertung ${r.year}`} subtitle={`Zeitraum ${fmtDate(r.from)} – ${fmtDate(r.to)}`} status={r.status === 'freigegeben' ? 'freigegeben' : 'entwurf'}
      created={{ by: r.createdBy, at: r.createdAt }} released={r.signedAt ? { by: r.signedBy, at: r.signedAt, hash: r.hash } : null} validFrom={r.signedAt ? r.signedAt.slice(0, 10) : null}
      classification="intern" back={{ to: `/managementbewertung/${r.id}`, label: 'Zurück zur Managementbewertung' }} entity={{ type: 'review', id: r.id }} auditAppendix
      signatures={[{ role: 'Erstellt', name: r.createdBy, at: r.createdAt }, { role: 'Bewertung übernommen', name: r.aiAcceptedBy || null, at: r.aiAcceptedAt }, { role: 'Gelesen & freigegeben (Geschäftsführung)', name: r.signedBy || null, at: r.signedAt, electronic: !!r.signedAt }]}
      meta={[['Vergleichszeitraum', `${fmtDate(d.prev.from)} – ${fmtDate(d.prev.to)}`], ['Kennzahlen', r.status === 'freigegeben' ? 'eingefroren bei der Freigabe' : 'Live-Stand zum Ausdruck']]}>
      <DocSection k="1" title="Eingaben (ISO 9001 9.3.2)">
        <table className="w-full border-collapse text-[11px]"><tbody>
          {row('a', 'Maßnahmen aus früheren Bewertungen', d.a_previous.review ? `${d.a_previous.done} von ${d.a_previous.decisions} Beschlüssen aus ${d.a_previous.review} erledigt${d.a_previous.open.length ? ` – offen: ${d.a_previous.open.map((x) => x.title).join('; ')}` : ''}` : 'keine frühere Bewertung')}
          {row('b', 'Veränderungen bei Themen (extern/intern)', <>{r.context || '–'}<br />{d.b_context.processes} Prozesse, {d.b_context.structureChanges} Strukturänderungen, {d.b_context.newRisks} neue Risiken, {d.b_context.newChances} neue Chancen</>)}
          {row('c', 'Veränderungen bei interessierten Parteien', r.context ? 'siehe Feld unter b (gemeinsamer Freitext)' : '–')}
          {row('d1', 'Kundenreklamationen', `${d.c1_customer.complaints} (Vorperiode ${d.c1_customer.complaintsPrev})${d.c1_customer.byGroup.length ? ' · ' + d.c1_customer.byGroup.map((g) => `${g.name} ${g.n}`).join(', ') : ''}`)}
          {row('d3', 'Prozessleistung / Produktkonformität', `${d.c3_process.internal} interne Meldungen (Vorperiode ${d.c3_process.internalPrev}) · Top: ${d.c3_process.topTypes.map((x) => `${x.name} ${x.n}`).join(', ') || '–'} · ${d.c3_process.checks} Prüfungen, ${d.c3_process.checksNio} n.i.O.`)}
          {row('d4', 'Nichtkonformitäten / Korrekturmaßnahmen', `${d.c4_nc.reportsOpen} offene 8D, ${d.c4_nc.reportsClosed} abgeschlossen · ${d.c4_nc.measuresOpen} Maßnahmen offen, ${d.c4_nc.measuresOverdue} überfällig`)}
          {row('d5', 'Prüfmittel', `${d.c5_monitoring.gauges} gesamt, ${d.c5_monitoring.gaugesBlocked} gesperrt, ${d.c5_monitoring.gaugesDue} fällig`)}
          {row('d6', 'Auditergebnisse', `${d.c6_audits.count} Audits${d.c6_audits.avgFulfilmentPct !== null ? `, Ø ${d.c6_audits.avgFulfilmentPct} %` : ''} · ${d.c6_audits.major} Haupt-, ${d.c6_audits.minor} Nebenabweichungen · ${d.c6_audits.openFindings} offen`)}
          {row('d7', 'Externe Anbieter', `${d.c7_suppliers.orders} Prüfaufträge, ${d.c7_suppliers.nio} n.i.O.${d.c7_suppliers.worst.length ? ' · ' + d.c7_suppliers.worst.map((w) => `${w.name} ${w.n}/${w.total}`).join(', ') : ''}`)}
          {row('e', 'Verbesserung', `${d.f_improvement.sfmClosed} Shopfloor-Punkte geschlossen, ${d.f_improvement.projectsDone} Projekte abgeschlossen, ${d.f_improvement.projectsActive} aktiv`)}
          {row('f', 'Ressourcen', `${d.d_resources.machinesBlocked}/${d.d_resources.machines} Maschinen gesperrt, ${d.d_resources.maintenanceDue} Wartungen fällig · Qualifikation ${d.d_resources.trainingQuotaPct ?? '–'} % gültig, ${d.d_resources.trainingMissing} fehlen`)}
          {row('g', 'Risiken', `${d.e_risks.risks} Risiken (${d.e_risks.kritisch} kritisch, ${d.e_risks.hoch} hoch), ${d.e_risks.mitigated} gemindert, ${d.e_risks.withoutAction} ohne Maßnahme · ${d.e_risks.measuresOpen} Maßnahmen offen`)}
          {row('h', 'Chancen', d.e_chances ? `${d.e_chances.chances} Chancen, ${d.e_chances.used} genutzt, ${d.e_chances.inTreatment} in Umsetzung, ${d.e_chances.withoutMeasure} ohne Maßnahme · ${d.e_chances.measuresOpen} Maßnahmen offen` : `${d.e_risks.chances} Chancen (ältere Freigabe)`)}
        </tbody></table>
      </DocSection>
      <DocSection k="2" title={`Bewertung${r.aiSource ? ` (Quelle: ${r.aiSource}, geprüft und übernommen)` : ''}`}><div className="whitespace-pre-line text-[12px] leading-relaxed">{r.aiSummary || '– noch keine Bewertung –'}</div></DocSection>
      <DocSection k="3" title="Beschlüsse (ISO 9001 9.3.3)">
        {r.decisions.length ? <table className="w-full border-collapse text-[11px]"><thead><tr><th className={T + ' text-left'}>Art</th><th className={T + ' text-left'}>Beschluss</th><th className={T + ' text-left'}>Verantwortlich</th><th className={T + ' text-left'}>Termin</th></tr></thead><tbody>{r.decisions.map((x) => <tr key={x.id}><td className={T}>{x.kind === 'verbesserung' ? 'Verbesserung' : x.kind === 'aenderung' ? 'Änderung QMS' : 'Ressourcen'}</td><td className={T}>{x.text}</td><td className={T}>{x.owner}</td><td className={T}>{fmtDate(x.due)}</td></tr>)}</tbody></table> : <p>–</p>}
      </DocSection>
      <DocSection k="4" title="Puls-Check: Stimmung im Team (nur Runden und Fragen mit n ≥ 3, je Bereich)"><PulsePrint d={d} /></DocSection>
      <DocSection k="5" title="Stellungnahme der Geschäftsführung"><p className="text-[12px]">{r.feedback || '–'}</p></DocSection>
    </PrintDoc>
  );
}

function PulsePrint({ d }: { d: ReviewData }) {
  if (!d.g_pulse) return <p className="text-[11px]">Bei der Freigabe nicht erfasst.</p>;
  const o = pulseOverview(d.g_pulse.rounds, { from: d.period.from, to: d.period.to, dept: 'all' });
  const T = 'border border-slate-300 px-2 py-1 align-top';
  if (!o.rounds) return <p className="text-[11px]">Keine ausgewerteten Puls-Check-Runden im Zeitraum.</p>;
  return (
    <>
      <p className="mb-1 text-[11px]">{o.rounds} Runden, davon {o.usable} mit mindestens 3 Teilnehmenden; {o.excluded.filter((x) => x.reason === 'runde').length} Runden mit zu wenig Beteiligung sind nicht berücksichtigt.</p>
      {o.series.length > 0 && <table className="w-full border-collapse text-[11px]"><thead><tr><th className={T + ' text-left'}>Frage</th><th className={T + ' text-left'}>Bereich</th><th className={T + ' text-left'}>Verlauf (Ø, n)</th><th className={T + ' text-left'}>Hinweis</th></tr></thead><tbody>
        {o.series.map((x) => <tr key={`${x.key}|${x.deptCode}`}><td className={T}>{x.text}</td><td className={T}>{x.deptCode ? x.department : 'ohne Bereich'}</td><td className={T}>{x.points.map((p) => `${fmtDate(p.closedAt.slice(0, 10))}: ${pointText(p)}`).join(' → ')}</td><td className={T}>{x.flags.length ? x.flags.map(flagText).join(', ') : '–'}</td></tr>)}
      </tbody></table>}
    </>
  );
}
