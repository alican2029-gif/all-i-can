// Vorlagenpakete für Auswahllisten (Phase E, E1-3): Allgemein, Fertigung, Qualitätssicherung.
// Ein Paket legt nur fehlende Einträge an – es ändert, deaktiviert und löscht nie etwas. Nur picklist_items (keine Dokumentarten, keine Schichten).
// Rein (ohne Store), damit Plan und Test ohne Browser laufen. Die Inhalte kommen aus picklistDefs (= Metall-Startwerte der Branchen-Vorlage,
// eine Quelle); feste Schlüssel „liste:code“ wie dort, nie aus einer Umbenennung.
// Die Regeln (Vergleichsform, Liste → Modul, Schlüsselkollision, Sammelposten) stehen gleich in der Datenbank
// (supabase/migrations/20261215130000_auswahllisten_pakete.sql: norm_label, picklist_list_module, picklist_pack_apply); ein Test gleicht beides ab.
import type { PickItem, PickListKey } from '../types.ts';
import { defOf, defaultId } from './picklistDefs.ts';
import { featureOn, type FeatureFlags } from './featureLogic.ts';

export type PackKey = 'allgemein' | 'fertigung' | 'qualitaet';
export type PackListKey = Exclude<PickListKey, 'eskalation'>;
export interface PackItem { id: string; label: string; flags?: string[] }
export interface PackDef { key: PackKey; label: string; hint: string; lists: Partial<Record<PackListKey, PackItem[]>> }

/** Wie norm_label() in der Datenbank: Leerraum (Leerzeichen, Tab, Zeilenumbruch) zusammenfassen, trimmen, klein */
export const normLabel = (t: string | null | undefined): string => (t ?? '').replace(/[ \t\n\r\f\v]+/g, ' ').trim().toLowerCase();

/** Wie picklist_list_module() in der Datenbank: Modul (feature_catalog), das die Liste braucht; „eskalation“ ist feste Liste ohne Paket */
export const LIST_MODULE: Record<PickListKey, string> = {
  fehlerarten: 'fehler', fehlerorte: 'fehler', abschluss: 'fehler', ursachen: 'pareto', sfmBereiche: 'sfm', teams: 'sfm', pruefling: 'mass',
  einheiten: 'karten', anforderungen: 'projekte', eskalation: 'capa', risikoKategorien: 'risiken', qualiKategorien: 'schulungen',
};

/** Zusätzliche, praxisnahe Einträge je Liste (fiktiv, branchenneutral) – nicht in den Startwerten und nicht in den Branchen-Vorlagen; ohne Merkmale, nie ein Sammelposten.
 *  Dieselbe Liste hat in jedem Paket dieselben Zusätze (gleiche Schlüssel). Ein Test prüft Doppelte, Startwerte, Branchen-Vorlagen. */
export const EXTRAS: Partial<Record<PackListKey, string[]>> = {
  einheiten: ['Stück', 'N·m', 'N', 'MPa', 'U/min', 'HRC'],
  anforderungen: ['Dokumentation / Nachweise', 'Verfügbarkeit', 'Kennzeichnung / Rückverfolgbarkeit', 'Wartung / Instandhaltung', 'Lieferfähigkeit'],
  risikoKategorien: ['Finanzen / Liquidität', 'Arbeitssicherheit / Gesundheit', 'Lieferkette / Rohstoffe', 'Reputation / Kundenbeziehung', 'Datenschutz / Informationssicherheit'],
  qualiKategorien: ['Prüfmittel / Messtechnik', 'Erste Hilfe / Brandschutz', 'Qualitätswerkzeuge (8D, 5W)', 'Datenschutz / IT-Sicherheit', 'Flurförderzeuge / Stapler'],
  fehlerorte: ['Wareneingangsprüfung', 'Erstteilprüfung (Erstmuster)', 'Zwischenprüfung / Selbstprüfung', 'Nacharbeit', 'Sperrlager', 'Lager / Kommissionierung'],
  sfmBereiche: ['Erstteilprüfung', 'Nacharbeit', 'Sperrlager', 'Werkzeugbau / Werkzeugausgabe', 'Prüfraum / Messraum', 'Wareneingangsprüfung'],
  teams: ['Werkzeug- und Formenbau', 'Messraum / Prüfmittel', 'Warenannahme / Lager', 'Arbeitssicherheit', 'Nacharbeit / Sortierung'],
  pruefling: ['Erstmuster', 'Änderung Werkzeug', 'Änderung Prozess', 'Wiederanlauf nach Stillstand', 'Rücklieferung nach Nacharbeit'],
  ursachen: ['Werkzeug / Vorrichtung', 'Maschine / Anlage', 'Material / Rohteil', 'Messmittel / Prüfmethode', 'Mensch / Bedienung', 'Umgebung / Klima', 'Wartungszustand / Verschleiß'],
  fehlerarten: ['Riss / Bruch', 'Korrosion / Rost', 'Lunker / Porosität', 'Gewindefehler', 'Schweißfehler', 'Falsche Menge', 'Dokumentation unvollständig', 'Rückverfolgbarkeit fehlt'],
  abschluss: ['Sortierprüfung durchgeführt', 'Teile gesperrt', 'Rücksprache mit Kunde erfolgt', 'Werkzeug / Prozess angepasst', 'Beobachtung eingeleitet'],
};

