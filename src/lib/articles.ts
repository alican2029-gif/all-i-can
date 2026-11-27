// Artikelstamm je Firma (Paket 2): Produktgruppe → Produkt → Variante.
// Grundsätze wie bei den Auswahllisten:
//  · Datensätze behalten den damals gewählten Text (Snapshot) und speichern zusätzlich den Verweis articleRef.
//  · Freitext bleibt erlaubt (Sonderteile, Übergangszeit) und wird gelb als „nicht im Artikelstamm“ markiert.
//  · Nichts wird gelöscht, nur deaktiviert. Pflegen dürfen Host, Administrator und QM-Leitung (Rolle „leitung“).
//  · Jede Artikelnummer gibt es unter den aktiven Produkten und Varianten nur einmal.
//  · Mit Supabase (Bereich „artikel“, AP 1c): gleiche Prüfungen, dann Store sofort ändern und im Hintergrund speichern –
//    den Audit-Eintrag schreibt die Datenbank (master_data_log), siehe src/lib/cloudWrite.ts und src/lib/db/artikel.ts.
import type { AppState, ArticleRef, Product, ProductGroup, ProductVariant } from '../types';
import { importPatch, type ImportOpPayload } from './articleDb';
import { artikelCloud, background, type ArtikelWriter } from './cloudWrite';
import { commit, getState, setSlices } from './store';
import { uid } from './util';

type AS = Pick<AppState, 'productGroups' | 'products' | 'productVariants'>;
const EMPTY: AS = { productGroups: [] };
/** Sicher auch während der Store-Initialisierung */
const st = (): AS => { try { return getState() ?? EMPTY; } catch { return EMPTY; } };

