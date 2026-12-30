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
import { createOutbox, droppedText, heldText, isTransientMessage, type ResendReport, type SendOutcome } from './outboxLogic';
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

// ---------- Ausgang: nicht gespeicherte Änderungen (Stufe A) ----------
/** Vorübergehend gescheiterte, wiederholbare Schreibvorgänge – sichtbar mit „Erneut senden“ (Verbindungsleiste) */
export const outbox = createOutbox();
export const useOutbox = () => useSyncExternalStore(outbox.subscribe, outbox.snapshot, outbox.snapshot);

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
  window.addEventListener('offline', () => setConn({ state: 'offline', text: 'Keine Internetverbindung – Änderungen sind noch nicht gespeichert.' }));
  window.addEventListener('online', () => { if (conn.state === 'offline') setConn({ state: 'ok', text: '' }); if (activeOrg) void loadAreas(activeOrg).catch(() => undefined); });
  if (!navigator.onLine) setConn({ state: 'offline', text: 'Keine Internetverbindung – Änderungen sind noch nicht gespeichert.' });
}

const isNetwork = isTransientMessage;
const NET_MSG = 'Keine Verbindung zum Server – bitte Internetverbindung prüfen.';

/** Teilstände zusammenführen; serverAudit gehört mehreren Bereichen (je Bereich ein Schlüssel) und wird gemischt statt ersetzt */
function merged(parts: Partial<AppState>[]): Partial<AppState> {
  const out: Partial<AppState> = Object.assign({}, ...parts);
  const audits = parts.filter((p) => p.serverAudit);
  if (audits.length) out.serverAudit = Object.assign({}, getState().serverAudit, ...audits.map((p) => p.serverAudit));
  return out;
}

/** Alle Supabase-Bereiche der Firma laden und in den Store übernehmen */
export async function loadAreas(orgId: string): Promise<void> {
  // Bereiche mit nicht gesendeten Änderungen nicht überschreiben (die Eingaben bleiben, bis sie gesendet oder verworfen sind)
  const parts = await Promise.all(cloudAdapters().filter((a) => !outbox.has(a.area)).map((a) => a.load(orgId)));
  setSlices(merged(parts));
  if (conn.state === 'error') setConn({ state: 'ok', text: '' });
}
export async function reloadArea(area: DataArea): Promise<void> {
  const a = adapters.get(area);
  if (!a || !activeOrg || backendOf(area) !== 'supabase' || outbox.has(area)) return;
  setSlices(merged([await a.load(activeOrg)]));
  recovered();
}

// ---------- Schreiben: je Bereich nacheinander ----------
const queues = new Map<DataArea, Promise<unknown>>();
/** Laufende Schreibvorgänge eines anderen Bereichs abwarten (z. B. Verweis auf einen gerade angelegten Datensatz) */
export const queueOf = (area: DataArea): Promise<unknown> => queues.get(area) ?? Promise.resolve();
/**
 * Einen anderen Bereich abwarten, auf dessen Datensätze dieser Vorgang verweist (Fremdschlüssel). Liegt dort noch etwas im Ausgang,
 * bleibt auch dieser Vorgang liegen (Meldung wie ein Verbindungsfehler) – so wird nie ein Verweis auf einen noch fehlenden Datensatz geschrieben.
 */
export async function afterArea(area: DataArea): Promise<void> {
  await queueOf(area).catch(() => undefined);
  if (outbox.has(area)) throw new Error(`Keine Verbindung zum Server – Änderungen im Bereich „${area}“ warten noch im Ausgang.`);
}
/** Nach dem Anlegen: Nummer vom Server abwarten (Überschrift zeigt bis dahin „wird vergeben“) und als Text liefern */
export const trackNr = (area: DataArea, id: string): void => { if (backendOf(area) === 'supabase') nrPending.track(id, queueOf(area)); };
export const savedNr = (area: DataArea, find: () => string | undefined, provisional: string): Promise<string> =>
  resolveNr({ cloud: backendOf(area) === 'supabase', wait: queueOf(area), find, provisional });
export const useNrPending = (id: string | undefined): boolean => useSyncExternalStore(nrPending.subscribe, () => (id ? nrPending.has(id) : false), () => false);

export interface QueueOpts {
  /** Nach dem Schreiben den Bereich neu laden (Standard: ja) */
  reload?: boolean;
  /**
   * Der Vorgang lässt sich gefahrlos wiederholen (feste IDs, reine Feld-Änderungen). Scheitert er nur an der Verbindung, bleibt er
   * im Ausgang (outbox) liegen: kein Neuladen, die Eingaben bleiben sichtbar, „Erneut senden“ führt ihn nochmal aus.
   */
  resendable?: boolean;
  /** Bezeichnung für den Ausgang (Standard „Änderung“) */
  label?: string;
}

