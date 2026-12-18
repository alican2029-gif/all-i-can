// Audit-Logik: Bewertung, Auditprogramm (Abdeckung über die Jahre), Nachweise aus der App, Feststellungs-Entwürfe, Termine.
import { RATING_LABEL, type AppState, type AuditAnswer, type AuditFinding, type AuditQuestion, type FindingKind, type MapProcess, type QAudit, type Status } from '../types';
import { isApHigh, withRule } from './fmeaLogic';
import { allSystemRefs, CHAPTERS } from './auditCatalog';
import { measureState } from './store';
import { isOpen, isOverdue } from './pruefLogic';
import { sfmDue } from './sfmLogic';
import { todayISO } from './util';
import { allMeasures } from './measureSource';
import { answersPct, isSupplierAudit } from './supplierAudit';

export const POINTS: Record<string, number> = { ok: 10, vp: 8, neben: 4, haupt: 0 };
export const AUDIT_AMPEL: Record<QAudit['status'], Status> = { geplant: 'offen', durchfuehrung: 'in_arbeit', bericht: 'in_pruefung', abgeschlossen: 'freigegeben' };
export const yearOf = (a: Pick<QAudit, 'date'>) => Number(a.date.slice(0, 4));

export function score(a: QAudit) {
  const total = a.questions.length;
  const rated = a.questions.filter((q) => a.answers[q.id]?.rating).length;
  // gleiche Formel wie supplier_audit_results in der Datenbank (AP 3e)
  const pct = answersPct(a.questions, a.answers);
  const n = (k: FindingKind) => a.findings.filter((f) => f.kind === k).length;
  const grade = pct === null ? '–' : pct >= 90 ? 'A' : pct >= 80 ? 'B' : 'C';
  const weight = a.findings.reduce((s, f) => s + (f.defectClass === 'A' ? 10 : f.defectClass === 'B' ? 5 : f.defectClass === 'C' ? 1 : 0), 0);
  return { total, rated, pct, grade, haupt: n('haupt'), neben: n('neben'), vp: n('vp'), positiv: n('positiv'), defectPointsPerPart: a.sample ? Math.round((weight / a.sample) * 100) / 100 : null };
}
export const GRADE_TEXT: Record<string, string> = { A: 'A – qualitätsfähig (≥ 90 %)', B: 'B – bedingt qualitätsfähig (80–89 %)', C: 'C – nicht qualitätsfähig (< 80 %)', '–': 'noch nicht bewertet' };

/** Was fehlt noch bis zum Bericht? (Poka-Yoke) */
export function reportBlockers(a: QAudit): string[] {
  const out: string[] = [];
  const open = a.questions.filter((q) => !a.answers[q.id]?.rating).length;
  if ((a.kind !== 'extern' || isSupplierAudit(a)) && open) out.push(`${open} Frage${open === 1 ? '' : 'n'} noch nicht bewertet`);
  const noEvidence = a.questions.filter((q) => ['neben', 'haupt'].includes(a.answers[q.id]?.rating ?? '') && !a.answers[q.id]?.evidence.trim()).length;
  if (noEvidence) out.push(`${noEvidence} Abweichung${noEvidence === 1 ? '' : 'en'} ohne Nachweis (was wurde gesehen?)`);
  a.findings.filter((f) => f.kind === 'haupt' || f.kind === 'neben').forEach((f) => {
    if (!f.text.trim()) out.push(`${f.nr}: Feststellungstext fehlt`);
    else if (!f.measureId && (!f.measure.trim() || !f.owner.trim() || !f.due)) out.push(`${f.nr}: Maßnahme, Verantwortlicher und Frist fehlen`);
  });
  if (!a.summary.trim()) out.push('Gesamtbewertung / Zusammenfassung fehlt');
  return out;
}

