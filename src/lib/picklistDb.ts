// Supabase-Typen für die Auswahllisten (passend zu supabase/migrations/*_auswahllisten.sql) + Umwandlung Zeile ⇄ App.
// Lesen per select ... order by sort_order (RLS: alle Mitglieder); pflegen per insert/update (Host, Administrator,
// QM-Leitung), Reihenfolge über picklist_reorder, ganze Listen über template_apply. Startwerte nur per RPC picklist_init –
// sie kommen aus src/lib/picklistDefs.ts (eine Quelle). former_labels pflegt beim Umbenennen der Datenbank-Trigger selbst;
// das Frontend schickt nur den neuen Namen. created_by / updated_by setzt seit AP 1c die Datenbank (actor_name).
import type { AuditEntry, PickItem, PickListKey } from '../types';
import { ALL_DEFAULT_PICKLISTS, PICKLIST_DEFS, defaultItems } from './picklistDefs';
import type { PackResult } from './picklistPacks';
import type { IndustryKey, ListPlan, TemplatePlan } from './industryTemplates';
import { auditRoleOf, shiftsPayload, type AuditTrailRow, type ShiftPayload } from './masterDataDb';

export interface PicklistItemRow {
  id: string; org_id: string; list_key: PickListKey; item_key: string; label: string; sort_order: number; active: boolean;
  flags: string[]; former_labels: string[]; created_at: string; created_by: string; updated_at: string; updated_by: string;
}
type Insert<R, Opt extends keyof R> = Omit<R, Opt> & Partial<Pick<R, Opt>>;

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface PicklistDatabase {
  public: {
    Tables: {
      picklist_items: {
        Row: PicklistItemRow;
        Insert: Insert<PicklistItemRow, 'id' | 'sort_order' | 'active' | 'flags' | 'former_labels' | 'created_at' | 'created_by' | 'updated_at' | 'updated_by'>;
        Update: Partial<Pick<PicklistItemRow, 'label' | 'sort_order' | 'active' | 'flags'>>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      /** p_by_name ist seit AP 1c ohne Wirkung (Name setzt der Server) – das Frontend übergibt null */
      picklist_init: { Args: { p_org: string; p_lists: Partial<Record<PickListKey, InitItem[]>>; p_by_name: string | null }; Returns: Partial<Record<PickListKey, number>> };
      template_apply: { Args: { p_org: string; p_industry: IndustryKey | null; p_lists: Partial<Record<PickListKey, TemplateItem[]>>; p_shifts: ShiftPayload[] | null; p_by_name: string | null }; Returns: { lists: Partial<Record<PickListKey, number>>; shifts: number; industry: IndustryKey | null } };
      /** Vorlagenpaket (Phase E): nur Host/Administrator, legt ausschließlich fehlende Einträge an (Antwort siehe PackResult) */
      picklist_pack_apply: { Args: { p_org: string; p_pack: string; p_lists: Record<string, { id: string; label: string; flags?: string[] }[]> }; Returns: PackResult };
      picklist_reorder: { Args: { p_org: string; p_list: PickListKey; p_keys: string[] }; Returns: number };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

// ---------- Umwandlung ----------
export const pickItemFromRow = (r: PicklistItemRow): PickItem => ({
  id: r.item_key, label: r.label, active: r.active,
  ...(r.flags?.length ? { flags: [...r.flags] } : {}),
  ...(r.former_labels?.length ? { formerLabels: [...r.former_labels] } : {}),
});
/** Zeilen (beliebige Reihenfolge, mehrere Listen) → picklists im App-Store */
export function picklistsFromRows(rows: PicklistItemRow[]): Partial<Record<PickListKey, PickItem[]>> {
  const out: Partial<Record<PickListKey, PickItem[]>> = {};
  [...rows].sort((a, b) => a.sort_order - b.sort_order || a.item_key.localeCompare(b.item_key))
    .forEach((r) => { (out[r.list_key] ??= []).push(pickItemFromRow(r)); });
  return out;
}
/** Reihenfolge in Zehnerschritten – Platz für spätere Einschübe ohne alle Zeilen neu zu nummerieren */
export const pickItemToInsert = (key: PickListKey, it: PickItem, index: number, orgId: string): PicklistDatabase['public']['Tables']['picklist_items']['Insert'] => ({
  org_id: orgId, list_key: key, item_key: it.id, label: it.label.trim(), sort_order: index * 10, active: it.active, flags: it.flags ?? [],
});
/** Name, Status, Merkmale – die Reihenfolge ändert nur picklist_reorder */
export const pickItemToUpdate = (it: PickItem): PicklistDatabase['public']['Tables']['picklist_items']['Update'] => ({
  label: it.label.trim(), active: it.active, flags: it.flags ?? [],
});
/** Ganze Liste für template_apply (Reihenfolge = Position) */
export const listPayload = (items: PickItem[]): TemplateItem[] =>
  items.map((i) => ({ id: i.id, label: i.label.trim(), active: i.active, ...(i.flags?.length ? { flags: [...i.flags] } : {}) }));

// ---------- Startwerte für picklist_init ----------
export interface InitItem { id: string; label: string; flags?: string[] }
/** Startwerte einer einzelnen Liste (z. B. eine Liste, die es in der Datenbank der Firma noch nicht gibt) */
export const listInitPayload = (key: PickListKey): InitItem[] => defaultItems(key).map((i) => ({ id: i.id, label: i.label, ...(i.flags?.length ? { flags: i.flags } : {}) }));
export const picklistInitPayload = (): Record<PickListKey, InitItem[]> =>
  Object.fromEntries(Object.entries(ALL_DEFAULT_PICKLISTS()).map(([k, items]) => [k, items.map((i) => ({ id: i.id, label: i.label, ...(i.flags?.length ? { flags: i.flags } : {}) }))])) as Record<PickListKey, InitItem[]>;

// ---------- Branchen-Vorlage (Paket 4a) für template_apply ----------
export interface TemplateItem { id: string; label: string; active: boolean; flags?: string[] }
/** Plan aus planTemplate → Argumente der RPC (nur geänderte Listen; Schichten nur, wenn gültig und geändert) */
export const templateApplyArgs = (plan: TemplatePlan): { p_industry: IndustryKey; p_lists: Partial<Record<PickListKey, TemplateItem[]>>; p_shifts: ShiftPayload[] | null } => ({
  p_industry: plan.industry,
  p_lists: Object.fromEntries(plan.lists.filter((l) => l.changed).map((l) => [l.key, l.next.map((i) => ({ id: i.id, label: i.label, active: i.active, ...(i.flags?.length ? { flags: i.flags } : {}) }))])),
  p_shifts: plan.shifts && plan.shifts.changed && !plan.shifts.problems.length ? shiftsPayload(plan.shifts.next) : null,
});

// ---------- KI-Vorschlag (Paket 4b): angehakte neue Einträge über dieselbe RPC, Branche und Schichten unverändert ----------
export const aiExtrasArgs = (plans: ListPlan[]): { p_industry: null; p_lists: Partial<Record<PickListKey, TemplateItem[]>>; p_shifts: null } => ({
  p_industry: null,
  p_lists: Object.fromEntries(plans.filter((l) => l.changed).map((l) => [l.key, l.next.map((i) => ({ id: i.id, label: i.label, active: i.active, ...(i.flags?.length ? { flags: i.flags } : {}) }))])),
  p_shifts: null,
});

// ---------- Audit-Trail aus dem Stammdaten-Protokoll (AP 1c) ----------
// Jede geänderte Zeile von picklist_items steht in master_data_log (entity 'picklist', entity_key 'liste/eintrag').
// Für die Anzeige wird daraus ein Eintrag wie im lokalen Audit-Trail (entityType 'system', entityId 'picklist:<liste>').
const titleOf = (key: string) => PICKLIST_DEFS.find((d) => d.key === key)?.title ?? key;
const flagName = (key: string, f: string) => PICKLIST_DEFS.find((d) => d.key === key)?.flags?.find((x) => x.key === f)?.label ?? f;
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** Ein Eintrag aus audit_trail_v (entity_type 'picklist') → Eintrag für den Audit-Trail im Werkzeug; null = nicht anzeigen */
export function picklistAuditEntry(r: AuditTrailRow): AuditEntry | null {
  if (r.entity_type === 'picklist_pack') {   // ein Eintrag je Paketlauf (audit_log, source 'audit')
    return { id: `mdl-pk-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, entityType: 'system', entityId: 'picklist_pack', ref: 'Auswahllisten-Paket', text: r.text, hash: r.hash };
  }
  if (r.entity_type !== 'picklist') return null;
  const nw = (r.changes?.new ?? {}) as Record<string, unknown>;
  const old = (r.changes?.old ?? {}) as Record<string, unknown>;
  const key = String(nw.list_key ?? r.entity_id.split('/')[0] ?? '');
  const label = String(nw.label ?? '');
  let text: string;
  if (r.action === 'insert') {
    const flags = arr(nw.flags);
    text = `Eintrag angelegt: „${label}“${flags.length ? ` (${flags.map((f) => flagName(key, f)).join(', ')})` : ''}${nw.active === false ? ' – deaktiviert' : ''}`;
  } else {
    const parts: string[] = [];
    if (old.label !== nw.label) parts.push(`Umbenannt: „${String(old.label ?? '')}“ → „${label}“ (bestehende Datensätze behalten ihren Text und werden weiter diesem Eintrag zugeordnet)`);
    if (old.active !== nw.active) parts.push(nw.active ? `Reaktiviert: „${label}“` : `Deaktiviert: „${label}“ (bleibt in bestehenden Datensätzen und Auswertungen erhalten)`);
    const o = arr(old.flags), n = arr(nw.flags);
    n.filter((f) => !o.includes(f)).forEach((f) => parts.push(`„${label}“: ${flagName(key, f)} gesetzt`));
    o.filter((f) => !n.includes(f)).forEach((f) => parts.push(`„${label}“: ${flagName(key, f)} entfernt`));
    if (old.sort_order !== nw.sort_order) parts.push(`Reihenfolge: „${label}“ ${Number(nw.sort_order) < Number(old.sort_order) ? 'nach oben' : 'nach unten'}`);
    if (!parts.length) return null;                       // z. B. nur frühere Namen zusammengeführt
    text = parts.join(' · ');
  }
  return { id: `mdl-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, entityType: 'system', entityId: `picklist:${key}`, ref: `Auswahlliste ${titleOf(key)}`, text, hash: r.hash };
}
