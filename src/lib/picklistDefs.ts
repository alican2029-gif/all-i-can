// Auswahllisten je Firma: Definition (Titel, Modul, Merkmale) und neutrale Startwerte (Muster Fertigung GmbH).
// Rein – ohne Store-Zugriff, damit Seeds und Migration die Startwerte beim Laden nutzen können.
// Startwerte bekommen eine feste, lesbare id (Listenschlüssel + Kurzform des Namens), neue Einträge eine zufällige.
import { FEHLERARTEN, FEHLERORTE, REQ_CATS, SFM_AREAS, SFM_TEAMS, type AppState, type PickItem, type PickListKey } from '../types.ts';

export interface PickFlagDef { key: string; label: string; hint: string }
export interface PickListDef {
  key: PickListKey;
  title: string;
  /** Gruppe auf der Seite „Auswahllisten“ */
  module: string;
  usedIn: string;
  hint: string;
  /** code = fester Kurzschlüssel der Startwerte (id wird „<Liste>:<code>“), sonst aus dem Namen abgeleitet */
  defaults: { label: string; flags?: string[]; code?: string }[];
  flags?: PickFlagDef[];
  /** Feste Anzahl (z. B. Eskalationsstufen 1–3): nur umbenennen, nicht ergänzen oder deaktivieren */
  fixed?: boolean;
  /** Merkmale, die genau ein aktiver Eintrag tragen muss (z. B. „Sammelposten“) */
  singleFlags?: string[];
}

export const slug = (t: string) =>
  t.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/µ/g, 'my').replace(/°/g, 'grad')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'eintrag';
export const defaultId = (key: PickListKey, label: string) => `${key}:${slug(label)}`;

