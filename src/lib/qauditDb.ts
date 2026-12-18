// Supabase-Typen für Audits & Termine (passend zu supabase/migrations/*_audits_projekte.sql, Tabellen audits, audit_answers,
// audit_findings, audit_events) + Umwandlung Zeile ⇄ App.
// Schreiben: Die Aktionen in auditStore.ts (actA.create, answer, addFinding …) ändern den Bestand wie bisher; im Supabase-Modus
// vergleicht store.commit vorher/nachher (diffAudits) und speichert die Unterschiede. Status (Start, Einreichen, Zurück) und Freigabe
// ändern nur die RPCs qaudit_set_status / qaudit_release. Nummern (AU-, Feststellungen -Fnn), Namen und Zeitpunkte setzt der Server.
// Entfernte Feststellungen werden am Server als entfernt markiert (nie gelöscht) und nicht mehr geladen.
import { AUDIT_TEAM_ROLE_LABEL, EVENT_LABEL, FINDING_LABEL, RATING_LABEL, type AuditInterval, type AuditPlanEvent, type AuditPlanItem, type AuditPlanMember, type DensityBasis, type PlanStatus, type AuditAnswer, type AuditConflict, type AuditEntry, type AuditEvent, type AuditException, type AuditFinding, type AuditTeamMember, type QAudit } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip } from './util';
import { supplierIdFromRow, withSupplierCol } from './supplierDb';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Actor = { created_at: string; created_by: string; updated_at: string; updated_by: string };

export interface AuditRow extends Actor {
  id: string; org_id: string; nr: string; kind: QAudit['kind']; extern_type: QAudit['externType'] | null; body: string; title: string; scope: string;
  chapters: string[]; process_id: string | null; process: string; product_group: string; article: string; sample: number | null; audit_date: string;
  lead: string; team: string; auditee: string; status: QAudit['status']; questions: QAudit['questions']; summary: string; strengths: string;
  released_by: string; released_at: string; hash: string; active: boolean;
  /** Lieferantenaudit (AP 3e) */
  supplier_id?: string | null;
  /** Paket 2.4a (fehlen vor der Migration) */
  exec_mode?: 'vor_ort' | 'remote' | 'hybrid' | null; exec_location?: string; exec_link?: string; exec_conf_checked?: boolean; exec_conf_by?: string; exec_conf_at?: string | null;
  lead_exception_reason?: string; lead_exception_by?: string; lead_exception_at?: string | null; lead_exception_self?: boolean; lead_exception_conflicts?: string[]; team_rules?: boolean;
  /** Paket 2.4b (fehlt vor der Migration) */
  end_date?: string | null;
}
export interface AuditPlanRow extends Actor {
  id: string; org_id: string; plan_year: number; kind: AuditPlanItem['kind']; title: string; scope: string; process_id: string | null; product_group: string;
  start_date: string; end_date: string; lead: string; auditee: string; planned_status: PlanStatus; moved_from_date: string | null; move_count: number; cancel_reason: string;
  audit_id: string | null; recommended_interval: AuditInterval | null; override_interval: AuditInterval | null; override_reason: string; density_basis: DensityBasis | Record<string, never>;
}
export interface AuditPlanMemberRow extends Actor { id: string; org_id: string; plan_id: string; person_name: string; role: AuditPlanMember['role']; removed: boolean }
export interface AuditPlanEventRow { id: string; org_id: string; plan_id: string; kind: AuditPlanEvent['kind']; old_start: string | null; old_end: string | null; new_start: string | null; new_end: string | null; reason: string; audit_id: string | null; by_name: string; at: string }
export interface AuditTeamRow extends Actor {
  id: string; org_id: string; audit_id: string; person_name: string; person_key: string; role: AuditTeamMember['role'];
  exception_reason: string; exception_by: string; exception_at: string | null; exception_self: boolean; exception_conflicts: string[];
  removed: boolean; removed_at: string | null; removed_by: string;
}
export interface AuditAnswerRow extends Actor { id: string; org_id: string; audit_id: string; qid: string; rating: AuditAnswer['rating']; evidence: string; note: string }
export interface AuditFindingRow extends Actor {
  id: string; org_id: string; audit_id: string; nr: string; qid: string | null; ref: string; kind: AuditFinding['kind']; text: string; cause: string;
  measure: string; owner: string; due: string | null; measure_id: string | null; defect_class: NonNullable<AuditFinding['defectClass']>; effective: string;
  closed_at: string | null; removed: boolean;
}
export interface AuditEventRow extends Actor {
  id: string; org_id: string; type: AuditEvent['type']; title: string; event_date: string; owner: string; note: string; report_id: string | null;
  audit_id: string | null; done: boolean; active: boolean;
}
export interface AuditSlices { audits: QAudit[]; auditEvents: AuditEvent[]; auditPlan?: AuditPlanItem[] }

