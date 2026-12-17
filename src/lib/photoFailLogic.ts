// Fotos, die beim Speichern der Meldung nicht hochgeladen werden konnten (z. B. Netzabbruch), bleiben im Speicher dieses
// Geräts, bis der Upload gelingt – damit ein Pflichtfoto nie still verschwindet. Die Oberfläche zeigt sie mit „Erneut versuchen“.
export interface FailedPhoto { url: string; reason: string }
const EMPTY: readonly FailedPhoto[] = Object.freeze([]);

type Listener = () => void;
let byDefect = new Map<string, readonly FailedPhoto[]>();
const subs = new Set<Listener>();
const emit = () => subs.forEach((f) => f());

export const failedPhotos = {
  /** Foto merken (gleiches Bild wird nicht doppelt gemerkt, der Grund wird aktualisiert) */
  add(defectId: string, url: string, reason: string): void {
    const cur = byDefect.get(defectId) ?? EMPTY;
    const next = cur.some((p) => p.url === url) ? cur.map((p) => (p.url === url ? { url, reason } : p)) : [...cur, { url, reason }];
    byDefect = new Map(byDefect).set(defectId, next);
    emit();
  },
  remove(defectId: string, url: string): void {
    const cur = byDefect.get(defectId);
    if (!cur) return;
    const next = cur.filter((p) => p.url !== url);
    byDefect = new Map(byDefect);
    if (next.length) byDefect.set(defectId, next); else byDefect.delete(defectId);
    emit();
  },
  /** Stabile Liste (gleicher Verweis, solange sich nichts ändert) – geeignet für useSyncExternalStore */
  list(defectId: string): readonly FailedPhoto[] { return byDefect.get(defectId) ?? EMPTY; },
  subscribe(f: Listener): () => void { subs.add(f); return () => void subs.delete(f); },
  clear(): void { byDefect = new Map(); emit(); },
};

/** Fehlertext für den Hinweis nach einem Speichervorgang mit fehlgeschlagenen Fotos */
export function photoFailText(count: number): string {
  return count === 1
    ? 'Die Meldung ist gespeichert, aber ein Foto nicht – an der Meldung „Erneut versuchen“ wählen.'
    : `Die Meldung ist gespeichert, aber ${count} Fotos nicht – an der Meldung „Erneut versuchen“ wählen.`;
}
