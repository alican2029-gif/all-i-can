// Supabase-Typen für die Stammdaten je Firma (passend zu supabase/migrations/*_stammdaten.sql) + Umwandlung Zeile ⇄ App.
// Lesen per select (RLS: alle Mitglieder), Abteilungen und ERP-Name schreiben Host/Administrator,
// Lagerorte Host/Administrator/QM-Leitung. created_by / updated_by setzt seit AP 1c die Datenbank (actor_name) –
// das Frontend schickt keinen Namen mehr mit. Startwerte einer neuen Organisation nur über RPC master_data_init –
// die Werte kommen aus DEFAULT_DEPARTMENTS / DEFAULT_LOCATIONS (src/types.ts), damit es nur eine Quelle gibt.
// Löschen gibt es nicht (active = false); das Protokoll master_data_log schreibt ausschließlich der Datenbank-Trigger.
import { DEFAULT_DEPARTMENTS, DEFAULT_LOCATIONS, DOK_KIND_LABEL, LEVEL_ROLE, type AccessLevel, type AppState, type AuditEntry, type Department, type PersonDept, type DokKind, type DokKindCfg, type Shift, type StorageLocation } from '../types';

export interface DepartmentRow { id: string; org_id: string; code: string; name: string; active: boolean; system: boolean; first_review?: boolean; first_review_days?: number; created_at: string; created_by: string; updated_at: string; updated_by: string }
/** Paket 5.3a: Zuordnung Person ⇄ Abteilung (Entziehen über active/valid_to, nie Löschen) */
export interface PersonDeptRow { id: string; org_id: string; user_id: string; dept_code: string; active: boolean; valid_from: string; valid_to: string | null }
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
  /** 1 = alte Prüfsumme (bis AP 1c), 2 = UTC, alle Felder */
  hash_v: 1 | 2;
}
/** Zeile der Ansicht audit_trail_v (zentraler Audit-Trail + Stammdaten-Protokoll) */
export interface AuditTrailRow {
  source: 'audit' | 'stammdaten'; id: number; org_id: string; at: string; by_user: string | null; by_name: string; by_level: string | null;
  entity_type: string; entity_id: string; ref?: string; action: string; changes: { old?: Record<string, unknown> | null; new?: Record<string, unknown> | null } | null; text: string; hash: string;
}

type Insert<R, Opt extends keyof R> = Omit<R, Opt> & Partial<Pick<R, Opt>>;
/** Setzt die Datenbank: Schlüssel, Zeitstempel und – seit AP 1c – der Name der handelnden Person */
type Server = 'id' | 'created_at' | 'updated_at' | 'created_by' | 'updated_by';

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface MasterDataDatabase {
  public: {
    Tables: {
      departments: { Row: DepartmentRow; Insert: Insert<DepartmentRow, Server | 'active' | 'system'>; Update: Partial<Pick<DepartmentRow, 'name' | 'active'>>; Relationships: [] };
      storage_locations: {
        Row: StorageLocationRow; Insert: Insert<StorageLocationRow, Server | 'kind' | 'test_prefix' | 'active'>;
        Update: Partial<Pick<StorageLocationRow, 'name' | 'kind' | 'test_prefix' | 'release_place' | 'block_place' | 'dept_code' | 'active'>>; Relationships: [];
      };
      org_settings: { Row: OrgSettingsRow; Insert: Insert<OrgSettingsRow, 'updated_at' | 'updated_by' | 'erp_name' | 'doc_kinds' | 'industry'>; Update: Partial<Pick<OrgSettingsRow, 'erp_name'>>; Relationships: [] };
      person_departments: { Row: PersonDeptRow; Insert: never; Update: never; Relationships: [] };
      shifts: { Row: ShiftRow; Insert: never; Update: never; Relationships: [] };
      master_data_log: { Row: MasterDataLogRow; Insert: never; Update: never; Relationships: [] };
    };
    Views: Record<string, never>;
    Functions: {
      // p_by_name: seit AP 1c ohne Wirkung (Name setzt die Datenbank) – null übergeben
      dept_first_review_set: { Args: { p_org: string; p_dept: string; p_on: boolean; p_days: number }; Returns: unknown };
      person_dept_set: { Args: { p_org: string; p_user: string; p_dept: string; p_active: boolean }; Returns: unknown };
      shifts_save: { Args: { p_org: string; p_shifts: ShiftPayload[]; p_by_name: null }; Returns: number };
      doc_kinds_save: { Args: { p_org: string; p_kinds: Partial<Record<DokKind, DokKindCfg>>; p_by_name: null }; Returns: Partial<Record<DokKind, DokKindCfg>> };
      master_data_init: { Args: { p_org: string; p_departments: InitDepartment[]; p_locations: InitLocation[]; p_by_name: null }; Returns: { departments: number; locations: number; skipped: boolean } };
      master_data_verify: { Args: { p_org: string }; Returns: { ok: boolean; entries: number; broken_at: number | null; legacy: number }[] };
    };
    Enums: { storage_kind: StorageLocation['kind'] };
    CompositeTypes: Record<string, never>;
  };
}

