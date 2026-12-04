// Supabase-Typen für den Lieferantenstamm (AP 3a, passend zu supabase/migrations/*_lieferanten.sql) + Umwandlung Zeile ⇄ App.
// Lesen: alle Mitglieder (RLS). Pflegen per insert/update (Host, Administrator, QM-Leitung), CSV-Import, Zuordnung und
// Zusammenführen über die RPCs suppliers_import, supplier_assign, supplier_merge. Löschen gibt es nicht.
// Name/Zeit der Änderung setzt die Datenbank (fach_actor), den Audit-Eintrag schreibt audit_row('lieferant').
import type { AuditEntry, ScorecardSnap, Supplier, SupplierScorecard } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';

export interface SupplierRow {
  id: string; org_id: string; nr: string; name: string; aliases: string[]; street: string; zip: string; city: string; country: string;
  contact_name: string; contact_email: string; contact_phone: string; note: string; active: boolean; source: 'manuell' | 'csv';
  created_at: string; created_by: string; updated_at: string; updated_by: string;
}
/** Zeile für suppliers_import (op new: alle Felder, op update: nur geänderte) */
export interface SupplierImportRow {
  op: 'new' | 'update'; id: string; nr?: string; name?: string; aliases?: string[]; street?: string; zip?: string; city?: string; country?: string;
  contact_name?: string; contact_email?: string; contact_phone?: string;
}

/** Verweise supplier_id nur schreiben, wenn der Lieferantenstamm selbst über Supabase läuft – sonst zeigte die
 *  Spalte auf lokale Lieferanten, die es am Server nicht gibt (Fremdschlüssel). Den Schalter setzt db/lieferanten.ts. */
let supplierCloud = () => false;
export const setSupplierCloud = (f: () => boolean) => { supplierCloud = f; };
export function withSupplierCol<T extends Record<string, unknown>>(o: T): T {
  if ('supplier_id' in o && !supplierCloud()) delete (o as Record<string, unknown>).supplier_id;
  return o;
}
const opt = (v: string | null | undefined) => (v ? v : undefined);
/** supplier_id → supplierId (nur wenn gesetzt) */
export const supplierIdFromRow = (r: { supplier_id?: string | null }) => (opt(r.supplier_id) ? { supplierId: r.supplier_id! } : {});

const COLS: Record<string, keyof SupplierRow> = {
  nr: 'nr', name: 'name', aliases: 'aliases', street: 'street', zip: 'zip', city: 'city', country: 'country',
  contactName: 'contact_name', contactEmail: 'contact_email', contactPhone: 'contact_phone', note: 'note', active: 'active',
};
export const supplierFromRow = (r: SupplierRow): Supplier => ({
  id: r.id, nr: r.nr, name: r.name, aliases: r.aliases ?? [], street: r.street, zip: r.zip, city: r.city, country: r.country,
  contactName: r.contact_name, contactEmail: r.contact_email, contactPhone: r.contact_phone, note: r.note, active: r.active, source: r.source,
  createdAt: r.created_at, updatedAt: r.updated_at,
});
export function supplierToRow(x: Partial<Supplier>): Partial<SupplierRow> {
  const out: Record<string, unknown> = {};
  for (const [k, col] of Object.entries(COLS)) if ((x as Record<string, unknown>)[k] !== undefined) out[col] = (x as Record<string, unknown>)[k];
  return out as Partial<SupplierRow>;
}
export const supplierToInsert = (x: Supplier, orgId: string) => ({ id: x.id, org_id: orgId, source: x.source, ...supplierToRow(x) });
/** Lieferant → Zeile für suppliers_import */
export function importRow(op: 'new' | 'update', x: Partial<Supplier> & { id: string }): SupplierImportRow {
  const r = supplierToRow(x) as Record<string, unknown>;
  delete r.note; delete r.active;
  return { op, id: x.id, ...(r as Omit<SupplierImportRow, 'op' | 'id'>) };
}

const LABEL: Record<string, string> = {
  nr: 'Nummer', name: 'Name', aliases: 'Aliase', street: 'Straße', zip: 'PLZ', city: 'Ort', country: 'Land',
  contact_name: 'Ansprechperson', contact_email: 'E-Mail', contact_phone: 'Telefon', note: 'Notiz',
};
/** audit_trail_v-Zeile (entity_type lieferant) → Eintrag der App */
export function supplierAuditEntry(r: AuditTrailRow): AuditEntry | null {
  const ch = (r.changes ?? {}) as Record<string, { old?: unknown; new?: unknown } | unknown>;
  const ref = (r as unknown as { ref?: string }).ref ?? '';
  const base = { id: `srv-${r.source}-${r.id}`, ts: r.at, user: r.by_name, role: auditRoleOf(r.by_level), entityType: 'system' as const, entityId: 'lieferanten', ref: 'Lieferanten', hash: r.hash ?? '' };
  if (r.entity_id === 'csv-import' || r.entity_id === 'regeln' || 'assign' in ch || 'merge' in ch) return { ...base, text: r.text };
  if (r.action === 'insert') return { ...base, text: `Lieferant angelegt: ${ref || r.text}` };
  if (r.action === 'status') return { ...base, text: `Lieferant ${ref}: ${r.text}` };
  const parts = Object.keys(ch).filter((k) => LABEL[k]).map((k) => LABEL[k]);
  return parts.length ? { ...base, text: `Lieferant ${ref} geändert: ${parts.join(', ')}` } : null;
}

// ---------- Jahres-Scorecards (AP 3c) ----------
export interface ScorecardRow {
  id: string; org_id: string; supplier_id: string; year: number; version: number; released_at: string; by_name: string; reason: string;
  class: 'A' | 'B' | 'C' | null; score: number | string | null; snap: string; hash: string; created_at: string;
}
export const scorecardFromRow = (r: ScorecardRow): SupplierScorecard => ({
  id: r.id, supplierId: r.supplier_id, year: r.year, version: r.version, releasedAt: r.released_at, by: r.by_name, reason: r.reason,
  cls: r.class, score: r.score === null ? null : Number(r.score), snap: JSON.parse(r.snap) as ScorecardSnap, hash: r.hash,
});
