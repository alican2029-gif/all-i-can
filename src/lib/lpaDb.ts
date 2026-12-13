// Zeilen-Typen und Mapper für die Tabellen lpa_runs / lpa_answers (AP B2)
import type { AuditEntry, LpaAnswer, LpaLayer, LpaPlan, LpaReport, LpaResult, LpaRhythm, LpaRun, LpaStatus, LpaTemplate } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';

export interface LpaRunRow {
  id: string; org_id: string; nr: string; checklist_id: string; version_id: string; title: string; layer: LpaLayer; workplace_id: string | null;
  employee_id: string | null; by_user: string | null; by_name: string; started_at: string; finished_at: string | null; status: LpaStatus;
  ok_count: number; nok_count: number; na_count: number; cancel_reason: string; hash: string | null;
}
export interface LpaAnswerRow {
  id: string; org_id: string; run_id: string; item_id: string; result: LpaResult; value: string; note: string; photo_key: string | null;
  fixed_now: boolean; measure_id: string | null; answered_by: string; answered_at: string;
}
export interface LpaTemplateRow { checklist_id: string; nr: string; version_id: string; workplace_id: string | null }

export const runFromRow = (r: LpaRunRow): LpaRun => ({
  id: r.id, nr: r.nr, checklistId: r.checklist_id, versionId: r.version_id, title: r.title, layer: r.layer, workplaceId: r.workplace_id,
  byName: r.by_name, byUser: r.by_user, employeeId: r.employee_id, startedAt: r.started_at, finishedAt: r.finished_at, status: r.status,
  okCount: r.ok_count, nokCount: r.nok_count, naCount: r.na_count, cancelReason: r.cancel_reason, hash: r.hash,
});
export const answerFromRow = (r: LpaAnswerRow): LpaAnswer => ({
  id: r.id, runId: r.run_id, itemId: r.item_id, result: r.result, value: r.value, note: r.note, photoKey: r.photo_key,
  fixedNow: r.fixed_now, measureId: r.measure_id, answeredBy: r.answered_by, answeredAt: r.answered_at,
});
export const templateFromRow = (r: LpaTemplateRow): LpaTemplate => ({ checklistId: r.checklist_id, nr: r.nr, versionId: r.version_id, workplaceId: r.workplace_id });
export interface LpaPlanRow {
  id: string; org_id: string; checklist_id: string; workplace_id: string | null; layer: LpaLayer; rhythm: LpaRhythm; target: number; owner: string;
  valid_from: string; active: boolean;
}
export interface LpaReportRow {
  today: string;
  runs: { checklist_id: string; workplace_id: string | null; layer: LpaLayer; day: string; ok: number; nok: number }[];
  findings: { checklist_id: string; item_id: string; layer: LpaLayer; day: string; text: string }[];
}
export const planFromRow = (r: LpaPlanRow): LpaPlan => ({
  id: r.id, checklistId: r.checklist_id, workplaceId: r.workplace_id, layer: r.layer, rhythm: r.rhythm, target: r.target, owner: r.owner,
  validFrom: r.valid_from, active: r.active,
});
export const reportFromRow = (r: LpaReportRow): LpaReport => ({
  today: r.today,
  runs: r.runs.map((x) => ({ checklistId: x.checklist_id, workplaceId: x.workplace_id, layer: x.layer, day: x.day, ok: x.ok, nok: x.nok })),
  findings: r.findings.map((x) => ({ checklistId: x.checklist_id, itemId: x.item_id, layer: x.layer, day: x.day, text: x.text })),
});
/** audit_trail_v-Zeile (entity_type lpa) → Eintrag der App; den Text schreibt die Datenbank */
export const lpaAuditEntry = (r: AuditTrailRow): AuditEntry => ({
  id: `srv-${r.source}-${r.id}`, ts: r.at, user: r.by_name, role: auditRoleOf(r.by_level), entityType: 'lpa', entityId: r.entity_id,
  ref: (r as unknown as { ref?: string }).ref ?? '', text: r.text, hash: r.hash ?? '',
});