/** Hinweis „nicht gespeichert“ – bei wiederholbaren Vorgängen mit dem Weg „Erneut senden“, sonst wie bisher */
async function execute<T>(area: DataArea, fn: () => Promise<T>, opts: QueueOpts, resending: boolean): Promise<T> {
  setConn({ pending: conn.pending + 1 });
  try {
    if (conn.state === 'offline') throw new Error(NET_MSG);
    const r = await fn();
    if (opts.reload !== false && !resending) await reloadArea(area);
    recovered();
    return r;
  } catch (e) {
    const msg = dbMessage(e);
    const transient = isNetwork(msg);
    if (transient && conn.state !== 'offline') setConn({ state: 'error', text: 'Nicht gespeichert – keine Verbindung zum Server.' });
    else if (/Sitzung abgelaufen/.test(msg)) reportExpired();
    if (transient && opts.resendable) {
      // Bleibt liegen statt neu zu laden: die eingegebenen Werte gehen nicht verloren
      if (!resending) { outbox.hold(area, opts.label ?? 'Änderung', fn); toast('Nicht gespeichert – Verbindung prüfen. Die Eingaben bleiben erhalten; oben „Erneut senden“.', 'err'); }
      throw new Error(msg);
    }
    toast(e instanceof PartialSaveError ? msg : `Nicht gespeichert: ${msg}`, 'err');
    if (!resending) await reloadArea(area).catch(() => undefined);
    throw e instanceof PartialSaveError ? e : new Error(msg);
  } finally {
    setConn({ pending: Math.max(0, conn.pending - 1) });
  }
}

/**
 * Führt eine Schreib-Aktion für einen Bereich aus – nach allen vorher gestarteten desselben Bereichs.
 * Danach wird der Bereich neu geladen (der Server ist die Quelle). Fehler: Hinweis, Bereich neu laden, Fehler weiterreichen.
 * Mit opts.resendable bleibt ein an der Verbindung gescheiterter Vorgang im Ausgang liegen (siehe QueueOpts).
 */
export function runQueued<T>(area: DataArea, fn: () => Promise<T>, opts: QueueOpts = {}): Promise<T> {
  const prev = queues.get(area) ?? Promise.resolve();
  const job = prev.catch(() => undefined).then(async () => {
    if (outbox.has(area)) {
      // Ältere Änderungen warten noch: Reihenfolge wahren – wiederholbare Vorgänge anstellen, alles andere abweisen
      if (opts.resendable) { outbox.hold(area, opts.label ?? 'Änderung', fn); throw new Error(heldText(outbox.count(area))); }
      const m = 'Nicht gespeichert – zuerst die wartenden Änderungen erneut senden (oben in der Leiste).';
      toast(m, 'err');
      throw new Error(m);
    }
    return execute(area, fn, opts, false);
  });
  queues.set(area, job);
  return job;
}

/**
 * „Erneut senden“: wartende Änderungen eines Bereichs der Reihe nach wiederholen (nie zwei Läufe gleichzeitig).
 * Danach wird der Bereich vom Server neu geladen, sofern nichts mehr wartet.
 */
export function resendArea(area: DataArea): Promise<ResendReport> {
  const prev = queues.get(area) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(async (): Promise<ResendReport> => {
    if (outbox.isResending(area)) return { busy: true, sent: 0, dropped: 0, left: outbox.count(area) };
    const rep = await outbox.resend(area, async (job): Promise<SendOutcome> => {
      if (conn.state === 'offline') return 'transient';
      setConn({ pending: conn.pending + 1 });
      try { await job.run(); return 'ok'; }
      catch (e) {
        const msg = dbMessage(e);
        if (e instanceof PartialSaveError) { toast(msg, 'err'); return 'ok'; }   // gespeichert, nur ein Foto fehlt (eigener Weg an der Meldung)
        if (isNetwork(msg)) return 'transient';
        toast(`Nicht gespeichert (${job.label}): ${msg}`, 'err');
        return 'rejected';
      } finally { setConn({ pending: Math.max(0, conn.pending - 1) }); }
    });
    if (rep.busy) return rep;
    const lost = droppedText(rep.dropped); if (lost) toast(lost, 'err');
    if (!outbox.has(area)) {
      if (rep.sent || rep.dropped) await reloadArea(area).catch(() => undefined);
      if (conn.state === 'error') setConn({ state: 'ok', text: '' });
      if (rep.sent && !rep.dropped) toast('Gespeichert.');
    } else toast('Noch keine Verbindung – nichts verloren, bitte später erneut senden.', 'err');
    return rep;
  });
  queues.set(area, run);
  return run;
}

/** Alle wartenden Änderungen eines Bereichs verwerfen und den Stand vom Server holen (bewusster Weg, Eingaben gehen verloren) */
export async function discardHeld(area?: DataArea): Promise<void> {
  const areas = area ? [area] : (outbox.areas() as DataArea[]);
  outbox.discard(area);
  if (conn.state === 'error') setConn({ state: 'ok', text: '' });
  await Promise.all(areas.map((a) => reloadArea(a).catch(() => undefined)));
}

/**
 * Neuladen nach einem Live-Signal, eingereiht hinter alle laufenden Schreibvorgänge des Bereichs. Wird während des Ladens
 * ein neuer Schreibvorgang eingereiht, wird der (dann veraltete) Stand verworfen und `false` gemeldet.
 */
export function refreshArea(area: DataArea): Promise<boolean> {
  const a = adapters.get(area);
  if (!a || !activeOrg || backendOf(area) !== 'supabase' || outbox.has(area)) return Promise.resolve(true);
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
