// Supabase-Typen für den Fehlerbild-Katalog (passend zu supabase/migrations/*_pruefen.sql, Tabelle fault_catalog) + Umwandlung Zeile ⇄ App.
// Schreiben: actCatalog (paretoStore.ts) prüft wie bisher und ändert den Bestand; im Supabase-Modus folgt im Hintergrund insert/update.
// Gruppe, Produkt und Variante sind am Server fest; beim Umbenennen hängt der Server den alten Namen selbst an die Schreibvarianten.
// Den Namen der handelnden Person und den Audit-Eintrag (entity_type 'fehlerbild') schreibt die Datenbank.
import type { AuditEntry, FaultEntry } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip } from './util';

export interface FaultRow {
  id: string; org_id: string; product_group: string; name: string; aliases: string[]; error_type: string; active: boolean;
  product_key: string | null; variant_key: string | null; created_at: string; created_by: string; updated_at: string; updated_by: string;
}
export type FaultPatch = Partial<Pick<FaultRow, 'name' | 'aliases' | 'error_type' | 'active'>>;

export const faultFromRow = (r: FaultRow): FaultEntry => ({
  id: r.id, group: r.product_group, name: r.name, aliases: r.aliases ?? [], errorType: r.error_type, active: r.active,
  ...(r.product_key ? { productId: r.product_key, ...(r.variant_key ? { variantId: r.variant_key } : {}) } : {}),
});

export const faultToInsert = (e: FaultEntry, orgId: string): Omit<FaultRow, 'created_at' | 'created_by' | 'updated_at' | 'updated_by'> => ({
  id: e.id, org_id: orgId, product_group: e.group, name: e.name, aliases: e.aliases, error_type: e.errorType, active: e.active,
  product_key: e.group !== '*' && e.productId ? e.productId : null, variant_key: e.group !== '*' && e.productId && e.variantId ? e.variantId : null,
});

/** Geänderte Felder zwischen zwei Ständen eines Eintrags (für update) */
export function faultPatch(a: FaultEntry, b: FaultEntry): FaultPatch {
  const p: FaultPatch = {};
  if (a.name !== b.name) p.name = b.name;
  if (JSON.stringify(a.aliases) !== JSON.stringify(b.aliases)) p.aliases = b.aliases;
  if (a.errorType !== b.errorType) p.error_type = b.errorType;
  if (a.active !== b.active) p.active = b.active;
  return p;
}

// ---------- Audit-Trail aus audit_log (AP 1f) ----------
// Anzeige wie bisher am Katalog (entityType 'pareto', entityId 'katalog'), damit die Ansicht unverändert bleibt.
type Change = { old?: unknown; new?: unknown };
const q = (v: unknown) => `„${clip(Array.isArray(v) ? v.join(', ') : String(v ?? ''), 60)}“`;

export function faultAuditEntry(r: AuditTrailRow, nameOf: (id: string) => string): AuditEntry | null {
  if (r.entity_type !== 'fehlerbild') return null;
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const nw = (k: string) => ch[k]?.new;
  const has = (k: string) => k in ch;
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash, entityType: 'pareto' as const, entityId: 'katalog', ref: 'Fehlerbild-Katalog' };
  const name = String(has('name') ? (r.action === 'insert' ? nw('name') : ch.name.old) : nameOf(r.entity_id) || r.ref || '');
  if (r.action === 'insert') {
    const g = String(nw('product_group') ?? '*');
    return { ...base, text: `Fehlerbild angelegt: ${q(name)} (${g === '*' ? 'alle Produktgruppen' : g}${nw('variant_key') ? ', nur eine Variante' : nw('product_key') ? ', nur ein Produkt' : ''})` };
  }
  const parts: string[] = [];
  if (has('name')) parts.push(`umbenannt in ${q(nw('name'))} (alter Name bleibt Schreibvariante)`);
  if (has('aliases') && !has('name')) parts.push(`Varianten: ${q(nw('aliases'))}`);
  if (has('error_type')) parts.push(`Fehlerart: ${q(nw('error_type'))}`);
  if (has('active')) parts.push(nw('active') ? 'wieder aktiv' : 'deaktiviert');
  return parts.length ? { ...base, text: `${q(name)} geändert – ${parts.join(', ')}` } : null;
}
