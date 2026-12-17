// Adapter-Schicht (AP 1): Der Store bleibt synchron im Speicher (Oberfläche unverändert). Bereiche, deren Schalter auf
// „supabase“ steht und für die ein Adapter registriert ist, werden beim Start aus Supabase geladen; ihre Slices werden
// nicht mehr in den LocalStorage geschrieben. Schreibvorgänge laufen je Bereich nacheinander über runQueued – schlägt einer
// fehl, erscheint der Hinweis „Nicht gespeichert“ und der Bereich wird vom Server neu geladen (keine Offline-Warteschlange).
import { useSyncExternalStore } from 'react';
import type { AppState } from '../../types';
import { getState, registerPersistFilter, setSlices } from '../store';
import { toast } from '../toast';
import { AREA_REQUIRES, DATA_AREAS, wantedBackend, type Backend, type DataArea } from './backends';
import { dbMessage } from './client';
import { connectionRecovered, PartialSaveError, type Conn, type ConnState } from './connLogic';
import { nrPending, resolveNr } from './nrLogic';
import { cloudEnabled } from './env';

export interface AreaAdapter {
  area: DataArea;
  /** Teile des App-Zustands, die dieser Bereich verantwortet */
  slices: (keyof AppState)[];
  /** Stand der Firma vom Server holen (nur die eigenen Slices) */
  load(orgId: string): Promise<Partial<AppState>>;
}

const adapters = new Map<DataArea, AreaAdapter>();
let activeOrg: string | null = null;

export function registerAdapter(a: AreaAdapter) { adapters.set(a.area, a); }
export const setActiveOrg = (orgId: string | null) => { activeOrg = orgId; };
export const getActiveOrg = () => activeOrg;

/** Tatsächlicher Schalter: Supabase nur mit Adapter (und wenn vorausgesetzte Bereiche ebenfalls über Supabase laufen), sonst lokal */
export function backendOf(area: DataArea): Backend {
  if (wantedBackend(area) !== 'supabase' || !adapters.has(area)) return 'local';
  return (AREA_REQUIRES[area] ?? []).every((r) => backendOf(r) === 'supabase') ? 'supabase' : 'local';
}
/** Übersicht für die Verwaltung: gewünscht, tatsächlich */
export const backendOverview = () => (Object.keys(DATA_AREAS) as DataArea[]).map((area) => ({ area, ...DATA_AREAS[area], wanted: wantedBackend(area), actual: backendOf(area) }));

const cloudAdapters = () => [...adapters.values()].filter((a) => backendOf(a.area) === 'supabase');
// Slices der Supabase-Bereiche nicht in den LocalStorage schreiben (die Quelle ist der Server)
registerPersistFilter(() => new Set(cloudAdapters().flatMap((a) => a.slices)));

// ---------- Verbindungsstatus ----------
export type { ConnState, Conn };
let conn: Conn = { state: 'ok', text: '', pending: 0 };
const subs = new Set<() => void>();
const setConn = (p: Partial<Conn>) => { conn = { ...conn, ...p }; subs.forEach((f) => f()); };
export const useConnection = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => conn, () => conn);
export const reportExpired = () => setConn({ state: 'expired', text: 'Sitzung abgelaufen – bitte neu anmelden.' });
const recovered = () => { const n = connectionRecovered(conn); if (n) setConn(n); };
export const clearConnection = () => setConn({ state: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'ok', text: '' });

if (typeof window !== 'undefined' && cloudEnabled) {
  window.addEventListener('offline', () => setConn({ state: 'offline', text: 'Keine Internetverbindung – Änderungen werden nicht gespeichert.' }));
  window.addEventListener('online', () => { if (conn.state === 'offline') setConn({ state: 'ok', text: '' }); if (activeOrg) void loadAreas(activeOrg).catch(() => undefined); });
  if (!navigator.onLine) setConn({ state: 'offline', text: 'Keine Internetverbindung – Änderungen werden nicht gespeichert.' });
}

const isNetwork = (m: string) => /Keine Verbindung/.test(m);

