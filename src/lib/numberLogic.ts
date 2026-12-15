// Nummernkreise je Firma (E2): reine Logik, spiegelt number_catalog() / number_formats_error() / number_text() der Migration
// 20261215150000_nummernkreise.sql (numberLogic.test.ts vergleicht beide). Vergeben wird die Nummer immer am Server beim Speichern.
import { featureOn } from './featureLogic.ts';

export interface NumberKind { key: string; module: string; label: string; prefix: string; year: boolean; digits: number; reset: boolean }
export interface NumberFormat { prefix: string; year: boolean; digits: number; reset: boolean }
export type NumberFormats = Record<string, NumberFormat>;
/** Zeile aus number_formats_get */
export interface NumberRow extends NumberFormat { key: string; label: string; module: string; custom: boolean; counter: number; next: number; records: number; example: string }

export const DIGITS_MIN = 3, DIGITS_MAX = 6;
export const PREFIX_RE = /^[A-Z0-9]{1,6}$/;

/** Reihenfolge und Standardformat = heutiges Format (Quelle der Wahrheit ist number_catalog() in der Datenbank) */
export const NUMBER_CATALOG: readonly NumberKind[] = [
  { key: 'defect', module: 'fehler', label: 'Fehlermeldungen', prefix: 'F', year: true, digits: 3, reset: true },
  { key: 'analysis', module: 'analyse', label: 'Analysen', prefix: 'A', year: true, digits: 3, reset: true },
  { key: 'report', module: '8d', label: '8D-Reports', prefix: '8D', year: true, digits: 3, reset: true },
  { key: 'sfm', module: 'sfm', label: 'Shopfloor-Punkte', prefix: 'OP', year: true, digits: 3, reset: true },
  { key: 'sfm_meeting', module: 'sfm', label: 'Shopfloor-Termine', prefix: 'SFM', year: true, digits: 3, reset: true },
  { key: 'order', module: 'pruef', label: 'Prüfaufträge', prefix: 'PA', year: true, digits: 3, reset: true },
  { key: 'protocol', module: 'pruef', label: 'Prüfprotokolle', prefix: 'MP', year: true, digits: 3, reset: true },
  { key: 'qaudit', module: 'audit', label: 'Audits', prefix: 'AU', year: true, digits: 3, reset: true },
  { key: 'projekt', module: 'projekte', label: 'Projekte', prefix: 'PJ', year: true, digits: 3, reset: true },
  { key: 'fmea_project', module: 'fmea', label: 'FMEA-Projekte', prefix: 'PRJ', year: true, digits: 3, reset: true },
  { key: 'fmea_doc', module: 'fmea', label: 'FMEA-Dokumente', prefix: 'FMEA', year: true, digits: 3, reset: true },
  { key: 'asset_maschine', module: 'anlagen', label: 'Maschinen', prefix: 'AN', year: false, digits: 3, reset: true },
  { key: 'asset_pruefmittel', module: 'pruefmittel', label: 'Prüfmittel', prefix: 'PM', year: false, digits: 3, reset: true },
  { key: 'risk_risiko', module: 'risiken', label: 'Risiken', prefix: 'R', year: false, digits: 3, reset: true },
  { key: 'risk_chance', module: 'risiken', label: 'Chancen', prefix: 'C', year: false, digits: 3, reset: true },
];

export const defaultFormat = (k: NumberKind): NumberFormat => ({ prefix: k.prefix, year: k.year, digits: k.digits, reset: k.reset });
export const kindOf = (key: string) => NUMBER_CATALOG.find((k) => k.key === key);

/** Wirksames Format einer Art (Standard + Abweichung) */
export const effectiveFormat = (formats: NumberFormats | null | undefined, key: string): NumberFormat | undefined => {
  const k = kindOf(key);
  return k ? { ...defaultFormat(k), ...(formats?.[key] ?? {}) } : undefined;
};

/** Zählerbereich: „Jahr mit Reset“ zählt je Jahr, alles andere fortlaufend */
export const resetsYearly = (f: NumberFormat) => f.year && f.reset;