const fromDefs = (key: PackListKey): PackItem[] => [
  ...defOf(key).defaults.map((d) => ({ id: d.code ? `${key}:${d.code}` : defaultId(key, d.label), label: d.label, ...(d.flags?.length ? { flags: [...d.flags] } : {}) })),
  ...(EXTRAS[key] ?? []).map((label) => ({ id: defaultId(key, label), label })),
];
const pick = (...keys: PackListKey[]): Partial<Record<PackListKey, PackItem[]>> => Object.fromEntries(keys.map((k) => [k, fromDefs(k)]));

export const PACKS: readonly PackDef[] = [
  { key: 'allgemein', label: 'Allgemein', hint: 'Branchenunabhängig: Maßeinheiten (Stück, N·m, MPa …), Anforderungs-, Risiko- und Qualifikations-Kategorien.', lists: pick('einheiten', 'anforderungen', 'risikoKategorien', 'qualiKategorien') },
  { key: 'fertigung', label: 'Fertigung', hint: 'Metallverarbeitung: Fehlerorte, Bereiche, Teams, Prüfling-Arten, Ursachen-Bereiche.', lists: pick('fehlerorte', 'sfmBereiche', 'teams', 'pruefling', 'ursachen') },
  { key: 'qualitaet', label: 'Qualitätssicherung', hint: 'Fehlerarten, Abschlussarten, Prüfling-Arten, Maßeinheiten, Ursachen-Bereiche.', lists: pick('fehlerarten', 'abschluss', 'pruefling', 'einheiten', 'ursachen') },
];
export const packOf = (k: PackKey): PackDef => PACKS.find((p) => p.key === k)!;

export type PackStatus = 'neu' | 'vorhanden' | 'modul_aus';
export interface PackItemPlan { id: string; label: string; flags: string[]; status: PackStatus; /** bei „vorhanden“: so heißt der Eintrag heute */ existing?: string }
export interface PackListPlan { key: PackListKey; title: string; module: string; moduleOff: boolean; items: PackItemPlan[]; created: number; existing: number; skippedModule: number }
export interface PackPlan { pack: PackKey; label: string; lists: PackListPlan[]; created: number; existing: number; skippedModule: number }

type PS = { picklists?: Partial<Record<PickListKey, PickItem[]>> };
/** Einträge einer Liste: gespeicherte, sonst die Startwerte, die die App bis dahin zeigt */
const itemsOf = (s: PS, key: PackListKey): PickItem[] =>
  s.picklists?.[key]?.length ? s.picklists[key]! : defOf(key).defaults.map((d) => ({ id: d.code ? `${key}:${d.code}` : defaultId(key, d.label), label: d.label, active: true, ...(d.flags?.length ? { flags: [...d.flags] } : {}) }));

/** Plan einer Liste für eine Eintragsmenge: gleiche Entscheidungen wie picklist_pack_apply (vorhanden nach Vergleichsform auch gegen frühere Namen, Schlüssel -2/-3, ein Sammelposten) */
export function planList(s: PS, key: PackListKey, items: PackItem[], features?: FeatureFlags | null): PackListPlan {
  const module = LIST_MODULE[key];
  const moduleOff = !featureOn(features, module);
  const cur = moduleOff ? [] : itemsOf(s, key).map((i) => ({ ...i }));
  const keys = new Set(cur.map((i) => i.id));
  let hasRest = cur.some((i) => i.active && i.flags?.includes('rest'));
  const out: PackItemPlan[] = [];
  for (const it of items) {
    const flags = [...(it.flags ?? [])];
    if (moduleOff) { out.push({ id: it.id, label: it.label, flags, status: 'modul_aus' }); continue; }
    const n = normLabel(it.label);
    const m = cur.find((c) => normLabel(c.label) === n || (c.formerLabels ?? []).some((f) => normLabel(f) === n));
    if (m) { out.push({ id: it.id, label: it.label, flags, status: 'vorhanden', existing: m.label }); continue; }
    let f2 = flags;
    if (f2.includes('rest')) { if (hasRest) f2 = f2.filter((x) => x !== 'rest'); else hasRest = true; }
    let id = it.id; let c = 1;
    while (keys.has(id)) { c += 1; id = `${it.id}-${c}`; }
    keys.add(id);
    cur.push({ id, label: it.label.trim(), active: true, ...(f2.length ? { flags: f2 } : {}) });
    out.push({ id, label: it.label.trim(), flags: f2, status: 'neu' });
  }
  const count = (st: PackStatus) => out.filter((x) => x.status === st).length;
  return { key, title: defOf(key).title, module, moduleOff, items: out, created: count('neu'), existing: count('vorhanden'), skippedModule: count('modul_aus') };
}