// ---------- Zeile → App ----------
export const findingFromRow = (r: AuditFindingRow): AuditFinding => ({
  id: r.id, nr: r.nr, qid: r.qid, ref: r.ref, kind: r.kind, text: r.text, cause: r.cause, measure: r.measure, owner: r.owner, due: r.due ?? '',
  measureId: r.measure_id, defectClass: r.defect_class, effective: r.effective, closedAt: r.closed_at,
});
const exceptionOf = (reason: string | undefined, by: string | undefined, at: string | null | undefined, self: boolean | undefined, conflicts: string[] | undefined): AuditException | undefined =>
  reason && reason.trim() ? { reason, by: by ?? '', at: at ?? '', self: !!self, conflicts: (conflicts ?? []) as AuditConflict[] } : undefined;
export const teamFromRow = (t: AuditTeamRow): AuditTeamMember => ({
  id: t.id, person: t.person_name, role: t.role, ...(exceptionOf(t.exception_reason, t.exception_by, t.exception_at, t.exception_self, t.exception_conflicts) ? { exception: exceptionOf(t.exception_reason, t.exception_by, t.exception_at, t.exception_self, t.exception_conflicts) } : {}),
  ...(t.removed ? { removed: true, removedAt: t.removed_at ?? '', removedBy: t.removed_by } : {}),
});
export const auditFromRow = (r: AuditRow, answers: AuditAnswerRow[], findings: AuditFindingRow[], team: AuditTeamRow[] = []): QAudit => ({
  id: r.id, nr: r.nr, kind: r.kind, ...(r.extern_type ? { externType: r.extern_type } : {}), ...(r.body ? { body: r.body } : {}), title: r.title, scope: r.scope,
  chapters: r.chapters ?? [], processId: r.process_id, ...(r.process ? { process: r.process } : {}), ...(r.product_group ? { productGroup: r.product_group } : {}),
  ...(r.article ? { article: r.article } : {}), ...supplierIdFromRow(r), sample: r.sample, date: r.audit_date, lead: r.lead, team: r.team, auditee: r.auditee, createdAt: r.created_at,
  status: r.status, questions: r.questions ?? [], summary: r.summary, strengths: r.strengths, releasedBy: r.released_by, releasedAt: r.released_at, hash: r.hash,
  answers: Object.fromEntries(answers.map((a) => [a.qid, { rating: a.rating, evidence: a.evidence, note: a.note }])),
  findings: findings.slice().sort((a, b) => a.nr.localeCompare(b.nr)).map(findingFromRow),
  ...(r.exec_mode ? { exec: { mode: r.exec_mode, location: r.exec_location ?? '', link: r.exec_link ?? '', confChecked: !!r.exec_conf_checked, confBy: r.exec_conf_by ?? '', confAt: r.exec_conf_at ?? '' } } : {}),
  ...(exceptionOf(r.lead_exception_reason, r.lead_exception_by, r.lead_exception_at, r.lead_exception_self, r.lead_exception_conflicts) ? { leadException: exceptionOf(r.lead_exception_reason, r.lead_exception_by, r.lead_exception_at, r.lead_exception_self, r.lead_exception_conflicts) } : {}),
  teamMembers: team.slice().sort((a, b) => a.created_at.localeCompare(b.created_at)).map(teamFromRow),
  ...(r.team_rules === undefined ? {} : { teamRules: r.team_rules }),
  ...(r.end_date ? { endDate: r.end_date.slice(0, 10) } : {}),
});
export const planFromRow = (r: AuditPlanRow, members: AuditPlanMemberRow[], events: AuditPlanEventRow[]): AuditPlanItem => ({
  id: r.id, kind: r.kind, title: r.title, scope: r.scope, processId: r.process_id, ...(r.product_group ? { productGroup: r.product_group } : {}),
  start: r.start_date.slice(0, 10), end: r.end_date.slice(0, 10), lead: r.lead, auditee: r.auditee, status: r.planned_status, planYear: r.plan_year,
  ...(r.moved_from_date ? { movedFrom: r.moved_from_date.slice(0, 10) } : {}), moveCount: r.move_count, cancelReason: r.cancel_reason, auditId: r.audit_id,
  ...(r.recommended_interval ? { recommended: r.recommended_interval } : {}), ...(r.override_interval ? { override: r.override_interval } : {}), overrideReason: r.override_reason,
  ...(r.density_basis && 'text' in r.density_basis ? { basis: r.density_basis as DensityBasis } : {}),
  members: members.slice().sort((a, b) => a.created_at.localeCompare(b.created_at)).map((m) => ({ id: m.id, person: m.person_name, role: m.role, ...(m.removed ? { removed: true } : {}) })),
  events: events.slice().sort((a, b) => a.at.localeCompare(b.at)).map((e) => ({
    id: e.id, kind: e.kind, reason: e.reason, by: e.by_name, at: e.at, ...(e.old_start ? { oldStart: e.old_start.slice(0, 10) } : {}), ...(e.old_end ? { oldEnd: e.old_end.slice(0, 10) } : {}),
    ...(e.new_start ? { newStart: e.new_start.slice(0, 10) } : {}), ...(e.new_end ? { newEnd: e.new_end.slice(0, 10) } : {}), ...(e.audit_id ? { auditId: e.audit_id } : {}),
  })),
  createdAt: r.created_at,
});
export const eventFromRow = (r: AuditEventRow): AuditEvent => ({
  id: r.id, type: r.type, title: r.title, date: r.event_date, owner: r.owner, note: r.note, reportId: r.report_id, auditId: r.audit_id, done: r.done,
});

