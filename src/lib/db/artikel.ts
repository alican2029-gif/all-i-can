// Bereich „artikel“ (AP 1c, Schritt 4): Produktgruppen, Produkte und Varianten aus Supabase.
// Tabellen aus supabase/migrations/*_artikelstamm.sql, RPC articles_import aus *_stammdaten_cloud.sql, Mapper in ../articleDb.ts.
//   Lesen:     product_groups, products, product_variants (alle Mitglieder, RLS); Audit-Einträge aus audit_trail_v –
//              Zeilen-Änderungen aus master_data_log, die Zusammenfassung des CSV-Imports aus audit_log.
//   Schreiben: Host, Administrator, QM-Leitung (can_approve) – Einzeländerungen direkt (insert/update, RLS),
//              CSV-Import über articles_import in einer Transaktion (scheitert eine Zeile, wird nichts übernommen).
// Eindeutige Artikelnummer, aktive Gruppe und „mindestens eine Gruppe aktiv“ prüft zusätzlich die Datenbank (Trigger).
// Den Namen der handelnden Person und den Audit-Eintrag (master_data_log) schreibt die Datenbank.
import type { AppState, Product, ProductGroup, ProductVariant } from '../../types';
import {
  articleAuditEntry, articleStateFromRows, productGroupToInsert, productGroupToUpdate, productToInsert, productToUpdate, variantToInsert, variantToUpdate,
  type ImportOpPayload, type ProductGroupRow, type ProductRow, type ProductVariantRow,
} from '../articleDb';
import { registerArtikelWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { loadBulkAuditCloud } from './massenbearbeitung';

const AREA = 'artikel' as const;
/** So viele Protokolleinträge werden für die Anzeige geladen (neueste zuerst) – ein CSV-Import schreibt eine Zeile je Artikel */
const AUDIT_LIMIT = 500;
const AUDIT_COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, action, changes, text, hash';

async function loadArtikel(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [groups, products, variants, rows, imports] = await Promise.all([
    c.from('product_groups').select('*').eq('org_id', orgId),
    c.from('products').select('*').eq('org_id', orgId),
    c.from('product_variants').select('*').eq('org_id', orgId),
    c.from('audit_trail_v').select(AUDIT_COLS).eq('org_id', orgId).eq('source', 'stammdaten')
      .in('entity_type', ['product_group', 'product', 'variant']).order('at', { ascending: false }).limit(AUDIT_LIMIT),
    c.from('audit_trail_v').select(AUDIT_COLS).eq('org_id', orgId).eq('source', 'audit')
      .eq('entity_type', 'product').eq('entity_id', 'csv-import').order('at', { ascending: false }).limit(50),
  ]);
  for (const r of [groups, products, variants, rows, imports]) if (r.error) throw r.error;
  const prod = (products.data ?? []) as ProductRow[];
  const names = new Map(prod.map((p) => [p.product_key, p.name]));
  const entries = [...((rows.data ?? []) as AuditTrailRow[]), ...((imports.data ?? []) as AuditTrailRow[])]
    .map((r) => articleAuditEntry(r, (k) => names.get(k) ?? ''))
    .filter((e): e is NonNullable<typeof e> => !!e)
    .sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  return {
    ...articleStateFromRows((groups.data ?? []) as ProductGroupRow[], prod, (variants.data ?? []) as ProductVariantRow[]),
    serverAudit: { [AREA]: [...entries, ...(await loadBulkAuditCloud(orgId, ['artikel', 'varianten']))].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0)) },
  };
}

registerAdapter({ area: AREA, slices: ['productGroups', 'products', 'productVariants', 'serverAudit'], load: loadArtikel });

// ---------- Schreiben ----------
const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
/** Update ohne Treffer: Supabase meldet bei fehlendem Recht (RLS) keinen Fehler, sondern ändert einfach nichts */
const changed = (r: { data: unknown[] | null; error: unknown }) => {
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
};

registerArtikelWriter({
  active: () => backendOf(AREA) === 'supabase',

  saveGroup: (g: ProductGroup, isNew: boolean) => runQueued(AREA, async () => {
    const o = org();
    if (isNew) { const { error } = await sb().from('product_groups').insert(productGroupToInsert(g, o)); if (error) throw error; }
    else changed(await sb().from('product_groups').update(productGroupToUpdate(g)).eq('org_id', o).eq('code', g.code).select('id'));
  }),

  saveProduct: (p: Product, isNew: boolean, patch?: Partial<Product>) => runQueued(AREA, async () => {
    const o = org();
    if (isNew) { const { error } = await sb().from('products').insert(productToInsert(p, o)); if (error) throw error; }
    else changed(await sb().from('products').update(productToUpdate(patch ?? p)).eq('org_id', o).eq('product_key', p.id).select('id'));
  }),

  saveVariant: (v: ProductVariant, isNew: boolean, patch?: Partial<ProductVariant>) => runQueued(AREA, async () => {
    const o = org();
    if (isNew) { const { error } = await sb().from('product_variants').insert(variantToInsert(v, o)); if (error) throw error; }
    else changed(await sb().from('product_variants').update(variantToUpdate(patch ?? v)).eq('org_id', o).eq('variant_key', v.id).select('id'));
  }),

  importArticles: (ops: ImportOpPayload[], summary: string) => runQueued(AREA, async () => {
    const { error } = await sb().rpc('articles_import', { p_org: org(), p_ops: ops, p_summary: summary });
    if (error) throw error;
  }),
});
