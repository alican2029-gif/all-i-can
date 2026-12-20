// Feature-Flags je Firma (Phase E, 7a): reine Regeln ohne Store, React oder Server-Importe.
// Quelle der Wahrheit für die Datenbank ist feature_catalog() (Migration 20261215120000_feature_flags.sql);
// featureLogic.test.ts vergleicht beide Listen. Fehlender Schlüssel = Standardwert (Module an, KI-Schalter aus).

export type FeatureDef = { key: string; def: boolean; neverOff: boolean; requires: string[] };

const F = (key: string, requires: string[] = [], opt: { def?: boolean; neverOff?: boolean } = {}): FeatureDef =>
  ({ key, def: opt.def ?? true, neverOff: opt.neverOff ?? false, requires });

/** Gleiche Reihenfolge wie feature_catalog() in der Datenbank */
export const FEATURE_CATALOG: readonly FeatureDef[] = [
  F('start', [], { neverOff: true }), F('profil', [], { neverOff: true }), F('verwaltung', [], { neverOff: true }),
  F('einstellungen', [], { neverOff: true }), F('auswahllisten', [], { neverOff: true }),
  F('dashboard'), F('aufgaben'), F('team', ['schulungen']), F('live'), F('fsk'),
  F('pareto', ['fehler', 'fehlerbilder']), F('fehler', ['capa']), F('sfm', ['fehler', 'capa']), F('pruef', ['fehler']),
  F('lpa', ['checklisten', 'capa']), F('lehrlinge', ['schulungen']), F('uebergabe'), F('karten', ['dokumente']),
  F('anlagen'), F('pruefmittel'), F('mass'), F('analyse', ['fehler']), F('8d', ['fehler']), F('capa'),
  F('kosten', ['fehler', 'capa']), F('fmea', ['fehler', 'capa']), F('projekte', ['fmea']), F('struktur'), F('risiken'),
  F('managementbewertung'), F('audit', ['capa', 'struktur']), F('checklisten'), F('termine'), F('schulungen'),
  F('dokumente'), F('normen'), F('fehlerbilder', ['artikel']), F('pruefregeln'), F('artikel'), F('lieferanten'),
  F('ai_live_content', ['live'], { def: false }), F('ai_asset_chat', ['anlagen'], { def: false }),
  // Teil-Flag (kein Menüpunkt): Lagerplatz-/Prüflager-Teil des Prüf-Routings. Katalogstandard = bisheriges Verhalten (an),
  // neue Firmen starten über das Profil „QMS-Kern“ mit aus.
  F('pruef_lager', ['pruef']),
  // Teil-Flag (kein Menüpunkt): Zeugnisprüfung (Paket 3.2) – Zeugnisse prüfen, siegeln, Zeugnispflicht im Prüfauftrag, Lieferanten-Kennzahl.
  F('zeugnis', ['pruef', 'lieferanten']),
  // Teil-Flag (kein Menüpunkt): Abteilungs-Erstprüfung interner Meldungen (Paket 5.3a). Standard AUS für alle Firmen, auch ohne Profil.
  F('erstpruefung', ['fehler'], { def: false }),
];

/**
 * Startprofil „QMS-Kern“ (neue Firmen): diese Bereiche sind geparkt (aus), alles andere ist an, KI-Schalter bleiben aus.
 * Nichts wird gelöscht; Host/Admin schalten sie unter Verwaltung → Module & Funktionen einzeln wieder ein.
 * Spiegel von org_apply_profile() in der Datenbank (Migration qms_kern_profil); featureLogic.test.ts vergleicht beide.
 */
export const QMS_KERN_OFF: readonly string[] = ['lehrlinge', 'team', 'live', 'anlagen', 'uebergabe', 'pruef_lager'];
export const QMS_KERN_FLAGS: Readonly<Record<string, boolean>> = Object.fromEntries(QMS_KERN_OFF.map((k) => [k, false]));
/** Entspricht der Firma genau dem Profil „QMS-Kern“? (Nie-aus-Bereiche und KI-Schalter zählen nicht) */
export const isQmsKern = (flags: FeatureFlags | null | undefined) => FEATURE_CATALOG.every((f) => AI_FEATURES.includes(f.key) || f.key === 'erstpruefung' || f.neverOff || featureOn(flags, f.key) === !QMS_KERN_OFF.includes(f.key));

/** Sensible KI-Schalter (Standard aus); liegen in der Datenbank als Spalten von org_settings */
export const AI_FEATURES: readonly string[] = ['ai_live_content', 'ai_asset_chat'];

export const FEATURE_OFF = 'Dieses Modul ist für Ihre Firma nicht aktiviert.';
export const FEATURE_OFF_HINT = 'Host oder Administrator können es unter Verwaltung → Module & Funktionen einschalten.';
const FEATURE_OFF_MSG: Record<string, string> = {
  ai_asset_chat: 'Die Anlagen-KI ist für diese Firma nicht eingeschaltet.',
  ai_live_content: 'Die Firma hat „KI darf Live-Inhalte auswerten“ nicht eingeschaltet.',
};
/** Meldung für einen ausgeschalteten Schlüssel (KI-Schalter haben eigene, bereits bestehende Texte) */
export const featureOffMessage = (key: string) => FEATURE_OFF_MSG[key] ?? FEATURE_OFF;