// ---------- App → Zeile ----------
const d = (v: string | undefined | null) => (v ? v.slice(0, 10) : null);
/** Paket 2.4a: true, sobald die Datenbank die Tabelle audit_team_members und die neuen Spalten kennt (setzt der Adapter beim Laden) */
let team24 = false;
export const setAuditTeam24 = (v: boolean) => { team24 = v; };
/** Paket 2.4b: true, sobald die Datenbank die Plan-Tabellen und audits.end_date kennt */
let plan24 = false;
export const setAuditPlan24 = (v: boolean) => { plan24 = v; };
// supplier_id nur, solange der Lieferantenstamm über Supabase läuft (withSupplierCol)
const auditCols = (a: QAudit) => withSupplierCol({
  supplier_id: a.supplierId ?? null,
  title: a.title, scope: a.scope ?? '', chapters: a.chapters ?? [], process: a.process ?? '', product_group: a.productGroup ?? '', article: a.article ?? '',
  sample: a.sample ?? null, audit_date: d(a.date), lead: a.lead, team: a.team, auditee: a.auditee, body: a.body ?? '', questions: a.questions,
  summary: a.summary, strengths: a.strengths,
  // Paket 2.4a: Person und Zeit der Bestätigung/Ausnahme setzt der Server. Ohne die Migration (Spalten fehlen) werden die Felder nicht gesendet.
  ...(team24 ? { exec_mode: a.exec?.mode ?? null, exec_location: a.exec?.location ?? '', exec_link: a.exec?.link ?? '', exec_conf_checked: a.exec?.confChecked ?? false, lead_exception_reason: a.leadException?.reason ?? '' } : {}),
  ...(plan24 ? { end_date: d(a.endDate) } : {}),
});
// Plan-Eintrag: Termin, Status, Verschiebung, Storno und Audit-Verweis ändern nur die Funktionen am Server (Spaltenrechte)
const planCols = (p: AuditPlanItem) => ({
  title: p.title, scope: p.scope ?? '', process_id: p.processId && UUID.test(p.processId) ? p.processId : null, product_group: p.productGroup ?? '', lead: p.lead, auditee: p.auditee,
  recommended_interval: p.recommended ?? null, override_interval: p.override ?? null, override_reason: p.override ? p.overrideReason : '', density_basis: p.basis ?? {},
});
const planMemberCols = (m: AuditPlanMember) => ({ role: m.role, removed: !!m.removed });
const teamCols = (m: AuditTeamMember) => ({ person_name: m.person, role: m.role, exception_reason: m.exception?.reason ?? '', removed: !!m.removed });
const answerCols = (x: AuditAnswer) => ({ rating: x.rating, evidence: x.evidence, note: x.note });
const findingCols = (f: AuditFinding) => ({
  qid: f.qid, ref: f.ref, kind: f.kind, text: f.text, cause: f.cause, measure: f.measure, owner: f.owner, due: d(f.due),
  measure_id: f.measureId && UUID.test(f.measureId) ? f.measureId : null, defect_class: f.defectClass ?? '', effective: f.effective,
  // geschlossen wird mit dem Zeitpunkt des Servers – die App meldet nur „jetzt geschlossen“
  ...(f.closedAt ? { closed_at: f.closedAt } : {}),
});
const eventCols = (e: AuditEvent) => ({
  title: e.title, event_date: d(e.date), owner: e.owner, note: e.note, report_id: e.reportId ?? null, audit_id: e.auditId && UUID.test(e.auditId) ? e.auditId : null, done: e.done,
});

