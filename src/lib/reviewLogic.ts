// Managementbewertung (ISO 9001:2026, 9.3) – die Eingaben nach 9.3.2 a–h werden aus den Live-Daten aller Module berechnet.
// Gliederung (Anzeige/Druck/KI): a Maßnahmen früherer Bewertungen · b Themen (extern/intern) · c Veränderungen bei interessierten Parteien
// (nur Freitext, keine berechnete Zahl) · d Leistung und Wirksamkeit des QM-Systems (d1–d7) · e Möglichkeiten der Verbesserung · f Ressourcen · g Wirksamkeit Risikomaßnahmen · h Wirksamkeit Chancenmaßnahmen.
// Die JSON-Schlüssel in ReviewData bleiben aus Kompatibilität mit gespeicherten Freigaben (Snapshots) unverändert; neue Felder sind optional.
// Kein Abtippen in Word/Excel: dieselben Zahlen wie in den Modulen, eingefroren erst bei der Freigabe (Snapshot + SHA-256).
// Datensparsamkeit: In ReviewData stehen keine Personennamen – nur Zahlen, Fehlerarten, Lieferanten (Firmen) und Maßnahmentitel.
import type { AppState, ManagementReview } from '../types';
import { assetAmpel } from './assetLogic';
import { activeEmployees, activeSkills, cellOf, skillHints } from './skillLogic';
import { activeProcs, mapState } from './mapLogic';
import { ACTION_FROM, activeRisks, bandCounts, currentScore, measuresOf, riskStatus } from './riskLogic';
import { todayISO } from './util';
import { featureOn } from './featureLogic';
import { FIRST_REVIEW_FLAG, officialDefects } from './firstReviewLogic';
import { allMeasures } from './measureSource';
import { meanText, pulseOverview, pulseSnapshot, type TrendRound } from './pulseTrendLogic';

export interface Period { from: string; to: string }
/** Erfüllungsgrad wie im Audit-Modul (Konform 10 · Verbesserungspotenzial 8 · Neben 4 · Haupt 0; n.a. zählt nicht) – hier ohne Store-Import, damit Beispieldaten ohne Zirkelbezug rechnen */
const AUDIT_POINTS: Record<string, number> = { ok: 10, vp: 8, neben: 4, haupt: 0 };
function score(a: AppState['audits'][number]) {
  const r = a.questions.map((q) => a.answers[q.id]?.rating).filter((x): x is 'ok' | 'vp' | 'neben' | 'haupt' => !!x && x in AUDIT_POINTS);
  const n = (k: string) => a.findings.filter((f) => f.kind === k).length;
  return { pct: r.length ? Math.round((r.reduce((t, x) => t + AUDIT_POINTS[x], 0) / (r.length * 10)) * 100) : null, haupt: n('haupt'), neben: n('neben'), vp: n('vp') };
}
const day = (iso: string) => iso.slice(0, 10);
const inP = (iso: string | null | undefined, p: Period) => !!iso && day(iso) >= p.from && day(iso) <= p.to;
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a: string, b: string) => Math.round((new Date(b + 'T12:00:00').getTime() - new Date(a + 'T12:00:00').getTime()) / 864e5);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
/** Veränderung zur Vorperiode in % (null, wenn Vorperiode 0) */
export const delta = (now: number, prev: number) => (prev ? Math.round(((now - prev) / prev) * 100) : null);

/** Gleich langer Zeitraum direkt davor (für den Vergleich) */
export function previousPeriod(p: Period): Period {
  const len = daysBetween(p.from, p.to);
  const to = addDays(p.from, -1);
  return { from: addDays(to, -len), to };
}
/** Vorschlag: ab dem Tag nach der letzten freigegebenen Bewertung, sonst 1. Jänner – bis heute */
export function defaultPeriod(s: Pick<AppState, 'reviews'>, today = todayISO()): Period {
  const last = [...(s.reviews ?? [])].filter((r) => r.status === 'freigegeben').sort((a, b) => b.to.localeCompare(a.to))[0];
  const from = last && last.to < today ? addDays(last.to, 1) : `${today.slice(0, 4)}-01-01`;
  return { from, to: today };
}

