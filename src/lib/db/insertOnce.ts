// Einfügen, das sich nach einer verlorenen Antwort gefahrlos wiederholen lässt (Stufe B2b): Hat der Server den Datensatz beim ersten Versuch
// schon gespeichert, meldet er beim zweiten einen Konflikt auf dem Primärschlüssel genau dieser Tabelle – das gilt als Erfolg.
// Jede andere Eindeutigkeitsverletzung (Nummer, Kürzel, Frage je Audit …) bleibt ein Fehler. Voraussetzung: der Datensatz trägt eine feste,
// vom Gerät vergebene ID (uuid), die sich beim Wiederholen nicht ändert.
import { sb } from './client';
import { insertIdempotent } from './outboxLogic';

/** Name des Primärschlüssel-Index nach PostgreSQL-Standard */
export const pkeyOf = (table: string): string => `${table}_pkey`;

export async function insertOnce(table: string, rows: Record<string, unknown> | Record<string, unknown>[], constraint: string = pkeyOf(table)): Promise<void> {
  await insertIdempotent(() => sb().from(table).insert(rows), constraint);
}
