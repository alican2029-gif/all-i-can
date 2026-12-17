// Anfragekörper der API-Routen: erlaubt ist nur ein JSON-Objekt (nicht null, kein Array, kein Text, keine Zahl).
// Rein und ohne Server-Abhängigkeit, damit testbar (QA-Lauf 1, F2/F3).
export const BAD_BODY_MESSAGE = 'Ungültige Anfrage.';

export type JsonBody = Record<string, unknown>;

export function isJsonObject(v: unknown): v is JsonBody {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Liest den Körper als JSON-Objekt; `null` bei leerem, ungültigem oder nicht-objekthaftem Inhalt. */
export async function parseJsonObject(req: { json(): Promise<unknown> }): Promise<JsonBody | null> {
  try { const v = await req.json(); return isJsonObject(v) ? v : null; } catch { return null; }
}
