// „Meine Aufgaben“ – die persönliche OPL: sammelt alles, wofür eine Person verantwortlich ist, aus allen Modulen.
import { EVENT_LABEL, type AppState } from '../types';
import { measureState } from './store';
import { PERSON } from './pruefStore';
import { isOpen, nextStep, ruleOf } from './pruefLogic';
import { locFor } from './masterData';
import { featureOn } from './featureLogic';
import { daysBetween, todayISO } from './util';
import { currentName, displayName } from './auth';
import { personKey, personOptions } from './people';
import { mustRead, openRev, readDue, readStats, reviewDays, validRev } from './dokLogic';
import { assetAmpel, assetBase } from './assetLogic';
import { allMeasures } from './measureSource';
import { dueVerifications } from './measureVerifyLogic';
import { SOURCE_AREA, type OwnerRef } from './loadLogic';
import { FIRST_REVIEW_FLAG, personDepts, reviewTasks } from './firstReviewLogic';

/** Angemeldete Person (Fallback für Altdaten: aus Rolle/Abteilung) */
export const defaultMe = (s: AppState) => currentName() ?? (s.role === 'leitung' ? 'QM-Leitung' : PERSON[s.dept ?? 'QS'] ?? 'QS');

/** Personen werden über den Namen vor der Klammer erkannt („A. Beispiel (QS)“ = „A. Beispiel (QM)“) – eine Definition in dokLogic/people. */
export { personKey };

export type TaskSource = 'Maßnahme' | 'Shopfloor' | 'Audit' | 'Termin' | '8D' | 'Prüfauftrag' | 'Feststellung' | 'Projekt' | 'Dokument' | 'Anlage' | 'Prüfmittel' | 'Schulung' | 'Wirksamkeit' | 'Erstprüfung';
export interface Task {
  id: string; source: TaskSource; origin: string; title: string; sub: string; due: string; to: string; done: boolean; doneAt?: string | null;
  /** Vorgang, zu dem die Aufgabe gehört: gleiche `ref` zählen in den Zählwerten einmal (z. B. Audit als Leitung + Termin mit Audit-Bezug) */
  ref?: string;
  /** direkte Erledigung aus der Liste */
  action?: { kind: 'measure' | 'sofort' | 'event' | 'ptask' | 'pms' | 'dokread'; id: string; pid?: string };
}

/**
 * Personen für „Meine Aufgaben“ (Auswahl „Aufgaben von …“, Team-Übersicht): Benutzer und Mitarbeitende (eine Quelle, src/lib/people.ts)
 * plus Namen, die nur noch an offenen Aufgaben hängen (Freitext, ausgeschieden) – damit niemand mit offenen Aufgaben verloren geht.
 * Abgeschlossene Altdaten, feste Demo-Listen und Platzhalter erscheinen nicht mehr.
 */
export function allPeople(s: AppState): string[] {
  const open = openOwners(s).map((o) => o.name);
  const byKey = new Map<string, string>(personOptions(s).map((p) => [p.key, p.name]));
  // Schreibweise aus der Personenliste hat Vorrang; nur unbekannte Namen offener Aufgaben kommen dazu
  open.forEach((n) => { const k = personKey(n); const cur = byKey.get(k); if (!cur) byKey.set(k, n.trim()); });
  return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b, 'de'));
}

/**
 * Alle Verantwortlichen offener Einträge mit Bereich und Sprungziel (eine Quelle für „Aufgaben von …“ und die Prüfung „Unzugeordnet / Schreibweise“).
 * Externe („extern …“) und leere Namen fehlen.
 */
