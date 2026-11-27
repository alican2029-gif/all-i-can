// Supabase-Typen für Prozesslandkarte & Organigramm (passend zu supabase/migrations/*_struktur.sql + *_fachdaten_cloud.sql)
// + Umwandlung Zeile ⇄ App. Lesen per select (RLS: alle Mitglieder), schreiben per insert/update (Bearbeiter+),
// Reihenfolge einer Bahn über RPC map_reorder, Freigabe nur über RPC map_release, KI-Vorlage über RPC map_apply_template
// (je eine Transaktion). created_by / updated_by setzt seit AP 1d die Datenbank (actor_name) – das Frontend schickt keinen Namen.
// Hinweis: Die Server-Prüfsumme (map_structure_hash, über kanonisches JSON in SQL) ist eine andere Zahl als die des
// Browser-Prototyps (structureHash) – beide erkennen Änderungen gleich zuverlässig, verglichen wird immer nur innerhalb eines Systems.
import type { AuditEntry, MapProcess, MapProcType, MapRelease, OrgRole, OrgUnit } from '../types';
import type { MapTemplate } from './mapLogic';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';

interface Stamp { created_at: string; created_by: string; updated_at: string; updated_by: string }
export interface OrgUnitRow extends Stamp { id: string; org_id: string; name: string; short: string; parent_id: string | null; dept_code: string | null; active: boolean }
export interface OrgRoleRow extends Stamp { id: string; org_id: string; title: string; unit_id: string | null; reports_to: string | null; holder: string; deputy: string; staff: boolean; active: boolean }
export interface MapProcessRow extends Stamp {
  id: string; org_id: string; name: string; type: MapProcType; sort_order: number; owner_role_id: string | null; purpose: string; input: string; output: string; kpi: string;
  /** Verweise auf Dokumente als Text, solange die Dokumente noch lokal liegen (1i) */
  doc_ids: string[]; locations: string[]; teams: string[]; audit_areas: string[]; active: boolean; retire_reason: string;
}
export interface MapReleaseRow { id: string; org_id: string; version: number; at: string; by_name: string; by_user: string | null; hash: string; note: string; processes: number; roles: number; snapshot: unknown }
export interface MapStateRow { org_id: string; version: number | null; at: string | null; by_name: string | null; released_hash: string | null; current_hash: string; state: 'keine' | 'geaendert' | 'aktuell' }

type Insert<R, Opt extends keyof R> = Omit<R, Opt> & Partial<Pick<R, Opt>>;
type Auto = 'created_at' | 'created_by' | 'updated_at' | 'updated_by';
type TplPayload = Pick<MapTemplate, 'units' | 'roles' | 'processes'>;

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface MapDatabase {
  public: {
    Tables: {
      org_units: { Row: OrgUnitRow; Insert: Insert<OrgUnitRow, Auto | 'short' | 'parent_id' | 'dept_code' | 'active'>; Update: Partial<Pick<OrgUnitRow, 'name' | 'short' | 'parent_id' | 'dept_code' | 'active'>>; Relationships: [] };
      org_roles: { Row: OrgRoleRow; Insert: Insert<OrgRoleRow, Auto | 'unit_id' | 'reports_to' | 'holder' | 'deputy' | 'staff' | 'active'>; Update: Partial<Pick<OrgRoleRow, 'title' | 'unit_id' | 'reports_to' | 'holder' | 'deputy' | 'staff' | 'active'>>; Relationships: [] };
      map_processes: {
        Row: MapProcessRow;
        Insert: Insert<MapProcessRow, Auto | 'sort_order' | 'owner_role_id' | 'purpose' | 'input' | 'output' | 'kpi' | 'doc_ids' | 'locations' | 'teams' | 'audit_areas' | 'active' | 'retire_reason'>;
        Update: Partial<Omit<MapProcessRow, 'id' | 'org_id' | keyof Stamp>>; Relationships: [];
      };
      map_releases: { Row: MapReleaseRow; Insert: never; Update: never; Relationships: [] };
    };
    Views: { map_state: { Row: MapStateRow; Relationships: [] } };
    Functions: {
      /** p_by_name ist seit AP 1d ohne Wirkung (Name setzt der Server) – das Frontend übergibt null */
      map_release: { Args: { p_org: string; p_note: string; p_by_name: string | null }; Returns: MapReleaseRow };
      map_apply_template: { Args: { p_org: string; p_tpl: TplPayload; p_mode: 'ersetzen' | 'ergaenzen'; p_by_name: string | null }; Returns: { processes: number; roles: number; units: number } };
      map_reorder: { Args: { p_org: string; p_type: MapProcType; p_ids: string[] }; Returns: number };
      map_structure_hash: { Args: { p_org: string }; Returns: string };
    };
    Enums: { map_proc_type: MapProcType };
    CompositeTypes: Record<string, never>;
  };
}