export const PICKLIST_DEFS: PickListDef[] = [
  {
    key: 'fehlerarten', title: 'Fehlerarten', module: 'Fehler & Reklamationen', usedIn: 'Fehleraufnahme, Shopfloor-Meeting, Fehlerbilder-Katalog, Kennzahlen, Fehlersammelkarte, FMEA',
    hint: 'Grobe Einteilung jeder Fehlermeldung. Wenige, klar getrennte Arten machen Auswertungen aussagekräftig.',
    defaults: FEHLERARTEN.map((label) => ({ label, flags: label === 'Sonstiges' ? ['rest'] : undefined })),
    flags: [{ key: 'rest', label: 'Sammelposten', hint: 'Zu viele Meldungen hier lösen auf den Kennzahlen einen Hinweis aus.' }],
    singleFlags: ['rest'],
  },
  {
    key: 'fehlerorte', title: 'Fehlerorte (wo entdeckt?)', module: 'Fehler & Reklamationen', usedIn: 'Fehleraufnahme, Shopfloor-Meeting, Kennzahlen (Entdeckungsort), Fehlersammelkarte, Prozesslandkarte',
    hint: 'Die Reihenfolge entspricht dem Prozess – von früh nach spät. Sie bestimmt die Darstellung „Entdeckungsort entlang des Prozesses“.',
    defaults: FEHLERORTE.map((label) => ({
      label,
      flags: label === 'Kundenreklamation' ? ['late', 'customer'] : label === 'Endkontrolle' || label === 'Verpackung / Versand' ? ['late'] : undefined,
    })),
    flags: [
      { key: 'late', label: 'Spät entdeckt', hint: 'Zählt als „spät entdeckt“ (Endkontrolle und später).' },
      { key: 'customer', label: 'Beim Kunden', hint: 'Meldungen hier gelten als Kundenreklamation.' },
    ],
  },
  {
    key: 'abschluss', title: 'Abschlussarten „Sofort erledigt“', module: 'Fehler & Reklamationen', usedIn: 'Fehleraufnahme (Einstufung ohne Ursachenanalyse)',
    hint: 'Was mit einer kleinen Abweichung passiert ist, wenn sie ohne 8D abgeschlossen wird.',
    defaults: ['Nacharbeit durchgeführt', 'Aussortiert / Ausschuss', 'Sonderfreigabe erteilt', 'Kein Fehler (Fehlalarm)', 'An Lieferant zurück'].map((label) => ({ label })),
  },
  {
    key: 'ursachen', title: 'Ursachen-Bereiche', module: 'Fehler & Reklamationen', usedIn: 'Produkt-Pareto (Spalte „Ursache“)',
    hint: 'Wo liegt die Ursache einer Reklamation? Vorschläge beim Ausfüllen des Pareto – freier Text bleibt möglich.',
    defaults: ['Produktion / Montage', 'Lieferant', 'Konstruktion / Entwicklung', 'Arbeitsvorbereitung', 'Logistik / Versand', 'Vertrieb / Auftragserfassung', 'Montage beim Kunden', 'Kunde / Anwendung'].map((label) => ({ label })),
  },
  {
    key: 'sfmBereiche', title: 'Bereiche', module: 'Shopfloor', usedIn: 'Shopfloor-Meeting (Offene-Punkte-Liste, Filter)',
    hint: 'Wo in der Halle ein Punkt aufgetreten ist. Gleich benannte Fehlerorte werden beim Eskalieren übernommen.',
    defaults: SFM_AREAS.map((label) => ({ label })),
  },
  {
    key: 'teams', title: 'Teams', module: 'Shopfloor', usedIn: 'Shopfloor-Meeting (Teilnehmende), Prüfkarten (Teams der Arbeitsplätze)',
    hint: 'Produktionsteams erscheinen zusätzlich bei den Arbeitsplätzen der Prüfkarten.',
    defaults: SFM_TEAMS.map((label) => ({ label, flags: ['Arbeitsvorbereitung', 'QS', 'Technik', 'Instandhaltung'].includes(label) ? undefined : ['production'] })),
    flags: [{ key: 'production', label: 'Produktionsteam', hint: 'Steht bei den Arbeitsplätzen der Prüfkarten zur Auswahl.' }],
  },
  {
    key: 'pruefling', title: 'Prüfling-Arten', module: 'Messen & Prüfen', usedIn: 'Maßprotokoll (Kopf, Excel-Vorlage FB-MP-01)',
    hint: 'Warum ein Teil vermessen wird.',
    defaults: ['Neuteil', 'geändertes Teil', 'neuer Lieferant'].map((label) => ({ label })),
  },
  {
    key: 'einheiten', title: 'Maßeinheiten', module: 'Messen & Prüfen', usedIn: 'Prüfkarten (Merkmale)',
    hint: 'Für mm, cm, m und µm schlägt die App bei fehlender Toleranz automatisch ISO 2768 vor – bei anderen Einheiten nicht.',
    defaults: ['mm', 'cm', 'm', 'µm', '°'].map((label) => ({ label })),
  },
  {
    key: 'anforderungen', title: 'Anforderungs-Kategorien', module: 'Projekte', usedIn: 'Projekte (Lastenheft / Pflichtenheft)',
    hint: 'Gliederung der Anforderungen im Lastenheft.',
    defaults: REQ_CATS.map((label) => ({ label })),
  },
  {
    key: 'eskalation', title: 'Eskalationsstufen', module: 'Maßnahmen', usedIn: 'Maßnahmen-Cockpit (überfällige Maßnahmen)',
    hint: 'Drei feste Stufen nach Tagen Überfälligkeit – nur die Bezeichnung ist änderbar.',
    defaults: ['Stufe 1 – Erinnerung an die verantwortliche Person', 'Stufe 2 – Eskalation an QM-Leitung', 'Stufe 3 – Eskalation an Geschäftsleitung'].map((label) => ({ label })),
    fixed: true,
  },
  {
    key: 'risikoKategorien', title: 'Risiko-Kategorien', module: 'Risiken & Chancen', usedIn: 'Risiken & Chancen (Einordnung, Filter der Matrix), Managementbewertung',
    hint: 'Themenfelder für Risiken und Chancen (ISO 9001 6.1). Risiken speichern die feste ID – ein neuer Name gilt sofort für alle Einträge.',
    defaults: ([
      ['prozess', 'Prozess', 'process'], ['maschine', 'Maschine / Anlage', 'asset'], ['lieferant', 'Lieferant', 'supplier'], ['personal', 'Personal / Wissen', 'staff'],
      ['kunde', 'Kunde / Markt'], ['it', 'IT / Daten'], ['umwelt', 'Umwelt / Klima'], ['recht', 'Recht / Normen'],
    ] as [string, string, string?][]).map(([code, label, flag]) => ({ code, label, flags: flag ? [flag] : undefined })),
    flags: [
      { key: 'process', label: 'Prozess-Thema', hint: 'Vorbelegung für neue Risiken; KI-Vorschläge zu steigenden Fehlerraten und fehlender Prozessverantwortung.' },
      { key: 'asset', label: 'Anlagen-Thema', hint: 'KI-Vorschläge zu wiederholten Defekten an Anlagen und Prüfmitteln.' },
      { key: 'supplier', label: 'Lieferanten-Thema', hint: 'KI-Vorschläge zu n.i.O.-Lieferungen im Wareneingang.' },
      { key: 'staff', label: 'Personal-Thema', hint: 'KI-Vorschläge zu Qualifikationsengpässen aus den Schulungen.' },
    ],
  },
  {
    key: 'qualiKategorien', title: 'Qualifikations-Kategorien', module: 'Schulungen', usedIn: 'Schulungen & Qualifikationen (Spaltengruppen der Kompetenzmatrix, Filter „Bereich“)',
    hint: 'Gliederung der Qualifikationen. Die Reihenfolge bestimmt die Spaltengruppen der Kompetenzmatrix. Qualifikationen speichern die feste ID.',
    defaults: ([
      ['maschine', 'Maschine / Arbeitsplatz', 'workplace'], ['tool', 'Werkzeug / System'], ['sicherheit', 'Arbeitssicherheit'], ['qm', 'Qualität'],
    ] as [string, string, string?][]).map(([code, label, flag]) => ({ code, label, flags: flag ? [flag] : undefined })),
    flags: [{ key: 'workplace', label: 'Arbeitsplatz-Bezug', hint: 'Engpass-Hinweis warnt, dass bei Ausfall die Maschine steht (statt „die Aufgabe“).' }],
  },
];