export interface NameCount { name: string; n: number }
export interface ReviewData {
  period: Period; prev: Period;
  a_previous: { review: string | null; decisions: number; done: number; open: { title: string; due: string; overdue: boolean }[] };
  b_context: { processes: number; structureChanges: number; mapState: 'keine' | 'geaendert' | 'aktuell'; newRisks: number; newChances: number };
  c1_customer: { complaints: number; complaintsPrev: number; deltaPct: number | null; byGroup: NameCount[] };
  c3_process: { internal: number; internalPrev: number; deltaPct: number | null; topTypes: NameCount[]; checks: number; checksNio: number; nioRatePct: number | null };
  c4_nc: { reportsOpen: number; reportsClosed: number; measuresOpen: number; measuresOverdue: number; measuresDone: number; avgDaysToClose: number | null };
  c5_monitoring: { gauges: number; gaugesBlocked: number; gaugesDue: number };
  c6_audits: { count: number; avgFulfilmentPct: number | null; major: number; minor: number; improvement: number; openFindings: number };
  c7_suppliers: { orders: number; nio: number; nioRatePct: number | null; worst: (NameCount & { total: number })[] };
  d_resources: { machines: number; machinesBlocked: number; maintenanceDue: number; trainingOk: number; trainingExpiring: number; trainingMissing: number; trainingQuotaPct: number | null; bottlenecks: number };
  /** Risiken (ohne Chancen); chances bleibt als Zählwert für ältere Freigaben erhalten */
  e_risks: { risks: number; chances: number; kritisch: number; hoch: number; mittel: number; gering: number; withoutAction: number; mitigated: number; effectivenessDue: number; reviewOverdue: number; measuresOpen: number; measuresOverdue: number };
  /** Chancen getrennt von Risiken (9.3.2 h); fehlt in älteren Freigaben */
  e_chances?: { chances: number; used: number; inTreatment: number; withoutMeasure: number; effectivenessDue: number; reviewOverdue: number; measuresOpen: number; measuresOverdue: number };
  f_improvement: { sfmClosed: number; sfmOpen: number; projectsDone: number; projectsActive: number };
  /** Puls-Check (anonyme Stimmungsabfragen): nur Aggregate der Runden im Zeitraum; fehlt in älteren Freigaben */
  g_pulse?: { rounds: TrendRound[] };
}

const top = (items: string[], n: number): NameCount[] => {
  const m = new Map<string, number>();
  items.forEach((x) => m.set(x, (m.get(x) ?? 0) + 1));
  return [...m.entries()].map(([name, c]) => ({ name, n: c })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'de')).slice(0, n);
};

