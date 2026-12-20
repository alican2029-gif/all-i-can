// Zeitlimit für Anfragen an Supabase (Stufe A „Hallen-WLAN“): Ohne Limit hängt eine Anfrage im schwachen WLAN minutenlang,
// die Schreib-Warteschlange des Bereichs steht still und der Mensch sieht nur „Speichert …“. Nach Ablauf wird die Anfrage
// abgebrochen und wie ein Verbindungsfehler gemeldet („Keine Verbindung …“, siehe dbMessage) – der Vorgang landet im Ausgang.
// Reine Logik: fetch/AbortController werden übergeben und lassen sich im Test ersetzen.

export const FETCH_TIMEOUT_MS = 45_000;
/** Datei-Uploads (Fotos) dürfen länger dauern */
export const UPLOAD_TIMEOUT_MS = 120_000;

export const timeoutFor = (url: string, base = FETCH_TIMEOUT_MS, upload = UPLOAD_TIMEOUT_MS): number =>
  /\/storage\/v1\/object\//.test(url) ? upload : base;

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const urlOf = (input: string | URL | Request): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

/** fetch mit Zeitlimit. Bricht die aufrufende Stelle selbst ab, bleibt deren Abbruch unverändert. */
export function withTimeout(inner: FetchLike, opts: { base?: number; upload?: number } = {}): FetchLike {
  return async (input, init) => {
    const ms = timeoutFor(urlOf(input), opts.base, opts.upload);
    const ctl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, ms);
    const outer = init?.signal;
    const onOuter = () => ctl.abort();
    if (outer) { if (outer.aborted) ctl.abort(); else outer.addEventListener('abort', onOuter, { once: true }); }
    try {
      return await inner(input, { ...init, signal: ctl.signal });
    } catch (e) {
      if (timedOut) throw new TypeError(`Failed to fetch (Zeitüberschreitung nach ${Math.round(ms / 1000)} s)`);
      throw e;
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onOuter);
    }
  };
}