export function openOwners(s: AppState): OwnerRef[] {
  const out: OwnerRef[] = [];
  const add = (name: string | null | undefined, area: OwnerRef['area'], label: string, to: string) => { if (name && name.trim() && !/^extern/i.test(name)) out.push({ name: name.trim(), area, label, to }); };
  allMeasures(s).filter((m) => !m.done).forEach((m) => { const o = measureOrigin(s, m.refType, m.refId); add(m.owner, 'capa', `${o.o}: ${m.title}`, o.to); });
  s.sfmPoints.filter((p) => !p.closedAt).forEach((p) => {
    if (!p.sofortDone) add(p.sofortOwner, 'sfm', `${p.nr}: Sofortmaßnahme`, `/sfm/${p.id}`);
    if (!p.measureId) add(p.langOwner, 'sfm', `${p.nr}: Langfristmaßnahme`, `/sfm/${p.id}`);
  });
  s.audits.filter((a) => a.status !== 'abgeschlossen').forEach((a) => add(a.lead, 'audit', `${a.nr}: Auditleitung`, `/audit/${a.id}`));
  s.auditEvents.filter((e) => !e.done).forEach((e) => add(e.owner, 'termine', `${EVENT_LABEL[e.type]}: ${e.title}`, '/termine'));
  s.reports.filter((r) => r.status !== 'freigegeben').forEach((r) => add(r.d1Leader, '8d', `${r.nr}: Teamleitung`, `/8d/${r.id}`));
  (s.dokumente ?? []).filter((d) => !d.withdrawnAt).forEach((d) => add(d.owner, 'dokumente', `${d.nr}: Verantwortung`, `/dokumente/${d.id}`));
  (s.projects ?? []).filter((p) => p.status === 'aktiv' || p.status === 'entwurf' || p.status === 'pausiert').forEach((p) => {
    add(p.lead, 'projekte', `${p.nr}: Projektleitung`, `/projekte/${p.id}`);
    p.tasks.filter((t) => !t.doneAt).forEach((t) => add(t.owner, 'projekte', `${p.nr} · ${t.nr}: ${t.title}`, `/projekte/${p.id}/plan`));
    p.milestones.filter((m) => !m.doneAt).forEach((m) => add(m.owner, 'projekte', `${p.nr} · Meilenstein ${m.name}`, `/projekte/${p.id}/plan`));
  });
  (s.assets ?? []).filter((a) => a.active).forEach((a) => add(a.owner, a.kind === 'pruefmittel' ? 'pruefmittel' : 'anlagen', `${a.nr}: ${a.name}`, `${assetBase(a.kind)}/${a.id}`));
  (s.risks ?? []).filter((r) => r.active).forEach((r) => add(r.owner, 'risiken', `${r.nr}: Risikoverantwortung`, `/risiken/matrix/${r.id}`));
  return out;
}

/** Herkunft einer Maßnahme (Nummer/Name und Sprungziel) – auch für die globale Suche */
export function measureOrigin(s: AppState, refType: string, refId: string): { o: string; to: string } {
  if (refType === 'analysis') { const a = s.analyses.find((x) => x.id === refId); return { o: a?.nr ?? 'Analyse', to: a ? `/analyse/${a.id}` : '/analyse' }; }
  if (refType === '8d') { const r = s.reports.find((x) => x.id === refId); return { o: r?.nr ?? '8D', to: r ? `/8d/${r.id}` : '/8d' }; }
  if (refType === 'sfm') { const p = s.sfmPoints.find((x) => x.id === refId); return { o: p?.nr ?? 'Shopfloor', to: p ? `/sfm/${p.id}` : '/sfm' }; }
  if (refType === 'audit') { const a = s.audits.find((x) => x.id === refId); return { o: a?.nr ?? 'Audit', to: a ? `/audit/${a.id}` : '/audit' }; }
  if (refType === 'pareto') return { o: `Pareto ${refId}`, to: `/pareto/${refId}` };
  if (refType === 'workshop') { const x = (s.liveSessions ?? []).find((y) => y.id === refId); return { o: x?.nr ?? 'Workshop', to: '/live' }; }
  if (refType === 'lieferant') { const x = (s.suppliers ?? []).find((y) => y.id === refId); return { o: x?.name ?? 'Lieferant', to: x ? `/lieferanten/${x.id}` : '/lieferanten' }; }
  if (refType === 'risiko') { const r = (s.risks ?? []).find((x) => x.id === refId); return { o: r?.nr ?? 'Risiko', to: r ? `/risiken/matrix/${r.id}` : '/risiken' }; }
  if (refType === 'review') { const r = (s.reviews ?? []).find((x) => x.id === refId); return { o: r?.nr ?? 'Managementbewertung', to: r ? `/managementbewertung/${r.id}` : '/managementbewertung' }; }
  const f = s.fmea.find((x) => x.id === refId);
  return { o: f ? `FMEA ${f.nr}` : 'FMEA', to: f ? `/fmea/${f.docId}/s6` : '/fmea' };
}

