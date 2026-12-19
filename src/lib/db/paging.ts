// Seitenweises Laden (PostgREST begrenzt jeden Abruf auf 1000 Zeilen, supabase/config.toml: max_rows).
// Ohne Seitenschnitt fehlen ab 1000 Zeilen still Einträge – und damit offene Aufgaben in „Meine Aufgaben“ und in den Zählwerten.
// Jede Seite wird zusätzlich nach `id` sortiert (eindeutige Zweitsortierung): sonst können bei gleichen Sortierwerten
// (z. B. gleiche created_at) Zeilen an der Seitengrenze übersprungen oder doppelt geliefert werden.
export const PAGE_SIZE = 1000;

export interface PageResult<T> { data: T[] | null; error: { message: string } | null }
type PageFn<T> = (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** Holt Seite für Seite, bis eine Seite kürzer als `size` ist. Bei einem Fehler: sofort `{ data: null, error }`. */
export async function fetchPages<T>(page: PageFn<T>, size = PAGE_SIZE): Promise<PageResult<T>> {
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const r = await page(from, from + size - 1);
    if (r.error) return { data: null, error: r.error };
    const part = r.data ?? [];
    out.push(...part);
    if (part.length < size) return { data: out, error: null };
  }
}

/** Minimale Form eines Supabase-Abfragebuilders (nur das, was der Seitenschnitt braucht) */
interface Q { order(col: string, o?: { ascending?: boolean }): Q; range(from: number, to: number): PromiseLike<PageResult<unknown>> }

/**
 * Alle Zeilen einer Abfrage. `build` baut die Abfrage mit Filter und Sortierung bei jedem Abruf neu auf
 * (Builder sind nur einmal verwendbar); angehängt wird `order('id')` und `range`.
 * Rückgabe wie bei einem einzelnen Abruf ({ data, error }), damit bestehende Auswertung unverändert bleibt.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function pageAll(build: () => any, size = PAGE_SIZE): Promise<PageResult<any>> {
  return fetchPages((from, to) => (build() as Q).order('id').range(from, to) as PromiseLike<PageResult<unknown>>, size);
}