// ---- Auditprogramm: Abdeckung über die Jahre ------------------------------------------------------
export type Cell = { state: 'done' | 'planned' | ''; audits: QAudit[] };
const covers = (a: QAudit, ref: string) => a.chapters.some((c) => ref === c || ref.startsWith(c + '.')) || a.questions.some((q) => q.ref === ref && a.answers[q.id]?.rating && a.answers[q.id].rating !== 'na');

const LANE: Record<MapProcess['type'], number> = { fuehrung: 0, kern: 1, unterstuetzung: 2 };
/** Aktive Prozesse der Landkarte in Kartenreihenfolge – die einzige Quelle für Prozessaudits (Paket 3c) */
export const auditableProcs = (procs: MapProcess[] = []) => procs.filter((p) => p.active).sort((a, b) => LANE[a.type] - LANE[b.type] || a.order - b.order || a.name.localeCompare(b.name, 'de'));
/** Prozess eines Audits in der Landkarte (auch stillgelegt) */
export const procOfAudit = (a: QAudit, procs: MapProcess[] = []) => (a.processId ? procs.find((p) => p.id === a.processId) : undefined);
/** Audit gehört zu keinem aktiven Prozess der Landkarte mehr (Altdaten oder stillgelegter Prozess) → grau, ohne Lücke */
export const auditOrphan = (a: QAudit, procs: MapProcess[] = []) => a.kind === 'prozess' && !procOfAudit(a, procs)?.active;

