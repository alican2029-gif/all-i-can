// Nachladen großer Werkzeuge (React-frei, testbar): ein Laden pro Modul, Zwischenspeicher, Wiederholung nach Fehler.
// Kernpfade (Start, Fehler melden/Liste/Detail, Aufgaben) bleiben im Hauptbündel und brauchen nie Netz für einen Chunk.

export interface ModuleLoader<T> {
  /** liefert das geladene Modul (aus dem Zwischenspeicher, sonst laden); schlägt das Laden fehl, bleibt der nächste Versuch frei */
  get(): Promise<T>;
  /** bereits geladen? */
  cached(): T | null;
}

export function createModuleLoader<T>(load: () => Promise<T>): ModuleLoader<T> {
  let value: T | null = null;
  let pending: Promise<T> | null = null;
  return {
    cached: () => value,
    get() {
      if (value) return Promise.resolve(value);
      if (!pending) {
        pending = load().then((v) => { value = v; return v; }, (e) => { pending = null; throw e; });
      }
      return pending;
    },
  };
}

/** Texte bei fehlendem Chunk (verständlich, ohne Technikbegriffe) */
export const CHUNK_ERROR_TITLE = 'Modul konnte ohne Verbindung nicht geladen werden';
export const CHUNK_ERROR_TEXT = 'Deine Eingaben und gespeicherten Daten sind nicht betroffen. Bitte Verbindung prüfen und erneut versuchen.';

/** Vorab laden, wenn das Gerät Zeit hat und die Verbindung nicht schmal/gedrosselt ist (Schutz vor Funkloch nach dem ersten Start) */
export function shouldPrefetch(c: { saveData?: boolean; effectiveType?: string } | undefined | null, online: boolean): boolean {
  if (!online) return false;
  if (!c) return true;
  if (c.saveData) return false;
  return !(c.effectiveType === 'slow-2g' || c.effectiveType === '2g');
}
