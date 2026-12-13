// Supabase-Typen für Projekte (passend zu supabase/migrations/*_audits_projekte.sql, Tabellen projects, project_reqs,
// project_milestones, project_tasks, project_releases) + Umwandlung Zeile ⇄ App.
// Schreiben: Die Aktionen in projectStore.ts ändern den Bestand wie bisher; im Supabase-Modus vergleicht store.commit vorher/nachher
// (diffProjects) und speichert die Unterschiede. Phase, Gates und die Freigaben von Lasten-/Pflichtenheft ändern nur die RPCs
// project_pass_gate / project_release / project_revise. Nummern (PJ-, LH-, AP-), Namen und Zeitpunkte setzt der Server.
// Entfernte Anforderungen, Meilensteine und Arbeitspakete werden am Server als entfernt markiert (nie gelöscht).
import { PROJ_TYPE_LABEL, REQ_KIND_LABEL, VERIFY_LABEL, type AuditEntry, type DocRelease, type ProjGate, type ProjMilestone, type ProjReq, type ProjTask, type Project } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip } from './util';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Actor = { created_at: string; created_by: string; updated_at: string; updated_by: string };

export interface ProjectRow extends Actor {
  id: string; org_id: string; nr: string; cls: Project['cls']; type: Project['type']; title: string; customer: string; product: string; reason: string; goal: string;
  scope: string; out_scope: string; kpis: string; sponsor: string; lead: string; team: string; start_date: string | null; end_date: string | null;
  budget: number | null; cost_actual: number | null; status: Project['status']; phase: number; gates: ProjGate[]; criteria: Project['criteria'];
  competitors: Project['competitors']; scores: Project['scores']; bench_summary: string; sota: Project['sota']; sota_summary: string;
  patent_search: Partial<Project['patentSearch']>; patents: Project['patents']; lh: DocRelease | null; ph: DocRelease | null; fmea_project_id: string | null;
  fmea_doc_ids: string[]; lessons: string; close_note: string; active: boolean;
}
export interface ProjectReqRow extends Actor {
  id: string; org_id: string; project_id: string; nr: string; cat: string; kind: ProjReq['kind']; text: string; value: string; source: string; acceptance: string;
  solution: string; verification: string; verify_status: ProjReq['verifyStatus']; verify_note: string; fmea_function_id: string | null; removed: boolean;
}
export interface ProjectMilestoneRow extends Actor {
  id: string; org_id: string; project_id: string; name: string; due: string | null; owner: string; gate: number | null; criteria: string; done_at: string | null; removed: boolean;
}
export interface ProjectTaskRow extends Actor {
  id: string; org_id: string; project_id: string; nr: string; title: string; owner: string; start_date: string | null; end_date: string | null; progress: number;
  depends_on: string[]; milestone_id: string | null; phase: number; done_at: string | null; note: string; removed: boolean;
}

const EMPTY_SEARCH: Project['patentSearch'] = { terms: '', ipc: '', databases: [], from: '', date: '', by: '', conclusion: '', conclusionNote: '' };

