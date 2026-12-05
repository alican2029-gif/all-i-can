// Supabase-Typen für die Schichtübergabe (AP 5e, passend zu supabase/migrations/*_schichtuebergabe.sql) + Umwandlung Zeile ⇄ App.
// Übergaben nur per RPC (handover_open/_submit/_take); Punkte per insert/update, solange die Übergabe in Arbeit ist; Schließen per RPC.
// Audit-Einträge aus audit_trail_v (entity_type uebergabe, entity_id = Übergabe).
import type { AuditEntry, HandoverItem, ShiftHandover } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { KIND_LABEL, TRAFFIC_LABEL } from './handoverLogic';

export interface ShiftHandoverRow {
  id: string; org_id: string; site_id: string | null; scope: ShiftHandover['scope']; workplace_id: string | null; area_key: string | null; scope_name: string;
  shift_day: string; shift_code: string; shift_name: string; status: ShiftHandover['status']; traffic: ShiftHandover['traffic']; summary: string;
  handed_by: string; handed_by_user_id: string | null; handed_at: string | null; taken_by: string; taken_by_user_id: string | null; taken_at: string | null;
  handed_by_employee_id?: string | null; handed_device_id?: string | null; taken_by_employee_id?: string | null; taken_device_id?: string | null;
  take_note: string; alone: boolean; alone_reason: string; created_at: string; created_by: string; updated_at: string; updated_by: string;
}
export interface HandoverItemRow {
  id: string; org_id: string; handover_id: string; kind: HandoverItem['kind']; text: string; photo_key: string | null; open: boolean;
  link_type: '' | 'defect' | 'sfm' | 'asset'; link_id: string; link_label: string; closed_at: string | null; closed_by: string; close_note: string;
  removed: boolean; created_at: string; created_by: string; updated_at: string; updated_by: string;
}

export const handoverFromRow = (r: ShiftHandoverRow): ShiftHandover => ({
  id: r.id, scope: r.scope, refId: (r.scope === 'arbeitsplatz' ? r.workplace_id : r.area_key) ?? '', scopeName: r.scope_name, day: r.shift_day, shift: r.shift_code, shiftName: r.shift_name,
  status: r.status, traffic: r.traffic, summary: r.summary,
  handedBy: r.handed_by, ...(r.handed_by_user_id ? { handedByUserId: r.handed_by_user_id } : {}), ...(r.handed_at ? { handedAt: r.handed_at } : {}),
  takenBy: r.taken_by, ...(r.taken_by_user_id ? { takenByUserId: r.taken_by_user_id } : {}), ...(r.taken_at ? { takenAt: r.taken_at } : {}),
  ...(r.handed_by_employee_id ? { handedByEmployeeId: r.handed_by_employee_id } : {}), ...(r.handed_device_id ? { handedDeviceId: r.handed_device_id } : {}),
  ...(r.taken_by_employee_id ? { takenByEmployeeId: r.taken_by_employee_id } : {}), ...(r.taken_device_id ? { takenDeviceId: r.taken_device_id } : {}),
  takeNote: r.take_note, alone: r.alone, aloneReason: r.alone_reason, createdAt: r.created_at, createdBy: r.created_by,
});
export const itemFromRow = (r: HandoverItemRow): HandoverItem => ({
  id: r.id, handoverId: r.handover_id, kind: r.kind, text: r.text, ...(r.photo_key ? { photoKey: r.photo_key } : {}), open: r.open,
  ...(r.link_type ? { link: { type: r.link_type, id: r.link_id, label: r.link_label } } : {}),
  ...(r.closed_at ? { closedAt: r.closed_at, closedBy: r.closed_by, closeNote: r.close_note } : {}),
  removed: r.removed, by: r.created_by, createdAt: r.created_at,
});
/** Neuer Punkt → Zeile (Name, Zeit und Abschluss setzt die Datenbank) */
export const itemToInsert = (i: HandoverItem, orgId: string) => ({
  id: i.id, org_id: orgId, handover_id: i.handoverId, kind: i.kind, text: i.text, photo_key: i.photoKey ?? null, open: i.open,
  link_type: i.link?.type ?? '', link_id: i.link?.id ?? '', link_label: i.link?.label ?? '',
});
export type ItemPatch = Partial<Pick<HandoverItem, 'kind' | 'text' | 'open' | 'photoKey' | 'link' | 'removed'>>;
export function itemPatchToRow(p: ItemPatch): Record<string, unknown> {
  const u: Record<string, unknown> = {};
  if (p.kind !== undefined) u.kind = p.kind;
  if (p.text !== undefined) u.text = p.text;
  if (p.open !== undefined) u.open = p.open;
  if ('photoKey' in p) u.photo_key = p.photoKey ?? null;
  if ('link' in p) { u.link_type = p.link?.type ?? ''; u.link_id = p.link?.id ?? ''; u.link_label = p.link?.label ?? ''; }
  if (p.removed !== undefined) u.removed = p.removed;
  return u;
}

const TRAFFIC_SHORT: Record<string, string> = { gruen: 'grün', gelb: 'gelb', rot: 'rot' };
/** audit_trail_v-Zeile (entity_type uebergabe) → Eintrag der App */
export function handoverAuditEntry(r: AuditTrailRow): AuditEntry {
  const ch = (r.changes ?? {}) as Record<string, { old?: unknown; new?: unknown }>;
  const ref = (r as unknown as { ref?: string }).ref ?? '';
  let text = r.text;
  if (r.action === 'insert' && !ch._t) text = `Übergabe angelegt: ${ref}`;
  else if (ch.status?.new === 'uebergeben') {
    const t = String(ch.traffic?.new ?? 'gruen');
    text = `Übergeben – Ampel ${TRAFFIC_SHORT[t] ?? t} (${TRAFFIC_LABEL[t as keyof typeof TRAFFIC_LABEL] ?? ''})${ch.summary?.new ? `: „${String(ch.summary.new)}“` : ''}`;
  } else if (ch.status?.new === 'uebernommen') {
    text = `Übernommen${ch.alone?.new === true ? ` (allein in der Schicht – Begründung: „${String(ch.alone_reason?.new ?? '')}“)` : ''}${ch.take_note?.new ? ` – Notiz „${String(ch.take_note.new)}“` : ''}`;
  } else if (ch._t && r.action === 'insert' && ch.kind) {
    text = `Punkt ${KIND_LABEL[String(ch.kind.new) as keyof typeof KIND_LABEL] ?? ''}${ch.open?.new ? ' (offen für die nächste Schicht)' : ''}: ${String(ch.text?.new ?? '')}`;
  }
  return { id: `srv-${r.source}-${r.id}`, ts: r.at, user: r.by_name, role: auditRoleOf(r.by_level), entityType: 'uebergabe', entityId: r.entity_id, ref, text, hash: r.hash ?? '' };
}
