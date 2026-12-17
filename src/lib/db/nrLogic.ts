// Nummern nach dem Anlegen: Im Supabase-Betrieb vergibt der Server die Nummer (die lokal geschätzte weicht ab).
// Toast und Überschrift zeigen deshalb erst die Nummer aus der Datenbank-Antwort.

/**
 * Liefert die gespeicherte Nummer. Lokal (kein Server) sofort die vorläufige; sonst erst nach den laufenden Schreibvorgängen
 * des Bereichs, dann die Nummer des neu geladenen Datensatzes. Schlägt das Speichern fehl, wird abgelehnt (kein Erfolgs-Toast).
 */
export async function resolveNr(opts: { cloud: boolean; wait: Promise<unknown>; find: () => string | undefined; provisional: string }): Promise<string> {
  if (!opts.cloud) return opts.provisional;
  await opts.wait;
  return opts.find() || opts.provisional;
}

/** Vorläufige Nummern (noch nicht vom Server bestätigt) je Datensatz-ID – für die Überschrift */
const pending = new Set<string>();
const subs = new Set<() => void>();
export const nrPending = {
  has: (id: string) => pending.has(id),
  /** markiert die ID, bis `until` erledigt (Erfolg oder Fehler) ist */
  track(id: string, until: Promise<unknown>): void {
    pending.add(id); subs.forEach((f) => f());
    const done = () => { pending.delete(id); subs.forEach((f) => f()); };
    until.then(done, done);
  },
  subscribe(f: () => void): () => void { subs.add(f); return () => void subs.delete(f); },
};