/** Was würde das Paket tun? (Vorschau) */
export function planPack(s: PS, pack: PackKey, features?: FeatureFlags | null): PackPlan {
  const def = packOf(pack);
  const lists = (Object.entries(def.lists) as [PackListKey, PackItem[]][]).map(([k, items]) => planList(s, k, items, features));
  const sum = (f: (l: PackListPlan) => number) => lists.reduce((a, l) => a + f(l), 0);
  return { pack, label: def.label, lists, created: sum((l) => l.created), existing: sum((l) => l.existing), skippedModule: sum((l) => l.skippedModule) };
}

/** Auswahl in der Vorschau: abgewählte Einträge (Schlüssel „liste:id“) gehen nicht an den Server */
export const itemSel = (list: PackListKey, id: string) => `${list}|${id}`;

export type PackPayload = Partial<Record<PackListKey, PackItem[]>>;
/** Argument p_lists der RPC: je Liste die Ausgangs-Einträge des Pakets ohne die abgewählten (der Server entscheidet verbindlich neu/vorhanden/Modul aus) */
export function packPayload(pack: PackKey, excluded: ReadonlySet<string> = new Set()): PackPayload {
  const out: PackPayload = {};
  for (const [k, items] of Object.entries(packOf(pack).lists) as [PackListKey, PackItem[]][]) {
    const keep = items.filter((i) => !excluded.has(itemSel(k, i.id)));
    if (keep.length) out[k] = keep.map((i) => ({ id: i.id, label: i.label, ...(i.flags?.length ? { flags: [...i.flags] } : {}) }));
  }
  return out;
}

/** Antwort von picklist_pack_apply */
export interface PackResult {
  pack: PackKey; created: number; skipped_existing: number; skipped_module: number;
  lists: Partial<Record<PackListKey, { module: string; module_off: boolean; created: number; existing: number; skipped_module: number; items?: { id: string; label: string; status: 'created' | 'existing' }[] }>>;
}

export const packAuditText = (label: string, created: number, existing: number, skippedModule: number) =>
  `Vorlagenpaket ${label}: ${created} neu, ${existing} vorhanden, ${skippedModule} Modul aus`;

/** Lokaler Prototyp-Modus: Paket auf die Listen anwenden (rein). Gleiche Regeln wie der Server; liefert neue Listen und das Ergebnis. */
export function applyPackLocal(s: PS, pack: PackKey, features: FeatureFlags | null | undefined, excluded: ReadonlySet<string> = new Set()): { picklists: Partial<Record<PickListKey, PickItem[]>>; result: PackResult } {
  const picklists: Partial<Record<PickListKey, PickItem[]>> = { ...(s.picklists ?? {}) };
  const lists: PackResult['lists'] = {};
  let created = 0, existing = 0, skippedModule = 0;
  for (const [k, items] of Object.entries(packPayload(pack, excluded)) as [PackListKey, PackItem[]][]) {
    const plan = planList({ picklists }, k, items, features);
    if (plan.moduleOff) { skippedModule += plan.skippedModule; lists[k] = { module: plan.module, module_off: true, created: 0, existing: 0, skipped_module: plan.skippedModule }; continue; }
    const add = plan.items.filter((i) => i.status === 'neu').map((i): PickItem => ({ id: i.id, label: i.label, active: true, ...(i.flags.length ? { flags: i.flags } : {}) }));
    if (add.length) picklists[k] = [...itemsOf({ picklists }, k), ...add];
    created += plan.created; existing += plan.existing;
    lists[k] = { module: plan.module, module_off: false, created: plan.created, existing: plan.existing, skipped_module: 0, items: plan.items.map((i) => ({ id: i.id, label: i.label, status: i.status === 'neu' ? 'created' : 'existing' })) };
  }
  return { picklists, result: { pack, created, skipped_existing: existing, skipped_module: skippedModule, lists } };
}