/** Die Aggregation: alle Eingaben der Managementbewertung aus den Modulen (rein lesend) */
export function collectReviewData(s: AppState, period: Period, today = todayISO(), excludeReviewId?: string): ReviewData {
  const prev = previousPeriod(period);
  const to = period.to < today ? period.to : today;   // „heute“ für Fälligkeiten
  // a) Maßnahmen aus der letzten freigegebenen Bewertung
  const last = [...(s.reviews ?? [])].filter((r) => r.status === 'freigegeben' && r.id !== excludeReviewId && r.to < period.to).sort((a, b) => b.to.localeCompare(a.to))[0];
  const lastMs = last ? allMeasures(s).filter((m) => m.refType === 'review' && m.refId === last.id) : [];
  // c) Fehler
  // Paket 5.3a: Meldungen in der Abteilungs-Erstprüfung zählen nicht (gleiche Regel wie Pareto und Kennzahlen)
  const official = officialDefects(s.defects, featureOn(s.features, FIRST_REVIEW_FLAG));
  const complaints = official.filter((d) => d.origin === 'reklamation');
  const internal = official.filter((d) => d.origin !== 'reklamation');
  const internalP = internal.filter((d) => inP(d.createdAt, period));
  const pk = (s.pkRecords ?? []).filter((r) => inP(r.at, period));
  // c4) 8D und Maßnahmen (ohne Risiko-/Review-Maßnahmen – die zählen bei e bzw. a)
  const capa = allMeasures(s).filter((m) => m.refType !== 'risiko' && m.refType !== 'review');
  const closedInP = s.reports.filter((r) => r.status === 'freigegeben' && inP(r.approvedAt, period));
  const closeDays = closedInP.map((r) => daysBetween(day(r.createdAt), day(r.approvedAt!)));
  // c5/d) Anlagen und Prüfmittel
  const assets = (s.assets ?? []).filter((a) => a.active);
  const amp = (a: (typeof assets)[number]) => assetAmpel(a, to).ampel;
  const gauges = assets.filter((a) => a.kind === 'pruefmittel');
  const machines = assets.filter((a) => a.kind === 'maschine');
  // c6) Audits im Zeitraum
  const audits = s.audits.filter((a) => inP(a.date, period) && a.status !== 'geplant');
  const scores = audits.map((a) => score(a));
  const pcts = scores.map((x) => x.pct).filter((x): x is number => x !== null);
  // c7) Lieferanten (Prüf-Routing)
  const orders = (s.orders ?? []).filter((o) => inP(o.createdAt, period) && o.result);
  const sup = new Map<string, { n: number; nio: number }>();
  orders.filter((o) => o.supplier.trim()).forEach((o) => { const v = sup.get(o.supplier.trim()) ?? { n: 0, nio: 0 }; v.n++; if (o.result === 'nio') v.nio++; sup.set(o.supplier.trim(), v); });
  // d) Qualifikation (nur Pflicht-Felder)
  let tOk = 0, tExp = 0, tMiss = 0;
  const skills = activeSkills(s);
  activeEmployees(s).forEach((e) => skills.forEach((k) => { const c = cellOf(s, e, k, to); if (!c.required) return; if (c.ampel === 'gruen') tOk++; else if (c.ampel === 'gelb') tExp++; else if (c.ampel === 'rot') tMiss++; }));
  // e) Risiken
  const risks = activeRisks(s, 'risiko');
  const bc = bandCounts(risks);
  const chances = activeRisks(s, 'chance');
  const riskMs = allMeasures(s).filter((m) => m.refType === 'risiko');
  const msOf = (list: typeof risks) => riskMs.filter((m) => list.some((r) => r.id === m.refId));
  return {
    period, prev,
    a_previous: { review: last ? last.nr : null, decisions: lastMs.length, done: lastMs.filter((m) => m.done).length, open: lastMs.filter((m) => !m.done).map((m) => ({ title: m.title, due: m.due, overdue: !!m.due && m.due < to })) },
    b_context: {
      processes: activeProcs(s).length,
      structureChanges: s.audit.filter((e) => e.entityType === 'struktur' && inP(e.ts, period)).length,
      mapState: mapState(s).state,
      newRisks: (s.risks ?? []).filter((r) => r.kind === 'risiko' && inP(r.createdAt, period)).length,
      newChances: (s.risks ?? []).filter((r) => r.kind === 'chance' && inP(r.createdAt, period)).length,
    },
    c1_customer: (() => { const now = complaints.filter((d) => inP(d.createdAt, period)); const p = complaints.filter((d) => inP(d.createdAt, prev)).length; return { complaints: now.length, complaintsPrev: p, deltaPct: delta(now.length, p), byGroup: top(now.map((d) => d.productGroup || 'ohne Produktgruppe'), 3) }; })(),
    c3_process: { internal: internalP.length, internalPrev: internal.filter((d) => inP(d.createdAt, prev)).length, deltaPct: delta(internalP.length, internal.filter((d) => inP(d.createdAt, prev)).length), topTypes: top(s.defects.filter((d) => inP(d.createdAt, period)).map((d) => d.errorType), 3), checks: pk.length, checksNio: pk.filter((r) => !r.ok).length, nioRatePct: pct(pk.filter((r) => !r.ok).length, pk.length) },
    c4_nc: { reportsOpen: s.reports.filter((r) => r.status !== 'freigegeben').length, reportsClosed: closedInP.length, measuresOpen: capa.filter((m) => !m.done).length, measuresOverdue: capa.filter((m) => !m.done && m.due && m.due < to).length, measuresDone: capa.filter((m) => m.done && inP(m.doneAt, period)).length, avgDaysToClose: closeDays.length ? Math.round(closeDays.reduce((a, b) => a + b, 0) / closeDays.length) : null },
    c5_monitoring: { gauges: gauges.length, gaugesBlocked: gauges.filter((a) => amp(a) === 'rot').length, gaugesDue: gauges.filter((a) => amp(a) === 'gelb').length },
    c6_audits: { count: audits.length, avgFulfilmentPct: pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null, major: scores.reduce((n, x) => n + x.haupt, 0), minor: scores.reduce((n, x) => n + x.neben, 0), improvement: scores.reduce((n, x) => n + x.vp, 0), openFindings: s.audits.flatMap((a) => a.findings).filter((f) => (f.kind === 'haupt' || f.kind === 'neben') && !f.closedAt).length },
    c7_suppliers: { orders: orders.length, nio: orders.filter((o) => o.result === 'nio').length, nioRatePct: pct(orders.filter((o) => o.result === 'nio').length, orders.length), worst: [...sup.entries()].map(([name, v]) => ({ name, n: v.nio, total: v.n })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n || b.n / b.total - a.n / a.total).slice(0, 3) },
    d_resources: { machines: machines.length, machinesBlocked: machines.filter((a) => amp(a) === 'rot').length, maintenanceDue: assets.filter((a) => a.nextDue && a.nextDue <= addDays(to, a.warnDays)).length, trainingOk: tOk, trainingExpiring: tExp, trainingMissing: tMiss, trainingQuotaPct: pct(tOk + tExp, tOk + tExp + tMiss), bottlenecks: skillHints(s, to).filter((h) => h.id.startsWith('min-')).length },
    e_risks: {
      risks: risks.length, chances: activeRisks(s, 'chance').length, ...bc,
      withoutAction: risks.filter((r) => currentScore(r) >= ACTION_FROM && riskStatus(s, r) === 'offen').length,
      mitigated: risks.filter((r) => riskStatus(s, r) === 'gemindert').length,
      effectivenessDue: risks.filter((r) => riskStatus(s, r) === 'wirksamkeit_pruefen').length,
      reviewOverdue: risks.filter((r) => r.reviewDate && r.reviewDate < to).length,
      measuresOpen: msOf(risks).filter((m) => !m.done).length,
      measuresOverdue: msOf(risks).filter((m) => !m.done && m.due && m.due < to).length,
    },
    e_chances: {
      chances: chances.length,
      used: chances.filter((r) => riskStatus(s, r) === 'gemindert').length,
      inTreatment: chances.filter((r) => riskStatus(s, r) === 'in_behandlung').length,
      withoutMeasure: chances.filter((r) => riskStatus(s, r) === 'offen').length,
      effectivenessDue: chances.filter((r) => riskStatus(s, r) === 'wirksamkeit_pruefen').length,
      reviewOverdue: chances.filter((r) => r.reviewDate && r.reviewDate < to).length,
      measuresOpen: msOf(chances).filter((m) => !m.done).length,
      measuresOverdue: msOf(chances).filter((m) => !m.done && m.due && m.due < to).length,
    },
    f_improvement: { sfmClosed: s.sfmPoints.filter((p) => inP(p.closedAt, period)).length, sfmOpen: s.sfmPoints.filter((p) => !p.closedAt).length, projectsDone: s.projects.filter((p) => p.status === 'abgeschlossen').length, projectsActive: s.projects.filter((p) => p.status === 'aktiv').length },
    g_pulse: { rounds: pulseSnapshot(s.reviewPulse ?? [], period) },
  };
}

