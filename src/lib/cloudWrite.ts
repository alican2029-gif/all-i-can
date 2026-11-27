// Schreibwege der Supabase-Bereiche (AP 1c). Die Fachmodule (masterData, shifts, dokKinds …) kennen die Datenbank nicht:
// Der Adapter eines Bereichs (src/lib/db/*.ts) meldet hier seine Schreibfunktionen an. Läuft der Bereich über Supabase,
// liefert stammdatenCloud() sie zurück – sonst null, und das Modul schreibt wie bisher lokal (commit mit Audit-Trail).
// Ablauf in der Cloud: Prüfungen wie lokal → Store sofort ändern (setSlices, ohne lokalen Audit-Eintrag – den schreibt die
// Datenbank) → im Hintergrund speichern. Lehnt der Server ab, erscheint „Nicht gespeichert: …“ und der Bereich wird neu geladen.
import type { Department, DokKind, DokKindCfg, Shift, StorageLocation } from '../types';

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

/** Hintergrund-Speichern starten; Fehler meldet die Adapter-Schicht selbst (Hinweis + Neuladen) */
export const background = (p: Promise<unknown>) => { void p.catch(() => undefined); };
