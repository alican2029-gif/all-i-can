// Paket 5.1a – Kundenfassung des 8D (Außen-PDF): reine Regeln ohne Store, React oder Server-Importe.
// Spiegel der Datenbankfunktionen customer_view_scan / customer_view_release / customer_view_public (Migration *_richtung_kundenfassung.sql).
// Grundsatz: Whitelist statt Blacklist. Das Kunden-PDF liest NUR die freigegebene Fassung (feste Abschnitte D2–D8, feste Kopfdaten, eine
// Funktion und optional eine Ansprechperson), nie die internen D1–D8-Felder, nie d3_customer, nie Kosten, Lieferant oder interne Bewertungen.
import type { Measure, Report8D } from '../types.ts';

export type CvStatus = 'entwurf' | 'freigegeben';
export type CvKind = 'zwischen' | 'abschluss';
export const KIND_LABEL: Record<CvKind, string> = { zwischen: 'Zwischenbericht', abschluss: 'Abschlussbericht' };
export const SECTION_MAX = 4000;

export interface CvHead { nr: string; customer: string; article: string; batch: string; qty: number | null }
export type SectionKey = 'd2' | 'd3' | 'd4' | 'd5' | 'd6' | 'd7' | 'd8';
export type CvSections = Record<SectionKey, string>;
export interface CustomerView {
  id: string; reportId: string; reportNr: string; version: number | null; status: CvStatus; kind: CvKind; head: CvHead;
  contactFunction: string; contactPerson: string; sections: CvSections;
  releasedBy: string; releasedAt: string | null; selfReleased: boolean; scanHits: number; scanAck: boolean; releaseBody: string; hash: string | null;
  createdBy: string; updatedBy: string; updatedAt: string;
}
export const SECTIONS: { key: SectionKey; label: string; hint: string; needFor: 'zwischen' | 'abschluss' }[] = [
  { key: 'd2', label: 'D2 · Problem', hint: 'Was ist passiert, so wie es der Kunde sehen soll', needFor: 'zwischen' },
  { key: 'd3', label: 'D3 · Sofortmaßnahmen', hint: 'Was wurde sofort getan, um den Kunden zu schützen?', needFor: 'zwischen' },
  { key: 'd4', label: 'D4 · Ursache', hint: 'Grundursache, kurz und sachlich', needFor: 'abschluss' },
  { key: 'd5', label: 'D5 · Abstellmaßnahmen', hint: 'Dauerhafte Abstellmaßnahmen mit Terminen', needFor: 'abschluss' },
  { key: 'd6', label: 'D6 · Wirksamkeit', hint: 'Wirksamkeit der Maßnahmen', needFor: 'abschluss' },
  { key: 'd7', label: 'D7 · Vorbeugung', hint: 'Was verhindert das Wiederholen?', needFor: 'abschluss' },
  { key: 'd8', label: 'D8 · Abschluss', hint: 'Abschluss und Dank an das Team', needFor: 'abschluss' },
];
export const emptySections = (): CvSections => ({ d2: '', d3: '', d4: '', d5: '', d6: '', d7: '', d8: '' });
export const DEFAULT_CONTACT_FUNCTION = 'Qualitätsmanagement';

/** Genau diese Schlüssel verlassen das Haus (Kunden-RPC und lokale Auszugsfunktion; PG16-Test Z1 prüft dieselbe Liste) */
export const PUBLIC_KEYS = ['contactFunction', 'contactPerson', 'hash', 'head', 'kind', 'releasedAt', 'report', 'sections', 'status', 'version'] as const;
export const PUBLIC_HEAD_KEYS = ['article', 'batch', 'customer', 'nr', 'qty'] as const;
export const PUBLIC_SECTION_KEYS: SectionKey[] = ['d2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8'];
export interface PublicView {
  report: string; version: number | null; kind: CvKind; status: CvStatus; head: CvHead; contactFunction: string; contactPerson: string;
  sections: CvSections; releasedAt: string | null; hash: string | null;
}
/** Auszug für das Kunden-PDF: feste Whitelist, nie die interne Fassung als Ganzes durchreichen */
export function publicView(v: CustomerView): PublicView {
  const s = v.sections;
  return {
    report: v.reportNr, version: v.version, kind: v.kind, status: v.status,
    head: { nr: v.head.nr, customer: v.head.customer, article: v.head.article, batch: v.head.batch, qty: v.head.qty },
    contactFunction: v.contactFunction, contactPerson: v.contactPerson,
    sections: { d2: s.d2, d3: s.d3, d4: s.d4, d5: s.d5, d6: s.d6, d7: s.d7, d8: s.d8 },
    releasedAt: v.releasedAt, hash: v.hash,
  };
}

