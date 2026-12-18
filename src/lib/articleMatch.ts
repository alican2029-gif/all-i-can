// Artikel-Abgleich ohne Store und React (auch unter `node --test`): Treffer-Liste, Verweis und Text → Artikel.
// articles.ts bindet diese Funktionen an den Store; akteLogic.ts nutzt sie direkt mit einem übergebenen Bestand.
import type { AppState, ArticleRef, Product, ProductGroup, ProductVariant } from '../types.ts';

export type AS = Pick<AppState, 'productGroups' | 'products' | 'productVariants'>;

export const normNo = (t?: string | null) => (t ?? '').trim().toUpperCase().replace(/\s+/g, '');
export const normText = (t?: string | null) => (t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
export const clean = (t?: string | null) => (t ?? '').trim().replace(/\s+/g, ' ');

/** Ein wählbarer Artikel: Variante oder Produkt ohne Varianten (für FMEA auch Produkte mit Varianten) */
export interface ArticleHit {
  key: string; ref: ArticleRef; kind: 'produkt' | 'variante';
  articleNo: string; name: string; productName: string; variantName: string;
  groupCode: string; groupName: string; drawingNo: string; drawingRev: string;
  /** Produkt, Variante und Produktgruppe aktiv */
  active: boolean;
}
export const hitLabel = (h: Pick<ArticleHit, 'articleNo' | 'name'>) => (h.articleNo ? `${h.articleNo} – ${h.name}` : h.name);

export const groupsOf = (s: AS): ProductGroup[] => s.productGroups ?? [];
export const productsOf = (s: AS): Product[] => s.products ?? [];
export const variantsOf = (s: AS): ProductVariant[] => s.productVariants ?? [];
export const variantsOfProduct = (productId: string, s: AS) => variantsOf(s).filter((v) => v.productId === productId);

// Treffer-Liste nur neu bauen, wenn sich der Stamm geändert hat (stabile Referenzen für useStore/useMemo)
let cache: { g: unknown; p: unknown; v: unknown; withProducts: boolean; hits: ArticleHit[] }[] = [];
export function articleHits(s: AS, opts: { includeProducts?: boolean } = {}): ArticleHit[] {
  const withProducts = !!opts.includeProducts;
  const c = cache.find((x) => x.g === s.productGroups && x.p === s.products && x.v === s.productVariants && x.withProducts === withProducts);
  if (c) return c.hits;
  const groups = new Map(groupsOf(s).map((g) => [g.code, g]));
  const byProduct = new Map<string, ProductVariant[]>();
  variantsOf(s).forEach((v) => byProduct.set(v.productId, [...(byProduct.get(v.productId) ?? []), v]));
  const hits: ArticleHit[] = [];
  for (const p of productsOf(s)) {
    const g = groups.get(p.groupCode);
    const gActive = !!g && g.active !== false;
    const vs = byProduct.get(p.id) ?? [];
    if (!vs.length || p.articleNo || withProducts) {
      hits.push({ key: p.id, ref: { productId: p.id }, kind: 'produkt', articleNo: p.articleNo, name: p.name, productName: p.name, variantName: '',
        groupCode: p.groupCode, groupName: g?.name ?? p.groupCode, drawingNo: p.drawingNo, drawingRev: p.drawingRev, active: p.active && gActive });
    }
    for (const v of vs) {
      const ownDrawing = !!v.drawingNo;
      hits.push({ key: v.id, ref: { productId: p.id, variantId: v.id }, kind: 'variante', articleNo: v.articleNo, name: `${p.name} ${v.name}`, productName: p.name, variantName: v.name,
        groupCode: p.groupCode, groupName: g?.name ?? p.groupCode, drawingNo: ownDrawing ? v.drawingNo : p.drawingNo, drawingRev: ownDrawing ? v.drawingRev : p.drawingRev,
        active: v.active && p.active && gActive });
    }
  }
  cache = [{ g: s.productGroups, p: s.products, v: s.productVariants, withProducts, hits }, ...cache].slice(0, 4);
  return hits;
}

export const hitOfRef = (ref: ArticleRef | null | undefined, s: AS): ArticleHit | undefined =>
  ref ? articleHits(s, { includeProducts: true }).find((h) => h.ref.productId === ref.productId && (h.ref.variantId ?? '') === (ref.variantId ?? '')) : undefined;

/** Artikel zu einem Text: exakte Artikelnummer, „Nr – Name“, oder vollständiger Name */
export function hitOfText(text: string | null | undefined, s: AS): ArticleHit | undefined {
  const t = clean(text);
  if (!t) return undefined;
  const hits = articleHits(s);
  const no = normNo(t);
  const lead = normNo(t.split(/\s[–-]\s|\s\(/)[0]);
  return hits.find((h) => h.articleNo && normNo(h.articleNo) === no)
    ?? hits.find((h) => h.articleNo && normNo(h.articleNo) === lead)
    ?? hits.find((h) => normText(hitLabel(h)) === normText(t) || normText(h.name) === normText(t));
}
/** Artikel eines Datensatzes: Verweis zuerst, sonst über den gespeicherten Text (Altdaten) */
export const resolveArticle = (text: string | null | undefined, ref: ArticleRef | null | undefined, s: AS) => hitOfRef(ref, s) ?? hitOfText(text, s);
