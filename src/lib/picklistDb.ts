// Supabase-Typen für die Auswahllisten (passend zu supabase/migrations/*_auswahllisten.sql) + Umwandlung Zeile ⇄ App.
// Beim Umstieg: lesen per select ... order by sort_order (RLS: alle Mitglieder); pflegen per insert/update (Host, Administrator,
// QM-Leitung). Startwerte nur per RPC picklist_init – sie kommen aus src/lib/picklistDefs.ts (eine Quelle).
// former_labels pflegt beim Umbenennen der Datenbank-Trigger selbst; das Frontend schickt nur den neuen Namen.
import type { PickItem, PickListKey } from '../types';
import { ALL_DEFAULT_PICKLISTS } from './picklistDefs';
import type { IndustryKey, ListPlan, TemplatePlan } from './industryTemplates';
import { shiftsPayload, type ShiftPayload } from './masterDataDb';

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
        Insert: Insert<PicklistItemRow, 'id' | 'sort_order' | 'active' | 'flags' | 'former_labels' | 'created_at' | 'updated_at'>;
        Update: Partial<Pick<PicklistItemRow, 'label' | 'sort_order' | 'active' | 'flags' | 'updated_by'>>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      picklist_init: { Args: { p_org: string; p_lists: Partial<Record<PickListKey, InitItem[]>>; p_by_name: string }; Returns: Partial<Record<PickListKey, number>> };
      template_apply: { Args: { p_org: string; p_industry: IndustryKey | null; p_lists: Partial<Record<PickListKey, TemplateItem[]>>; p_shifts: ShiftPayload[] | null; p_by_name: string }; Returns: { lists: Partial<Record<PickListKey, number>>; shifts: number; industry: IndustryKey | null } };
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
export const pickItemToInsert = (key: PickListKey, it: PickItem, index: number, orgId: string, by: string): PicklistDatabase['public']['Tables']['picklist_items']['Insert'] => ({
  org_id: orgId, list_key: key, item_key: it.id, label: it.label.trim(), sort_order: index * 10, active: it.active, flags: it.flags ?? [], created_by: by, updated_by: by,
});
export const pickItemToUpdate = (it: PickItem, index: number, by: string): PicklistDatabase['public']['Tables']['picklist_items']['Update'] => ({
  label: it.label.trim(), sort_order: index * 10, active: it.active, flags: it.flags ?? [], updated_by: by,
});

// ---------- Startwerte für picklist_init ----------
export interface InitItem { id: string; label: string; flags?: string[] }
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