// ---------- Zeile → App ----------
export const unitFromRow = (r: OrgUnitRow): OrgUnit => ({ id: r.id, name: r.name, short: r.short, parentId: r.parent_id, deptCode: r.dept_code, active: r.active, createdAt: r.created_at, createdBy: r.created_by });
export const roleFromRow = (r: OrgRoleRow): OrgRole => ({ id: r.id, title: r.title, unitId: r.unit_id, reportsTo: r.reports_to, holder: r.holder, deputy: r.deputy, staff: r.staff, active: r.active, createdAt: r.created_at, createdBy: r.created_by });
export const processFromRow = (r: MapProcessRow): MapProcess => ({
  id: r.id, name: r.name, type: r.type, order: r.sort_order, ownerRoleId: r.owner_role_id, purpose: r.purpose, input: r.input, output: r.output, kpi: r.kpi,
  docIds: r.doc_ids ?? [], locations: r.locations ?? [], teams: r.teams ?? [], auditAreas: r.audit_areas ?? [], active: r.active, createdAt: r.created_at, createdBy: r.created_by,
});
export const releaseFromRow = (r: MapReleaseRow): MapRelease => ({ id: r.id, version: r.version, at: r.at, by: r.by_name, hash: r.hash, note: r.note, processes: r.processes, roles: r.roles });

// ---------- App → Zeile ----------
type T = MapDatabase['public']['Tables'];
export const unitToUpdate = (u: OrgUnit): T['org_units']['Update'] => ({ name: u.name.trim(), short: u.short, parent_id: u.parentId, dept_code: u.deptCode ?? null, active: u.active });
export const unitToInsert = (u: OrgUnit, orgId: string): T['org_units']['Insert'] => ({ id: u.id, org_id: orgId, ...unitToUpdate(u), name: u.name.trim() });
export const roleToUpdate = (x: OrgRole): T['org_roles']['Update'] => ({ title: x.title.trim(), unit_id: x.unitId, reports_to: x.reportsTo, holder: x.holder.trim(), deputy: x.deputy.trim(), staff: x.staff, active: x.active });
export const roleToInsert = (x: OrgRole, orgId: string): T['org_roles']['Insert'] => ({ id: x.id, org_id: orgId, ...roleToUpdate(x), title: x.title.trim() });
/** Änderung eines Prozesses – Reihenfolge nur bei Wechsel der Art (sonst map_reorder) */
export const processToUpdate = (p: MapProcess, opts: { withOrder?: boolean; retireReason?: string } = {}): T['map_processes']['Update'] => ({
  name: p.name.trim(), type: p.type, owner_role_id: p.ownerRoleId, purpose: p.purpose, input: p.input, output: p.output, kpi: p.kpi,
  doc_ids: p.docIds, locations: p.locations, teams: p.teams, audit_areas: p.auditAreas, active: p.active,
  ...(opts.withOrder ? { sort_order: p.order } : {}), ...(opts.retireReason !== undefined ? { retire_reason: opts.retireReason } : {}),
});
export const processToInsert = (p: MapProcess, orgId: string): T['map_processes']['Insert'] => ({ id: p.id, org_id: orgId, ...processToUpdate(p, { withOrder: true }), name: p.name.trim(), type: p.type });
export const templatePayload = (t: MapTemplate): TplPayload => ({ units: t.units, roles: t.roles, processes: t.processes });

// ---------- Audit-Trail aus audit_log (AP 1d) ----------
// Jede Zeilenänderung schreibt der Trigger audit_row (entity_type 'struktur', entity_id = id der Zeile, changes {feld: {old, new}}),
// die Freigabe schreibt map_release (action 'release'). Für die Anzeige wird daraus ein Eintrag wie im lokalen Audit-Trail.
type Change = { old?: unknown; new?: unknown };
const TYPE_SHORT: Record<string, string> = { fuehrung: 'Führungsprozess', kern: 'Kernprozess', unterstuetzung: 'Unterstützungsprozess' };
const PROC_FIELD: Record<string, string> = { name: 'Name', purpose: 'Zweck', input: 'Input', output: 'Output', kpi: 'Kennzahl', audit_areas: 'Fragen-Bereiche im Systemaudit' };
const ROLE_FIELD: Record<string, string> = { title: 'Bezeichnung', holder: 'Inhaber', deputy: 'Vertretung' };
const UNIT_FIELD: Record<string, string> = { name: 'Name', short: 'Kürzel' };
const show = (v: unknown) => (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) ? '(leer)' : `„${Array.isArray(v) ? v.join(', ') : String(v)}“`);

export interface StrukturLookup { unit(id: string): OrgUnit | undefined; role(id: string): OrgRole | undefined; process(id: string): MapProcess | undefined }

