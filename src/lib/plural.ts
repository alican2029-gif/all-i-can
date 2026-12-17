// Einheitliche Mehrzahl in Zahlentexten („1 Maßnahme“, „2 Maßnahmen“) – eine Stelle statt Einzelfälle in den Masken.

/** Zahl mit passender Einzahl/Mehrzahl, z. B. `plural(1, 'Maßnahme', 'Maßnahmen')` → „1 Maßnahme“. */
export function plural(n: number, singular: string, pluralForm: string): string {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}

/** Nur das Wort ohne Zahl (für Sätze, in denen die Zahl getrennt steht). */
export function pluralWord(n: number, singular: string, pluralForm: string): string {
  return n === 1 ? singular : pluralForm;
}