function patchOf<T extends Record<string, unknown>>(a: T, b: T): Partial<T> {
  const p: Partial<T> = {};
  (Object.keys(b) as (keyof T)[]).forEach((k) => { if (JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)) p[k] = b[k]; });
  return p;
}

type Table = 'audits' | 'audit_answers' | 'audit_findings' | 'audit_events' | 'audit_team_members' | 'audit_plan_items' | 'audit_plan_members';
export type AuditOp =
  | { kind: 'insert'; table: Table; rows: Record<string, unknown>[] }
  | { kind: 'update'; table: Table; match: Record<string, string>; patch: Record<string, unknown> };

/** Unterschiede zwischen zwei Ständen → Schreibschritte (Audits → Bewertungen/Feststellungen → Termine) */
export function diffAudits(prev: AuditSlices, next: AuditSlices, orgId: string, newId: () => string): AuditOp[] {
  const heads: AuditOp[] = [];
  const kids: AuditOp[] = [];
  const upd: AuditOp[] = [];
  if (prev.audits !== next.audits) {
    const old = new Map(prev.audits.map((a) => [a.id, a]));
    const freshAudits: Record<string, unknown>[] = [];
    const freshAnswers: Record<string, unknown>[] = [];
    const freshFindings: Record<string, unknown>[] = [];
    const freshTeam: Record<string, unknown>[] = [];
    for (const a of next.audits) {
      if (!UUID.test(a.id)) continue;
      const o = old.get(a.id);
      if (o === a) continue;
      if (!o) {
        freshAudits.push({ id: a.id, org_id: orgId, nr: '', kind: a.kind, extern_type: a.externType ?? null, process_id: a.processId && UUID.test(a.processId) ? a.processId : null, ...auditCols(a) });
      } else {
        const p = patchOf(auditCols(o), auditCols(a));
        if (Object.keys(p).length) upd.push({ kind: 'update', table: 'audits', match: { id: a.id }, patch: p });
      }
      // Bewertungen je Frage
      Object.entries(a.answers).forEach(([qid, x]) => {
        const ox = o?.answers[qid];
        if (!ox) freshAnswers.push({ id: newId(), org_id: orgId, audit_id: a.id, qid, ...answerCols(x) });
        else {
          const p = patchOf(answerCols(ox), answerCols(x));
          if (Object.keys(p).length) upd.push({ kind: 'update', table: 'audit_answers', match: { audit_id: a.id, qid }, patch: p });
        }
      });
      // Feststellungen
      const of = new Map((o?.findings ?? []).map((f) => [f.id, f]));
      for (const f of a.findings) {
        if (!UUID.test(f.id)) continue;
        const ofx = of.get(f.id);
        if (!ofx) { freshFindings.push({ id: f.id, org_id: orgId, audit_id: a.id, nr: '', ...findingCols(f), closed_at: null, effective: '' }); continue; }
        const p = patchOf(findingCols(ofx), findingCols(f));
        if (Object.keys(p).length) upd.push({ kind: 'update', table: 'audit_findings', match: { id: f.id }, patch: p });
      }
      // Auditteam (Paket 2.4a): neue Rollen einfügen, Rolle/Ausnahme ändern, Entfernen = Soft-Unlink
      const ot = new Map((o?.teamMembers ?? []).map((m) => [m.id, m]));
      for (const m of a.teamMembers ?? []) {
        if (!UUID.test(m.id)) continue;
        const om = ot.get(m.id);
        if (!team24) continue;
        if (!om) { freshTeam.push({ id: m.id, org_id: orgId, audit_id: a.id, ...teamCols(m), removed: false }); continue; }
        const p = patchOf(teamCols(om), teamCols(m));
        delete (p as Record<string, unknown>).person_name;
        if (Object.keys(p).length) upd.push({ kind: 'update', table: 'audit_team_members', match: { id: m.id }, patch: p });
      }
      const still = new Set(a.findings.map((f) => f.id));
      (o?.findings ?? []).filter((f) => !still.has(f.id) && UUID.test(f.id)).forEach((f) => upd.push({ kind: 'update', table: 'audit_findings', match: { id: f.id }, patch: { removed: true } }));
    }
    if (freshAudits.length) heads.push({ kind: 'insert', table: 'audits', rows: freshAudits });
    if (freshAnswers.length) kids.push({ kind: 'insert', table: 'audit_answers', rows: freshAnswers });
    if (freshFindings.length) kids.push({ kind: 'insert', table: 'audit_findings', rows: freshFindings });
    if (freshTeam.length) kids.push({ kind: 'insert', table: 'audit_team_members', rows: freshTeam });
  }
  if (prev.auditEvents !== next.auditEvents) {
    const old = new Map(prev.auditEvents.map((e) => [e.id, e]));
    const fresh: Record<string, unknown>[] = [];
    for (const e of next.auditEvents) {
      if (!UUID.test(e.id)) continue;
      const o = old.get(e.id);
      if (!o) { fresh.push({ id: e.id, org_id: orgId, type: e.type, ...eventCols(e) }); continue; }
      const p = patchOf(eventCols(o), eventCols(e));
      if (Object.keys(p).length) upd.push({ kind: 'update', table: 'audit_events', match: { id: e.id }, patch: p });
    }
    if (fresh.length) kids.push({ kind: 'insert', table: 'audit_events', rows: fresh });
  }
  // Jahresplan (Paket 2.4b): neue Einträge und Personen einfügen, Stammfelder ändern; Termin/Status nur über RPCs
  if (plan24 && next.auditPlan && prev.auditPlan !== next.auditPlan) {
    const oldP = new Map((prev.auditPlan ?? []).map((p) => [p.id, p]));
    const freshP: Record<string, unknown>[] = [];
    const freshM: Record<string, unknown>[] = [];
    for (const p of next.auditPlan) {
      if (!UUID.test(p.id)) continue;
      const o = oldP.get(p.id);
      if (o === p) continue;
      if (!o) freshP.push({ id: p.id, org_id: orgId, kind: p.kind, start_date: d(p.start), end_date: d(p.end), ...planCols(p) });
      else if (p.status === 'geplant') {
        const pt = patchOf(planCols(o), planCols(p));
        if (Object.keys(pt).length) upd.push({ kind: 'update', table: 'audit_plan_items', match: { id: p.id }, patch: pt });
      }
      const om = new Map((o?.members ?? []).map((m) => [m.id, m]));
      for (const m of p.members) {
        if (!UUID.test(m.id)) continue;
        const x = om.get(m.id);
        if (!x) { freshM.push({ id: m.id, org_id: orgId, plan_id: p.id, person_name: m.person, ...planMemberCols(m), removed: false }); continue; }
        const pt = patchOf(planMemberCols(x), planMemberCols(m));
        if (Object.keys(pt).length) upd.push({ kind: 'update', table: 'audit_plan_members', match: { id: m.id }, patch: pt });
      }
    }
    if (freshP.length) heads.push({ kind: 'insert', table: 'audit_plan_items', rows: freshP });
    if (freshM.length) kids.push({ kind: 'insert', table: 'audit_plan_members', rows: freshM });
  }
  return [...heads, ...kids, ...upd];
}