// ---------- Zeile → App ----------
export const reqFromRow = (r: ProjectReqRow): ProjReq => ({
  id: r.id, nr: r.nr, cat: r.cat, kind: r.kind, text: r.text, value: r.value, source: r.source, acceptance: r.acceptance, solution: r.solution,
  verification: r.verification, verifyStatus: r.verify_status, verifyNote: r.verify_note, fmeaFunctionId: r.fmea_function_id,
});
export const milestoneFromRow = (r: ProjectMilestoneRow): ProjMilestone => ({ id: r.id, name: r.name, due: r.due ?? '', owner: r.owner, gate: r.gate, criteria: r.criteria, doneAt: r.done_at });
export const taskFromRow = (r: ProjectTaskRow): ProjTask => ({
  id: r.id, nr: r.nr, title: r.title, owner: r.owner, start: r.start_date ?? '', end: r.end_date ?? '', progress: r.progress, dependsOn: r.depends_on ?? [],
  milestoneId: r.milestone_id, phase: r.phase, doneAt: r.done_at, note: r.note,
});
export const projectFromRow = (r: ProjectRow, reqs: ProjectReqRow[], ms: ProjectMilestoneRow[], tasks: ProjectTaskRow[]): Project => ({
  id: r.id, nr: r.nr, cls: r.cls, type: r.type, title: r.title, customer: r.customer, product: r.product, reason: r.reason, goal: r.goal, scope: r.scope,
  outScope: r.out_scope, kpis: r.kpis, sponsor: r.sponsor, lead: r.lead, team: r.team, start: r.start_date ?? '', end: r.end_date ?? '',
  budget: r.budget === null ? null : Number(r.budget), costActual: r.cost_actual === null ? null : Number(r.cost_actual), status: r.status, phase: r.phase,
  gates: r.gates ?? [], createdAt: r.created_at, criteria: r.criteria ?? [], competitors: r.competitors ?? [], scores: r.scores ?? {}, benchSummary: r.bench_summary,
  sota: r.sota ?? [], sotaSummary: r.sota_summary, patentSearch: { ...EMPTY_SEARCH, ...(r.patent_search ?? {}) }, patents: r.patents ?? [],
  reqs: reqs.slice().sort((a, b) => a.nr.localeCompare(b.nr)).map(reqFromRow), lh: r.lh, ph: r.ph,
  milestones: ms.map(milestoneFromRow), tasks: tasks.slice().sort((a, b) => a.nr.localeCompare(b.nr)).map(taskFromRow),
  fmeaProjectId: r.fmea_project_id, fmeaDocIds: r.fmea_doc_ids ?? [], lessons: r.lessons, closeNote: r.close_note,
});

// ---------- App → Zeile ----------
const d = (v: string | undefined | null) => (v ? v.slice(0, 10) : null);
const projectCols = (p: Project) => ({
  type: p.type, title: p.title, customer: p.customer, product: p.product, reason: p.reason, goal: p.goal, scope: p.scope, out_scope: p.outScope, kpis: p.kpis,
  sponsor: p.sponsor, lead: p.lead, team: p.team, start_date: d(p.start), end_date: d(p.end), budget: p.budget, cost_actual: p.costActual,
  // „Abgeschlossen“ setzt nur das Abschluss-Gate (RPC)
  ...(p.status !== 'abgeschlossen' ? { status: p.status } : {}),
  criteria: p.criteria, competitors: p.competitors, scores: p.scores, bench_summary: p.benchSummary, sota: p.sota, sota_summary: p.sotaSummary,
  patent_search: p.patentSearch, patents: p.patents, fmea_project_id: p.fmeaProjectId && UUID.test(p.fmeaProjectId) ? p.fmeaProjectId : null,
  fmea_doc_ids: p.fmeaDocIds.filter((x) => UUID.test(x)), lessons: p.lessons, close_note: p.closeNote,
});
const reqCols = (r: ProjReq) => ({
  cat: r.cat, kind: r.kind, text: r.text, value: r.value, source: r.source, acceptance: r.acceptance, solution: r.solution, verification: r.verification,
  verify_status: r.verifyStatus, verify_note: r.verifyNote, fmea_function_id: r.fmeaFunctionId ?? null,
});
const msCols = (m: ProjMilestone) => ({ name: m.name, due: d(m.due), owner: m.owner, gate: m.gate, criteria: m.criteria, done_at: m.doneAt });
const taskCols = (t: ProjTask) => ({
  title: t.title, owner: t.owner, start_date: d(t.start), end_date: d(t.end), progress: t.progress, depends_on: t.dependsOn.filter((x) => UUID.test(x)),
  milestone_id: t.milestoneId && UUID.test(t.milestoneId) ? t.milestoneId : null, phase: t.phase, done_at: t.doneAt, note: t.note,
});