/** Kompakter Auszug für die KI: nur Zahlen und Bezeichnungen, keine Personen, keine Maßnahmentexte mit Namen */
export function aiPayload(d: ReviewData): Record<string, unknown> {
  return {
    zeitraum: `${d.period.from} bis ${d.period.to}`, vorperiode: `${d.prev.from} bis ${d.prev.to}`,
    a_massnahmen_letzte_bewertung: { beschluesse: d.a_previous.decisions, erledigt: d.a_previous.done, offen: d.a_previous.open.length, davon_ueberfaellig: d.a_previous.open.filter((x) => x.overdue).length },
    c_interessierte_parteien: 'Wird nicht aus Daten berechnet – steht nur als Freitext in der Bewertung; keine Aussage dazu erfinden.',
    b_kontext: { prozesse: d.b_context.processes, strukturaenderungen: d.b_context.structureChanges, prozesslandkarte: d.b_context.mapState, neue_risiken: d.b_context.newRisks, neue_chancen: d.b_context.newChances },
    d1_kundenreklamationen: { anzahl: d.c1_customer.complaints, vorperiode: d.c1_customer.complaintsPrev, veraenderung_pct: d.c1_customer.deltaPct, nach_produktgruppe: d.c1_customer.byGroup },
    d3_prozessleistung: { interne_fehlermeldungen: d.c3_process.internal, vorperiode: d.c3_process.internalPrev, veraenderung_pct: d.c3_process.deltaPct, top_fehlerarten: d.c3_process.topTypes, pruefungen_an_der_maschine: d.c3_process.checks, davon_nio: d.c3_process.checksNio, nio_quote_pct: d.c3_process.nioRatePct },
    d4_korrekturmassnahmen: { offene_8d: d.c4_nc.reportsOpen, abgeschlossene_8d: d.c4_nc.reportsClosed, offene_massnahmen: d.c4_nc.measuresOpen, ueberfaellige_massnahmen: d.c4_nc.measuresOverdue, erledigte_massnahmen: d.c4_nc.measuresDone, mittlere_tage_bis_8d_abschluss: d.c4_nc.avgDaysToClose },
    d5_pruefmittel: { anzahl: d.c5_monitoring.gauges, gesperrt: d.c5_monitoring.gaugesBlocked, pruefung_faellig: d.c5_monitoring.gaugesDue },
    d6_audits: { durchgefuehrt: d.c6_audits.count, mittlerer_erfuellungsgrad_pct: d.c6_audits.avgFulfilmentPct, hauptabweichungen: d.c6_audits.major, nebenabweichungen: d.c6_audits.minor, verbesserungspotenziale: d.c6_audits.improvement, offene_feststellungen: d.c6_audits.openFindings },
    d7_lieferanten: { pruefauftraege: d.c7_suppliers.orders, nio: d.c7_suppliers.nio, nio_quote_pct: d.c7_suppliers.nioRatePct, auffaellig: d.c7_suppliers.worst.map((w) => ({ lieferant: w.name, nio: w.n, von: w.total })) },
    e_ressourcen: { maschinen: d.d_resources.machines, maschinen_gesperrt: d.d_resources.machinesBlocked, wartungen_faellig: d.d_resources.maintenanceDue, pflichtqualifikationen_gueltig: d.d_resources.trainingOk, laufen_ab: d.d_resources.trainingExpiring, fehlen_oder_abgelaufen: d.d_resources.trainingMissing, schulungsquote_pct: d.d_resources.trainingQuotaPct, qualifikationsengpaesse: d.d_resources.bottlenecks },
    f_risiken: { risiken: d.e_risks.risks, kritisch: d.e_risks.kritisch, hoch: d.e_risks.hoch, mittel: d.e_risks.mittel, gering: d.e_risks.gering, ohne_massnahme_ab_wert_10: d.e_risks.withoutAction, gemindert: d.e_risks.mitigated, wirksamkeit_offen: d.e_risks.effectivenessDue, ueberpruefung_ueberfaellig: d.e_risks.reviewOverdue, massnahmen_offen: d.e_risks.measuresOpen, massnahmen_ueberfaellig: d.e_risks.measuresOverdue },
    g_chancen: d.e_chances ? { chancen: d.e_chances.chances, genutzt: d.e_chances.used, in_behandlung: d.e_chances.inTreatment, ohne_massnahme: d.e_chances.withoutMeasure, wirksamkeit_offen: d.e_chances.effectivenessDue, ueberpruefung_ueberfaellig: d.e_chances.reviewOverdue, massnahmen_offen: d.e_chances.measuresOpen, massnahmen_ueberfaellig: d.e_chances.measuresOverdue } : { chancen: d.e_risks.chances },
    zusatz_puls_check: pulsePayload(d),
    h_verbesserung: { shopfloor_punkte_geschlossen: d.f_improvement.sfmClosed, shopfloor_punkte_offen: d.f_improvement.sfmOpen, projekte_abgeschlossen: d.f_improvement.projectsDone, projekte_aktiv: d.f_improvement.projectsActive },
  };
}