type Row = { key: string; label: string; orphan: boolean; match: (a: QAudit) => boolean };
export function coverage(audits: QAudit[], years: number[], kind: 'system' | 'prozess' | 'produkt', productGroups: string[] = [], procs: MapProcess[] = []) {
  const rel = audits.filter((a) => (kind === 'system' ? a.kind === 'system' || (a.kind === 'extern' && a.chapters.length) : a.kind === kind));
  let rows: Row[];
  if (kind === 'system') rows = allSystemRefs().map((r) => ({ key: r, label: r, orphan: false, match: (a) => covers(a, r) }));
  else if (kind === 'produkt') rows = productGroups.map((g) => ({ key: g, label: g, orphan: false, match: (a) => a.productGroup === g }));
  else {
    rows = auditableProcs(procs).map((p) => ({ key: p.id, label: p.name, orphan: false, match: (a) => a.processId === p.id }));
    // Verwaiste Audits nach stillgelegtem Prozess bzw. Namens-Snapshot gruppieren
    const seen = new Set<string>();
    rel.filter((a) => auditOrphan(a, procs)).forEach((a) => {
      const p = procOfAudit(a, procs);
      const key = p ? `alt:${p.id}` : `alt:${(a.process ?? a.scope ?? '').toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({ key, label: p?.name ?? a.process ?? (a.scope || '(ohne Prozess)'), orphan: true, match: (x) => auditOrphan(x, procs) && (p ? x.processId === p.id : !procOfAudit(x, procs) && (x.process ?? x.scope ?? '').toLowerCase() === key.slice(4)) });
    });
  }
  const thisYear = new Date().getFullYear();
  return rows.map((r) => {
    const cells: Record<number, Cell> = {};
    years.forEach((y) => {
      const list = rel.filter((a) => yearOf(a) === y && r.match(a));
      cells[y] = { state: list.some((a) => a.status === 'abgeschlossen' || a.status === 'bericht') ? 'done' : list.length ? 'planned' : '', audits: list };
    });
    // Zertifizierungszyklus 3 Jahre: in den letzten drei Jahren (inkl. laufendes) mindestens einmal auditiert oder geplant?
    const cycle = [thisYear - 2, thisYear - 1, thisYear].some((y) => rel.some((a) => yearOf(a) === y && r.match(a)));
    const nextPlanned = rel.some((a) => yearOf(a) >= thisYear && a.status !== 'abgeschlossen' && r.match(a));
    return { row: r.key, label: r.label, orphan: r.orphan, chapter: kind === 'system' ? r.key.split('.')[0] : '', cells, gap: !r.orphan && !cycle && !nextPlanned };
  });
}
export const chapterTitle = (ch: string) => CHAPTERS.find((c) => c.ch === ch)?.title ?? ch;

// ---- Nachweise aus der App je Normkapitel (Vorbereitung & Beleg) ------------------------------------
export function evidenceFor(ref: string, s: AppState): string[] {
  const today = todayISO();
  const ch = ref.split('.')[0];
  const out: string[] = [];
  const openM = allMeasures(s).filter((m) => !m.done);
  const lateM = openM.filter((m) => measureState(m, today).overdue);
  if (ref.startsWith('10.2') || ref === 'P15') {
    out.push(`${s.reports.length} 8D-Reports, davon ${s.reports.filter((r) => r.status === 'freigegeben').length} freigegeben`);
    out.push(`${openM.length} offene Maßnahmen im Cockpit, davon ${lateM.length} überfällig`);
  }
  if (ref.startsWith('10.1') || ref === 'P14' || ref === '7.4') {
    const op = s.sfmPoints.filter((p) => !p.closedAt);
    out.push(`Shopfloor-OPL: ${op.length} offene Punkte, ${op.filter((p) => sfmDue(p, s.measures).late).length} überfällig, ${s.sfmMeetings.filter((m) => m.closedAt).length} Meeting-Protokolle`);
  }
  if (ref.startsWith('6.1') || ref === 'P9') {
    const hi = withRule(s.fmea, s.fmeaDocs).filter(isApHigh);
    out.push(`FMEA: ${s.fmea.length} Fehlerketten, ${hi.length} mit Aufgabenpriorität hoch, davon ${hi.filter((f) => !f.measure.trim()).length} ohne Maßnahme`);
    out.push(`${s.fmeaDocs.filter((d) => d.status === 'freigegeben').length} von ${s.fmeaDocs.length} FMEA freigegeben`);
  }
  if (ref.startsWith('8.4') || ref.startsWith('8.4.2')) {
    const fin = s.orders.filter((o) => o.result);
    out.push(`Wareneingang: ${fin.length} Prüfentscheidungen, n.i.O.-Quote ${fin.length ? Math.round((fin.filter((o) => o.result === 'nio').length / fin.length) * 100) : 0} %`);
    out.push(`${s.orders.filter((o) => isOpen(o)).length} offene Prüfaufträge, ${s.orders.filter((o) => isOverdue(o, today)).length} überfällig`);
  }
  if (ref.startsWith('8.7') || ref === 'P10') {
    out.push(`${s.defects.filter((d) => d.blocked).length} Meldungen mit Sofort-Sperre, ${s.defects.filter((d) => d.status === 'offen').length} noch ohne Analyse`);
  }
  if (ref.startsWith('9.1.2') || ref.startsWith('5.1.2') || ref.startsWith('8.5.5')) {
    const rk = s.defects.filter((d) => d.origin === 'reklamation');
    out.push(`${rk.length} Kundenreklamationen erfasst (${rk.filter((d) => d.createdAt.slice(0, 10) >= `${new Date().getFullYear()}-01-01`).length} im laufenden Jahr)`);
  }
  if (ref.startsWith('9.1.3')) out.push(`Produkt-Pareto: ${s.paretoReleases.length} freigegebene Quartalsauswertungen`);
  if (ref.startsWith('8.6') || ref.startsWith('7.1.5') || ref === 'P6' || ref === 'PA2') out.push(`${s.protocols.length} Maßprotokolle, davon ${s.protocols.filter((p) => p.status === 'freigegeben').length} abgeschlossen`);
  if (ref.startsWith('9.2')) out.push(`${s.audits.filter((a) => a.kind !== 'extern').length} interne Audits im Programm, ${s.audits.filter((a) => a.status === 'abgeschlossen').length} abgeschlossen`);
  if (ch === '4' || ch === '5') {
    if (ref === '5.1.1') out.push(`Qualitätskultur-Indikator: ${s.defects.filter((d) => d.reporterRole === 'melder').length} Meldungen direkt aus der Produktion, ${s.sfmPoints.length} Shopfloor-Punkte eingebracht`);
  }
  return out;
}

/** Feststellungen aus früheren Audits zum selben Kapitel / zur selben Frage */
export function previousFindings(audits: QAudit[], ref: string, excludeId: string): { audit: QAudit; f: AuditFinding }[] {
  return audits.filter((a) => a.id !== excludeId).flatMap((a) => a.findings.filter((f) => f.ref === ref && f.kind !== 'positiv').map((f) => ({ audit: a, f }))).sort((x, y) => y.audit.date.localeCompare(x.audit.date)).slice(0, 3);
}

/** Entwurf eines Feststellungstexts nach dem Schema Forderung – Nachweis – Abweichung (KI-Vorschlag) */
export function findingDraft(q: AuditQuestion, ans: AuditAnswer): string {
  const r = ans.rating;
  if (!r || r === 'ok' || r === 'na') return '';
  const sight = ans.evidence.trim() ? `Gesehen: ${ans.evidence.trim()}.` : 'Nachweis: (bitte ergänzen – Dokument, Datensatz, Beobachtung).';
  const obs = ans.note.trim() ? ` ${ans.note.trim().replace(/\.?$/, '.')}` : '';
  const head = r === 'vp' ? `Verbesserungspotenzial zu ${q.ref}` : `${RATING_LABEL[r]} zu ${q.ref}`;
  const verdict = r === 'vp' ? 'grundsätzlich erfüllt, aber verbesserungsfähig' : r === 'haupt' ? 'nicht erfüllt (systematisch bzw. mit Risiko für Produkt oder Kunde)' : 'im geprüften Fall nicht erfüllt';
  return `${head} – Prüffrage „${q.text}“ ${verdict}. ${sight}${obs}`.replace(/\s+/g, ' ').trim();
}

/** Ursachen-/Maßnahmen-Vorschlag je Bewertung (KI-Vorschlag) */
export function measureDraft(q: AuditQuestion, kind: FindingKind): { cause: string; measure: string } {
  if (kind === 'vp') return { cause: '', measure: `Verbesserung prüfen: ${q.hint.split('.')[0]}.` };
  return { cause: 'Ursache im Gespräch mit dem Prozessverantwortlichen klären (5-Why) – Regelung fehlt, ist unbekannt oder wird nicht gelebt?', measure: `Regelung zu ${q.ref} festlegen bzw. anpassen, betroffene Mitarbeiter unterweisen und Umsetzung nach 4 Wochen stichprobenartig prüfen.` };
}

// ---- Termine ------------------------------------------------------------------------------------------
export interface Due { id: string; date: string; title: string; kind: string; to: string; owner: string; done: boolean; auto: boolean }
export function timeline(s: AppState): Due[] {
  const ev: Due[] = s.auditEvents.map((e) => ({ id: e.id, date: e.date, title: e.title, kind: e.type, to: e.auditId ? `/audit/${e.auditId}` : e.reportId ? `/8d/${e.reportId}` : e.type === 'managementreview' ? '/managementbewertung' : '/termine', owner: e.owner, done: e.done, auto: false }));
  const au: Due[] = s.audits.filter((a) => a.status !== 'abgeschlossen' && !s.auditEvents.some((e) => e.auditId === a.id)).map((a) => ({ id: 'a' + a.id, date: a.date, title: `${a.nr} · ${a.title}`, kind: 'audit', to: `/audit/${a.id}`, owner: a.lead, done: false, auto: true }));
  return [...ev, ...au].sort((a, b) => a.date.localeCompare(b.date));
}
export const daysUntil = (iso: string, today = todayISO()) => Math.round((new Date(iso + 'T00:00:00').getTime() - new Date(today + 'T00:00:00').getTime()) / 86400000);
