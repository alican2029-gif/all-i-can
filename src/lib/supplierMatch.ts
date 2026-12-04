// Lieferantenstamm (AP 3a) – reine Abgleich- und Prüfregeln wie in der Datenbank (supplier_norm, suppliers_guard).
// Ohne Store und React, auch unter `node --test`.
import type { Supplier } from '../types.ts';

const clean = (t?: string | null) => (t ?? '').trim().replace(/\s+/g, ' ');
export const LEGAL = /(?<![\p{L}\p{N}_])(gmbh|gesmbh|ges\.?m\.?b\.?h|ag|kg|ohg|og|ug|se|e\.?\s?k|co|ltd|inc|llc|s\.?r\.?o|sp\.?\s?z\.?\s?o\.?\s?o|sa|sas|srl|spa|bv|nv|a\.?s)(?![\p{L}\p{N}_])\.?/gu;
/** Wie supplier_norm in der Datenbank: klein, Rechtsformen weg, nur Buchstaben und Ziffern */
export const supplierNorm = (t?: string | null) => (t ?? '').toLowerCase().replace(LEGAL, ' ').replace(/[^\p{L}\p{N}]+/gu, '');
export const normNr = (t?: string | null) => (t ?? '').trim().toLowerCase();

export interface SupplierInput {
  nr: string; name: string; aliases: string[]; street: string; zip: string; city: string; country: string;
  contactName: string; contactEmail: string; contactPhone: string; note: string;
}
export const emptySupplier = (): SupplierInput => ({ nr: '', name: '', aliases: [], street: '', zip: '', city: '', country: '', contactName: '', contactEmail: '', contactPhone: '', note: '' });
export const SUPPLIER_LABEL: Record<keyof SupplierInput, string> = {
  nr: 'Nummer', name: 'Name', aliases: 'Aliase', street: 'Straße', zip: 'PLZ', city: 'Ort', country: 'Land',
  contactName: 'Ansprechperson', contactEmail: 'E-Mail', contactPhone: 'Telefon', note: 'Notiz',
};
const LEN: Partial<Record<keyof SupplierInput, number>> = { street: 200, zip: 20, city: 120, country: 80, contactName: 120, contactEmail: 200, contactPhone: 60, note: 2000 };

/** Treffer über Nummer, Name oder Alias – aktive zuerst */
export function matchSupplier(text: string | null | undefined, list: Supplier[]): Supplier | undefined {
  const t = clean(text); if (!t) return undefined;
  const k = supplierNorm(t); const nr = normNr(t);
  const all = [...list].sort((a, b) => Number(b.active) - Number(a.active));
  return all.find((x) => x.nr && normNr(x.nr) === nr)
    ?? (k ? all.find((x) => supplierNorm(x.name) === k || x.aliases.some((a) => supplierNorm(a) === k)) : undefined);
}

/** Bereinigen wie suppliers_guard: Leerraum, Aliase ohne Doppelte und ohne den Namen selbst */
export function cleanSupplier(d: SupplierInput): SupplierInput {
  const name = clean(d.name); const nk = supplierNorm(name); const seen = new Set<string>([nk]);
  const aliases: string[] = [];
  for (const a of d.aliases.map(clean)) { const k = supplierNorm(a); if (a && k && !seen.has(k)) { seen.add(k); aliases.push(a); } }
  return { ...d, nr: d.nr.trim(), name, aliases, street: clean(d.street), zip: clean(d.zip), city: clean(d.city), country: clean(d.country),
    contactName: clean(d.contactName), contactEmail: d.contactEmail.trim(), contactPhone: clean(d.contactPhone), note: d.note.trim() };
}
/** Prüfungen wie in der Datenbank; null = in Ordnung */
export function checkSupplier(d: SupplierInput, list: Supplier[], exceptId?: string): string | null {
  if (d.name.length < 2 || d.name.length > 200) return 'Name: 2 bis 200 Zeichen.';
  if (d.nr && !/^[A-Za-z0-9._/-]{1,30}$/.test(d.nr)) return 'Nummer: höchstens 30 Zeichen, nur Buchstaben, Ziffern und . _ / -';
  if (d.aliases.length > 50) return 'Höchstens 50 Aliase.';
  if (d.aliases.some((a) => a.length > 200)) return 'Alias: höchstens 200 Zeichen.';
  for (const [k, n] of Object.entries(LEN) as [keyof SupplierInput, number][]) if (String(d[k]).length > n) return `${SUPPLIER_LABEL[k]}: höchstens ${n} Zeichen.`;
  if (d.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.contactEmail)) return 'E-Mail: bitte eine gültige Adresse eintragen.';
  const others = list.filter((x) => x.active && x.id !== exceptId);
  if (d.nr) { const o = others.find((x) => normNr(x.nr) === normNr(d.nr)); if (o) return `Nummer ${d.nr} gehört schon zu ${o.name}.`; }
  for (const t of [d.name, ...d.aliases]) {
    const k = supplierNorm(t); if (!k) continue;
    const o = others.find((x) => supplierNorm(x.name) === k || x.aliases.some((a) => supplierNorm(a) === k));
    if (o) return `„${t}“ gehört schon zu Lieferant ${o.name} – dort zusammenführen statt doppelt anlegen.`;
  }
  return null;
}
