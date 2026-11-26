// Supabase-Typen für die Stammdaten je Firma (passend zu supabase/migrations/*_stammdaten.sql) + Umwandlung Zeile ⇄ App.
// Beim Umstieg: lesen per select (RLS: alle Mitglieder), Abteilungen und ERP-Name schreiben Host/Administrator,
// Lagerorte Host/Administrator/QM-Leitung. Startwerte einer neuen Organisation nur über RPC master_data_init –
// die Werte kommen aus DEFAULT_DEPARTMENTS / DEFAULT_LOCATIONS (src/types.ts), damit es nur eine Quelle gibt.
// Löschen gibt es nicht (active = false); das Protokoll master_data_log schreibt ausschließlich der Datenbank-Trigger.
import { DEFAULT_DEPARTMENTS, DEFAULT_LOCATIONS, type AppState, type Department, type DokKind, type DokKindCfg, type Shift, type StorageLocation } from '../types';

export interface DepartmentRow { id: string; org_id: string; code: string; name: string; active: boolean; system: boolean; created_at: string; created_by: string; updated_at: string; updated_by: string }
export interface StorageLocationRow {
  id: string; org_id: string; code: string; name: string; kind: StorageLocation['kind']; test_prefix: string; release_place: string; block_place: string;
  dept_code: string; active: boolean; created_at: string; created_by: string; updated_at: string; updated_by: string;
}
/** doc_kinds: nur Abweichungen vom Standard je Dokumentart (Paket 3e), {} = Standard */
export interface OrgSettingsRow { org_id: string; erp_name: string; doc_kinds: Partial<Record<DokKind, DokKindCfg>>; industry: NonNullable<AppState['industry']> | null; updated_at: string; updated_by: string }
/** Schicht (Paket 3d); geschrieben wird nur über die RPC shifts_save */
export interface ShiftRow { id: string; org_id: string; code: string; name: string; start_min: number; end_min: number; sort_order: number; active: boolean; created_at: string; created_by: string; updated_at: string; updated_by: string }
export interface MasterDataLogRow {
  id: number; org_id: string; at: string; by_name: string; by_user: string | null; by_level: string | null;
  entity: 'department' | 'location' | 'settings' | 'picklist' | 'product_group' | 'product' | 'variant' | 'shift'; entity_key: string; action: 'insert' | 'update'; old_data: unknown; new_data: unknown; prev_hash: string | null; hash: string;
}

type Insert<R, Opt extends keyof R> = Omit<R, Opt> & Partial<Pick<R, Opt>>;
type Server = 'id' | 'created_at' | 'updated_at';

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface MasterDataDatabase {
  public: {
    Tables: {
      departments: { Row: DepartmentRow; Insert: Insert<DepartmentRow, Server | 'active' | 'system'>; Update: Partial<Pick<DepartmentRow, 'name' | 'active' | 'updated_by'>>; Relationships: [] };
      storage_locations: {
        Row: StorageLocationRow; Insert: Insert<StorageLocationRow, Server | 'kind' | 'test_prefix' | 'active'>;
        Update: Partial<Pick<StorageLocationRow, 'name' | 'kind' | 'test_prefix' | 'release_place' | 'block_place' | 'dept_code' | 'active' | 'updated_by'>>; Relationships: [];
      };
      org_settings: { Row: OrgSettingsRow; Insert: Insert<OrgSettingsRow, 'updated_at' | 'erp_name' | 'doc_kinds' | 'industry'>; Update: Partial<Pick<OrgSettingsRow, 'erp_name' | 'updated_by'>>; Relationships: [] };
      shifts: { Row: ShiftRow; Insert: never; Update: never; Relationships: [] };
      master_data_log: { Row: MasterDataLogRow; Insert: never; Update: never; Relationships: [] };
    };
    Views: Record<string, never>;
    Functions: {
      shifts_save: { Args: { p_org: string; p_shifts: ShiftPayload[]; p_by_name: string }; Returns: number };
      doc_kinds_save: { Args: { p_org: string; p_kinds: Partial<Record<DokKind, DokKindCfg>>; p_by_name: string }; Returns: Partial<Record<DokKind, DokKindCfg>> };
      master_data_init: { Args: { p_org: string; p_departments: InitDepartment[]; p_locations: InitLocation[]; p_by_name: string }; Returns: { departments: number; locations: number; skipped: boolean } };
    };
    Enums: { storage_kind: StorageLocation['kind'] };
    CompositeTypes: Record<string, never>;
  };
}

