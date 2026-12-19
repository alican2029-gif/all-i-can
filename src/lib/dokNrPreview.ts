// Vorschau der Dokument-Nr. in der Maske „Neues Dokument“.
// Lokaler Prototyp-Modus: nächste freie Nummer aus dem lokalen Zähler (nextNr).
// Mit Datenbank: nie raten – die verbindliche Nummer vergibt allein der Server beim Speichern
// (Zähler je Art in org_counters; lokaler Zähler und geladene Dokumente können bei Teil-Sichtbarkeit
// oder paralleler Anlage abweichen).
export function nrPreview(server: boolean, prefix: string, localNext: string): { text: string; binding: boolean } {
  return server ? { text: `${prefix}…`, binding: false } : { text: localNext, binding: true };
}
export const NR_SERVER_NOTE = 'Wird beim Speichern vergeben';