/** Ein Eintrag aus audit_trail_v (source 'audit', entity_type 'struktur') → Eintrag für den Audit-Trail; null = nicht anzeigen */
export function strukturAuditEntry(r: AuditTrailRow, look: StrukturLookup): AuditEntry | null {
  if (r.entity_type !== 'struktur') return null;
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, entityType: 'struktur' as const, entityId: r.entity_id, hash: r.hash };
  if (r.action === 'release') return { ...base, ref: r.ref || 'Freigabe', text: r.text };
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const nw = (k: string) => ch[k]?.new;
  const isNew = r.action === 'insert';
  const roleName = (id: unknown) => (id ? look.role(String(id))?.title ?? '(gelöscht)' : '');
  const unitName = (id: unknown) => (id ? look.unit(String(id))?.name ?? '(unbekannt)' : '');
  const p = look.process(r.entity_id), ro = look.role(r.entity_id), u = look.unit(r.entity_id);
  const fields = (labels: Record<string, string>) => Object.keys(labels).filter((k) => k in ch).map((k) => `${labels[k]}: ${show(ch[k].old)} → ${show(ch[k].new)}`);
  let ref: string, text: string;
  if (p) {
    ref = p.name;
    if (isNew) text = `Prozess angelegt: ${String(nw('name'))} · ${TYPE_SHORT[String(nw('type'))] ?? ''} · verantwortlich ${roleName(nw('owner_role_id')) || '–'}`;
    else if ('active' in ch && nw('active') === false) text = `Prozess stillgelegt: ${p.name}${ch.retire_reason?.new ? ` – Grund: ${String(ch.retire_reason.new)}` : ''}`;
    else {
      const parts = fields(PROC_FIELD);
      if ('type' in ch) parts.push(`Art: ${TYPE_SHORT[String(ch.type.old)] ?? ''} → ${TYPE_SHORT[String(ch.type.new)] ?? ''}`);
      if ('owner_role_id' in ch) parts.push(`Verantwortung: ${show(roleName(ch.owner_role_id.old))} → ${show(roleName(ch.owner_role_id.new))}`);
      for (const [k, l] of [['doc_ids', 'Dokumente'], ['locations', 'Fehlerorte'], ['teams', 'Teams']] as const) if (k in ch) parts.push(`Verknüpfung ${l}: ${(Array.isArray(nw(k)) ? (nw(k) as unknown[]).length : 0)} Einträge`);
      if ('sort_order' in ch && !('type' in ch)) parts.push(`Reihenfolge: jetzt Position ${Number(nw('sort_order')) + 1}`);
      if ('active' in ch) parts.push('wieder aktiviert');
      if (!parts.length) return null;
      text = `Prozess geändert: ${parts.join(' · ')}`;
    }
  } else if (ro) {
    ref = ro.title;
    if (isNew) text = `Rolle angelegt: ${String(nw('title'))}${nw('staff') ? ' (Stabsstelle)' : ''} · ${unitName(nw('unit_id')) || 'ohne Abteilung'} · berichtet an ${roleName(nw('reports_to')) || '–'} · Inhaber ${String(nw('holder') || 'unbesetzt')}`;
    else if ('active' in ch && nw('active') === false) text = `Rolle aufgelöst: ${ro.title}`;
    else {
      const parts = fields(ROLE_FIELD);
      if ('unit_id' in ch) parts.push(`Abteilung: ${show(unitName(ch.unit_id.old))} → ${show(unitName(ch.unit_id.new))}`);
      if ('reports_to' in ch) parts.push(`berichtet an: ${show(roleName(ch.reports_to.old))} → ${show(roleName(ch.reports_to.new))}`);
      if ('staff' in ch) parts.push(`Stabsstelle: ${ch.staff.old ? 'ja' : 'nein'} → ${ch.staff.new ? 'ja' : 'nein'}`);
      if ('active' in ch) parts.push('wieder aktiviert');
      if (!parts.length) return null;
      text = `Rolle geändert: ${parts.join(' · ')}`;
    }
  } else if (u) {
    ref = u.name;
    if (isNew) text = `Abteilung angelegt: ${String(nw('name'))} (${String(nw('short') ?? '')})${nw('parent_id') ? ` unter ${unitName(nw('parent_id'))}` : ''}${nw('dept_code') ? ` · Stammdaten-Abteilung ${String(nw('dept_code'))}` : ''}`;
    else if ('active' in ch && nw('active') === false) text = `Abteilung aufgelöst: ${u.name}`;
    else {
      const parts = fields(UNIT_FIELD);
      if ('parent_id' in ch) parts.push(`übergeordnet: ${show(unitName(ch.parent_id.old))} → ${show(unitName(ch.parent_id.new))}`);
      if ('dept_code' in ch) parts.push(`Stammdaten-Abteilung: ${show(ch.dept_code.old)} → ${show(ch.dept_code.new)}`);
      if ('active' in ch) parts.push('wieder aktiviert');
      if (!parts.length) return null;
      text = `Abteilung geändert: ${parts.join(' · ')}`;
    }
  } else {
    // Datensatz nicht (mehr) geladen – allgemeiner Text des Servers
    ref = r.ref || 'Struktur';
    text = r.text || 'Geändert';
  }
  return { ...base, ref, text };
}