// ---------- Umwandlung ----------
export const departmentFromRow = (r: DepartmentRow): Department => ({ code: r.code, name: r.name, active: r.active, ...(r.system ? { system: true } : {}) });
/** Neue Zeile (id/Zeitstempel setzt die Datenbank). system wird nie vom Frontend gesetzt – nur master_data_init legt Systemabteilungen an. */
export const departmentToInsert = (d: Department, orgId: string, by: string): MasterDataDatabase['public']['Tables']['departments']['Insert'] =>
  ({ org_id: orgId, code: d.code, name: d.name.trim(), active: d.active, created_by: by, updated_by: by });
export const departmentToUpdate = (d: Department, by: string): MasterDataDatabase['public']['Tables']['departments']['Update'] => ({ name: d.name.trim(), active: d.active, updated_by: by });

export const locationFromRow = (r: StorageLocationRow): StorageLocation => ({
  code: r.code, name: r.name, kind: r.kind, testPrefix: r.test_prefix, releasePlace: r.release_place, blockPlace: r.block_place, dept: r.dept_code, active: r.active,
});
export const locationToInsert = (l: StorageLocation, orgId: string, by: string): MasterDataDatabase['public']['Tables']['storage_locations']['Insert'] => ({
  org_id: orgId, code: l.code, name: l.name.trim(), kind: l.kind, test_prefix: l.testPrefix.trim(), release_place: l.releasePlace.trim(), block_place: l.blockPlace.trim(),
  dept_code: l.dept, active: l.active, created_by: by, updated_by: by,
});
export const locationToUpdate = (l: StorageLocation, by: string): MasterDataDatabase['public']['Tables']['storage_locations']['Update'] => ({
  name: l.name.trim(), kind: l.kind, test_prefix: l.testPrefix.trim(), release_place: l.releasePlace.trim(), block_place: l.blockPlace.trim(), dept_code: l.dept, active: l.active, updated_by: by,
});

/** Leerer Name = Standardanzeige „ERP“ (siehe erpName() in masterData.ts) */
export const erpNameFromRow = (r: OrgSettingsRow | null | undefined): string => r?.erp_name ?? '';

// ---------- Startwerte für master_data_init ----------
export interface InitDepartment { code: string; name: string; system?: boolean }
export interface InitLocation { code: string; name: string; kind: StorageLocation['kind']; testPrefix: string; releasePlace: string; blockPlace: string; dept: string }
export const initPayload = (departments: Department[] = DEFAULT_DEPARTMENTS, locations: StorageLocation[] = DEFAULT_LOCATIONS): { p_departments: InitDepartment[]; p_locations: InitLocation[] } => ({
  p_departments: departments.filter((d) => d.active).map((d) => ({ code: d.code, name: d.name, ...(d.system ? { system: true } : {}) })),
  p_locations: locations.filter((l) => l.active).map((l) => ({ code: l.code, name: l.name, kind: l.kind, testPrefix: l.testPrefix, releasePlace: l.releasePlace, blockPlace: l.blockPlace, dept: l.dept })),
});

// ---------- Schichten (Paket 3d) ----------
export interface ShiftPayload { code: string; name: string; start: number; end: number; active: boolean }
export const shiftFromRow = (r: ShiftRow): Shift => ({ code: r.code, name: r.name, start: r.start_min, end: r.end_min, order: r.sort_order, active: r.active });
/** Ganzer Satz in Anzeigereihenfolge für shifts_save (Reihenfolge = sort_order) */
export const shiftsPayload = (list: Shift[]): ShiftPayload[] => [...list].sort((a, b) => a.order - b.order).map((x) => ({ code: x.code, name: x.name.trim(), start: x.start, end: x.end, active: x.active }));

// ---------- Dokumentarten (Paket 3e) ----------
/** Gespeicherte Abweichungen (leer = Standard aus src/lib/dokKinds.ts) */
export const dokKindsFromRow = (r: OrgSettingsRow | null | undefined): Partial<Record<DokKind, DokKindCfg>> => r?.doc_kinds ?? {};
