// Vorschau der Dokument-Nr. in der Maske „Neues Dokument“.
// Lokaler Prototyp-Modus: nächste freie Nummer aus dem lokalen Zähler (nextNr).
// Mit Datenbank: nie raten – die verbindliche Nummer vergibt allein der Server beim Speichern
// (Zähler je Art in org_counters; lokaler Zähler und geladene Dokumente können bei Teil-Sichtbarkeit
// oder paralleler Anlage abweichen).
export function nrPreview(server: boolean, prefix: string, localNext: string): { text: string; binding: boolean } {
  return server ? { text: `${prefix}…`, binding: false } : { text: localNext, binding: true };
}
/** Nummer aus Präfix + Laufnummer mit Stellen, z. B. „AA-014“ (wie dok_fmt_nr am Server) */
export const fmtNrWith = (c: { prefix: string; digits: number }, n: number) => `${c.prefix}${String(n).padStart(c.digits, '0')}`;

/** Nächste freie Nummer wie documents_guard am Server: Zähler der Art + 1, vergebene Nummern überspringen */
export function nextFreeNr(c: { prefix: string; digits: number }, counter: number, takenNrs: Iterable<string>): { nr: string; n: number } {
  const taken = new Set([...takenNrs].map((x) => x.trim().toLowerCase()));
  let n = counter + 1;
  while (taken.has(fmtNrWith(c, n).toLowerCase())) n++;
  return { nr: fmtNrWith(c, n), n };
}

/** Spalte „Nächste Nr.“ (Auswahllisten → Dokumentarten). Mit Datenbank zählt nur der Server-Zähler (org_counters, 'dok:<Art>'), nie der
 *  lokale Zähler – der stammt dort noch aus den Startdaten. `server` = undefined: kein Server; null: noch nicht geladen → nur Präfix. */
export function kindNextNr(c: { prefix: string; digits: number }, kind: string, local: Partial<Record<string, number>> | undefined, server: Partial<Record<string, number>> | null | undefined, takenNrs: Iterable<string>): string {
  if (server === null) return `${c.prefix}…`;
  return nextFreeNr(c, (server === undefined ? local?.[kind] : server[kind]) ?? 0, takenNrs).nr;
}
export const NR_SERVER_NOTE = 'Wird beim Speichern vergeben';