/**
 * `includeOff`: auch Aufgaben aus Modulen, die die Firma ausgeschaltet hat (nur zum Zählen für den Hinweis „n Aufgaben aus ausgeschalteten Modulen“).
 * Sonst bleiben ausgeschaltete Module (z. B. Prüf-Routing/Wareneingang, Projekte) vollständig draußen.
 */
/** Weitere Aufgabenquellen mit eigenem Store (z. B. Lieferanten-8D, Paket 5.1b): sie laufen unter einer bestehenden Quelle und zählen wie alle anderen */
export interface TaskProviderCtx { s: AppState; mine: (n?: string | null) => boolean; withDone: boolean; today: string }
const providers: ((c: TaskProviderCtx) => Task[])[] = [];
export const registerTaskProvider = (f: (c: TaskProviderCtx) => Task[]) => { providers.push(f); };

export function tasksFor(s: AppState, person: string, withDone = false, includeOff = false): Task[] {
  const k = personKey(person);
  const mine = (n?: string | null) => !!n && personKey(n) === k;
  const out: Task[] = [];
  const originOf = (refType: string, refId: string) => measureOrigin(s, refType, refId);
  // 1) Maßnahmen aus allen Quellen (8D D5/D7, FMEA, Pareto, Shopfloor-Langfrist, Audit)
  allMeasures(s).filter((m) => mine(m.owner) && (withDone || !m.done)).forEach((m) => {
    const o = originOf(m.refType, m.refId);
    out.push({ id: 'm' + m.id, source: m.refType === 'audit' ? 'Feststellung' : 'Maßnahme', origin: `${m.phase} · ${o.o}`, title: m.title, sub: m.done ? 'erledigt' : '', due: m.due, to: o.to, done: m.done, doneAt: m.doneAt, action: { kind: 'measure', id: m.id } });
  });
  // 1b) Zeitversetzte Wirksamkeitsprüfung: Maßnahme erledigt, Termin erreicht, noch kein Ergebnis (wie notify_due_verifications)
  dueVerifications(allMeasures(s), todayISO()).filter((m) => mine(m.owner)).forEach((m) => {
    const o = originOf(m.refType, m.refId);
    out.push({ id: 'v' + m.id, source: 'Wirksamkeit', origin: `${m.phase} · ${o.o}`, title: `Wirksamkeit prüfen: ${m.title}`, sub: 'Maßnahme umgesetzt – wirksam oder nicht wirksam?', due: m.verifyDue ?? '', to: '/capa', done: false });
  });
  // 2) Shopfloor-Sofortmaßnahmen
  s.sfmPoints.filter((p) => !p.closedAt && mine(p.sofortOwner) && p.sofort.trim() && (withDone || !p.sofortDone)).forEach((p) => {
    out.push({ id: 's' + p.id, source: 'Shopfloor', origin: `Sofortmaßnahme · ${p.nr}`, title: p.sofort, sub: p.title, due: p.sofortDue, to: `/sfm/${p.id}`, done: p.sofortDone, action: { kind: 'sofort', id: p.id } });
  });
  // 3) Audits als leitender Auditor
  s.audits.filter((a) => mine(a.lead) && a.status !== 'abgeschlossen').forEach((a) => {
    out.push({ id: 'a' + a.id, source: 'Audit', origin: a.nr, title: a.title, sub: a.status === 'geplant' ? 'Audit vorbereiten & durchführen' : a.status === 'durchfuehrung' ? 'Checkliste fertigstellen, Bericht einreichen' : 'Bericht wartet auf Freigabe', due: a.date, to: `/audit/${a.id}`, done: false, ref: 'audit:' + a.id });
  });
  // 4) Termine (Rezertifizierung, Kundenaudit, Reklamationsfristen …)
  s.auditEvents.filter((e) => mine(e.owner) && (withDone || !e.done)).forEach((e) => {
    out.push({ id: 'e' + e.id, source: 'Termin', origin: EVENT_LABEL[e.type], title: e.title, sub: e.note, due: e.date, to: e.reportId ? `/8d/${e.reportId}` : e.auditId ? `/audit/${e.auditId}` : e.type === 'managementreview' ? '/managementbewertung' : '/termine', done: e.done, action: { kind: 'event', id: e.id }, ref: e.auditId ? 'audit:' + e.auditId : undefined });
  });
  // 5a) Projekte: Arbeitspakete und Meilensteine
  (s.projects ?? []).filter((p) => p.status === 'aktiv').forEach((p) => {
    p.tasks.filter((t) => mine(t.owner) && (withDone || !t.doneAt)).forEach((t) => out.push({ id: 'pt' + t.id, source: 'Projekt', origin: `${p.nr} · ${t.nr}`, title: t.title, sub: `${p.title}${t.doneAt ? '' : ` · ${t.progress} %`}`, due: t.end, to: `/projekte/${p.id}/plan`, done: !!t.doneAt, doneAt: t.doneAt, action: { kind: 'ptask', id: t.id, pid: p.id } }));
    p.milestones.filter((m) => mine(m.owner) && (withDone || !m.doneAt)).forEach((m) => out.push({ id: 'pm' + m.id, source: 'Projekt', origin: `${p.nr} · Meilenstein`, title: `◆ ${m.name}`, sub: p.title, due: m.due, to: `/projekte/${p.id}/plan`, done: !!m.doneAt, doneAt: m.doneAt, action: { kind: 'pms', id: m.id, pid: p.id } }));
  });
  // 5) 8D als Teamleiter (offen)
  s.reports.filter((r) => mine(r.d1Leader) && r.status !== 'freigegeben').forEach((r) => {
    out.push({ id: 'r' + r.id, source: '8D', origin: r.nr, title: r.title || r.d2Problem.slice(0, 80) || r.nr, sub: r.status === 'in_pruefung' ? 'wartet auf Freigabe' : '8D bearbeiten', due: '', to: `/8d/${r.id}`, done: false });
  });
  // 5b) Paket 5.3a: Abteilungs-Erstprüfung – offene Fälle der eigenen Abteilung(en); das QM sieht zusätzlich die überfälligen (Eskalation)
  if (featureOn(s.features, FIRST_REVIEW_FLAG)) {
    const u = (s.users ?? []).find((x) => x.active && personKey(displayName(x)) === k);
    if (u) {
      const today = todayISO();
      const v = { qm: u.level === 'host' || u.level === 'admin' || u.level === 'freigabe', canEdit: u.level !== 'lesen' && u.level !== 'begrenzt', depts: personDepts(u.id, u.dept || null, s.personDepts, today) };
      reviewTasks(s.defects, v, true, today).forEach((t) => out.push({ id: 'er' + t.defectId, source: 'Erstprüfung', origin: t.nr, title: `Erstprüfen: ${t.title}`, sub: t.escalated ? 'Eskalation: Frist der Abteilung überschritten' : t.overdue ? 'Frist überschritten' : 'Interne Meldung zur Erstprüfung', due: t.due, to: t.to, done: false }));
    }
  }
  // 6) Prüfaufträge, deren nächster Schritt bei der Abteilung dieser Person liegt
  const dept = (s.users ?? []).find((u) => u.active && u.dept && personKey(displayName(u)) === k)?.dept || (Object.entries(PERSON) as [string, string][]).find(([, n]) => personKey(n) === k)?.[0];
  const lager = featureOn(s.features, 'pruef_lager');
  // ausgeschaltetes Prüf-Routing (Wareneingangsprüfung): keine Prüfaufträge in „Meine Aufgaben“
  if (dept && featureOn(s.features, 'pruef')) s.orders.filter((o) => isOpen(o) && nextStep(o, ruleOf(s.routingRules, o.cat), locFor(o.lagerort, s), lager).dept === dept).forEach((o) => {
    const st = nextStep(o, ruleOf(s.routingRules, o.cat), locFor(o.lagerort, s), lager);
    out.push({ id: 'o' + o.id, source: 'Prüfauftrag', origin: `${o.nr} · Kat. ${o.cat}`, title: o.article, sub: `${st.label} · ${o.supplier}`, due: o.due, to: `/pruef/${o.id}`, done: false });
  });
  // 7) Dokumente: Lesebestätigung der gültigen Fassung, fällige Überprüfung, eigener Entwurf
  (s.dokumente ?? []).forEach((d) => {
    const v = validRev(d);
    if (v && mustRead(s, d, person)) out.push({ id: 'dr' + d.id + v.rev, source: 'Dokument', origin: `${d.nr} · Rev. ${v.rev}`, title: `Lesen und bestätigen: ${d.title}`, sub: v.changeReason ? `Geändert: ${v.changeReason}` : 'Neue gültige Fassung', due: readDue(v), to: d.mode === 'pruefkarte' && v.card?.machine ? `/karten/${encodeURIComponent(v.card.machine)}` : `/dokumente/${d.id}`, done: false, action: { kind: 'dokread', id: d.id } });
    const rd = reviewDays(d);
    // AP 5b: überfällige Lesebestätigungen der Zielgruppe → Aufgabe für die verantwortliche Person (Unterweisung erfassen, nachfassen)
    if (v && mine(d.owner) && daysBetween(readDue(v), todayISO()) > 0) {
      const st = readStats(s, d); const miss = st.total - st.done;
      if (miss > 0) out.push({ id: 'do' + d.id + v.rev, source: 'Dokument', origin: `${d.nr} · Rev. ${v.rev}`, title: `${miss} ${miss === 1 ? 'Lesebestätigung' : 'Lesebestätigungen'} überfällig: ${d.title}`, sub: 'Unterweisung erfassen oder nachfassen', due: readDue(v), to: `/dokumente/${d.id}`, done: false });
    }
    if (v && mine(d.owner) && rd !== null && rd <= 30) out.push({ id: 'dv' + d.id, source: 'Dokument', origin: `${d.nr} · Überprüfung`, title: `Ist „${d.title}“ noch aktuell?`, sub: 'Überprüfen: unverändert gültig oder neue Revision', due: d.nextReview ?? '', to: `/dokumente/${d.id}`, done: false });
    const o = openRev(d);
    if (o?.status === 'entwurf' && mine(o.createdBy)) out.push({ id: 'de' + d.id + o.rev, source: 'Dokument', origin: `${d.nr} · Entwurf Rev. ${o.rev}`, title: `Entwurf fertigstellen: ${d.title}`, sub: 'Bearbeiten und zur Prüfung einreichen', due: '', to: `/dokumente/${d.id}/entwurf`, done: false });
  });
  // 9) Schulungen: als Trainer (durchführen / Teilnahme eintragen) und als Teilnehmer (Name „V. Nachname“)
  (s.trainingSessions ?? []).filter((x) => x.status === 'geplant').forEach((x) => {
    const k = (s.skills ?? []).find((y) => y.id === x.skillId);
    if (mine(x.trainer)) out.push({ id: 'st' + x.id, source: 'Schulung', origin: `${x.time} Uhr · ${x.location}`, title: `${x.date < todayISO() ? 'Teilnahme eintragen' : 'Schulung halten'}: ${k?.name ?? ''}`, sub: `${x.participants.length} Teilnehmer`, due: x.date, to: '/schulungen/planer', done: false });
    (s.employees ?? []).filter((e) => e.active && x.participants.includes(e.id) && mine(`${e.firstName.trim()[0]}. ${e.lastName.trim()}`)).forEach((e) => out.push({ id: `sp${x.id}${e.id}`, source: 'Schulung', origin: `${x.time} Uhr · ${x.location}`, title: `Schulung besuchen: ${k?.name ?? ''}`, sub: `Trainer ${x.trainer}`, due: x.date, to: '/schulungen/planer', done: false }));
  });
  // 8) Anlagen & Prüfmittel als Ansprechpartner intern: fällige Prüfung, Sperre (Defekt, n.i.O., nach Reparatur)
  (s.assets ?? []).filter((a) => a.active && mine(a.owner)).forEach((a) => {
    const amp = assetAmpel(a);
    if (a.locked) out.push({ id: 'al' + a.id, source: a.kind === 'pruefmittel' ? 'Prüfmittel' : 'Anlage', origin: `${a.nr} · gesperrt`, title: a.needsCheck ? `Prüfung nach Reparatur: ${a.name}` : `Defekt beheben: ${a.name}`, sub: a.lockReason, due: '', to: `${assetBase(a.kind)}/${a.id}`, done: false });
    else if (amp.ampel !== 'gruen' && a.nextDue) out.push({ id: 'ap' + a.id, source: a.kind === 'pruefmittel' ? 'Prüfmittel' : 'Anlage', origin: `${a.nr} · ${a.checkKind || 'Prüfung'}`, title: `${a.checkKind || 'Prüfung'} fällig: ${a.name}`, sub: amp.reason, due: a.nextDue, to: `${assetBase(a.kind)}/${a.id}/pruefungen`, done: false });
  });
  for (const p of providers) out.push(...p({ s, mine, withDone, today: todayISO() }));
  return includeOff ? out : out.filter((t) => featureOn(s.features, SOURCE_AREA[t.source]));
}