/** Puls-Check für die KI: nur Zähler und auffällige Fragen (Mittelwert, n, Bereich) – nie Einzelantworten */
function pulsePayload(d: ReviewData) {
  const o = pulseOverview(d.g_pulse?.rounds ?? [], { from: d.period.from, to: d.period.to, dept: 'all' });
  return {
    runden: o.rounds, mit_auswertung: o.usable, zu_wenig_beteiligung: o.excluded.filter((x) => x.reason === 'runde').length,
    auffaellig: o.series.filter((x) => x.flags.length).map((x) => ({ frage: x.text, bereich: x.deptCode ? x.department : 'ohne Bereich', mittelwert: x.last.mean, n: x.last.n, veraenderung: x.delta })),
  };
}

const fmtD = (iso: string) => iso.split('-').reverse().join('.');
const pl = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Deutsche Schreibweise (3,8) – die Zahlenprüfung kennt beide Schreibweisen */
const de = (x: number | null) => (x === null ? '–' : x.toLocaleString('de-AT', { maximumFractionDigits: 1 }));
const trend = (dp: number | null) => (dp === null ? '' : dp === 0 ? ', unverändert zur Vorperiode' : `, ${dp > 0 ? '+' : ''}${dp} % zur Vorperiode`);

/** Regelbasierte Bewertung (immer verfügbar, rechnet nichts hinzu): Lage – Schwachstellen – Empfehlungen */
export function ruleSummary(d: ReviewData): string {
  const c = d.c3_process, k = d.c1_customer, n = d.c4_nc, r = d.e_risks, res = d.d_resources;
  const p1 = [
    `Im Zeitraum ${fmtD(d.period.from)} bis ${fmtD(d.period.to)} wurden ${pl(k.complaints, 'Kundenreklamation', 'Kundenreklamationen')}${trend(k.deltaPct)} und ${pl(c.internal, 'interne Fehlermeldung', 'interne Fehlermeldungen')}${trend(c.deltaPct)} erfasst.`,
    c.topTypes.length ? `Häufigste Fehlerart ist „${c.topTypes[0].name}“ (${c.topTypes[0].n}).` : '',
    c.checks ? `An der Maschine wurden ${c.checks} Prüfungen erfasst, davon ${c.checksNio} n.i.O. (${de(c.nioRatePct)} %).` : 'An der Maschine wurden keine Prüfergebnisse erfasst.',
    d.c6_audits.count ? `${pl(d.c6_audits.count, 'Audit', 'Audits')} mit ${d.c6_audits.avgFulfilmentPct ?? '–'} % mittlerem Erfüllungsgrad, ${d.c6_audits.major} Haupt- und ${d.c6_audits.minor} Nebenabweichungen.` : 'Im Zeitraum wurde kein Audit abgeschlossen.',
    res.trainingQuotaPct !== null ? `Pflichtqualifikationen sind zu ${de(res.trainingQuotaPct)} % gültig.` : '',
  ].filter(Boolean).join(' ');
  const weak: string[] = [];
  if (n.measuresOverdue) weak.push(`${pl(n.measuresOverdue, 'Korrekturmaßnahme ist', 'Korrekturmaßnahmen sind')} überfällig (${n.measuresOpen} offen).`);
  if (d.a_previous.open.length) weak.push(`Aus der letzten Managementbewertung ${d.a_previous.open.length === 1 ? 'ist' : 'sind'} ${d.a_previous.open.length} von ${d.a_previous.decisions} Beschlüssen offen.`);
  if (r.withoutAction) weak.push(`${pl(r.withoutAction, 'Risiko', 'Risiken')} mit Risikowert ab 10 ${r.withoutAction === 1 ? 'hat' : 'haben'} keine Maßnahme.`);
  if (r.kritisch) weak.push(`${r.kritisch} ${r.kritisch === 1 ? 'Risiko ist' : 'Risiken sind'} kritisch bewertet.`);
  if (d.c7_suppliers.worst.length) weak.push(`Auffälligster Lieferant: ${d.c7_suppliers.worst[0].name} mit ${d.c7_suppliers.worst[0].n} von ${d.c7_suppliers.worst[0].total} Prüfaufträgen n.i.O.`);
  if (res.machinesBlocked) weak.push(`${pl(res.machinesBlocked, 'Maschine ist', 'Maschinen sind')} gesperrt, ${res.maintenanceDue} Prüfungen/Wartungen fällig.`);
  if (res.trainingMissing) weak.push(`${res.trainingMissing} Pflichtqualifikationen fehlen oder sind abgelaufen${res.bottlenecks ? `, ${res.bottlenecks} Qualifikationsengpässe` : ''}.`);
  if (d.c5_monitoring.gaugesBlocked) weak.push(`${pl(d.c5_monitoring.gaugesBlocked, 'Prüfmittel ist', 'Prüfmittel sind')} gesperrt.`);
  const pulse = pulseOverview(d.g_pulse?.rounds ?? [], { from: d.period.from, to: d.period.to, dept: 'all' }).series.filter((x) => x.flags.length);
  if (pulse.length) weak.push(`Puls-Check auffällig: ${pulse.slice(0, 2).map((x) => `„${x.text}“ (${x.deptCode ? x.department : 'ohne Bereich'}) Ø ${meanText(x.last.mean)}, n = ${x.last.n}`).join('; ')}.`);
  if (d.e_chances && (d.e_chances.measuresOverdue || d.e_chances.withoutMeasure)) weak.push(`Bei den Chancen ${d.e_chances.measuresOverdue ? `${pl(d.e_chances.measuresOverdue, 'Maßnahme ist', 'Maßnahmen sind')} überfällig` : ''}${d.e_chances.measuresOverdue && d.e_chances.withoutMeasure ? ', ' : ''}${d.e_chances.withoutMeasure ? `${pl(d.e_chances.withoutMeasure, 'Chance hat', 'Chancen haben')} noch keine Maßnahme` : ''}.`);
  if (d.c6_audits.openFindings) weak.push(`${d.c6_audits.openFindings} Abweichungen aus Audits sind nicht geschlossen.`);
  const p2 = weak.length ? weak.join(' ') : 'In den erfassten Kennzahlen gibt es keine kritischen Abweichungen.';
  const rec: string[] = [];
  if (n.measuresOverdue) rec.push(`Überfällige Korrekturmaßnahmen (${n.measuresOverdue}) mit neuen Terminen versehen und im Shopfloor-Meeting wöchentlich verfolgen.`);
  if (c.topTypes.length && c.topTypes[0].n >= 3) rec.push(`Für „${c.topTypes[0].name}“ (${c.topTypes[0].n} Meldungen) eine Ursachenanalyse (5-Warum/Ishikawa) mit Verantwortlichem beauftragen.`);
  if (r.withoutAction) rec.push(`${r.withoutAction === 1 ? 'Für das Risiko' : `Für die ${r.withoutAction} Risiken`} ab Risikowert 10 ohne Maßnahme (${r.withoutAction}) bis zur nächsten Leitungsrunde Maßnahmen oder eine begründete Akzeptanz festlegen.`);
  if (d.c7_suppliers.worst.length) rec.push(`Lieferantengespräch mit ${d.c7_suppliers.worst[0].name} führen und eine 8D-Stellungnahme anfordern (${d.c7_suppliers.worst[0].n} n.i.O.).`);
  if (res.trainingMissing) rec.push(`Fehlende Pflichtqualifikationen (${res.trainingMissing}) im Schulungs-Planer terminieren${res.bottlenecks ? ' und Engpässe durch zusätzliche Freigaben abbauen' : ''}.`);
  if (res.machinesBlocked || d.c5_monitoring.gaugesBlocked) rec.push(`Gesperrte Anlagen und Prüfmittel (${res.machinesBlocked + d.c5_monitoring.gaugesBlocked}) priorisiert instand setzen bzw. prüfen lassen.`);
  if (pulse.length) rec.push(`Ursachen für die auffälligen Puls-Check-Fragen (${pulse.length}) im Gespräch mit dem Bereich klären und Maßnahmen festlegen.`);
  if (d.a_previous.open.length) rec.push(`Offene Beschlüsse der letzten Bewertung (${d.a_previous.open.length}) abschließen oder mit Begründung neu terminieren.`);
  if (!rec.length) rec.push('Kennzahlen weiter monatlich beobachten; Qualitätsziele für das nächste Jahr festlegen.');
  const p3 = rec.slice(0, 5).map((t, i) => `${i + 1}. ${t}`).join('\n');
  return [p1, p2, p3].join('\n\n');
}

