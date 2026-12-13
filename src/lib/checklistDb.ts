// Zeilen-Typen und Mapper für die Tabellen checklists / checklist_versions (AP B1)
import type { AuditEntry, Checklist, ChecklistItem, ChecklistKind, ChecklistVersion } from '../types';
import { auditRoleOf } from './masterDataDb';
import type { AuditTrailRow } from './masterDataDb';

export interface ChecklistRow {
  id: string; org_id: string; nr: string; kind: ChecklistKind; title: string; description: string; process_id: string | null; workplace_id: string | null;
  est_minutes: number | null; draft_items: ChecklistItem[]; current_version_id: string | null; current_version: number; active: boolean;
  created_at: string; created_by: string; updated_at: string; updated_by: string;
}
export interface ChecklistVersionRow {
  id: string; org_id: string; checklist_id: string; version: number; title: string; kind: ChecklistKind; description: string; est_minutes: number | null;
  items: ChecklistItem[]; note: string; released_by: string; released_at: string; hash: string;
}
export const checklistFromRow = (r: ChecklistRow): Checklist => ({
  id: r.id, nr: r.nr, kind: r.kind, title: r.title, description: r.description, processId: r.process_id, workplaceId: r.workplace_id, estMinutes: r.est_minutes,
  draft: r.draft_items ?? [], currentVersionId: r.current_version_id, currentVersion: r.current_version, active: r.active,
  createdAt: r.created_at, createdBy: r.created_by, updatedAt: r.updated_at, updatedBy: r.updated_by,
});
/** Felder, die die App schreiben darf – Nummer, Stand und „aktiv“ setzt der Server */
export const checklistToRow = (c: Checklist) => ({
  title: c.title, description: c.description, process_id: c.processId, workplace_id: c.workplaceId, est_minutes: c.estMinutes, draft_items: c.draft,
});
export const versionFromRow = (r: ChecklistVersionRow): ChecklistVersion => ({
  id: r.id, checklistId: r.checklist_id, version: r.version, title: r.title, kind: r.kind, description: r.description, estMinutes: r.est_minutes,
  items: r.items ?? [], note: r.note, releasedBy: r.released_by, releasedAt: r.released_at, hash: r.hash,
});
/** audit_trail_v-Zeile (entity_type checklist) → Eintrag der App; den Text schreibt die Datenbank */
export const checklistAuditEntry = (r: AuditTrailRow): AuditEntry => ({
  id: `srv-${r.source}-${r.id}`, ts: r.at, user: r.by_name, role: auditRoleOf(r.by_level), entityType: 'checklist', entityId: r.entity_id,
  ref: (r as unknown as { ref?: string }).ref ?? '', text: r.text, hash: r.hash ?? '',
});