export type Bucket = 'ueberfaellig' | 'heute' | 'woche' | 'spaeter' | 'ohne' | 'erledigt';
export const BUCKET_LABEL: Record<Bucket, string> = { ueberfaellig: 'Überfällig', heute: 'Heute fällig', woche: 'Diese und nächste Woche', spaeter: 'Später', ohne: 'Ohne Frist', erledigt: 'Erledigt' };
export function bucketOf(t: Task, today = todayISO()): Bucket {
  if (t.done) return 'erledigt';
  if (!t.due) return 'ohne';
  if (t.due < today) return 'ueberfaellig';
  if (t.due === today) return 'heute';
  const days = Math.round((new Date(t.due + 'T00:00:00').getTime() - new Date(today + 'T00:00:00').getTime()) / 86400000);
  return days <= 14 ? 'woche' : 'spaeter';
}
export const overdueDays = (t: Task, today = todayISO()) => (t.due && t.due < today ? Math.round((new Date(today + 'T00:00:00').getTime() - new Date(t.due + 'T00:00:00').getTime()) / 86400000) : 0);
export { measureState };

/** Kalenderdatei (.ics) mit allen offenen Fristen – für Outlook/Handy-Kalender */
export function toIcs(person: string, tasks: Task[]): string {
  const esc = (x: string) => x.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const ev = tasks.filter((t) => t.due && !t.done).map((t) => [
    'BEGIN:VEVENT', `UID:${t.id}@allican`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${t.due.replace(/-/g, '')}`, `SUMMARY:${esc(`[${t.source}] ${t.title}`)}`, `DESCRIPTION:${esc(`${t.origin}${t.sub ? ' – ' + t.sub : ''} (ALL I CAN)`)}`, 'END:VEVENT',
  ].join('\r\n'));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ALL I CAN//QM//DE', `X-WR-CALNAME:${esc('Aufgaben ' + person)}`, ...ev, 'END:VCALENDAR'].join('\r\n');
}
