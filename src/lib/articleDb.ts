// Supabase-Typen für den Artikelstamm (passend zu supabase/migrations/*_artikelstamm.sql) + Umwandlung Zeile ⇄ App.
// Beim Umstieg (AP 1): lesen per select (RLS: alle Mitglieder), pflegen per insert/update (Host, Administrator, QM-Leitung).
// Löschen gibt es nicht. Die Eindeutigkeit der Artikelnummer über Produkte und Varianten prüft der Trigger article_guard.
// product_key / variant_key sind die ids aus dem Frontend (p-… / v-…) – Datensätze verweisen über ArticleRef darauf.
import type { Product, ProductGroup, ProductVariant } from '../types';

interface Audit { created_at: string; created_by: string; updated_at: string; updated_by: string }
export interface ProductGroupRow extends Audit { id: string; org_id: string; code: string; name: string; active: boolean }
export interface ProductRow extends Audit {
  id: string; org_id: string; product_key: string; group_code: string; name: string; article_no: string; drawing_no: string; drawing_rev: string;
  active: boolean; source: 'manuell' | 'csv';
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
type AutoCols = 'id' | 'created_at' | 'updated_at';

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface ArticleDatabase {
  public: {
    Tables: {
      product_groups: { Row: ProductGroupRow; Insert: Insert<ProductGroupRow, AutoCols | 'active'>; Update: Partial<Pick<ProductGroupRow, 'name' | 'active' | 'updated_by'>>; Relationships: [] };
      products: {
        Row: ProductRow; Insert: Insert<ProductRow, AutoCols | 'active' | 'source' | 'article_no' | 'drawing_no' | 'drawing_rev'>;
        Update: Partial<Pick<ProductRow, 'group_code' | 'name' | 'article_no' | 'drawing_no' | 'drawing_rev' | 'active' | 'updated_by'>>; Relationships: [];
      };
      product_variants: {
        Row: ProductVariantRow; Insert: Insert<ProductVariantRow, AutoCols | 'active' | 'source' | 'drawing_no' | 'drawing_rev'>;
        Update: Partial<Pick<ProductVariantRow, 'name' | 'article_no' | 'drawing_no' | 'drawing_rev' | 'active' | 'updated_by'>>; Relationships: [];
      };
    };
    Views: { article_hits: { Row: ArticleHitRow; Relationships: [] } };
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

// ---------- Zeile → App ----------
export const productGroupFromRow = (r: ProductGroupRow): ProductGroup => ({ code: r.code, name: r.name, active: r.active });
export const productFromRow = (r: ProductRow): Product => ({
  id: r.product_key, groupCode: r.group_code, name: r.name, articleNo: r.article_no, drawingNo: r.drawing_no, drawingRev: r.drawing_rev,
  active: r.active, source: r.source, createdAt: r.created_at, updatedAt: r.updated_at,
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
export const productGroupToInsert = (g: ProductGroup, orgId: string, by: string): ArticleDatabase['public']['Tables']['product_groups']['Insert'] => ({
  org_id: orgId, code: g.code, name: g.name, active: g.active !== false, created_by: by, updated_by: by,
});
export const productToInsert = (p: Product, orgId: string, by: string): ArticleDatabase['public']['Tables']['products']['Insert'] => ({
  org_id: orgId, product_key: p.id, group_code: p.groupCode, name: p.name, article_no: p.articleNo, drawing_no: p.drawingNo, drawing_rev: p.drawingRev,
  active: p.active, source: p.source, created_by: by, updated_by: by,
});
export const variantToInsert = (v: ProductVariant, orgId: string, by: string): ArticleDatabase['public']['Tables']['product_variants']['Insert'] => ({
  org_id: orgId, variant_key: v.id, product_key: v.productId, name: v.name, article_no: v.articleNo, drawing_no: v.drawingNo, drawing_rev: v.drawingRev,
  active: v.active, source: v.source, created_by: by, updated_by: by,
});
/** Änderung eines Produkts (nur fachliche Felder; Schlüssel bleiben fest) */
export const productToUpdate = (p: Partial<Product>, by: string): ArticleDatabase['public']['Tables']['products']['Update'] => ({
  ...(p.groupCode !== undefined ? { group_code: p.groupCode } : {}), ...(p.name !== undefined ? { name: p.name } : {}),
  ...(p.articleNo !== undefined ? { article_no: p.articleNo } : {}), ...(p.drawingNo !== undefined ? { drawing_no: p.drawingNo } : {}),
  ...(p.drawingRev !== undefined ? { drawing_rev: p.drawingRev } : {}), ...(p.active !== undefined ? { active: p.active } : {}), updated_by: by,
});
export const variantToUpdate = (v: Partial<ProductVariant>, by: string): ArticleDatabase['public']['Tables']['product_variants']['Update'] => ({
  ...(v.name !== undefined ? { name: v.name } : {}), ...(v.articleNo !== undefined ? { article_no: v.articleNo } : {}),
  ...(v.drawingNo !== undefined ? { drawing_no: v.drawingNo } : {}), ...(v.drawingRev !== undefined ? { drawing_rev: v.drawingRev } : {}),
  ...(v.active !== undefined ? { active: v.active } : {}), updated_by: by,
});