/** Teilstände zusammenführen; serverAudit gehört mehreren Bereichen (je Bereich ein Schlüssel) und wird gemischt statt ersetzt */
function merged(parts: Partial<AppState>[]): Partial<AppState> {
  const out: Partial<AppState> = Object.assign({}, ...parts);
  const audits = parts.filter((p) => p.serverAudit);
  if (audits.length) out.serverAudit = Object.assign({}, getState().serverAudit, ...audits.map((p) => p.serverAudit));
  return out;
}

/** Alle Supabase-Bereiche der Firma laden und in den Store übernehmen */
export async function loadAreas(orgId: string): Promise<void> {
  const parts = await Promise.all(cloudAdapters().map((a) => a.load(orgId)));
  setSlices(merged(parts));
  if (conn.state === 'error') setConn({ state: 'ok', text: '' });
}
export async function reloadArea(area: DataArea): Promise<void> {
  const a = adapters.get(area);
  if (!a || !activeOrg || backendOf(area) !== 'supabase') return;
  setSlices(merged([await a.load(activeOrg)]));
  recovered();
}

// ---------- Schreiben: je Bereich nacheinander ----------
const queues = new Map<DataArea, Promise<unknown>>();
/** Laufende Schreibvorgänge eines anderen Bereichs abwarten (z. B. Verweis auf einen gerade angelegten Datensatz) */
export const queueOf = (area: DataArea): Promise<unknown> => queues.get(area) ?? Promise.resolve();
/** Nach dem Anlegen: Nummer vom Server abwarten (Überschrift zeigt bis dahin „wird vergeben“) und als Text liefern */
export const trackNr = (area: DataArea, id: string): void => { if (backendOf(area) === 'supabase') nrPending.track(id, queueOf(area)); };
export const savedNr = (area: DataArea, find: () => string | undefined, provisional: string): Promise<string> =>
  resolveNr({ cloud: backendOf(area) === 'supabase', wait: queueOf(area), find, provisional });
export const useNrPending = (id: string | undefined): boolean => useSyncExternalStore(nrPending.subscribe, () => (id ? nrPending.has(id) : false), () => false);

/**
 * Führt eine Schreib-Aktion für einen Bereich aus – nach allen vorher gestarteten desselben Bereichs.
 * Danach wird der Bereich neu geladen (der Server ist die Quelle). Fehler: Hinweis, Bereich neu laden, Fehler weiterreichen.
 */
export function runQueued<T>(area: DataArea, fn: () => Promise<T>, opts: { reload?: boolean } = {}): Promise<T> {
  const prev = queues.get(area) ?? Promise.resolve();
  const job = prev.catch(() => undefined).then(async () => {
    if (conn.state === 'offline') throw new Error('Keine Verbindung zum Server – bitte Internetverbindung prüfen.');
    setConn({ pending: conn.pending + 1 });
    try {
      const r = await fn();
      if (opts.reload !== false) await reloadArea(area);
      recovered();
      return r;
    } catch (e) {
      const msg = dbMessage(e);
      if (isNetwork(msg)) setConn({ state: 'error', text: 'Nicht gespeichert – keine Verbindung zum Server.' });
      else if (/Sitzung abgelaufen/.test(msg)) reportExpired();
      toast(e instanceof PartialSaveError ? msg : `Nicht gespeichert: ${msg}`, 'err');
      await reloadArea(area).catch(() => undefined);
      throw new Error(msg);
    } finally {
      setConn({ pending: Math.max(0, conn.pending - 1) });
    }
  });
  queues.set(area, job);
  return job;
}

/**
 * Neuladen nach einem Live-Signal, eingereiht hinter alle laufenden Schreibvorgänge des Bereichs. Wird während des Ladens
 * ein neuer Schreibvorgang eingereiht, wird der (dann veraltete) Stand verworfen und `false` gemeldet.
 */
export function refreshArea(area: DataArea): Promise<boolean> {
  const a = adapters.get(area);
  if (!a || !activeOrg || backendOf(area) !== 'supabase') return Promise.resolve(true);
  const org = activeOrg;
  const prev = queues.get(area) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(async () => {
    const part = await a.load(org);
    if (org !== activeOrg) return true;
    if (queues.get(area) !== run) return false;
    setSlices(merged([part]));
    return true;
  });
  queues.set(area, run);
  return run;
}
