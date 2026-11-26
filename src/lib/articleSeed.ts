// Artikelstamm: fiktive Startwerte der Muster Fertigung GmbH (Automobilzulieferer). Je Firma frei pflegbar oder per CSV aus dem ERP.
import type { AppState, Product, ProductVariant } from '../types';

const T = '2026-01-07T08:00:00.000Z';
type P = [id: string, group: string, name: string, articleNo: string, drawingNo: string, drawingRev: string];
type V = [id: string, productId: string, name: string, articleNo: string, drawingNo?: string, drawingRev?: string];

const PRODUCTS: P[] = [
  ['p-gh300', 'GG', 'Getriebegehäuse GH-300', '', 'ZN-GG-300', 'C'],
  ['p-gd310', 'GG', 'Getriebedeckel GD-310', '300102', 'ZN-GG-310', 'A'],
  ['p-lh200', 'LG', 'Lenkgehäuse LH-200', '', 'ZN-LG-200', 'D'],
  ['p-ql450', 'QL', 'Querlenker QL-450', '', 'ZN-QL-450', 'B'],
  ['p-mh80', 'MH', 'Motorhalter MH-80', '300130', 'ZN-MH-80', 'B'],
  ['p-gl82', 'MH', 'Getriebelager GL-82', '300131', 'ZN-MH-82', 'A'],
  ['p-aw600', 'AW', 'Antriebswelle AW-600', '', 'ZN-AW-600', 'E'],
  ['p-opm12', 'OP', 'Ölpumpenmodul OPM-12', '300150', 'ZN-OP-12', 'C'],
  ['p-bs10', 'ZU', 'Befestigungssatz BS-10', '300160', '', ''],
];
const VARIANTS: V[] = [
  ['v-gh300-a', 'p-gh300', 'Ausführung A (Handschaltung)', '300100'],
  ['v-gh300-b', 'p-gh300', 'Ausführung B (Automatik)', '300101', 'ZN-GG-301', 'A'],
  ['v-lh200-l', 'p-lh200', 'links', '300110'],
  ['v-lh200-r', 'p-lh200', 'rechts', '300111'],
  ['v-ql450-vl', 'p-ql450', 'vorne links', '300120'],
  ['v-ql450-vr', 'p-ql450', 'vorne rechts', '300121'],
  ['v-aw600-k', 'p-aw600', 'kurz (Beifahrerseite)', '300140'],
  ['v-aw600-l', 'p-aw600', 'lang (Fahrerseite)', '300141', 'ZN-AW-601', 'B'],
];

/** Startwerte nur, wenn der Stamm noch nie angelegt wurde – und nur für vorhandene Produktgruppen */
export function withArticles(s: AppState): AppState {
  if (Array.isArray(s.products) && Array.isArray(s.productVariants)) return s;
  if (Array.isArray(s.products)) return { ...s, productVariants: [] };
  const codes = new Set((s.productGroups ?? []).map((g) => g.code));
  const products: Product[] = PRODUCTS.filter(([, g]) => codes.has(g)).map(([id, groupCode, name, articleNo, drawingNo, drawingRev]) => ({ id, groupCode, name, articleNo, drawingNo, drawingRev, active: true, source: 'manuell', createdAt: T, updatedAt: T }));
  const ids = new Set(products.map((p) => p.id));
  const productVariants: ProductVariant[] = VARIANTS.filter(([, pid]) => ids.has(pid)).map(([id, productId, name, articleNo, drawingNo = '', drawingRev = '']) => ({ id, productId, name, articleNo, drawingNo, drawingRev, active: true, source: 'manuell', createdAt: T, updatedAt: T }));
  return { ...s, products, productVariants };
}