function patchOf<T extends Record<string, unknown>>(a: T, b: T): Partial<T> {
  const p: Partial<T> = {};
  (Object.keys(b) as (keyof T)[]).forEach((k) => { if (JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)) p[k] = b[k]; });
  return p;
}

type Table = 'projects' | 'project_reqs' | 'project_milestones' | 'project_tasks';
export type ProjectOp =
  | { kind: 'insert'; table: Table; rows: Record<string, unknown>[] }
  | { kind: 'update'; table: Table; id: string; patch: Record<string, unknown> };

/** Unterschiede zwischen zwei Ständen → Schreibschritte (Projekte → Anforderungen → Meilensteine → Arbeitspakete → Änderungen) */
export function diffProjects(prev: Project[], next: Project[], orgId: string): ProjectOp[] {
  if (prev === next) return [];
  const ins: Record<Table, Record<string, unknown>[]> = { projects: [], project_reqs: [], project_milestones: [], project_tasks: [] };
  const upd: ProjectOp[] = [];
  const old = new Map(prev.map((p) => [p.id, p]));
  const sub = <T extends { id: string }>(o: T[], n: T[], table: Table, cols: (x: T) => Record<string, unknown>, extra: Record<string, unknown>) => {
    if (o === n) return;
    const om = new Map(o.map((x) => [x.id, x]));
    for (const x of n) {
      if (!UUID.test(x.id)) continue;
      const ox = om.get(x.id);
      if (!ox) { ins[table].push({ id: x.id, org_id: orgId, ...extra, ...cols(x) }); continue; }
      const p = patchOf(cols(ox), cols(x));
      if (Object.keys(p).length) upd.push({ kind: 'update', table, id: x.id, patch: p });
    }
    const still = new Set(n.map((x) => x.id));
    o.filter((x) => !still.has(x.id) && UUID.test(x.id)).forEach((x) => upd.push({ kind: 'update', table, id: x.id, patch: { removed: true } }));
  };
  for (const p of next) {
    if (!UUID.test(p.id)) continue;
    const o = old.get(p.id);
    if (o === p) continue;
    if (!o) ins.projects.push({ id: p.id, org_id: orgId, nr: '', cls: p.cls, ...projectCols(p) });
    else {
      const pp = patchOf(projectCols(o), projectCols(p));
      if (Object.keys(pp).length) upd.push({ kind: 'update', table: 'projects', id: p.id, patch: pp });
    }
    sub(o?.reqs ?? [], p.reqs, 'project_reqs', reqCols, { project_id: p.id, nr: '' });
    sub(o?.milestones ?? [], p.milestones, 'project_milestones', msCols, { project_id: p.id });
    sub(o?.tasks ?? [], p.tasks, 'project_tasks', taskCols, { project_id: p.id, nr: '' });
  }
  const order: Table[] = ['projects', 'project_reqs', 'project_milestones', 'project_tasks'];
  return [...order.filter((t) => ins[t].length).map((t): ProjectOp => ({ kind: 'insert', table: t, rows: ins[t] })), ...upd];
}

