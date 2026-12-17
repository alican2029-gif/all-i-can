// Zentrale Längengrenzen für Eingabefelder (Oberfläche, keine Datenbank-Änderung): verhindert 25.000-Zeichen-Einträge,
// die Listen, Druckansichten und Kopfzeilen sprengen. Bestehende längere Texte bleiben les- und speicherbar.
export const FIELD_SHORT = 200;   // Namen, Artikel, Charge, Titel, Maßnahme
export const FIELD_LONG = 4000;   // Beschreibungen, Begründungen, Abschlusstexte

/** Grenze für ein Textfeld: Langtext (Mehrzeilig) oder Kurztext; Zahlen/Datum/Zeit haben keine */
export const fieldLimit = (opts: { multiline?: boolean; type?: string }): number | undefined =>
  opts.multiline ? FIELD_LONG : !opts.type || opts.type === 'text' ? FIELD_SHORT : undefined;

/** Ab wann der Zeichenzähler erscheint (80 % der Grenze) */
export const showCounter = (len: number, limit: number | undefined): boolean => limit !== undefined && len >= limit * 0.8;
