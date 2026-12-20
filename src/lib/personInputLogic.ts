// Personenfelder (Wartung nach AP 5.1): unfertige Suchfragmente („Kah“ für „K. Kahn (QM)“) werden nie gespeichert.
// Reine Logik, ohne Store-Zugriff; die Komponente übergibt die Vorschlagsnamen und den Personenstatus.

const fold = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s.,()]+/g, ' ').trim();

/**
 * true = der Text ist (noch) kein vollständiger Name, sondern ein Teilstück eines vorgeschlagenen Namens
 * (Tippen/Suchen im Personenfeld). Exakte Treffer und Texte ohne Bezug zur Liste (bewusster Freitext) sind keine Fragmente.
 */
export function isSearchFragment(text: string, names: readonly string[]): boolean {
  const t = fold(text);
  if (!t) return false;
  const all = names.map(fold);
  if (all.includes(t)) return false;
  return all.some((n) => n.includes(t));
}

/** Was beim Verlassen des Feldes (Blur/Enter) gespeichert wird: Fragmente nie, sonst der getrimmte Text */
export function commitValue(text: string, names: readonly string[]): { save: boolean; value: string } {
  const value = text.trim();
  return { save: !isSearchFragment(value, names), value };
}
