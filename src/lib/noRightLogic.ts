// Ohne Recht (SQLSTATE 42501) bleibt eine reine Anzeigeliste leer; jeder andere Fehler (500, Netz, Konfiguration) wird weitergereicht.
export interface RpcResult<T> { data: T | null; error: { code?: string; message?: string } | null }
export function listOrEmptyWithoutRight<T>(res: RpcResult<T[]>): T[] {
  if (res.error) {
    if (res.error.code === '42501') return [];
    throw res.error;
  }
  return res.data ?? [];
}

/** Einzelne Ansicht (z. B. Live-Quiz): ohne Recht oder bei abgeschaltetem Modul (42501) wird sie ausgelassen (null), jeder andere Fehler wird weitergereicht. */
export function viewOrNullWithoutRight<T>(res: RpcResult<T>): T | null {
  if (res.error) {
    if (res.error.code === '42501') return null;
    throw res.error;
  }
  return res.data;
}
