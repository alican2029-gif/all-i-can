// Supabase-Typen für Prozesslandkarte & Organigramm (passend zu supabase/migrations/*_struktur.sql) + Umwandlung Zeile ⇄ App.
// Beim Umstieg: lesen per select (RLS: alle Mitglieder), schreiben per insert/update (Bearbeiter+),
// Freigabe nur über RPC map_release, KI-Vorlage über RPC map_apply_template (eine Transaktion).
// Hinweis: Die Server-Prüfsumme (map_structure_hash, über kanonisches JSON in SQL) ist eine andere Zahl als die des
// Browser-Prototyps (structureHash) – beide erkennen Änderungen gleich zuverlässig, verglichen wird immer nur innerhalb eines Systems.
import type { MapProcess, MapProcType, MapRelease, OrgRole, OrgUnit } from '../types';
import type { MapTemplate } from './mapLogic';

export interface OrgUnitRow { id: string; org_id: string; name: string; short: string; parent_id: string | null; active: boolean; created_at: string; created_by: string }
export interface OrgRoleRow { id: string; org_id: string; title: string; unit_id: string | null; reports_to: string | null; holder: string; deputy: string; staff: boolean; active: boolean; created_at: string; created_by: string }
export interface MapProcessRow {
  id: string; org_id: string; name: string; type: MapProcType; sort_order: number; owner_role_id: string | null; purpose: string; input: string; output: string; kpi: string;
  doc_ids: string[]; locations: string[]; teams: string[]; audit_areas: string[]; active: boolean; created_at: string; created_by: string;
}
export interface MapReleaseRow { id: string; org_id: string; version: number; at: string; by_name: string; by_user: string | null; hash: string; note: string; processes: number; roles: number; snapshot: unknown }
export interface MapStateRow { org_id: string; version: number | null; at: string | null; by_name: string | null; released_hash: string | null; current_hash: string; state: 'keine' | 'geaendert' | 'aktuell' }

type Insert<R, Opt extends keyof R> = Omit<R, Opt> & Partial<Pick<R, Opt>>;

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface MapDatabase {
  public: {
    Tables: {
      org_units: { Row: OrgUnitRow; Insert: Insert<OrgUnitRow, 'id' | 'short' | 'parent_id' | 'active' | 'created_at'>; Update: Partial<Omit<OrgUnitRow, 'id' | 'org_id' | 'created_at' | 'created_by'>>; Relationships: [] };
      org_roles: { Row: OrgRoleRow; Insert: Insert<OrgRoleRow, 'id' | 'unit_id' | 'reports_to' | 'holder' | 'deputy' | 'staff' | 'active' | 'created_at'>; Update: Partial<Omit<OrgRoleRow, 'id' | 'org_id' | 'created_at' | 'created_by'>>; Relationships: [] };
      map_processes: { Row: MapProcessRow; Insert: Insert<MapProcessRow, 'id' | 'sort_order' | 'owner_role_id' | 'purpose' | 'input' | 'output' | 'kpi' | 'doc_ids' | 'locations' | 'teams' | 'audit_areas' | 'active' | 'created_at'>; Update: Partial<Omit<MapProcessRow, 'id' | 'org_id' | 'created_at' | 'created_by'>>; Relationships: [] };
      map_releases: { Row: MapReleaseRow; Insert: never; Update: never; Relationships: [] };
    };
    Views: { map_state: { Row: MapStateRow; Relationships: [] } };
    Functions: {
      map_release: { Args: { p_org: string; p_note: string; p_by_name: string }; Returns: MapReleaseRow };
      map_apply_template: { Args: { p_org: string; p_tpl: Pick<MapTemplate, 'units' | 'roles' | 'processes'>; p_mode: 'ersetzen' | 'ergaenzen'; p_by_name: string }; Returns: { processes: number; roles: number; units: number } };
      map_structure_hash: { Args: { p_org: string }; Returns: string };
    };
    Enums: { map_proc_type: MapProcType };
    CompositeTypes: Record<string, never>;
  };
}

// ---------- Umwandlung ----------
export const unitFromRow = (r: OrgUnitRow): OrgUnit => ({ id: r.id, name: r.name, short: r.short, parentId: r.parent_id, active: r.active, createdAt: r.created_at, createdBy: r.created_by });
export const unitToRow = (u: OrgUnit, orgId: string): OrgUnitRow => ({ id: u.id, org_id: orgId, name: u.name, short: u.short, parent_id: u.parentId, active: u.active, created_at: u.createdAt, created_by: u.createdBy });
export const roleFromRow = (r: OrgRoleRow): OrgRole => ({ id: r.id, title: r.title, unitId: r.unit_id, reportsTo: r.reports_to, holder: r.holder, deputy: r.deputy, staff: r.staff, active: r.active, createdAt: r.created_at, createdBy: r.created_by });
export const roleToRow = (x: OrgRole, orgId: string): OrgRoleRow => ({ id: x.id, org_id: orgId, title: x.title, unit_id: x.unitId, reports_to: x.reportsTo, holder: x.holder, deputy: x.deputy, staff: x.staff, active: x.active, created_at: x.createdAt, created_by: x.createdBy });
export const processFromRow = (r: MapProcessRow): MapProcess => ({
  id: r.id, name: r.name, type: r.type, order: r.sort_order, ownerRoleId: r.owner_role_id, purpose: r.purpose, input: r.input, output: r.output, kpi: r.kpi,
  docIds: r.doc_ids ?? [], locations: r.locations ?? [], teams: r.teams ?? [], auditAreas: r.audit_areas ?? [], active: r.active, createdAt: r.created_at, createdBy: r.created_by,
});
export const processToRow = (p: MapProcess, orgId: string): MapProcessRow => ({
  id: p.id, org_id: orgId, name: p.name, type: p.type, sort_order: p.order, owner_role_id: p.ownerRoleId, purpose: p.purpose, input: p.input, output: p.output, kpi: p.kpi,
  doc_ids: p.docIds, locations: p.locations, teams: p.teams, audit_areas: p.auditAreas, active: p.active, created_at: p.createdAt, created_by: p.createdBy,
});
export const releaseFromRow = (r: MapReleaseRow): MapRelease => ({ id: r.id, version: r.version, at: r.at, by: r.by_name, hash: r.hash, note: r.note, processes: r.processes, roles: r.roles });
