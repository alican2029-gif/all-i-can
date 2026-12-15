// Massenbearbeitung (E4-2): nur Supabase, kein eigener Bereich (DataArea) und kein lokaler Modus.
// Lesen/Schreiben ausschließlich über RPC (bulk_overview, bulk_list, bulk_preview, bulk_apply) – Rechte, Modul-Schalter,
// Prüfwert, Alles-oder-nichts und Audit prüft der Server. Nach einem Lauf lädt runQueued den betroffenen Bereich neu.
import type { AuditEntry } from '../../types';
import { bulkAuditEntries, type BulkAction, type BulkArea, type BulkList, type BulkMoveField, type BulkOverview, type BulkPreview, type BulkResult, moveDef } from '../bulkLogic';
import { auditRoleOf, type AuditTrailRow } from '../masterDataDb';
import { getActiveOrg, runQueued } from './adapter';
import type { DataArea } from './backends';
import { sb } from './client';

const orgOrThrow = () => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};

export async function loadBulkOverviewCloud(): Promise<BulkOverview> {
  const r = await sb().rpc('bulk_overview', { p_org: orgOrThrow() });
  if (r.error) throw r.error;
  return r.data as BulkOverview;
}
export async function loadBulkListCloud(area: BulkArea, search: string, state: 'alle' | 'aktiv' | 'inaktiv'): Promise<BulkList> {
  const r = await sb().rpc('bulk_list', { p_org: orgOrThrow(), p_area: area, p_search: search, p_state: state });
  if (r.error) throw r.error;
  return r.data as BulkList;
}
export async function previewBulkCloud(area: BulkArea, ids: string[], action: BulkAction, reason: string): Promise<BulkPreview> {
  const r = await sb().rpc('bulk_preview', { p_org: orgOrThrow(), p_area: area, p_ids: ids, p_action: action, p_reason: reason });
  if (r.error) throw r.error;
  return r.data as BulkPreview;
}

/** Datenbereich, der nach einem Lauf neu geladen wird (Adapter des jeweiligen Bereichs) */
export const BULK_RELOAD: Record<BulkArea, DataArea> = {
  artikel: 'artikel', varianten: 'artikel', lieferanten: 'lieferanten', arbeitsplaetze: 'pruefkarten', anlagen: 'anlagen',
  pruefmittel: 'anlagen', qualifikationen: 'schulungen', auswahllisten: 'auswahllisten',
};
export const applyBulkCloud = (area: BulkArea, ids: string[], action: BulkAction, reason: string, check: string, ack: boolean) =>
  runQueued(BULK_RELOAD[area], async () => {
    const r = await sb().rpc('bulk_apply', { p_org: orgOrThrow(), p_area: area, p_ids: ids, p_action: action, p_reason: reason, p_check: check, p_ack: ack });
    if (r.error) throw r.error;
    return r.data as BulkResult;
  });

/** Sammel-Einträge für die Historien eines Adapters (je Lauf und – wo bekannt – je Datensatz) */
export async function loadBulkAuditCloud(orgId: string, areas: BulkArea[]): Promise<AuditEntry[]> {
  const r = await sb().from('audit_trail_v')
    .select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash')
    .eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'massenbearbeitung').order('at', { ascending: false }).limit(200);
  if (r.error) throw r.error;
  return bulkAuditEntries((r.data ?? []) as unknown as AuditTrailRow[], areas, auditRoleOf);
}

// ---------- Umhängen (E4-5) ----------
export interface BulkMoveOption { value: string; label: string }
export async function loadMoveOptionsCloud(field: BulkMoveField): Promise<BulkMoveOption[]> {
  const r = await sb().rpc('bulk_move_options', { p_org: orgOrThrow(), p_field: field });
  if (r.error) throw r.error;
  return (Array.isArray(r.data) ? r.data : []) as BulkMoveOption[];
}
export async function previewMoveCloud(field: BulkMoveField, ids: string[], target: string): Promise<BulkPreview> {
  const r = await sb().rpc('bulk_move_preview', { p_org: orgOrThrow(), p_field: field, p_ids: ids, p_target: target });
  if (r.error) throw r.error;
  return r.data as BulkPreview;
}
export const applyMoveCloud = (field: BulkMoveField, ids: string[], target: string, check: string) =>
  runQueued(BULK_RELOAD[moveDef(field)?.area ?? 'anlagen'], async () => {
    const r = await sb().rpc('bulk_move_apply', { p_org: orgOrThrow(), p_field: field, p_ids: ids, p_target: target, p_check: check });
    if (r.error) throw r.error;
    return r.data as BulkResult;
  });
