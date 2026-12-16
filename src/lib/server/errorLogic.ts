// Fehlertexte für Antworten nach außen (AP H3): eigene, deutsche Meldungen der Datenbank-Funktionen (`raise exception`) und der Routen
// gehen durch, technische Texte von PostgreSQL, PostgREST und Supabase nie (Tabellen-, Spalten-, Constraint- und Funktionsnamen).
// Die Einzelheiten stehen nur im Server-Protokoll. Reine Funktionen ohne Abhängigkeiten, damit sie testbar sind.
export const GENERIC_ERROR = 'Die Aktion ist fehlgeschlagen. Bitte später erneut versuchen.';

const TECH = /violates|constraint|relation "|column "|syntax error|does not exist|duplicate key|null value|permission denied|schema |public\.|pg_|jwt|JWT|PGRST|row-level security|\bRLS\b|supabase|postgres|fetch failed|ECONN|ETIMEDOUT|ENOTFOUND|stack|\bat \w+\.\w+ \(|\.ts:\d+|sql|invalid input syntax|operator does not exist|could not|deadlock|timeout/i;
const BY_CODE: Record<string, string> = {
  '23505': 'Dieser Eintrag existiert bereits.',
  '23503': 'Ein verknüpfter Eintrag ist ungültig oder nicht mehr vorhanden.',
  '23502': 'Eine Pflichtangabe fehlt.',
  '23514': 'Die Eingabe entspricht nicht den Regeln.',
  '42501': 'Dafür fehlt die Berechtigung.',
  '22P02': 'Die Eingabe hat ein ungültiges Format.',
};

/** Meldung, die die anrufende Person sehen darf. `userFacing` = der Text stammt aus unseren eigenen Regeln. */
export function publicMessage(e: unknown): { message: string; userFacing: boolean } {
  const o = (e && typeof e === 'object' ? e : {}) as { message?: unknown; code?: unknown };
  const raw = typeof o.message === 'string' ? o.message.trim() : typeof e === 'string' ? e.trim() : '';
  const code = typeof o.code === 'string' ? o.code : '';
  // Eigene Meldungen: kurz, ohne technische Muster (die Datenbank-Funktionen schreiben deutsche Klartexte)
  if (raw && raw.length <= 300 && !TECH.test(raw)) return { message: raw, userFacing: true };
  return { message: BY_CODE[code] ?? GENERIC_ERROR, userFacing: !!BY_CODE[code] };
}
