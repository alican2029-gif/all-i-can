// Bereich „lehrlinge“ (AP B10): Lehrlingsplan aus Supabase (supabase/migrations/*_lehrlingsplan.sql).
//   Lesen: apprenticeships, apprentice_milestones, apprentice_feedback – RLS zeigt nur eigene Lehrlinge bzw. ab Freigabe.
//   Schreiben: nur apprentice_*-Funktionen. Setzt schulungen und benachrichtigungen voraus.
import type { AppState, ApprenticeMilestone, ApprenticeStatus, ApprenticeTalk, Apprenticeship, AuditEntry } from '../../types';
import { registerApprenticeWriter } from '../cloudWrite';
import { auditRoleOf, type AuditTrailRow } from '../masterDataDb';
import { backendOf, getActiveOrg, registerAdapter, reloadArea, runQueued } from './adapter';
import { sb } from './client';

const AREA = 'lehrlinge' as const;
const AUDIT_COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';
interface ARow { id: string; employee_id: string; employee_name: string; occupation: string; start_date: string; end_date: string; trainer_user: string; trainer_name: string; status: ApprenticeStatus; closed_reason: string }
interface MRow { id: string; apprenticeship_id: string; year: number; title: string; due_date: string; skill_id: string | null; done_at: string | null; done_by: string; note: string; cancelled: boolean }
interface TRow { id: string; apprenticeship_id: string; talk_date: string; good: string; goals: string; created_at: string; created_by: string }
const aFrom = (r: ARow): Apprenticeship => ({ id: r.id, employeeId: r.employee_id, employeeName: r.employee_name, occupation: r.occupation, start: r.start_date, end: r.end_date, trainerId: r.trainer_user, trainerName: r.trainer_name, status: r.status, closedReason: r.closed_reason });
const mFrom = (r: MRow, done: Map<string, string>): ApprenticeMilestone => ({ id: r.id, apprenticeshipId: r.apprenticeship_id, year: r.year, title: r.title, due: r.due_date, skillId: r.skill_id, doneAt: r.done_at, doneBy: r.done_by, note: r.note, cancelled: r.cancelled, skillDoneAt: done.get(r.id) ?? null });
const tFrom = (r: TRow): ApprenticeTalk => ({ id: r.id, apprenticeshipId: r.apprenticeship_id, date: r.talk_date, good: r.good, goals: r.goals, createdAt: r.created_at, createdBy: r.created_by });
const entry = (r: AuditTrailRow): AuditEntry => ({ id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash, entityType: 'lehrling', entityId: r.entity_id, ref: r.ref ?? '', text: r.text });
const one = <T>(r: { data: unknown; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };

async function load(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [apps, ms, talks, done, audit] = await Promise.all([
    c.from('apprenticeships').select('*').eq('org_id', orgId).order('employee_name'),
    c.from('apprentice_milestones').select('*').eq('org_id', orgId).order('due_date').limit(2000),
    c.from('apprentice_feedback').select('*').eq('org_id', orgId).order('talk_date', { ascending: false }).limit(2000),
    c.rpc('apprentice_skill_done', { p_org: orgId }),
    c.from('audit_trail_v').select(AUDIT_COLS).eq('org_id', orgId).eq('entity_type', 'lehrling').order('at', { ascending: false }).limit(300),
  ]);
  const byMilestone = new Map(one<{ milestone_id: string; trained_at: string }[]>(done).map((x) => [x.milestone_id, x.trained_at]));
  return {
    apprenticeships: one<ARow[]>(apps).map(aFrom), apprenticeMilestones: one<MRow[]>(ms).map((r) => mFrom(r, byMilestone)),
    apprenticeTalks: one<TRow[]>(talks).map(tFrom), serverAudit: { [AREA]: one<AuditTrailRow[]>(audit).map(entry).reverse() },
  };
}
registerAdapter({ area: AREA, slices: ['apprenticeships', 'apprenticeMilestones', 'apprenticeTalks', 'serverAudit'], load });

const orgId = (): string => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.'); return o; };
const call = (fn: string, args: Record<string, unknown>) => runQueued(AREA, async () => {
  one(await sb().rpc(fn, args));
  await reloadArea(AREA).catch(() => undefined);
});
registerApprenticeWriter({
  active: () => backendOf(AREA) === 'supabase',
  create: (d) => call('apprentice_create', { p_org: orgId(), p_employee: d.employeeId, p_occupation: d.occupation, p_start: d.start, p_end: d.end, p_trainer: d.trainerId }),
  update: (id, p) => call('apprentice_update', { p_id: id, p_trainer: p.trainerId ?? null, p_status: p.status ?? null, p_reason: p.reason ?? '' }),
  addMilestone: (id, m) => call('apprentice_milestone_add', { p_apprenticeship: id, p_year: m.year, p_title: m.title, p_due: m.due, p_skill: m.skillId }),
  setMilestone: (id, action, note) => call('apprentice_milestone_set', { p_id: id, p_action: action, p_note: note }),
  addTalk: (id, d) => call('apprentice_feedback_add', { p_apprenticeship: id, p_date: d.date, p_good: d.good, p_goals: d.goals }),
});