// ---------- Audit-Trail aus audit_log (AP 1h) ----------
type Change = { old?: unknown; new?: unknown };
const LABEL: Record<string, string> = {
  title: 'Titel', customer: 'Kunde', product: 'Produkt / Anlage', reason: 'Ausgangslage', goal: 'Projektziel', scope: 'Umfang', out_scope: 'Nicht enthalten',
  kpis: 'Erfolgskennzahlen', sponsor: 'Sponsor', lead: 'Projektleiter', team: 'Team', start_date: 'Start', end_date: 'Ende', budget: 'Budget', cost_actual: 'Kosten Ist',
  status: 'Status', bench_summary: 'Benchmark-Fazit', sota_summary: 'Fazit Stand der Technik', lessons: 'Lessons Learned', close_note: 'Abschlussbericht',
  criteria: 'Benchmark-Kriterien', competitors: 'Vergleichsprodukte', scores: 'Benchmark-Bewertung', sota: 'Stand der Technik', patent_search: 'Patentrecherche',
  patents: 'Patente', fmea_project_id: 'FMEA-Projekt', fmea_doc_ids: 'verknüpfte FMEA', type: 'Projektart', name: 'Name', cat: 'Kategorie', kind: 'Art', text: 'Anforderung',
  value: 'Zielwert', source: 'Quelle', acceptance: 'Abnahmekriterium', solution: 'Lösung (Pflichtenheft)', verification: 'Nachweis', verify_status: 'Nachweis-Status',
  verify_note: 'Nachweis-Ergebnis', fmea_function_id: 'FMEA-Funktion', due: 'Termin', owner: 'Verantwortlich', gate: 'Phasen-Gate', progress: 'Fortschritt %',
  depends_on: 'Vorgänger', milestone_id: 'Meilenstein', phase: 'Phase', note: 'Notiz', done_at: 'erledigt',
};
const q = (v: unknown) => (typeof v === 'boolean' ? (v ? 'ja' : 'nein') : v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const SCALAR = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const val = (k: string, v: unknown) => (k === 'kind' && typeof v === 'string' && v in REQ_KIND_LABEL ? REQ_KIND_LABEL[v as keyof typeof REQ_KIND_LABEL]
  : k === 'verify_status' && typeof v === 'string' && v in VERIFY_LABEL ? VERIFY_LABEL[v as keyof typeof VERIFY_LABEL] : v);
const NAME: Record<string, string> = { project_reqs: 'Anforderung', project_milestones: 'Meilenstein', project_tasks: 'Arbeitspaket' };

/** Audit-Einträge für die Ansicht – Typ 'projekt', ID = Projekt (wie bisher lokal) */
export function projectAuditEntry(r: AuditTrailRow): AuditEntry | null {
  if (r.entity_type !== 'projekt') return null;
  const ch = (r.changes ?? {}) as unknown as Record<string, Change> & { _t?: string; _label?: string };
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash, entityType: 'projekt' as const, entityId: r.entity_id, ref: r.ref ?? '' };
  if (r.text.startsWith('Abschluss-Feedback')) return { ...base, text: r.text }; // closure_feedback_submit: Zeile der Rückmeldung in changes
  const t = ch._t as string | undefined;
  const fields = Object.keys(ch).filter((k) => !k.startsWith('_'));
  const list = (skip: string[] = []) => fields.filter((k) => !skip.includes(k)).map((k) => (k === 'done_at' ? (ch[k].new ? 'erledigt' : 'wieder offen')
    : SCALAR(ch[k].new) ? `${LABEL[k] ?? k}: ${q(val(k, ch[k].new))}` : `${LABEL[k] ?? k} geändert`)).join(', ');
  if (t && NAME[t]) {
    const label = String(ch._label ?? '');
    if (r.action === 'insert') return { ...base, text: `${NAME[t]} hinzugefügt: ${q(t === 'project_reqs' ? `${label} ${String(ch.text?.new ?? '')}` : t === 'project_tasks' ? `${label} ${String(ch.title?.new ?? '')}` : label)}` };
    if (fields.length === 1 && fields[0] === 'removed') return { ...base, text: `${NAME[t]} entfernt: ${q(label)}` };
    return { ...base, text: `${NAME[t]} ${clip(label, 50)} – ${list()}` };
  }
  if (r.action === 'insert') return { ...base, text: `${String(ch.cls?.new ?? '')}-Projekt angelegt (${PROJ_TYPE_LABEL[ch.type?.new as keyof typeof PROJ_TYPE_LABEL] ?? ''}): ${q(ch.title?.new)}` };
  if (r.text.startsWith('Geändert: ') || r.text.startsWith('Status: ')) return { ...base, text: list() || r.text };
  return { ...base, text: r.text };
}
