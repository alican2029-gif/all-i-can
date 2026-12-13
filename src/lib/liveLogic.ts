// Live-Basis (Phase C, 4a): reine Logik. Über den Kanal kommt nur der Name des geänderten Bereichs, nie ein Datensatz –
// die App lädt den Bereich danach wie gewohnt über die RLS neu.

/** Bereiche, deren Tabellen in der Datenbank an die Live-Basis angeschlossen sind (Migrationen live_basis, live_alle_bereiche) */
export const LIVE_AREAS = [
  'uebergabe', 'benachrichtigungen', 'shopfloor', 'massnahmen',
  'konto', 'stammdaten', 'auswahllisten', 'artikel', 'lieferanten', 'kosten', 'struktur', 'schulungen', 'anlagen', 'risiken', 'fehler',
  'fehlerbilder', 'pruefen', 'pruefkarten', 'fmea', 'pareto', 'audits', 'projekte', 'dokumente', 'checklisten', 'lpa', 'feedback', 'team', 'lehrlinge', 'sitzungen',
] as const;
export type LiveArea = (typeof LIVE_AREAS)[number];

/** Zeitkritische Bereiche: werden auch beim ersten Verbinden nachgeladen (Änderungen zwischen Laden und Verbinden) */
export const FIRST_AREAS: readonly LiveArea[] = ['uebergabe', 'benachrichtigungen', 'shopfloor', 'massnahmen'];
/** Ab dieser Zeit im Hintergrund (Standby, gesperrtes Tablet) gilt der Stand als unsicher */
export const STALE_HIDDEN_MS = 5 * 60_000;

/** Was nachladen? Erstes Verbinden: nur das Zeitkritische. Nach Abbruch oder langem Standby: alles, Signale werden nicht wiederholt. */
export function catchUpAreas(reason: 'first' | 'reconnect' | 'visible', hiddenMs = 0): readonly LiveArea[] {
  if (reason === 'first') return FIRST_AREAS;
  if (reason === 'reconnect') return LIVE_AREAS;
  return hiddenMs >= STALE_HIDDEN_MS ? LIVE_AREAS : [];
}

/** Privater Broadcast-Kanal je Firma – gleich wie in live_signal / live_topic_allowed */
export const liveTopic = (orgId: string) => `org:${orgId}`;

/** Signal lesen; Unbekanntes wird verworfen */
export function areaOfSignal(payload: unknown): LiveArea | null {
  const a = payload && typeof payload === 'object' ? (payload as { area?: unknown }).area : null;
  return (LIVE_AREAS as readonly unknown[]).includes(a) ? (a as LiveArea) : null;
}

export interface Batcher<T> { add(item: T): void; clear(): void }
type Timer = (fn: () => void, ms: number) => () => void;
const realTimer: Timer = (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); };

/** Signale kurz sammeln: viele Änderungen hintereinander führen je Bereich zu einem Neuladen */
export function createBatcher<T>(run: (item: T) => void, delayMs: number, timer: Timer = realTimer): Batcher<T> {
  const pending = new Set<T>();
  let cancel: (() => void) | null = null;
  const flush = () => { cancel = null; const items = [...pending]; pending.clear(); items.forEach(run); };
  return {
    add(item) { pending.add(item); cancel ??= timer(flush, delayMs); },
    clear() { cancel?.(); cancel = null; pending.clear(); },
  };
}
