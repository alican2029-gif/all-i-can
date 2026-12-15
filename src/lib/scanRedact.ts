// Nachschwärzung für Foto-/Scan-Abschriften (D7b-Härtung): 7B-Vision-Modelle halten die Regel „Namen weglassen“ nicht zuverlässig ein.
// Deterministisch, ohne KI: Prüf-, Freigabe- und Unterschriftsvermerke werden ab dem Stichwort bis zum Zeilenende ersetzt (Name, Kürzel, Datum).
// Reine Regeln ohne Importe – laufen im Server (beide KI-Routen) und im Browser (Abschrift vor der Vorschau).
export const REDACTED = '[geschwärzt]';

const LABELS = [
  'geprüft', 'geprüft von', 'geprüft durch', 'gepr\\.', 'freigegeben', 'freigegeben von', 'freigegeben durch', 'freigabe durch', 'genehmigt', 'genehmigt von', 'genehmigt durch',
  'erstellt', 'erstellt von', 'erstellt durch', 'ersteller', 'bearbeiter', 'bearbeitet', 'bearbeitet von', 'bearbeitet durch', 'gezeichnet', 'visum', 'abgezeichnet',
  'unterschrift', 'datum\\s*/\\s*unterschrift', 'unterschrift\\s*/\\s*datum', 'unterzeichnet', 'unterzeichner',
  'checked', 'checked by', 'approved', 'approved by', 'prepared by', 'created by', 'signed', 'signed by', 'signature',
];
// Stichwort am Zeilenanfang oder nach einem Trenner (Tabelle, Semikolon, Klammer), danach Doppelpunkt oder senkrechter Strich
const RE = new RegExp(`(^|[|;(\\[])(\\s*(?:[-*•]\\s*)?)(${LABELS.join('|')})(\\s*[:|]\\s*)[^\\n]*`, 'giu');

/** Ersetzt Namen, Kürzel und Datum hinter Prüf-, Freigabe- und Unterschriftsstichworten durch „[geschwärzt]“ (Stichwort bleibt stehen) */
export function redactSignOffs(text: string): string {
  return text.split('\n').map((line) => line.replace(RE, (_m, pre: string, ws: string, label: string, sep: string) => `${pre}${ws}${label}${sep.trim().startsWith('|') ? ' |' : ':'} ${REDACTED}`)).join('\n');
}

/** Antwort von import_scan (roh oder in `data` verpackt) → { text } mit geschwärztem Text, gekürzt auf 12.000 Zeichen */
export function redactScanAnswer(raw: unknown): { text: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
  const t = r.text ?? d.text;
  return { text: typeof t === 'string' ? redactSignOffs(t.trim()).slice(0, 12_000) : '' };
}
