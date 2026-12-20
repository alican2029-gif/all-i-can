// Produktgruppen im Pareto: „Nicht zugeordnet“ als eigene Gruppe (reine Logik, ohne Abhängigkeiten, getestet).

/** Auswahlwert für Meldungen ohne (gültige) Produktgruppe – eigene Gruppe neben den echten Gruppen und „alle“. Kein Gruppenkürzel, daher nie ein Gruppenblatt. */
export const UNASSIGNED = '_ohne';
export const UNASSIGNED_LABEL = 'Nicht zugeordnet';
/** Für „alle“ und „Nicht zugeordnet“ gibt es kein Gruppenblatt (keine Bewertung, Freigabe oder Liefermengen). */
export const isAggregateGroup = (g: string) => g === 'alle' || g === UNASSIGNED;

/**
 * Gruppe einer Meldung: das getrimmte Kürzel, sonst UNASSIGNED (leer, nur Leerraum oder – mit `known` – ein Kürzel,
 * das es in der Produktgruppen-Liste nicht gibt). Jede Meldung gehört so zu genau einer Gruppe: Summe der Gruppen = „alle“.
 */
export function defectGroup(d: { productGroup?: string | null }, known?: ReadonlySet<string>): string {
  const g = (d.productGroup ?? '').trim();
  if (!g) return UNASSIGNED;
  return known && !known.has(g) ? UNASSIGNED : g;
}

/** Zählt Meldungen je Gruppe (jede genau einmal). */
export function countByGroup(list: { productGroup?: string | null }[], known?: ReadonlySet<string>): Record<string, number> {
  const m: Record<string, number> = {};
  list.forEach((d) => { const g = defectGroup(d, known); m[g] = (m[g] ?? 0) + 1; });
  return m;
}
