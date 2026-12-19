// Supabase-Typen für den Artikelstamm (passend zu supabase/migrations/*_artikelstamm.sql) + Umwandlung Zeile ⇄ App.
// Lesen per select (RLS: alle Mitglieder), pflegen per insert/update (Host, Administrator, QM-Leitung), CSV-Import über
// RPC articles_import (eine Transaktion). created_by / updated_by setzt seit AP 1c die Datenbank (actor_name). Löschen gibt es nicht. Die Eindeutigkeit der Artikelnummer über Produkte und Varianten prüft der Trigger article_guard.
// product_key / variant_key sind die ids aus dem Frontend (p-… / v-…) – Datensätze verweisen über ArticleRef darauf.
import type { AuditEntry, Product, ProductGroup, ProductVariant } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';

interface Audit { created_at: string; created_by: string; updated_at: string; updated_by: string }
export interface ProductGroupRow extends Audit { id: string; org_id: string; code: string; name: string; active: boolean }
export interface ProductRow extends Audit {
  id: string; org_id: string; product_key: string; group_code: string; name: string; article_no: string; drawing_no: string; drawing_rev: string;
  active: boolean; source: 'manuell' | 'csv'; cert_required: boolean;
}
export interface ProductVariantRow extends Audit {
  id: string; org_id: string; variant_key: string; product_key: string; name: string; article_no: string; drawing_no: string; drawing_rev: string;
  active: boolean; source: 'manuell' | 'csv';
}
export interface ArticleHitRow {
  org_id: string; product_key: string; variant_key: string | null; kind: 'produkt' | 'variante'; article_no: string; name: string;
  group_code: string; group_name: string; drawing_no: string; drawing_rev: string; active: boolean;
}
type Insert<R, Opt extends keyof R> = Omit<R, Opt> & Partial<Pick<R, Opt>>;
type AutoCols = 'id' | 'created_at' | 'created_by' | 'updated_at' | 'updated_by';

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface ArticleDatabase {
  public: {
    Tables: {
      product_groups: { Row: ProductGroupRow; Insert: Insert<ProductGroupRow, AutoCols | 'active'>; Update: Partial<Pick<ProductGroupRow, 'name' | 'active'>>; Relationships: [] };
      products: {
        Row: ProductRow; Insert: Insert<ProductRow, AutoCols | 'active' | 'source' | 'article_no' | 'drawing_no' | 'drawing_rev' | 'cert_required'>;
        Update: Partial<Pick<ProductRow, 'group_code' | 'name' | 'article_no' | 'drawing_no' | 'drawing_rev' | 'active' | 'cert_required'>>; Relationships: [];
      };
      product_variants: {
        Row: ProductVariantRow; Insert: Insert<ProductVariantRow, AutoCols | 'active' | 'source' | 'drawing_no' | 'drawing_rev'>;
        Update: Partial<Pick<ProductVariantRow, 'name' | 'article_no' | 'drawing_no' | 'drawing_rev' | 'active'>>; Relationships: [];
      };
    };
    Views: { article_hits: { Row: ArticleHitRow; Relationships: [] } };
    Functions: {
      articles_import: { Args: { p_org: string; p_ops: ImportOpPayload[]; p_summary: string }; Returns: { newProducts: number; newVariants: number; updProducts: number; updVariants: number } };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

// ---------- Zeile → App ----------
export const productGroupFromRow = (r: ProductGroupRow): ProductGroup => ({ code: r.code, name: r.name, active: r.active });
export const productFromRow = (r: ProductRow): Product => ({
  id: r.product_key, groupCode: r.group_code, name: r.name, articleNo: r.article_no, drawingNo: r.drawing_no, drawingRev: r.drawing_rev,
  active: r.active, source: r.source, createdAt: r.created_at, updatedAt: r.updated_at, ...(r.cert_required ? { certRequired: true } : {}),
});
export const variantFromRow = (r: ProductVariantRow): ProductVariant => ({
  id: r.variant_key, productId: r.product_key, name: r.name, articleNo: r.article_no, drawingNo: r.drawing_no, drawingRev: r.drawing_rev,
  active: r.active, source: r.source, createdAt: r.created_at, updatedAt: r.updated_at,
});
/** Alle drei Tabellen → Stamm im App-Store (Reihenfolge der Gruppen nach Kürzel, Produkte nach Name) */
export function articleStateFromRows(groups: ProductGroupRow[], products: ProductRow[], variants: ProductVariantRow[]) {
  return {
    productGroups: [...groups].sort((a, b) => a.code.localeCompare(b.code)).map(productGroupFromRow),
    products: [...products].sort((a, b) => a.name.localeCompare(b.name, 'de')).map(productFromRow),
    productVariants: [...variants].sort((a, b) => a.article_no.localeCompare(b.article_no, 'de')).map(variantFromRow),
  };
}

// ---------- App → Zeile ----------
export const productGroupToInsert = (g: ProductGroup, orgId: string): ArticleDatabase['public']['Tables']['product_groups']['Insert'] => ({
  org_id: orgId, code: g.code, name: g.name, active: g.active !== false,
});
export const productGroupToUpdate = (g: ProductGroup): ArticleDatabase['public']['Tables']['product_groups']['Update'] => ({ name: g.name, active: g.active !== false });
export const productToInsert = (p: Product, orgId: string): ArticleDatabase['public']['Tables']['products']['Insert'] => ({
  org_id: orgId, product_key: p.id, group_code: p.groupCode, name: p.name, article_no: p.articleNo, drawing_no: p.drawingNo, drawing_rev: p.drawingRev,
  active: p.active, source: p.source, ...(p.certRequired ? { cert_required: true } : {}),
});
export const variantToInsert = (v: ProductVariant, orgId: string): ArticleDatabase['public']['Tables']['product_variants']['Insert'] => ({
  org_id: orgId, variant_key: v.id, product_key: v.productId, name: v.name, article_no: v.articleNo, drawing_no: v.drawingNo, drawing_rev: v.drawingRev,
  active: v.active, source: v.source,
});
/** Änderung eines Produkts (nur fachliche Felder; Schlüssel bleiben fest) */
export const productToUpdate = (p: Partial<Product>): ArticleDatabase['public']['Tables']['products']['Update'] => ({
  ...(p.groupCode !== undefined ? { group_code: p.groupCode } : {}), ...(p.name !== undefined ? { name: p.name } : {}),
  ...(p.articleNo !== undefined ? { article_no: p.articleNo } : {}), ...(p.drawingNo !== undefined ? { drawing_no: p.drawingNo } : {}),
  ...(p.drawingRev !== undefined ? { drawing_rev: p.drawingRev } : {}), ...(p.active !== undefined ? { active: p.active } : {}),
  ...(p.certRequired !== undefined ? { cert_required: p.certRequired } : {}),
});
export const variantToUpdate = (v: Partial<ProductVariant>): ArticleDatabase['public']['Tables']['product_variants']['Update'] => ({
  ...(v.name !== undefined ? { name: v.name } : {}), ...(v.articleNo !== undefined ? { article_no: v.articleNo } : {}),
  ...(v.drawingNo !== undefined ? { drawing_no: v.drawingNo } : {}), ...(v.drawingRev !== undefined ? { drawing_rev: v.drawingRev } : {}),
  ...(v.active !== undefined ? { active: v.active } : {}),
});

// ---------- CSV-Import für articles_import ----------
type ProductCore = Omit<Product, 'createdAt' | 'updatedAt'>;
type VariantCore = Omit<ProductVariant, 'createdAt' | 'updatedAt'>;
type ImportPatch = Partial<Pick<Product, 'name' | 'drawingNo' | 'drawingRev' | 'active'>>;
/** Ein Schritt des Imports (Zeile der CSV-Datei + geplante Änderung) – Format der RPC articles_import */
export type ImportOpPayload =
  | { row: number; t: 'newProduct'; p: ProductCore }
  | { row: number; t: 'newVariant'; v: VariantCore }
  | { row: number; t: 'updProduct' | 'updVariant'; id: string; patch: ImportPatch };
/** Nur die Felder, die der Import ändern darf (Gruppe und Produkt-Zuordnung nie) */
export const importPatch = (patch: Partial<Product> | Partial<ProductVariant>): ImportPatch => {
  const out: ImportPatch = {};
  if (patch.name !== undefined) out.name = patch.name;
  if (patch.drawingNo !== undefined) out.drawingNo = patch.drawingNo;
  if (patch.drawingRev !== undefined) out.drawingRev = patch.drawingRev;
  if (patch.active !== undefined) out.active = patch.active;
  return out;
};

// ---------- Audit-Trail aus dem Stammdaten-Protokoll (AP 1c) ----------
// Jede geänderte Zeile steht in master_data_log (entity 'product_group' | 'product' | 'variant'); die Zusammenfassung eines
// CSV-Imports schreibt articles_import in audit_log (entity_type 'product', entity_id 'csv-import').
// Für die Anzeige wird daraus ein Eintrag wie im lokalen Audit-Trail (entityType 'system', entityId 'artikelstamm').
const FIELD: Record<string, string> = { group_code: 'Produktgruppe', name: 'Name', article_no: 'Artikelnummer', drawing_no: 'Zeichnung', drawing_rev: 'Index', cert_required: 'Zeugnis verlangt' };
const showV = (v: unknown) => (v === null || v === undefined || v === '' ? '–' : `„${String(v)}“`);
const s = (v: unknown) => String(v ?? '');
const drawing = (n: Record<string, unknown>, inherit: string) => (n.drawing_no ? ` · Zeichnung ${s(n.drawing_no)}${n.drawing_rev ? ` Index ${s(n.drawing_rev)}` : ''}` : inherit);
const fieldLines = (o: Record<string, unknown>, n: Record<string, unknown>) =>
  Object.keys(FIELD).filter((k) => k in n && o[k] !== n[k]).map((k) => `${FIELD[k]} ${showV(o[k])} → ${showV(n[k])}`);

/**
 * Ein Eintrag aus audit_trail_v → Eintrag für den Audit-Trail im Artikelstamm; null = nicht anzeigen.
 * productName: heutiger Name eines Produkts (für Varianten-Einträge).
 */
export function articleAuditEntry(r: AuditTrailRow, productName: (key: string) => string): AuditEntry | null {
  const base = { id: `${r.source === 'audit' ? 'al' : 'mdl'}-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, entityType: 'system' as const, entityId: 'artikelstamm', ref: 'Artikelstamm', hash: r.hash };
  if (r.source === 'audit') return r.entity_type === 'product' && r.entity_id === 'csv-import' ? { ...base, text: r.text } : null;
  const n = (r.changes?.new ?? {}) as Record<string, unknown>;
  const o = (r.changes?.old ?? {}) as Record<string, unknown>;
  const isNew = r.action === 'insert';
  const csv = n.source === 'csv' ? ' (CSV-Import)' : '';
  let text: string | null = null;
  switch (r.entity_type) {
    case 'product_group': {
      if (isNew) text = `Produktgruppe angelegt: ${s(n.name)} (${s(n.code)})`;
      else {
        const parts: string[] = [];
        if (o.name !== n.name) parts.push(`Produktgruppe ${s(n.code)} umbenannt: „${s(o.name)}“ → „${s(n.name)}“ (Kürzel bleibt, Auswertungen bleiben zugeordnet)`);
        if (o.active !== n.active) parts.push(`Produktgruppe ${n.active ? 'reaktiviert' : 'deaktiviert'}: ${s(n.name)} (${s(n.code)})${n.active ? '' : ' – ihre Artikel sind nicht mehr wählbar, bestehende Daten und Auswertungen bleiben'}`);
        text = parts.join(' · ') || null;
      }
      break;
    }
    case 'product': {
      if (isNew) text = `Produkt angelegt: ${s(n.name)} (${s(n.group_code)})${n.article_no ? ` · Art.-Nr. ${s(n.article_no)}` : ''}${drawing(n, '')}${csv}`;
      else {
        const parts: string[] = [];
        const lines = fieldLines(o, n);
        if (lines.length) parts.push(`Produkt ${s(o.name)}: ${lines.join(', ')} (bestehende Datensätze behalten ihren Text)`);
        if (o.active !== n.active) parts.push(`Produkt ${n.active ? 'reaktiviert' : 'deaktiviert'}: ${s(n.name)}${n.active ? '' : ' – samt Varianten nicht mehr wählbar, bestehende Datensätze bleiben'}`);
        text = parts.join(' · ') || null;
      }
      break;
    }
    case 'variant': {
      const pn = productName(s(n.product_key));
      if (isNew) text = `Variante angelegt: ${pn} ${s(n.name)} · Art.-Nr. ${s(n.article_no)}${drawing(n, ' · Zeichnung vom Produkt')}${csv}`;
      else {
        const parts: string[] = [];
        const lines = fieldLines(o, n).filter((l) => !l.startsWith('Produktgruppe'));
        if (lines.length) parts.push(`Variante ${pn} ${s(o.name)}: ${lines.join(', ')} (bestehende Datensätze behalten ihren Text)`);
        if (o.active !== n.active) parts.push(`Variante ${n.active ? 'reaktiviert' : 'deaktiviert'}: ${pn} ${s(n.name)} (${s(n.article_no)})${n.active ? '' : ' – bestehende Datensätze bleiben'}`);
        text = parts.join(' · ') || null;
      }
      break;
    }
  }
  return text ? { ...base, text } : null;
}