export const defOf = (key: PickListKey): PickListDef => PICKLIST_DEFS.find((d) => d.key === key)!;
/** Startwerte einer Liste als Einträge (frische Kopie) */
export const defaultItems = (key: PickListKey): PickItem[] =>
  defOf(key).defaults.map((d) => ({ id: d.code ? `${key}:${d.code}` : defaultId(key, d.label), label: d.label, active: true, ...(d.flags?.length ? { flags: [...d.flags] } : {}) }));
export const ALL_DEFAULT_PICKLISTS = (): Record<PickListKey, PickItem[]> =>
  Object.fromEntries(PICKLIST_DEFS.map((d) => [d.key, defaultItems(d.key)])) as Record<PickListKey, PickItem[]>;

// ---------- Kategorien (Risiken, Qualifikationen): Datensätze speichern die feste id ----------
// Rein (ohne Store) – nutzbar in Logik, Seeds und Migration. Für die Oberfläche: src/lib/picklists.ts.
export type CatListKey = 'risikoKategorien' | 'qualiKategorien';
type PL = Pick<AppState, 'picklists'>;
/** Einträge einer Liste aus einem Stand (sonst Startwerte) – gepflegte Reihenfolge, auch deaktivierte */
export const itemsIn = (key: PickListKey, s?: Partial<PL>): PickItem[] => (s?.picklists?.[key]?.length ? s.picklists[key]! : defaultItems(key));
/** Alte Kurzschlüssel ohne Listenpräfix („maschine“) → feste id („risikoKategorien:maschine“) */
export const catId = (key: CatListKey, v: string | null | undefined) => (!v ? '' : v.includes(':') ? v : `${key}:${v}`);
/** Kategorie mit fachlichem Merkmal (erste aktive) – sonst erste aktive Kategorie */
export function catFor(key: CatListKey, flag: string | null, s?: Partial<PL>): string {
  const act = itemsIn(key, s).filter((i) => i.active);
  return (flag ? act.find((i) => i.flags?.includes(flag)) : undefined)?.id ?? act[0]?.id ?? '';
}
/** Name einer Kategorie aus einem Stand (rein) – unbekannte ids unverändert */
export const catNameIn = (key: CatListKey, id: string, s?: Partial<PL>) => itemsIn(key, s).find((i) => i.id === id)?.label ?? id;
export const catHasFlag = (key: CatListKey, id: string, flag: string, s?: Partial<PL>) => !!itemsIn(key, s).find((i) => i.id === id)?.flags?.includes(flag);
/** Position in der gepflegten Reihenfolge (unbekannte ids ans Ende) */
export function catRank(key: CatListKey, s?: Partial<PL>): (id: string) => number {
  const ids = itemsIn(key, s).map((i) => i.id);
  return (id) => { const i = ids.indexOf(id); return i < 0 ? ids.length : i; };
}
