// Reine Logik des Datei-Uploads (Adapter src/lib/db/dateien.ts): inhaltsadressierte Ablage <org>/<sha256>.
// Supabase Storage antwortet auf ein schon vorhandenes Objekt mit HTTP 400 und dem Text {statusCode:"409", error:"Duplicate",
// message:"The resource already exists", code:"KeyAlreadyExists"}. Nur genau dieser Fall ist kein Fehler; alles andere
// (zu groß, MIME-Typ, Policy, ungültiger Pfad, Bucket fehlt) wird gemeldet.

export interface StorageErrorLike { message?: string; statusCode?: string | number; status?: number; code?: string; error?: string }

/** Eindeutiger „existiert schon“-Fall (kein pauschales Verschlucken von 400ern). */
export function isDuplicateObject(e: StorageErrorLike | null | undefined): boolean {
  if (!e) return false;
  if (String(e.statusCode ?? '') === '409') return true;
  if (e.code === 'KeyAlreadyExists') return true;
  return /^duplicate$/i.test(e.error ?? '') || /\bresource already exists\b|\bkey already exists\b/i.test(e.message ?? '');
}

export interface UploadDeps {
  /** SHA-256 des Inhalts */
  hash(blob: Blob): Promise<string>;
  /** bereits bestätigter Stand dieser Sitzung (Schlüssel → SHA-256) */
  known: Map<string, string>;
  /** Zuordnung der aktiven Firma in file_objects (nur Schlüssel der eigenen org_id); undefined = nicht eingetragen */
  lookup(key: string): Promise<string | undefined>;
  /** Objekt in den Bucket legen (upsert: false) */
  put(sha: string, blob: Blob): Promise<{ error: StorageErrorLike | null }>;
  /** file_register */
  register(key: string, sha: string, blob: Blob): Promise<void>;
}

export type UploadOutcome = 'cached' | 'already-registered' | 'duplicate-registered' | 'uploaded';

/**
 * Lädt eine Datei hoch. checkRegistered = true (Umzug/adopt): erst in file_objects nachsehen, ob der Schlüssel mit diesem Inhalt
 * schon eingetragen ist – dann kein Upload. Ein Schlüssel mit anderem Inhalt ist ein Fehler (Schlüssel zeigen für immer auf einen Inhalt).
 */
export async function uploadFile(key: string, blob: Blob, d: UploadDeps, checkRegistered = false): Promise<UploadOutcome> {
  const sha = await d.hash(blob);
  if (d.known.get(key) === sha) return 'cached';
  if (checkRegistered) {
    const reg = await d.lookup(key);
    if (reg === sha) { d.known.set(key, sha); return 'already-registered'; }
    if (reg) throw new Error(`Datei-Schlüssel ${key} zeigt schon auf einen anderen Inhalt`);
  }
  const up = await d.put(sha, blob);
  let outcome: UploadOutcome = 'uploaded';
  if (up.error) {
    if (!isDuplicateObject(up.error)) throw up.error;
    outcome = 'duplicate-registered';
  }
  await d.register(key, sha, blob);
  d.known.set(key, sha);
  return outcome;
}

/** Alle Zeilen seitenweise holen (PostgREST liefert höchstens 1000 je Abfrage). `page(from, to)` liefert die Zeilen von..bis (einschließlich). */
export async function fetchAllPages<T>(page: (from: number, to: number) => Promise<T[]>, size = 1000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const rows = await page(from, from + size - 1);
    out.push(...rows);
    if (rows.length < size) return out;
  }
}