/** Warum ein Bereich nie ausgeschaltet werden kann */
export const NEVER_OFF_REASON: Record<string, string> = {
  start: 'Startseite – Einstieg für alle',
  profil: 'Eigenes Profil und Passwort',
  verwaltung: 'Sonst ließe sich die Firma nicht mehr verwalten (Schalter, Benutzer, Sicherheit)',
  einstellungen: 'Firmeneinstellungen',
  auswahllisten: 'Auswahllisten werden in fast allen Formularen gebraucht',
};

const BY_KEY = new Map(FEATURE_CATALOG.map((f) => [f.key, f]));
export const featureDef = (key: string) => BY_KEY.get(key);
export const isNeverOff = (key: string) => BY_KEY.get(key)?.neverOff === true;
/** Schaltbare Module (ohne KI-Schalter, ohne „nie aus“) */
export const SWITCHABLE: readonly string[] = FEATURE_CATALOG.filter((f) => !f.neverOff && !AI_FEATURES.includes(f.key)).map((f) => f.key);

export type FeatureFlags = Record<string, boolean>;

/** Ist ein Modul an? Unbekannte Schlüssel und „nie aus“ sind immer an; sonst Wert oder Standard. */
export function featureOn(flags: FeatureFlags | null | undefined, key: string): boolean {
  const d = BY_KEY.get(key);
  if (!d || d.neverOff) return true;
  const v = flags?.[key];
  return typeof v === 'boolean' ? v : d.def;
}

/** Alle Schlüssel, die den Schlüssel direkt voraussetzen */
export const dependentsOf = (key: string): string[] => FEATURE_CATALOG.filter((f) => f.requires.includes(key)).map((f) => f.key);

/** Meldung, wenn das Umschalten nicht erlaubt ist (spiegelt feature_flag_set), sonst null */
export function setFeatureError(flags: FeatureFlags | null | undefined, key: string, value: boolean, label: (k: string) => string = (k) => k): string | null {
  const d = BY_KEY.get(key);
  if (!d) return 'Unbekannter Schalter';
  if (d.neverOff) return value ? null : `„${label(key)}“ lässt sich nicht ausschalten (sonst wäre die Firma nicht mehr zu verwalten)`;
  if (value) {
    const missing = d.requires.filter((r) => !featureOn(flags, r));
    return missing.length ? `„${label(key)}“ braucht zuerst: ${missing.map(label).join(', ')}` : null;
  }
  const active = dependentsOf(key).filter((k) => featureOn(flags, k));
  return active.length ? `„${label(key)}“ lässt sich nicht ausschalten, solange davon abhängige Module aktiv sind: ${active.map(label).join(', ')}` : null;
}

/**
 * Module, die eine KI-Aktion voraussetzt. Fehlt eine Aktion hier, schlägt featureLogic.test.ts fehl.
 * Ausgenommen (bewusst): import_scan (generische Abschrift eines Fotos; die Folgeaktion prüft ihr Modul) und
 * ping (Verbindungstest in der Verwaltung, die nie ausgeschaltet wird).
 */
export const AI_ACTION_FEATURES: Record<string, readonly string[]> = {
  defect_text: ['fehler'], defect_sperre: ['fehler'], classify_fehlerbild: ['fehler'],
  lpa_actions: ['lpa'],
  asset_chat: ['anlagen', 'ai_asset_chat'],
  why_causes: ['analyse'], ishikawa_7m: ['analyse'],
  d3_containment: ['8d'], d5_actions: ['8d'], d6_check: ['8d'], d7_prevention: ['8d'],
  fmea_risks: ['fmea'], fmea_detection: ['fmea'],
  checklist_items: ['checklisten'], import_checklist: ['checklisten'],
  import_process: ['struktur'], map_build: ['struktur'], proc_build: ['struktur'], proc_text: ['struktur'],
  lists_build: ['auswahllisten'], guide_build: ['dokumente'], quiz_build: ['live'],
  live_group: ['live', 'ai_live_content'],
  review_summary: ['managementbewertung'], pareto_top5: ['pareto'], drawing_dimensions: ['mass'],
};
export const AI_ACTIONS_EXEMPT: readonly string[] = ['import_scan', 'ping'];
export const aiActionFeatures = (action: string): readonly string[] => AI_ACTION_FEATURES[action] ?? [];

/** Anzeigename: Prüf-Routing heißt ohne Lagerteil (pruef_lager aus) „Wareneingangsprüfung“, die Regelseite „Prüfregeln“; sonst der Ausgangsname */
export const lagerAreaLabel = (area: string, lager: boolean, fallback: string): string =>
  !lager && area === 'pruef' ? 'Wareneingangsprüfung' : !lager && area === 'pruefregeln' ? 'Prüfregeln' : fallback;

/** Antwort von feature_flags_get → nur echte Schalter (boolean); alles andere fällt auf den Standard zurück */
export function flagsFromRpc(d: unknown): FeatureFlags | undefined {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return undefined;
  const out: FeatureFlags = {};
  for (const [k, v] of Object.entries(d)) if (typeof v === 'boolean') out[k] = v;
  return out;
}
/** Ist das Modul „Live“ für die Firma aus, werden Live-Sitzungen und ihre Ansichten beim Start gar nicht erst abgefragt (sonst 403 je Ansicht im Netzwerk-Tab).
 *  Unbekannter Stand (Fehler, keine Antwort) = normal laden. */
export const skipLiveLoad = (flags: FeatureFlags | undefined): boolean => !!flags && !featureOn(flags, 'live');
