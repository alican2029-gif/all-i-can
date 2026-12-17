// Verbindungsstatus (rein): welcher Hinweis wann zurückgenommen wird.
export type ConnState = 'ok' | 'offline' | 'error' | 'expired';
export interface Conn { state: ConnState; text: string; pending: number }

/**
 * Nach einer erfolgreichen Server-Antwort verschwindet der Hinweis „Nicht gespeichert – keine Verbindung“ von selbst.
 * Offline (Gerät ohne Netz) und abgelaufene Sitzung bleiben, bis sie wirklich behoben sind.
 */
export const connectionRecovered = (c: Conn): Conn | null => (c.state === 'error' ? { ...c, state: 'ok', text: '' } : null);

/** Teilweise gespeichert (z. B. Meldung ja, Foto nein): Hinweistext ohne das Präfix „Nicht gespeichert:“ */
export class PartialSaveError extends Error {}