// ---------- Umwandlung ----------
export const departmentFromRow = (r: DepartmentRow): Department => ({ code: r.code, name: r.name, active: r.active, ...(r.system ? { system: true } : {}), ...(r.first_review ? { firstReview: true } : {}), ...(r.first_review_days ? { firstReviewDays: r.first_review_days } : {}) });
export const personDeptFromRow = (r: PersonDeptRow): PersonDept => ({ id: r.id, userId: r.user_id, dept: r.dept_code, active: r.active, validFrom: r.valid_from, validTo: r.valid_to });
/** Neue Zeile (id/Zeitstempel setzt die Datenbank). system wird nie vom Frontend gesetzt – nur master_data_init legt Systemabteilungen an. */
export const departmentToInsert = (d: Department, orgId: string): MasterDataDatabase['public']['Tables']['departments']['Insert'] =>
  ({ org_id: orgId, code: d.code, name: d.name.trim(), active: d.active });
export const departmentToUpdate = (d: Department): MasterDataDatabase['public']['Tables']['departments']['Update'] => ({ name: d.name.trim(), active: d.active });

export const locationFromRow = (r: StorageLocationRow): StorageLocation => ({
  code: r.code, name: r.name, kind: r.kind, testPrefix: r.test_prefix, releasePlace: r.release_place, blockPlace: r.block_place, dept: r.dept_code, active: r.active,
});
export const locationToInsert = (l: StorageLocation, orgId: string): MasterDataDatabase['public']['Tables']['storage_locations']['Insert'] => ({
  org_id: orgId, code: l.code, name: l.name.trim(), kind: l.kind, test_prefix: l.testPrefix.trim(), release_place: l.releasePlace.trim(), block_place: l.blockPlace.trim(),
  dept_code: l.dept, active: l.active,
});
export const locationToUpdate = (l: StorageLocation): MasterDataDatabase['public']['Tables']['storage_locations']['Update'] => ({
  name: l.name.trim(), kind: l.kind, test_prefix: l.testPrefix.trim(), release_place: l.releasePlace.trim(), block_place: l.blockPlace.trim(), dept_code: l.dept, active: l.active,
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

// ---------- Audit-Trail aus dem Stammdaten-Protokoll (AP 1c) ----------
// Die Datenbank protokolliert jede Änderung in master_data_log (alt/neu als JSON). Für die Anzeige im Werkzeug wird daraus
// ein Eintrag wie im lokalen Audit-Trail (entityType 'system', entityId wie bisher in masterData/shifts/dokKinds).
const DEPT_FIELD: Record<string, string> = { name: 'Name', active: 'Status' };
const LOC_FIELD: Record<string, string> = { name: 'Name', kind: 'Art', test_prefix: 'Prüfplatz-Präfix', release_place: 'Freigabeplatz', block_place: 'Sperrplatz', dept_code: 'Umbuchung durch', active: 'Status' };
const SETTINGS_FIELD: Record<string, string> = { erp_name: 'ERP-System', company_address: 'Anschrift', claim: 'Claim', timezone: 'Zeitzone', security: 'Sicherheitsregeln', industry: 'Branche', setup_at: 'Einrichtung', demo_data: 'Demo-Daten', ai_live_content: 'KI darf Live-Inhalte auswerten', ai_asset_chat: 'Anlagen-KI am Tablet', ai_provider: 'KI-Anbieter', ai_model: 'KI-Modell (Ollama)' };
const AI_PROVIDER: Record<string, string> = { sim: 'Eingebaute Simulation', ollama: 'Lokale KI (Ollama)', n8n: 'n8n' };
const SKIP = new Set(['id', 'org_id', 'code', 'sort_order', 'source', 'system']);

const hm = (m: unknown) => { const n = Number(m); return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; };
function show(key: string, v: unknown): string {
  if (key === 'active') return v ? 'aktiv' : 'deaktiviert';
  if (v === null || v === undefined || v === '') return '(leer)';
  if (key === 'ai_provider') return `„${AI_PROVIDER[String(v)] ?? String(v)}“`;
  if (typeof v === 'boolean') return v ? 'Ja' : 'Nein';
  if (typeof v === 'object') return JSON.stringify(v);
  return `„${String(v)}“`;
}
function changes(old: Record<string, unknown>, nw: Record<string, unknown>, labels: Record<string, string>): string[] {
  return Object.keys(nw).filter((k) => !SKIP.has(k) && JSON.stringify(old[k]) !== JSON.stringify(nw[k]))
    .map((k) => (k === 'active' ? (nw[k] ? 'reaktiviert' : 'deaktiviert') : `${labels[k] ?? k}: ${show(k, old[k])} → ${show(k, nw[k])}`));
}
function dokKindsText(old: unknown, nw: unknown): string {
  const o = (old ?? {}) as Partial<Record<DokKind, DokKindCfg>>, n = (nw ?? {}) as Partial<Record<DokKind, DokKindCfg>>;
  const kinds = Object.keys(DOK_KIND_LABEL).filter((k) => JSON.stringify(o[k as DokKind]) !== JSON.stringify(n[k as DokKind])) as DokKind[];
  return `Dokumentarten geändert: ${kinds.map((k) => n[k]?.label ?? DOK_KIND_LABEL[k]).join(', ') || '–'} (gilt für neue Nummern)`;
}

/** Rolle für die Anzeige aus by_level (Betreiber und Unbekanntes → QM-Leitung, wie bisher) */
export function auditRoleOf(byLevel: string | null): AuditEntry['role'] {
  const level = byLevel as AccessLevel | 'operator' | null;
  return level && level !== 'operator' && level in LEVEL_ROLE ? LEVEL_ROLE[level as AccessLevel] : 'leitung';
}

/** Ein Eintrag aus audit_trail_v (source 'stammdaten') → Eintrag für den Audit-Trail im Werkzeug; null = nicht anzeigen */
export function masterAuditEntry(r: AuditTrailRow): AuditEntry | null {
  const nw = (r.changes?.new ?? {}) as Record<string, unknown>;
  const old = (r.changes?.old ?? {}) as Record<string, unknown>;
  const isNew = r.action === 'insert';
  const role = auditRoleOf(r.by_level);
  let entityId: string, ref: string, text: string;
  switch (r.entity_type) {
    case 'department': {
      entityId = 'departments'; ref = 'Stammdaten';
      text = isNew ? `Abteilung angelegt: ${r.entity_id} · ${String(nw.name ?? '')}` : `Abteilung ${r.entity_id} geändert: ${changes(old, nw, DEPT_FIELD).join(', ') || 'keine Änderung'}`;
      break;
    }
    case 'location': {
      entityId = 'locations'; ref = 'Stammdaten';
      text = isNew ? `Lagerort angelegt: ${r.entity_id} · ${String(nw.name ?? '')}` : `Lagerort ${r.entity_id} geändert: ${changes(old, nw, LOC_FIELD).join(', ') || 'keine Änderung'}`;
      break;
    }
    case 'shift': {
      entityId = 'shifts'; ref = 'Schichten';
      const range = `${hm(nw.start_min)}–${hm(nw.end_min)}`;
      if (isNew) text = `Schicht angelegt: ${String(nw.name ?? '')} ${range}${nw.active === false ? ' (inaktiv)' : ''}`;
      else {
        const parts: string[] = [];
        if (old.name !== nw.name) parts.push(`Name → „${String(nw.name)}“`);
        if (old.start_min !== nw.start_min || old.end_min !== nw.end_min) parts.push(`Zeit ${hm(old.start_min)}–${hm(old.end_min)} → ${range}`);
        if (old.active !== nw.active) parts.push(nw.active ? 'wieder aktiviert' : 'deaktiviert');
        if (old.sort_order !== nw.sort_order) parts.push('Reihenfolge geändert');
        text = `Schicht ${String(old.name ?? nw.name ?? r.entity_id)}: ${parts.join(', ') || 'keine Änderung'}`;
      }
      break;
    }
    case 'settings': {
      const keys = Object.keys(nw).filter((k) => k !== 'org_id' && JSON.stringify(old[k]) !== JSON.stringify(nw[k]));
      if (!isNew && keys.length === 1 && keys[0] === 'doc_kinds') { entityId = 'dokKinds'; ref = 'Dokumentarten'; text = dokKindsText(old.doc_kinds, nw.doc_kinds); break; }
      if (!isNew && keys.length === 1 && keys[0] === 'industry') { entityId = 'industry'; ref = 'Branchen-Vorlage'; text = `Branchen-Vorlage: ${show('industry', nw.industry)}`; break; }
      entityId = 'settings'; ref = 'Einstellungen';
      if (isNew) text = 'Firmen-Einstellungen angelegt';
      else if (keys.length === 1 && keys[0] === 'erp_name') text = `ERP-System benannt: ${String(nw.erp_name || 'ERP (Standard)')}`;
      else text = `Einstellungen geändert: ${keys.map((k) => (k === 'doc_kinds' ? 'Dokumentarten' : k === 'security' ? 'Sicherheitsregeln' : `${SETTINGS_FIELD[k] ?? k}: ${show(k, old[k])} → ${show(k, nw[k])}`)).join(', ') || 'keine Änderung'}`;
      break;
    }
    default: return null;
  }
  return { id: `mdl-${r.id}`, ts: new Date(r.at).toISOString(), role, user: r.by_name, entityType: 'system', entityId, ref, text, hash: r.hash };
}