export const reviewYears = (d: ReviewData) => [...new Set([d.period.from, d.period.to, d.prev.from, d.prev.to].map((x) => Number(x.slice(0, 4))))];
export const reviewNr = (year: number) => `MB-${year}`;
/** Darf freigegeben werden? (Poka-Yoke) */
export function signBlockers(r: ManagementReview): string[] {
  const out: string[] = [];
  if (r.status === 'freigegeben') out.push('Bereits freigegeben');
  if (r.aiSummary.trim().length < 80) out.push('Bewertung (KI-Vorschlag prüfen & übernehmen oder selbst schreiben)');
  if (r.feedback.trim().length < 20) out.push('Stellungnahme der Geschäftsführung (mind. 20 Zeichen)');
  if (!r.decisions.length) out.push('Mindestens ein Beschluss (ISO 9001 9.3.3: Verbesserung, Änderung oder Ressourcen)');
  if (r.decisions.some((d) => !d.owner.trim() || !d.due)) out.push('Jeder Beschluss braucht Verantwortlichen und Termin');
  return out;
}
export const measuresOfReview = (s: Pick<AppState, 'measures' | 'cloudMeasures'>, id: string) => allMeasures(s).filter((m) => m.refType === 'review' && m.refId === id);
export { measuresOf as riskMeasures };
