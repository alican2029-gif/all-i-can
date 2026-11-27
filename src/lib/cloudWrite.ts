// Schreibwege der Supabase-Bereiche (AP 1c). Die Fachmodule (masterData, shifts, dokKinds, picklists …) kennen die Datenbank nicht:
// Der Adapter eines Bereichs (src/lib/db/*.ts) meldet hier seine Schreibfunktionen an. Läuft der Bereich über Supabase,
// liefert stammdatenCloud() sie zurück – sonst null, und das Modul schreibt wie bisher lokal (commit mit Audit-Trail).
// Ablauf in der Cloud: Prüfungen wie lokal → Store sofort ändern (setSlices, ohne lokalen Audit-Eintrag – den schreibt die
// Datenbank) → im Hintergrund speichern. Lehnt der Server ab, erscheint „Nicht gespeichert: …“ und der Bereich wird neu geladen.
import type { ListPlan, TemplatePlan } from './industryTemplates';
import type { Department, DokKind, DokKindCfg, PickItem, PickListKey, Shift, StorageLocation } from '../types';

export interface StammdatenWriter {
  /** true, wenn der Bereich „stammdaten“ gerade über Supabase läuft */
  active(): boolean;
  saveDepartment(d: Department, isNew: boolean): Promise<void>;
  saveLocation(l: StorageLocation, isNew: boolean): Promise<void>;
  setErpName(name: string): Promise<void>;
  saveShifts(list: Shift[]): Promise<void>;
  saveDokKinds(stored: Partial<Record<DokKind, DokKindCfg>>): Promise<void>;
}

let stammdaten: StammdatenWriter | null = null;
export const registerStammdatenWriter = (w: StammdatenWriter) => { stammdaten = w; };
export const stammdatenCloud = (): StammdatenWriter | null => (stammdaten?.active() ? stammdaten : null);

// ---------- Auswahllisten (AP 1c, Schritt 3) ----------
export interface AuswahllistenWriter {
  /** true, wenn der Bereich „auswahllisten“ gerade über Supabase läuft */
  active(): boolean;
  /** Neuer Eintrag am Listenende (index = Position in der Liste) */
  insertItem(key: PickListKey, item: PickItem, index: number): Promise<void>;
  /** Name, Status, Merkmale eines Eintrags (frühere Namen pflegt der Datenbank-Trigger) */
  updateItem(key: PickListKey, item: PickItem): Promise<void>;
  /** Ganze Reihenfolge einer Liste in einem Schritt (picklist_reorder) */
  reorder(key: PickListKey, itemKeys: string[]): Promise<void>;
  /** Ganze Liste in einem Schritt (template_apply ohne Branche) – z. B. wenn der Sammelposten wandert */
  saveList(key: PickListKey, next: PickItem[]): Promise<void>;
  /** Branchen-Vorlage (Paket 4a); withShifts = Schichtmodell mitschreiben (nur wenn „stammdaten“ auch über Supabase läuft) */
  applyTemplate(plan: TemplatePlan, withShifts: boolean): Promise<void>;
  /** KI-Vorschlag (Paket 4b): nur neue Einträge */
  applyExtras(plans: ListPlan[]): Promise<void>;
}

let auswahllisten: AuswahllistenWriter | null = null;
export const registerAuswahllistenWriter = (w: AuswahllistenWriter) => { auswahllisten = w; };
export const auswahllistenCloud = (): AuswahllistenWriter | null => (auswahllisten?.active() ? auswahllisten : null);

/** Hintergrund-Speichern starten; Fehler meldet die Adapter-Schicht selbst (Hinweis + Neuladen) */
export const background = (p: Promise<unknown>) => { void p.catch(() => undefined); };