export const normNo = (t?: string | null) => (t ?? '').trim().toUpperCase().replace(/\s+/g, '');
const normText = (t?: string | null) => (t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const clean = (t?: string | null) => (t ?? '').trim().replace(/\s+/g, ' ');

/** Ein wählbarer Artikel: Variante oder Produkt ohne Varianten (für FMEA auch Produkte mit Varianten) */
export interface ArticleHit {
  key: string; ref: ArticleRef; kind: 'produkt' | 'variante';
  articleNo: string; name: string; productName: string; variantName: string;
  groupCode: string; groupName: string; drawingNo: string; drawingRev: string;
  /** Produkt, Variante und Produktgruppe aktiv */
  active: boolean;
}
export const hitLabel = (h: Pick<ArticleHit, 'articleNo' | 'name'>) => (h.articleNo ? `${h.articleNo} – ${h.name}` : h.name);

export const groupsOf = (s: AS = st()): ProductGroup[] => s.productGroups ?? [];
export const productsOf = (s: AS = st()): Product[] => s.products ?? [];
export const variantsOf = (s: AS = st()): ProductVariant[] => s.productVariants ?? [];
export const variantsOfProduct = (productId: string, s: AS = st()) => variantsOf(s).filter((v) => v.productId === productId);

// Treffer-Liste nur neu bauen, wenn sich der Stamm geändert hat (stabile Referenzen für useStore/useMemo)
let cache: { g: unknown; p: unknown; v: unknown; withProducts: boolean; hits: ArticleHit[] }[] = [];
export function articleHits(s: AS = st(), opts: { includeProducts?: boolean } = {}): ArticleHit[] {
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

export const hitOfRef = (ref?: ArticleRef | null, s: AS = st()): ArticleHit | undefined =>
  ref ? articleHits(s, { includeProducts: true }).find((h) => h.ref.productId === ref.productId && (h.ref.variantId ?? '') === (ref.variantId ?? '')) : undefined;

/** Artikel zu einem Text: exakte Artikelnummer, „Nr – Name“, oder vollständiger Name */
export function hitOfText(text?: string | null, s: AS = st()): ArticleHit | undefined {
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
export const resolveArticle = (text?: string | null, ref?: ArticleRef | null, s: AS = st()) => hitOfRef(ref, s) ?? hitOfText(text, s);
/** Verweis für den Snapshot, wenn ein frei getippter Text eindeutig einem Artikel entspricht */
export const refForText = (text?: string | null, s: AS = st()): ArticleRef | undefined => hitOfText(text, s)?.ref;
/** Produktgruppe zu einer Artikelnummer (z. B. für Liefermengen ohne Spalte Produktgruppe) */
export const groupOfArticleNo = (no?: string | null, s: AS = st()) => {
  const n = normNo(no);
  return n ? articleHits(s).find((h) => normNo(h.articleNo) === n)?.groupCode ?? '' : '';
};

/** Suche über Artikelnummer, Name, Variante, Zeichnung und Produktgruppe – nur aktive Artikel */
export function searchArticles(q: string, s: AS = st(), opts: { includeProducts?: boolean; limit?: number } = {}): ArticleHit[] {
  const hits = articleHits(s, opts).filter((h) => h.active);
  const t = normText(q);
  if (!t) return hits.slice(0, opts.limit ?? 8);
  const tokens = t.split(' ');
  const scored = hits.map((h) => {
    const no = normNo(h.articleNo); const nq = normNo(q);
    const hay = normText(`${h.articleNo} ${h.name} ${h.drawingNo} ${h.groupCode} ${h.groupName}`);
    if (!tokens.every((x) => hay.includes(x))) return null;
    const score = (no && no === nq ? 100 : 0) + (no && no.startsWith(nq) ? 50 : 0) + (normText(h.name).startsWith(t) ? 20 : 0) + (h.kind === 'variante' ? 1 : 0);
    return { h, score };
  }).filter((x): x is { h: ArticleHit; score: number } => !!x);
  return scored.sort((a, b) => b.score - a.score || a.h.articleNo.localeCompare(b.h.articleNo)).slice(0, opts.limit ?? 8).map((x) => x.h);
}

// ---------- Pflegen ----------
export const canEditArticles = () => st() !== EMPTY && getState().role === 'leitung';
export type Res = { ok: boolean; msg: string };
const OK = (msg: string): Res => ({ ok: true, msg });
const NO = (msg: string): Res => ({ ok: false, msg });
const RIGHTS = 'Den Artikelstamm pflegen dürfen Host, Administrator und QM-Leitung.';
const AUDIT = { entityType: 'system' as const, entityId: 'artikelstamm', ref: 'Artikelstamm' };
const now = () => new Date().toISOString();
const show = (t: string) => (t ? `„${t}“` : '–');
type ArticleSlices = Pick<AppState, 'productGroups' | 'products' | 'productVariants'>;
/** Speichern: lokal mit Audit-Eintrag; mit Supabase Store sofort ändern und `cloud` im Hintergrund ausführen */
function save(fn: (x: AppState) => Partial<ArticleSlices>, text: string, cloud: (w: ArtikelWriter) => Promise<void>) {
  const w = artikelCloud();
  if (w) { setSlices(fn(getState())); background(cloud(w)); return; }
  commit((x) => ({ ...x, ...fn(x) }), { ...AUDIT, text });
}

/** Artikelnummer schon an einen anderen aktiven Artikel vergeben? */
export function articleNoOwner(no: string, exceptId?: string, s: AS = st()): string | null {
  const n = normNo(no);
  if (!n) return null;
  const p = productsOf(s).find((x) => x.id !== exceptId && x.active && normNo(x.articleNo) === n);
  if (p) return p.name;
  const v = variantsOf(s).find((x) => x.id !== exceptId && x.active && normNo(x.articleNo) === n);
  if (v) return `${productsOf(s).find((x) => x.id === v.productId)?.name ?? ''} ${v.name}`.trim();
  return null;
}
const checkNo = (no: string, exceptId?: string): string | null => {
  if (no.length > 40) return 'Artikelnummer: höchstens 40 Zeichen.';
  const o = articleNoOwner(no, exceptId);
  return o ? `Artikelnummer ${no} ist schon vergeben (${o}).` : null;
};
const checkName = (name: string, what: string) => (name.length < 1 || name.length > 80 ? `${what}: 1 bis 80 Zeichen.` : null);

export interface ProductInput { groupCode: string; name: string; articleNo: string; drawingNo: string; drawingRev: string }
export interface VariantInput { name: string; articleNo: string; drawingNo: string; drawingRev: string }
const LBL: Record<string, string> = { groupCode: 'Produktgruppe', name: 'Name', articleNo: 'Artikelnummer', drawingNo: 'Zeichnung', drawingRev: 'Index' };

export const actArticles = {
  // ---- Produktgruppen (früher im Produkt-Pareto) ----
  addGroup(g: { code: string; name: string }): Res {
    if (!canEditArticles()) return NO(RIGHTS);
    const code = g.code.trim().toUpperCase(); const name = clean(g.name);
    if (!/^[A-Z0-9]{1,6}$/.test(code)) return NO('Kürzel: 1 bis 6 Buchstaben oder Ziffern.');
    if (name.length < 2 || name.length > 80) return NO('Bezeichnung: 2 bis 80 Zeichen.');
    const ex = groupsOf().find((x) => x.code === code);
    if (ex) return NO(ex.active === false ? `Kürzel ${code} gibt es schon (deaktiviert) – dort wieder aktivieren.` : `Kürzel ${code} gibt es schon.`);
    const ng: ProductGroup = { code, name, active: true };
    save((x) => ({ productGroups: [...x.productGroups, ng] }), `Produktgruppe angelegt: ${name} (${code})`, (w) => w.saveGroup(ng, true));
    return OK('Produktgruppe angelegt.');
  },
  renameGroup(code: string, name: string): Res {
    if (!canEditArticles()) return NO(RIGHTS);
    const g = groupsOf().find((x) => x.code === code); const n = clean(name);
    if (!g) return NO('Produktgruppe nicht gefunden.');
    if (n === g.name) return OK('');
    if (n.length < 2 || n.length > 80) return NO('Bezeichnung: 2 bis 80 Zeichen.');
    save((x) => ({ productGroups: x.productGroups.map((y) => (y.code === code ? { ...y, name: n } : y)) }), `Produktgruppe ${code} umbenannt: „${g.name}“ → „${n}“ (Kürzel bleibt, Auswertungen bleiben zugeordnet)`,
      (w) => w.saveGroup({ ...g, name: n }, false));
    return OK('Umbenannt.');
  },
  /** Deaktivieren statt löschen: nicht mehr wählbar, bleibt in Meldungen, Liefermengen und Auswertungen erhalten */
  setGroupActive(code: string, active: boolean): Res {
    if (!canEditArticles()) return NO(RIGHTS);
    const g = groupsOf().find((x) => x.code === code);
    if (!g) return NO('Produktgruppe nicht gefunden.');
    if ((g.active !== false) === active) return OK('');
    if (!active && groupsOf().filter((x) => x.active !== false && x.code !== code).length === 0) return NO('Mindestens eine Produktgruppe muss aktiv bleiben.');
    save((x) => ({ productGroups: x.productGroups.map((y) => (y.code === code ? { ...y, active } : y)) }),
      `Produktgruppe ${active ? 'reaktiviert' : 'deaktiviert'}: ${g.name} (${g.code})${active ? '' : ' – ihre Artikel sind nicht mehr wählbar, bestehende Daten und Auswertungen bleiben'}`,
      (w) => w.saveGroup({ ...g, active }, false));
    return OK(active ? 'Reaktiviert.' : 'Deaktiviert – nicht mehr wählbar, Auswertungen bleiben vollständig.');
  },

  // ---- Produkte ----
  addProduct(i: ProductInput): Res & { id?: string } {
    if (!canEditArticles()) return NO(RIGHTS);
    const d = { groupCode: i.groupCode, name: clean(i.name), articleNo: clean(i.articleNo), drawingNo: clean(i.drawingNo), drawingRev: clean(i.drawingRev) };
    const g = groupsOf().find((x) => x.code === d.groupCode);
    if (!g || g.active === false) return NO('Bitte eine aktive Produktgruppe wählen.');
    const e = checkName(d.name, 'Produktname') ?? checkNo(d.articleNo);
    if (e) return NO(e);
    if (productsOf().some((p) => p.groupCode === d.groupCode && normText(p.name) === normText(d.name))) return NO(`„${d.name}“ gibt es in ${g.name} schon.`);
    const p: Product = { id: `p-${uid()}`, ...d, active: true, source: 'manuell', createdAt: now(), updatedAt: now() };
    save((x) => ({ products: [...(x.products ?? []), p] }), `Produkt angelegt: ${d.name} (${g.code})${d.articleNo ? ` · Art.-Nr. ${d.articleNo}` : ''}${d.drawingNo ? ` · Zeichnung ${d.drawingNo}${d.drawingRev ? ` Index ${d.drawingRev}` : ''}` : ''}`,
      (w) => w.saveProduct(p, true));
    return { ...OK(d.articleNo || variantsOfProduct(p.id).length ? 'Produkt angelegt.' : 'Produkt angelegt – jetzt Varianten ergänzen oder eine Artikelnummer eintragen.'), id: p.id };
  },
  updateProduct(id: string, patch: Partial<ProductInput>): Res {
    if (!canEditArticles()) return NO(RIGHTS);
    const p = productsOf().find((x) => x.id === id);
    if (!p) return NO('Produkt nicht gefunden.');
    const next = { ...p };
    for (const [k, v] of Object.entries(patch) as [keyof ProductInput, string][]) next[k] = k === 'groupCode' ? v : clean(v);
    const e = checkName(next.name, 'Produktname') ?? (normNo(next.articleNo) !== normNo(p.articleNo) && p.active ? checkNo(next.articleNo, id) : null);
    if (e) return NO(e);
    if (next.groupCode !== p.groupCode) { const g = groupsOf().find((x) => x.code === next.groupCode); if (!g || g.active === false) return NO('Bitte eine aktive Produktgruppe wählen.'); }
    const lines = (Object.keys(LBL) as (keyof ProductInput)[]).filter((k) => next[k] !== p[k]).map((k) => `${LBL[k]} ${show(p[k])} → ${show(next[k])}`);
    if (!lines.length) return OK('');
    const patchP = Object.fromEntries((Object.keys(LBL) as (keyof ProductInput)[]).filter((k) => next[k] !== p[k]).map((k) => [k, next[k]])) as Partial<Product>;
    save((x) => ({ products: (x.products ?? []).map((y) => (y.id === id ? { ...next, updatedAt: now() } : y)) }), `Produkt ${p.name}: ${lines.join(', ')} (bestehende Datensätze behalten ihren Text)`,
      (w) => w.saveProduct(next, false, patchP));
    return OK('Gespeichert.');
  },
  setProductActive(id: string, active: boolean): Res {
    if (!canEditArticles()) return NO(RIGHTS);
    const p = productsOf().find((x) => x.id === id);
    if (!p || p.active === active) return OK('');
    if (active) { const e = checkNo(p.articleNo, id); if (e) return NO(e); }
    save((x) => ({ products: (x.products ?? []).map((y) => (y.id === id ? { ...y, active, updatedAt: now() } : y)) }),
      `Produkt ${active ? 'reaktiviert' : 'deaktiviert'}: ${p.name}${active ? '' : ' – samt Varianten nicht mehr wählbar, bestehende Datensätze bleiben'}`,
      (w) => w.saveProduct({ ...p, active }, false, { active }));
    return OK(active ? 'Reaktiviert.' : 'Deaktiviert.');
  },

  // ---- Varianten ----
  addVariant(productId: string, i: VariantInput): Res & { id?: string } {
    if (!canEditArticles()) return NO(RIGHTS);
    const p = productsOf().find((x) => x.id === productId);
    if (!p) return NO('Produkt nicht gefunden.');
    const d = { name: clean(i.name), articleNo: clean(i.articleNo), drawingNo: clean(i.drawingNo), drawingRev: clean(i.drawingRev) };
    if (!d.articleNo) return NO('Varianten brauchen eine eigene Artikelnummer.');
    const e = checkName(d.name, 'Variante') ?? checkNo(d.articleNo);
    if (e) return NO(e);
    if (variantsOfProduct(productId).some((v) => normText(v.name) === normText(d.name))) return NO(`Variante „${d.name}“ gibt es bei ${p.name} schon.`);
    const v: ProductVariant = { id: `v-${uid()}`, productId, ...d, active: true, source: 'manuell', createdAt: now(), updatedAt: now() };
    save((x) => ({ productVariants: [...(x.productVariants ?? []), v] }), `Variante angelegt: ${p.name} ${d.name} · Art.-Nr. ${d.articleNo}${d.drawingNo ? ` · Zeichnung ${d.drawingNo}${d.drawingRev ? ` Index ${d.drawingRev}` : ''}` : ' · Zeichnung vom Produkt'}`,
      (w) => w.saveVariant(v, true));
    return { ...OK('Variante angelegt.'), id: v.id };
  },
  updateVariant(id: string, patch: Partial<VariantInput>): Res {
    if (!canEditArticles()) return NO(RIGHTS);
    const v = variantsOf().find((x) => x.id === id);
    if (!v) return NO('Variante nicht gefunden.');
    const next = { ...v };
    for (const [k, val] of Object.entries(patch) as [keyof VariantInput, string][]) next[k] = clean(val);
    if (!next.articleNo) return NO('Varianten brauchen eine eigene Artikelnummer.');
    const e = checkName(next.name, 'Variante') ?? (normNo(next.articleNo) !== normNo(v.articleNo) && v.active ? checkNo(next.articleNo, id) : null);
    if (e) return NO(e);
    const lines = (['name', 'articleNo', 'drawingNo', 'drawingRev'] as const).filter((k) => next[k] !== v[k]).map((k) => `${LBL[k]} ${show(v[k])} → ${show(next[k])}`);
    if (!lines.length) return OK('');
    const pn = productsOf().find((x) => x.id === v.productId)?.name ?? '';
    const patchV = Object.fromEntries((['name', 'articleNo', 'drawingNo', 'drawingRev'] as const).filter((k) => next[k] !== v[k]).map((k) => [k, next[k]])) as Partial<ProductVariant>;
    save((x) => ({ productVariants: (x.productVariants ?? []).map((y) => (y.id === id ? { ...next, updatedAt: now() } : y)) }), `Variante ${pn} ${v.name}: ${lines.join(', ')} (bestehende Datensätze behalten ihren Text)`,
      (w) => w.saveVariant(next, false, patchV));
    return OK('Gespeichert.');
  },
  setVariantActive(id: string, active: boolean): Res {
    if (!canEditArticles()) return NO(RIGHTS);
    const v = variantsOf().find((x) => x.id === id);
    if (!v || v.active === active) return OK('');
    if (active) { const e = checkNo(v.articleNo, id); if (e) return NO(e); }
    const pn = productsOf().find((x) => x.id === v.productId)?.name ?? '';
    save((x) => ({ productVariants: (x.productVariants ?? []).map((y) => (y.id === id ? { ...y, active, updatedAt: now() } : y)) }),
      `Variante ${active ? 'reaktiviert' : 'deaktiviert'}: ${pn} ${v.name} (${v.articleNo})${active ? '' : ' – bestehende Datensätze bleiben'}`,
      (w) => w.saveVariant({ ...v, active }, false, { active }));
    return OK(active ? 'Reaktiviert.' : 'Deaktiviert.');
  },

  /** CSV-Import: nur gültige Zeilen werden übernommen; fehlerhafte werden übersprungen und gezählt */
  applyImport(plan: ImportPlan): Res {
    if (!canEditArticles()) return NO(RIGHTS);
    const todo = plan.lines.filter((l) => l.kind === 'neu' || l.kind === 'geaendert');
    if (!todo.length) return NO('Nichts zu übernehmen.');
    const ts = now();
    const summary = `CSV-Import (${plan.fileName || 'Datei'}): ${plan.count.neu} neu, ${plan.count.geaendert} geändert, ${plan.count.gleich} unverändert${plan.count.fehler ? `, ${plan.count.fehler} fehlerhafte Zeilen übersprungen` : ''}. Fehlende Artikel wurden nicht deaktiviert.`;
    const w = artikelCloud();
    if (w) {
      // Supabase: alle Schritte in einer Transaktion – scheitert einer, wird nichts übernommen und der Serverstand neu geladen
      const ops: ImportOpPayload[] = todo.flatMap((l) => l.ops.map((op): ImportOpPayload => (
        op.t === 'newProduct' ? { row: l.row, t: op.t, p: op.p } : op.t === 'newVariant' ? { row: l.row, t: op.t, v: op.v } : { row: l.row, t: op.t, id: op.id, patch: importPatch(op.patch) })));
      let products = [...productsOf()]; let variants = [...variantsOf()];
      for (const op of todo.flatMap((l) => l.ops)) {
        if (op.t === 'newProduct') products.push({ ...op.p, createdAt: ts, updatedAt: ts });
        else if (op.t === 'newVariant') variants.push({ ...op.v, createdAt: ts, updatedAt: ts });
        else if (op.t === 'updProduct') products = products.map((p) => (p.id === op.id ? { ...p, ...op.patch, updatedAt: ts } : p));
        else variants = variants.map((v) => (v.id === op.id ? { ...v, ...op.patch, updatedAt: ts } : v));
      }
      setSlices({ products, productVariants: variants });
      background(w.importArticles(ops, summary));
      return OK(`${plan.count.neu} neu, ${plan.count.geaendert} geändert – wird gespeichert.`);
    }
    commit((x) => {
      let products = [...(x.products ?? [])]; let variants = [...(x.productVariants ?? [])];
      for (const l of todo) for (const op of l.ops) {
        if (op.t === 'newProduct') products.push({ ...op.p, createdAt: ts, updatedAt: ts });
        else if (op.t === 'newVariant') variants.push({ ...op.v, createdAt: ts, updatedAt: ts });
        else if (op.t === 'updProduct') products = products.map((p) => (p.id === op.id ? { ...p, ...op.patch, updatedAt: ts } : p));
        else variants = variants.map((v) => (v.id === op.id ? { ...v, ...op.patch, updatedAt: ts } : v));
      }
      return { ...x, products, productVariants: variants };
    }, { ...AUDIT, text: summary });
    return OK(`${plan.count.neu} neu, ${plan.count.geaendert} geändert übernommen.`);
  },
};

// ---------- CSV-Import aus dem ERP ----------
export const ARTICLE_FIELDS = [
  { key: 'group', label: 'Produktgruppe', syn: ['produktgruppe', 'pg', 'gruppe', 'kürzel', 'kuerzel', 'warengruppe'] },
  { key: 'product', label: 'Produkt', syn: ['produkt', 'produktname', 'bezeichnung', 'artikelbezeichnung', 'benennung', 'artikel'] },
  { key: 'variant', label: 'Variante', syn: ['variante', 'ausführung', 'ausfuehrung', 'version', 'typ'] },
  { key: 'articleNo', label: 'Artikelnummer', syn: ['artikelnummer', 'artnr', 'artikelnr', 'art.nr', 'art.-nr.', 'materialnummer', 'materialnr', 'sachnummer', 'teilenummer'] },
  { key: 'drawingNo', label: 'Zeichnungsnummer', syn: ['zeichnungsnummer', 'zeichnung', 'zeichnungsnr', 'zeichnr', 'zng', 'zngnr'] },
  { key: 'drawingRev', label: 'Index', syn: ['index', 'zeichnungsindex', 'rev', 'revision', 'änderungsstand', 'aenderungsstand', 'stand'] },
  { key: 'active', label: 'Aktiv', syn: ['aktiv', 'status', 'active'] },
] as const;
export type ArticleCsvKey = (typeof ARTICLE_FIELDS)[number]['key'];
export const ARTICLE_TEMPLATE = 'Produktgruppe;Produkt;Variante;Artikelnummer;Zeichnungsnummer;Index;Aktiv\n'
  + 'GG;Getriebegehäuse GH-300;Ausführung A (Handschaltung);300100;ZN-GG-300;C;ja\n'
  + 'GG;Getriebegehäuse GH-300;Ausführung B (Automatik);300101;;;ja\n'
  + 'MH;Motorhalter MH-80;;300130;ZN-MH-80;B;ja\n';

export function mapArticleHeader(h: string[]): Partial<Record<ArticleCsvKey, number>> {
  const m: Partial<Record<ArticleCsvKey, number>> = {};
  const used = new Set<number>();
  // genaue Feldnamen zuerst, damit „Artikel“ nicht die Spalte „Artikelnummer“ belegt
  for (const f of [...ARTICLE_FIELDS].sort((a, b) => (a.key === 'product' ? 1 : 0) - (b.key === 'product' ? 1 : 0))) {
    h.forEach((x, i) => {
      const k = x.trim().toLowerCase().replace(/[\s_]/g, '');
      if (m[f.key] === undefined && !used.has(i) && f.syn.some((s) => k === s.replace(/\s/g, ''))) { m[f.key] = i; used.add(i); }
    });
  }
  return m;
}

type Op =
  | { t: 'newProduct'; p: Omit<Product, 'createdAt' | 'updatedAt'> }
  | { t: 'newVariant'; v: Omit<ProductVariant, 'createdAt' | 'updatedAt'> }
  | { t: 'updProduct'; id: string; patch: Partial<Product> }
  | { t: 'updVariant'; id: string; patch: Partial<ProductVariant> };
export interface ImportLine {
  row: number; kind: 'neu' | 'geaendert' | 'gleich' | 'fehler'; text: string; msg: string; ops: Op[];
}
export interface ImportPlan { fileName: string; lines: ImportLine[]; count: Record<ImportLine['kind'], number> }

const NO_WORDS = ['0', 'nein', 'n', 'false', 'inaktiv', 'deaktiviert', 'gesperrt', 'no'];

/** Vorschau: jede Zeile als Neu, Geändert, Unverändert oder Fehler. Abgleich über die Artikelnummer, nichts wird deaktiviert, was fehlt. */
export function planArticleImport(rows: string[][], map: Partial<Record<ArticleCsvKey, number>>, fileName = '', s: AS = st()): ImportPlan {
  const groups = groupsOf(s);
  const products = productsOf(s); const variants = variantsOf(s);
  const newProducts: Omit<Product, 'createdAt' | 'updatedAt'>[] = [];
  const seen = new Map<string, number>();
  const lines: ImportLine[] = rows.map((r, i) => {
    const get = (k: ArticleCsvKey) => (map[k] !== undefined ? clean(r[map[k]!]) : '');
    const d = { group: get('group').toUpperCase(), product: get('product'), variant: get('variant'), articleNo: get('articleNo'), drawingNo: get('drawingNo'), drawingRev: get('drawingRev'), active: get('active') };
    const activeVal = map.active === undefined || !d.active ? undefined : !NO_WORDS.includes(d.active.toLowerCase());
    const row = i + 2;
    const text = `${d.articleNo || '–'} · ${d.product}${d.variant ? ` ${d.variant}` : ''}`;
    const err = (msg: string): ImportLine => ({ row, kind: 'fehler', text, msg, ops: [] });
    if (!d.articleNo) return err('Artikelnummer fehlt');
    if (d.articleNo.length > 40) return err('Artikelnummer länger als 40 Zeichen');
    const n = normNo(d.articleNo);
    if (seen.has(n)) return err(`Artikelnummer doppelt in der Datei (auch Zeile ${seen.get(n)})`);
    seen.set(n, row);
    const exV = variants.find((v) => normNo(v.articleNo) === n && v.active) ?? variants.find((v) => normNo(v.articleNo) === n);
    const exP = exV ? undefined : products.find((p) => normNo(p.articleNo) === n && p.active) ?? products.find((p) => normNo(p.articleNo) === n);
    // ---- bestehender Artikel: nur Name/Zeichnung/Aktiv abgleichen, nie verschieben oder löschen
    if (exV) {
      const patch: Partial<ProductVariant> = {};
      if (d.variant && d.variant !== exV.name) patch.name = d.variant;
      const owner = products.find((p) => p.id === exV.productId);
      // Zeichnung: leere Zelle = keine Angabe; gleiche Zeichnung wie das Produkt = Variante erbt sie (eigene Felder leer)
      if (d.drawingNo) {
        const inherit = !!owner && d.drawingNo === owner.drawingNo && (d.drawingRev || owner.drawingRev) === owner.drawingRev;
        const eff = exV.drawingNo ? [exV.drawingNo, exV.drawingRev] : [owner?.drawingNo ?? '', owner?.drawingRev ?? ''];
        if (d.drawingNo !== eff[0] || (d.drawingRev && d.drawingRev !== eff[1])) { patch.drawingNo = inherit ? '' : d.drawingNo; patch.drawingRev = inherit ? '' : d.drawingRev; }
        else if (exV.drawingNo && inherit) { patch.drawingNo = ''; patch.drawingRev = ''; }
      }
      if (activeVal !== undefined && activeVal !== exV.active) patch.active = activeVal;
      const note = owner && d.product && normText(d.product) !== normText(owner.name) ? ` · bleibt bei Produkt „${owner.name}“` : '';
      const keys = Object.keys(patch);
      return keys.length ? { row, kind: 'geaendert', text, msg: `Variante: ${keys.map((k) => LBL[k] ?? (k === 'active' ? (patch.active ? 'reaktiviert' : 'deaktiviert') : k)).join(', ')}${note}`, ops: [{ t: 'updVariant', id: exV.id, patch }] } : { row, kind: 'gleich', text, msg: `unverändert${note}`, ops: [] };
    }
    if (exP) {
      const patch: Partial<Product> = {};
      if (d.product && d.product !== exP.name && !d.variant) patch.name = d.product;
      if (d.drawingNo && d.drawingNo !== exP.drawingNo) patch.drawingNo = d.drawingNo;
      if (d.drawingNo && d.drawingRev !== exP.drawingRev) patch.drawingRev = d.drawingRev;
      if (activeVal !== undefined && activeVal !== exP.active) patch.active = activeVal;
      if (d.group && d.group !== exP.groupCode) return err(`gehört im Stamm zu Produktgruppe ${exP.groupCode} – Gruppe wird beim Import nicht geändert`);
      const keys = Object.keys(patch);
      return keys.length ? { row, kind: 'geaendert', text, msg: `Produkt: ${keys.map((k) => LBL[k] ?? (k === 'active' ? (patch.active ? 'reaktiviert' : 'deaktiviert') : k)).join(', ')}`, ops: [{ t: 'updProduct', id: exP.id, patch }] } : { row, kind: 'gleich', text, msg: 'unverändert', ops: [] };
    }
    // ---- neuer Artikel
    if (!d.product) return err('Produkt (Bezeichnung) fehlt');
    if (d.product.length > 80 || d.variant.length > 80) return err('Name länger als 80 Zeichen');
    const g = groups.find((x) => x.code === d.group);
    if (!d.group) return err('Produktgruppe fehlt');
    if (!g) return err(`Produktgruppe ${d.group} gibt es nicht – zuerst im Artikelstamm anlegen`);
    if (g.active === false) return err(`Produktgruppe ${d.group} ist deaktiviert`);
    const active = activeVal ?? true;
    if (!d.variant) {
      if (products.some((p) => p.groupCode === d.group && normText(p.name) === normText(d.product))) return err(`Produkt „${d.product}“ gibt es schon (ohne diese Artikelnummer) – Nummer im Stamm ergänzen oder als Variante importieren`);
      const p = { id: `p-${uid()}`, groupCode: d.group, name: d.product, articleNo: d.articleNo, drawingNo: d.drawingNo, drawingRev: d.drawingRev, active, source: 'csv' as const };
      newProducts.push(p);
      return { row, kind: 'neu', text, msg: `neues Produkt in ${d.group}`, ops: [{ t: 'newProduct', p }] };
    }
    const ops: Op[] = [];
    let parent = products.find((p) => p.groupCode === d.group && normText(p.name) === normText(d.product)) ?? newProducts.find((p) => p.groupCode === d.group && normText(p.name) === normText(d.product));
    if (!parent) {
      const p = { id: `p-${uid()}`, groupCode: d.group, name: d.product, articleNo: '', drawingNo: d.drawingNo, drawingRev: d.drawingRev, active: true, source: 'csv' as const };
      newProducts.push(p); ops.push({ t: 'newProduct', p }); parent = p;
    }
    const pId = parent.id;
    if (variants.some((v) => v.productId === pId && normText(v.name) === normText(d.variant))) return err(`Variante „${d.variant}“ gibt es bei ${parent.name} schon (mit anderer Artikelnummer)`);
    const sameDrawing = !d.drawingNo || (parent.drawingNo === d.drawingNo && (!d.drawingRev || parent.drawingRev === d.drawingRev));
    ops.push({ t: 'newVariant', v: { id: `v-${uid()}`, productId: pId, name: d.variant, articleNo: d.articleNo, drawingNo: sameDrawing ? '' : d.drawingNo, drawingRev: sameDrawing ? '' : d.drawingRev, active, source: 'csv' } });
    return { row, kind: 'neu', text, msg: ops.length > 1 ? `neues Produkt + Variante in ${d.group}` : `neue Variante zu ${parent.name}`, ops };
  });
  const count = { neu: 0, geaendert: 0, gleich: 0, fehler: 0 };
  lines.forEach((l) => { count[l.kind]++; });
  return { fileName, lines, count };
}