// ---------- Audit-Trail aus audit_log (AP 1h) ----------
type Change = { old?: unknown; new?: unknown };
const LABEL: Record<string, string> = {
  title: 'Titel', audit_date: 'Termin', lead: 'Leitender Auditor', team: 'Auditteam', auditee: 'Auditierte / Ansprechpartner', summary: 'Zusammenfassung',
  strengths: 'Stärken', sample: 'Stichprobe', article: 'Artikel', body: 'Zertifizierer / Kunde', questions: 'Fragen', chapters: 'Kapitel', scope: 'Umfang',
  process: 'Prozess', process_id: 'Prozess', product_group: 'Produktgruppe', rating: 'Bewertung', evidence: 'Nachweis', note: 'Notiz', ref: 'Bezug', kind: 'Art',
  text: 'Feststellung', cause: 'Ursache', measure: 'Maßnahme', owner: 'Verantwortlich', due: 'Frist', measure_id: 'Maßnahme im Cockpit', defect_class: 'Fehlerklasse',
  exec_mode: 'Durchführungsart', exec_location: 'Ort', exec_link: 'Link', exec_conf_checked: 'Vertraulichkeit bestätigt', lead_exception_reason: 'Ausnahme Leitung', role: 'Rolle', exception_reason: 'Ausnahme', person_name: 'Person', removed: 'entfernt',
  effective: 'Wirksamkeit', end_date: 'Ende', start_date: 'Beginn', planned_status: 'Plan-Status', cancel_reason: 'Stornogrund', override_interval: 'Eigene Häufigkeit', override_reason: 'Grund eigene Häufigkeit', recommended_interval: 'Empfohlene Häufigkeit', closed_at: 'geschlossen', supplier_id: 'Lieferant (Stamm)', event_date: 'Datum', done: 'erledigt', report_id: '8D-Report', audit_id: 'Audit', active: 'aktiv',
};
const q = (v: unknown) => (typeof v === 'boolean' ? (v ? 'ja' : 'nein') : v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const SCALAR = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const rating = (v: unknown) => (v ? RATING_LABEL[v as keyof typeof RATING_LABEL] ?? String(v) : '(offen)');
const STATUS: Record<string, string> = { geplant: 'Geplant', durchfuehrung: 'In Durchführung', bericht: 'Bericht in Prüfung', abgeschlossen: 'Abgeschlossen & freigegeben' };

/** Audit-Einträge für die Ansicht – Typ 'qaudit', ID = Audit bzw. 'termine' (wie bisher lokal). qref: Frage-ID → Bezug (z. B. „7.2“) */
export function qauditAuditEntry(r: AuditTrailRow, qref: (auditId: string, qid: string) => string): AuditEntry | null {
  if (r.entity_type !== 'qaudit') return null;
  const ch = (r.changes ?? {}) as unknown as Record<string, Change> & { _t?: string; _label?: string };
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash, entityType: 'qaudit' as const, entityId: r.entity_id, ref: r.ref ?? '' };
  const t = ch._t as string | undefined;
  const label = String(ch._label ?? '');
  const fields = Object.keys(ch).filter((k) => !k.startsWith('_'));
  const list = (skip: string[] = []) => fields.filter((k) => !skip.includes(k)).map((k) => (SCALAR(ch[k].new) ? `${LABEL[k] ?? k}: ${k === 'rating' ? rating(ch[k].new) : q(ch[k].new)}` : `${LABEL[k] ?? k} geändert`)).join(', ');
  if (t === 'audit_answers') {
    const ref = qref(r.entity_id, label) || label;
    if (r.action === 'insert') return { ...base, text: `${ref}: Bewertung ${rating(ch.rating?.new)}${ch.evidence?.new ? ` · Nachweis ${q(ch.evidence.new)}` : ''}` };
    return { ...base, text: `${ref}: ${list()}` };
  }
  if (t === 'audit_findings') {
    if (r.action === 'insert') return { ...base, text: `${FINDING_LABEL[ch.kind?.new as keyof typeof FINDING_LABEL] ?? 'Feststellung'} ${label} (${String(ch.ref?.new ?? '–')}) erfasst: ${q(ch.text?.new)}` };
    if (fields.length === 1 && fields[0] === 'removed') return { ...base, text: `Feststellung ${label} entfernt` };
    if ('closed_at' in ch && ch.closed_at.new) return { ...base, text: `${label} geschlossen – Wirksamkeit: ${q(ch.effective?.new)}` };
    return { ...base, text: `${label} ${list()}` };
  }
  if (t === 'audit_team_members') {
    if (r.action === 'insert') return { ...base, text: `Auditteam: ${label} als ${AUDIT_TEAM_ROLE_LABEL[ch.role?.new as keyof typeof AUDIT_TEAM_ROLE_LABEL] ?? 'Mitglied'} aufgenommen${ch.exception_reason?.new ? ` – Ausnahme: ${q(ch.exception_reason.new)}` : ''}` };
    if (fields.length && fields.every((k) => k === 'removed' || k === 'removed_at' || k === 'removed_by')) return { ...base, text: `Auditteam: ${label} entfernt` };
    if ('exception_reason' in ch) return { ...base, text: `Auditteam: ${label} – Ausnahme ${ch.exception_reason.new ? `eingetragen: ${q(ch.exception_reason.new)}${ch.exception_self?.new ? ' (Selbst-Ausnahme)' : ''}` : 'aufgehoben'}` };
    return { ...base, text: `Auditteam: ${label} – ${list(['exception_by', 'exception_at', 'exception_self', 'exception_conflicts', 'removed_at', 'removed_by'])}` };
  }
  if (t === 'audit_events') {
    if (r.action === 'insert') return { ...base, text: `Termin angelegt: ${EVENT_LABEL[ch.type?.new as keyof typeof EVENT_LABEL] ?? 'Termin'} – ${q(label)} am ${String(ch.event_date?.new ?? '')}` };
    if (fields.length === 1 && fields[0] === 'done') return { ...base, text: `Termin ${q(label)} ${ch.done.new ? 'erledigt' : 'wieder offen'}` };
    return { ...base, text: `Termin ${q(label)}: ${list()}` };
  }
  // Kopfdaten (audit_row) bzw. Einträge der RPCs (Text vom Server)
  if (r.action === 'insert') return { ...base, text: `Audit geplant für ${String(ch.audit_date?.new ?? '')} – Auditor ${String(ch.lead?.new || '–')}: ${q(ch.title?.new)}` };
  if (r.text.startsWith('Status: ') && 'status' in ch && fields.length <= 1 && !r.text.includes('eingereicht')) {
    return { ...base, text: `Status: ${STATUS[String(ch.status.old)] ?? '–'} → ${STATUS[String(ch.status.new)] ?? '–'}` };
  }
  if (r.text.startsWith('Geändert: ')) return { ...base, text: list(['status']) || r.text };
  return { ...base, text: r.text };
}