// ---------- Warn-Scan (nur Hinweis, keine Garantie) ----------
export interface ScanHit { kind: 'lieferant' | 'betrag' | 'begriff'; term: string }
// Wortgrenzen wie PostgreSQL (\m \M, en_US.UTF-8): Buchstaben/Ziffern/Unterstrich inkl. Umlaute zählen als Wortzeichen (JS-\b wäre nur ASCII)
const WB_L = '(?<![\\p{L}\\p{N}_])', WB_R = '(?![\\p{L}\\p{N}_])';
const AMOUNT = new RegExp(`(€|${WB_L}(?:eur|chf|usd)${WB_R})`, 'giu');
const INTERN = new RegExp(`${WB_L}intern(?:e|en|er|es|em)?${WB_R}`, 'iu');
/** Gleiche Regeln wie customer_view_scan: Lieferantennamen (ab 3 Zeichen) aus dem Stamm, €, EUR, CHF, USD, „Einkaufspreis“, „intern“ */
export function scanText(text: string, supplierNames: string[]): ScanHit[] {
  const out: ScanHit[] = [];
  const low = text.toLowerCase();
  for (const n of [...supplierNames].map((x) => x.trim()).filter((x) => x.length >= 3).sort()) if (low.includes(n.toLowerCase())) out.push({ kind: 'lieferant', term: n });
  const terms = new Set<string>();
  for (const m of text.matchAll(AMOUNT)) terms.add(m[1].toLowerCase());
  for (const t of Array.from(terms).sort()) out.push({ kind: 'betrag', term: t === '€' ? '€' : t.toUpperCase() });
  if (/einkaufspreis/i.test(text)) out.push({ kind: 'begriff', term: 'Einkaufspreis' });
  if (INTERN.test(text)) out.push({ kind: 'begriff', term: 'intern' });
  return out;
}
export const scanView = (v: Pick<CustomerView, 'contactFunction' | 'contactPerson' | 'sections'>, supplierNames: string[]): ScanHit[] =>
  scanText([v.contactFunction, v.contactPerson, ...PUBLIC_SECTION_KEYS.map((k) => v.sections[k])].join('\n'), supplierNames);
export const scanLabel = (h: ScanHit) => (h.kind === 'lieferant' ? `Lieferantenname „${h.term}“` : h.kind === 'betrag' ? `Betrag/Währung „${h.term}“` : `Begriff „${h.term}“`);

// ---------- Freigabe-Voraussetzungen (Spiegel von customer_view_release) ----------
export function releaseBlockers(v: Pick<CustomerView, 'sections'>, kind: CvKind): string[] {
  const s = v.sections, out: string[] = [];
  if (s.d2.trim().length < 10) out.push('Das Problem (D2) für den Kunden beschreiben (mindestens 10 Zeichen).');
  if (s.d3.trim().length < 5) out.push('Die Sofortmaßnahmen (D3) für den Kunden beschreiben.');
  if (kind === 'abschluss') {
    if (s.d4.trim().length < 5) out.push('Ein Abschlussbericht braucht die Ursache (D4).');
    if (s.d5.trim().length < 5) out.push('Ein Abschlussbericht braucht die Abstellmaßnahmen (D5).');
    if (s.d8.trim().length < 5) out.push('Ein Abschlussbericht braucht den Abschluss (D8).');
  }
  return out;
}
export const nextVersion = (list: Pick<CustomerView, 'version'>[]): number => list.reduce((m, x) => Math.max(m, x.version ?? 0), 0) + 1;
/** Selbstfreigabe: die freigebende Person hat den Entwurf angelegt oder zuletzt bearbeitet */
export const isSelfRelease = (by: string, v: Pick<CustomerView, 'createdBy' | 'updatedBy'>): boolean => {
  const k = (x: string) => x.split('(')[0].trim().toLowerCase();
  return k(by) !== '' && (k(by) === k(v.createdBy) || k(by) === k(v.updatedBy));
};

/** Vorschlag je Abschnitt aus den internen Texten – nur zum Übernehmen per Klick, nie automatisch und nie d3_customer */
export function sourceTextFor(key: SectionKey, r: Report8D, measures: Pick<Measure, 'title' | 'owner' | 'due' | 'phase' | 'refType' | 'refId'>[]): string {
  const ms = measures.filter((m) => m.refType === '8d' && m.refId === r.id);
  const list = (ph: Measure['phase']) => ms.filter((m) => m.phase === ph).map((m) => `• ${m.title}${m.due ? ` (Termin ${m.due})` : ''}`).join('\n');
  switch (key) {
    case 'd2': return r.d2Problem ?? '';
    case 'd3': return r.d3Containment ?? '';
    case 'd4': return r.d4RootCause ?? '';
    case 'd5': return list('D5');
    case 'd6': return [r.d6Method, r.d6Result === 'wirksam' ? 'Ergebnis: wirksam' : r.d6Result === 'nicht_wirksam' ? 'Ergebnis: noch nicht wirksam' : ''].filter(Boolean).join('\n');
    case 'd7': return [r.d7Text, list('D7')].filter(Boolean).join('\n');
    case 'd8': return r.d8Text ?? '';
  }
}
export const WATERMARK = 'ENTWURF – NICHT FÜR KUNDEN FREIGEGEBEN';
/** Welcher Stand wird gedruckt? Freigegebener (gewählt oder neuester) – ohne Freigabe nur der Entwurf mit Wasserzeichen */
export function pickForPrint(list: CustomerView[], version?: number): { view: CustomerView | null; draft: boolean } {
  const released = list.filter((x) => x.status === 'freigegeben').sort((a, b) => (b.version ?? 0) - (a.version ?? 0));
  const hit = version ? released.find((x) => x.version === version) : released[0];
  if (hit) return { view: hit, draft: false };
  if (version) return { view: null, draft: false };
  const d = list.find((x) => x.status === 'entwurf');
  return { view: d ?? null, draft: !!d };
}
export const shortHash = (h: string | null) => (h ? h.slice(0, 12) : '');