/** Nummer aus Format, Jahr und Laufnummer (Stellen werden nie abgeschnitten) – wie number_text() */
export const formatNumber = (f: NumberFormat, year: number, n: number) =>
  `${f.prefix}-${f.year ? `${year}-` : ''}${String(n).padStart(Math.max(f.digits, String(n).length), '0')}`;

/** Muster für Anzeige und Audit, z. B. F-JJJJ-001 – wie number_pattern() */
export const formatPattern = (f: NumberFormat) => `${f.prefix}-${f.year ? 'JJJJ-' : ''}${'1'.padStart(f.digits, '0')}`;

/** Normalisiert Eingaben wie number_formats_save: Präfix groß, ohne Jahr ist „Reset“ neutral „ja“ */
export const normalizeFormat = (f: NumberFormat): NumberFormat => ({ prefix: f.prefix.trim().toUpperCase(), year: f.year, digits: f.digits, reset: f.year ? f.reset : true });

/** Prüfung wie number_formats_error (null = gültig); gibt die erste Meldung zurück */
export function numberFormatsError(formats: Record<string, Partial<NumberFormat>> | null | undefined): string | null {
  if (!formats || typeof formats !== 'object' || Array.isArray(formats)) return 'Die Nummernkreise müssen ein Objekt sein';
  const eff: Record<string, NumberFormat> = {};
  for (const k of NUMBER_CATALOG) eff[k.key] = defaultFormat(k);
  for (const [key, v] of Object.entries(formats)) {
    if (!kindOf(key)) return `Unbekannte Nummernart „${key}“`;
    if (!v || typeof v !== 'object') return `Einstellungen von „${key}“ müssen ein Objekt sein`;
    if (typeof v.prefix !== 'string' || !PREFIX_RE.test(v.prefix)) return `Präfix von „${key}“: 1 bis 6 Großbuchstaben oder Ziffern`;
    if (typeof v.year !== 'boolean') return `Jahr von „${key}“: ja oder nein`;
    if (typeof v.reset !== 'boolean') return `Jahreswechsel von „${key}“: ja oder nein`;
    if (typeof v.digits !== 'number' || !Number.isInteger(v.digits) || v.digits < DIGITS_MIN || v.digits > DIGITS_MAX) return `Stellenanzahl von „${key}“: ${DIGITS_MIN} bis ${DIGITS_MAX}`;
    if (!v.year && !v.reset) return `Ohne Jahr gibt es keinen Jahreswechsel („${key}“)`;
    eff[key] = v as NumberFormat;
  }
  const seen = new Set<string>();
  for (const f of Object.values(eff)) { if (seen.has(f.prefix)) return `Das Präfix „${f.prefix}“ ist doppelt vergeben`; seen.add(f.prefix); }
  return null;
}

/** Fehlermeldung für ein einzelnes Format im Rahmen der übrigen (für die Eingabemaske) */
export function formatError(rows: readonly NumberRow[], key: string, f: NumberFormat): string | null {
  const n = normalizeFormat(f);
  const draft: Record<string, NumberFormat> = {};
  for (const r of rows) draft[r.key] = { prefix: r.prefix, year: r.year, digits: r.digits, reset: r.reset };
  draft[key] = n;
  return numberFormatsError(draft);
}

/** Nur bei eingeschaltetem Modul sichtbar (7a); Einstellungen bleiben bei „Modul aus“ unverändert gespeichert */
export const visibleRows = (rows: readonly NumberRow[], features: Record<string, boolean> | undefined) => rows.filter((r) => featureOn(features, r.module));

/** Zeilen für den lokalen Prototyp-Modus (nur Standardformate, Zähler unbekannt) */
export const defaultRows = (year: number): NumberRow[] => NUMBER_CATALOG.map((k) => ({ ...defaultFormat(k), key: k.key, label: k.label, module: k.module, custom: false, counter: 0, next: 1, records: 0, example: formatNumber(defaultFormat(k), year, 1) }));
