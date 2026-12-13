// Bereich „checklisten“ (AP B1): Checklisten-Editor aus Supabase. Tabellen und RPCs aus supabase/migrations/*_checklisten.sql,
// Mapper in ../checklistDb.ts.
//   Lesen:     Mitglieder mit Bereich „checklisten“ (RLS); Audit aus audit_trail_v (entity_type checklist).
//   Schreiben: Entwurf per insert/update ab Bearbeiter; Freigabe und Deaktivieren nur per RPC.
// Setzt struktur (Prozesse) und pruefkarten (Arbeitsplätze) voraus.
import type { AppState } from '../../types';
import { checklistAuditEntry, checklistFromRow, checklistToRow, versionFromRow, type ChecklistRow, type ChecklistVersionRow } from '../checklistDb';
import { registerChecklistWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';

const AREA = 'checklisten' as const;
const AUDIT_COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';
const org = (): string => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.'); return o; };
const one = <T>(r: { data: unknown; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };

async function load(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [lists, versions, audit] = await Promise.all([
    c.from('checklists').select('*').eq('org_id', orgId).order('nr'),
    c.from('checklist_versions').select('*').eq('org_id', orgId).order('version', { ascending: false }),
    c.from('audit_trail_v').select(AUDIT_COLS).eq('org_id', orgId).eq('entity_type', 'checklist').order('at', { ascending: false }).limit(800),
  ]);
  return {
    checklists: one<ChecklistRow[]>(lists).map(checklistFromRow),
    checklistVersions: one<ChecklistVersionRow[]>(versions).map(versionFromRow),
    serverAudit: { [AREA]: one<AuditTrailRow[]>(audit).map(checklistAuditEntry).reverse() },
  };
}
registerAdapter({ area: AREA, slices: ['checklists', 'checklistVersions', 'serverAudit'], load });

registerChecklistWriter({
  active: () => backendOf(AREA) === 'supabase',
  create: (c) => runQueued(AREA, async () => checklistFromRow(one<ChecklistRow>(await sb().from('checklists').insert({ ...checklistToRow(c), id: c.id, org_id: org(), kind: c.kind }).select('*').single()))),
  save: (c) => runQueued(AREA, async () => {
    const rows = one<ChecklistRow[]>(await sb().from('checklists').update(checklistToRow(c)).eq('org_id', org()).eq('id', c.id).select('*'));
    if (!rows?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Checkliste nicht gefunden).');
    return checklistFromRow(rows[0]);
  }),
  release: (id, note) => runQueued(AREA, async () => versionFromRow(one<ChecklistVersionRow>(await sb().rpc('checklist_release', { p_checklist: id, p_note: note })))),
  setActive: (id, active, reason) => runQueued(AREA, async () => checklistFromRow(one<ChecklistRow>(await sb().rpc('checklist_set_active', { p_checklist: id, p_active: active, p_reason: reason })))),
});
