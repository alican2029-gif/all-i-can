// Lieferanten-8D einfordern (Paket 5.1b): Anforderung je Fall und Lieferant, Antworten von Hand erfasst, Runden, Akzeptieren, Storno.
//   Supabase: Tabellen supplier_8d_requests / supplier_8d_events, Funktionen s8d_request_* (src/lib/db/lieferant8d.ts). Statuswechsel nur dort.
//   Lokaler Prototyp-Modus: dieselben Regeln aus supplierRequestLogic.ts; Daten im Browser dieses Geräts.
// Kein externer Zugang: die QS erfasst, was der Lieferant geschickt hat (Originaltext, optional Datei). Die Lieferantennote bleibt unberührt.
import { checkUpload } from './uploadAllow';
import { useSyncExternalStore } from 'react';
import { notifiesStore, mayLoad, type LoadTrigger, ACTION_LABEL, EVENT_LABEL, cancelError, createError, receiveError, reworkError, s8dTasks, type S8dEvent, type S8dRequest } from './supplierRequestLogic';
import { currentName } from './auth';
import { getState, touchState } from './store';
import { personKey } from './people';
import { registerTaskProvider } from './tasks';
import { putFile } from './fileStore';
import { sha256Hex } from './fileHash';
import { todayISO, uuid } from './util';

export type Res = { ok: true; msg: string; id?: string } | { ok: false; msg: string };
const OK = (msg = '', id?: string): Res => ({ ok: true, msg, ...(id ? { id } : {}) });
const NO = (msg: string): Res => ({ ok: false, msg });
const errText = (e: unknown) => (e instanceof Error ? e.message : (e as { message?: string })?.message ?? 'Unbekannter Fehler');
export interface AnswerFile { key: string; sha: string; name: string }

export interface S8dCloud {
  active(): boolean;
  /** Firma, für die geladen wird (Wechsel ⇒ Zustand zurücksetzen) */
  org?(): string | null;
  load(): Promise<{ requests: S8dRequest[]; events: S8dEvent[] }>;
  create(defectId: string, due: string, note: string): Promise<void>;
  receive(id: string, text: string, received: string | null, file: AnswerFile | null): Promise<void>;
  note(id: string, text: string): Promise<void>;
  setDue(id: string, due: string): Promise<void>;
  rework(id: string, due: string, text: string): Promise<void>;
  accept(id: string, text: string): Promise<void>;
  cancel(id: string, reason: string): Promise<void>;
}
let cloud: S8dCloud | null = null;
export const registerS8dCloud = (c: S8dCloud) => { cloud = c; };
const cl = () => (cloud?.active() ? cloud : null);

interface S8dState { requests: S8dRequest[]; events: S8dEvent[]; loaded: boolean; loading: boolean; error: string; failures: number; lastFailAt: number | null }
const LKEY = 'allican.lieferant8d.v1';
let st: S8dState = { requests: [], events: [], loaded: false, loading: false, error: '', failures: 0, lastFailAt: null };
const subs = new Set<() => void>();
const set = (p: Partial<S8dState>) => { st = { ...st, ...p }; subs.forEach((f) => f()); if (notifiesStore(p)) touchState(); };
export const useS8d = (): S8dState => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => st, () => st);
const persist = () => { if (!cl()) { try { localStorage.setItem(LKEY, JSON.stringify({ requests: st.requests, events: st.events })); } catch { /* Speicher voll */ } } };
export const resetS8d = () => { st = { requests: [], events: [], loaded: false, loading: false, error: '', failures: 0, lastFailAt: null }; subs.forEach((f) => f()); };
export const requestsOfDefect = (rs: S8dRequest[], defectId: string) => rs.filter((r) => r.defectId === defectId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export const eventsOf = (es: S8dEvent[], requestId: string) => es.filter((e) => e.requestId === requestId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

/**
 * Laden. Ohne Angabe (Ansicht öffnet sich) nur, wenn noch nichts geladen ist – nach einem Fehler mit Wartezeit und begrenzten Versuchen.
 * `force` (Klick „Erneut laden“, Neuladen nach einer Änderung) lädt immer; Netz-zurück lädt nach einem Verbindungsfehler sofort.
 */
/** Wer/was geladen hat: Firma + Nutzer. Bei Wechsel (Abmelden, anderer Nutzer, andere Firma) gilt der alte Stand samt Fehlerzähler nicht mehr. */
const contextKey = (): string => `${cloud?.active() ? cloud.org?.() ?? '' : 'lokal'}|${currentName() ?? ''}`;
let ctx = '';
export async function loadS8d(force = false, trigger: LoadTrigger = force ? 'manual' : 'mount'): Promise<void> {
  const key = contextKey();
  if (key !== ctx) { ctx = key; resetS8d(); }
  if (!mayLoad(st, trigger, Date.now())) return;
  set({ loading: true });
  try {
    const c = cl();
    if (c) { const d = await c.load(); if (contextKey() !== key) { set({ loading: false }); return; } set({ requests: d.requests, events: d.events, loaded: true, loading: false, error: '', failures: 0, lastFailAt: null }); touchState(); return; }
    let d: { requests?: S8dRequest[]; events?: S8dEvent[] } = {};
    try { d = JSON.parse(localStorage.getItem(LKEY) ?? '{}'); } catch { /* leer */ }
    set({ requests: d.requests ?? [], events: d.events ?? [], loaded: true, loading: false, error: '', failures: 0, lastFailAt: null });
    touchState();
  } catch (e) { if (contextKey() !== key) { set({ loading: false }); return; } set({ loading: false, error: errText(e), failures: st.failures + 1, lastFailAt: Date.now() }); }
}
/** Netz wieder da: nach einem Verbindungsfehler beim Laden sofort noch einmal (kein Dauerlauf: nur auf das Ereignis) */
if (typeof window !== 'undefined') window.addEventListener('online', () => { void loadS8d(false, 'online'); });

const who = () => currentName() ?? (getState().role === 'leitung' ? 'QM-Leitung' : 'Bearbeitung');
const canEdit = () => ['bearbeiter', 'leitung'].includes(getState().role);
const canApprove = () => getState().role === 'leitung';
async function viaCloud(f: (c: S8dCloud) => Promise<void>): Promise<Res> {
  const c = cl();
  if (!c) return NO('Keine Verbindung zur Datenbank.');
  try { await f(c); await loadS8d(true); return OK(); }
  catch (e) { await loadS8d(true).catch(() => undefined); return NO(errText(e)); }
}

// ---------- Lokaler Prototyp-Modus (gleiche Regeln wie der Server) ----------
const now = () => new Date().toISOString();
const log = (r: S8dRequest, kind: S8dEvent['kind'], channel: S8dEvent['channel'], body: string, eventDate: string | null = null, f: AnswerFile | null = null): S8dEvent =>
  ({ id: uuid(), requestId: r.id, round: r.round, kind, channel, body, eventDate, fileKey: f?.key ?? '', fileSha256: f?.sha ?? '', fileName: f?.name ?? '', byName: who(), createdAt: now() });
const put = (r: S8dRequest, e?: S8dEvent) => { set({ requests: st.requests.map((x) => (x.id === r.id ? { ...r, updatedAt: now() } : x)), events: e ? [...st.events, e] : st.events }); persist(); };
const find = (id: string): S8dRequest | undefined => st.requests.find((x) => x.id === id);

export async function createRequest(defectId: string, due: string, note = ''): Promise<Res> {
  const d = getState().defects.find((x) => x.id === defectId);
  if (!d) return NO('Fall nicht gefunden.');
  if (!canEdit()) return NO('Dafür fehlt die Berechtigung.');
  const e = createError({ supplierId: d.supplierId, due, today: todayISO() });
  if (e) return NO(e);
  if (cl()) return viaCloud((c) => c.create(defectId, due, note.trim()));
  if (st.requests.some((r) => r.defectId === defectId && r.supplierId === d.supplierId && r.status !== 'storniert')) return NO('Für diesen Fall und Lieferanten läuft bereits eine 8D-Anforderung.');
  const r: S8dRequest = { id: uuid(), defectId, defectNr: d.nr, reportId: getState().reports.find((x) => x.defectId === defectId)?.id ?? null, supplierId: d.supplierId!, round: 1, status: 'angefordert',
    requestedAt: now(), responseDue: due, receivedAt: null, acceptedBy: '', acceptedAt: null, selfReleased: false, cancelReason: '', note: note.trim(), requestedBy: who(), createdAt: now(), updatedAt: now() };
  set({ requests: [...st.requests, r], events: [...st.events, log(r, 'angefordert', 'intern', `Lieferanten-8D angefordert, Antwort bis ${due.split('-').reverse().join('.')}${note.trim() ? ` – ${note.trim()}` : ''}`, due)] }); persist();
  return OK('', r.id);
}
export async function receiveAnswer(id: string, text: string, received: string | null, file: AnswerFile | null): Promise<Res> {
  const r = find(id);
  if (!r) return NO('Anforderung nicht gefunden.');
  if (!canEdit()) return NO('Dafür fehlt die Berechtigung.');
  if (r.status !== 'angefordert' && r.status !== 'nachbesserung') return NO('Eine Antwort erfassen geht nur bei „angefordert“ oder „nachbesserung“.');
  const e = receiveError({ text, fileKey: file?.key, received: received ?? undefined, today: todayISO() });
  if (e) return NO(e);
  if (cl()) return viaCloud((c) => c.receive(id, text.trim(), received, file));
  put({ ...r, status: 'eingegangen', receivedAt: now() }, log(r, 'antwort', 'lieferant_erfasst', text.trim(), received ?? todayISO(), file));
  return OK();
}
export async function addNote(id: string, text: string): Promise<Res> {
  const r = find(id);
  if (!r || !canEdit()) return NO('Dafür fehlt die Berechtigung.');
  if (r.status === 'akzeptiert' || r.status === 'storniert') return NO('Die Anforderung ist abgeschlossen.');
  if (text.trim().length < 3) return NO('Bitte eine Notiz eingeben.');
  if (cl()) return viaCloud((c) => c.note(id, text.trim()));
  put(r, log(r, 'notiz', 'intern', text.trim()));
  return OK();
}
export async function setDue(id: string, due: string): Promise<Res> {
  const r = find(id);
  if (!r || !canEdit()) return NO('Dafür fehlt die Berechtigung.');
  if (r.status !== 'angefordert' && r.status !== 'nachbesserung') return NO('Der Termin lässt sich nur ändern, solange eine Antwort aussteht.');
  if (!due) return NO('Bitte einen Termin angeben.');
  if (cl()) return viaCloud((c) => c.setDue(id, due));
  put({ ...r, responseDue: due }, log(r, 'termin', 'intern', `Antworttermin von ${r.responseDue.split('-').reverse().join('.')} auf ${due.split('-').reverse().join('.')} geändert`, due));
  return OK();
}
export async function requestRework(id: string, due: string, text: string): Promise<Res> {
  const r = find(id);
  if (!r || !canEdit()) return NO('Dafür fehlt die Berechtigung.');
  if (r.status !== 'eingegangen') return NO('Nachbesserung gibt es nur zu einer eingegangenen Antwort.');
  const e = reworkError({ text, due, today: todayISO() });
  if (e) return NO(e);
  if (cl()) return viaCloud((c) => c.rework(id, due, text.trim()));
  const n = { ...r, status: 'nachbesserung' as const, round: r.round + 1, responseDue: due, receivedAt: null };
  put(n, log(n, 'nachbesserung', 'intern', text.trim(), due));
  return OK();
}
export async function acceptAnswer(id: string, text = ''): Promise<Res> {
  const r = find(id);
  if (!r) return NO('Anforderung nicht gefunden.');
  if (!canApprove()) return NO('Akzeptieren darf nur, wer das Freigabe-Recht hat.');
  if (r.status !== 'eingegangen') return NO('Akzeptiert werden kann nur eine eingegangene Antwort.');
  if (cl()) return viaCloud((c) => c.accept(id, text.trim()));
  const by = who();
  const rec = [...st.events].reverse().find((e) => e.requestId === id && e.kind === 'antwort')?.byName ?? '';
  const self = personKey(by) !== '' && [personKey(rec), personKey(r.requestedBy)].includes(personKey(by));
  const n = { ...r, status: 'akzeptiert' as const, acceptedBy: by, acceptedAt: now(), selfReleased: self };
  put(n, log(n, 'akzeptiert', 'intern', `Antwort akzeptiert${self ? ' (lokal: Selbstfreigabe)' : ''}${text.trim() ? ` – ${text.trim()}` : ''}`));
  return OK();
}
export async function cancelRequest(id: string, reason: string): Promise<Res> {
  const r = find(id);
  if (!r || !canEdit()) return NO('Dafür fehlt die Berechtigung.');
  if (r.status === 'akzeptiert' || r.status === 'storniert') return NO('Die Anforderung ist bereits abgeschlossen.');
  const e = cancelError(reason);
  if (e) return NO(e);
  if (cl()) return viaCloud((c) => c.cancel(id, reason.trim()));
  put({ ...r, status: 'storniert', cancelReason: reason.trim() }, log(r, 'storniert', 'intern', reason.trim()));
  return OK();
}

/** Datei zur Antwort ablegen (Supabase: Speicher der Firma; lokal: Zwischenspeicher dieses Geräts) */
export async function storeAnswerFile(f: File): Promise<{ ok: true; file: AnswerFile } | { ok: false; msg: string }> {
  if (f.size > 25 * 1024 * 1024) return { ok: false, msg: 'Die Datei ist größer als 25 MB.' };
  try {
    const c = await checkUpload(f);
    if (!c.ok) return c;
    const sha = await sha256Hex(c.blob);
    const key = `sup8d:${uuid()}`;
    await putFile(key, c.blob);
    return { ok: true, file: { key, sha, name: f.name.slice(0, 200) } };
  } catch (e) { return { ok: false, msg: `Die Datei konnte nicht abgelegt werden: ${errText(e)}` }; }
}

// ---------- Meine Aufgaben (5.2): läuft unter der bestehenden Quelle „8D“ ----------
registerTaskProvider(({ s, mine, withDone, today }) => {
  // Läuft im Selektor der Navigation (Render-Phase): Laden und Store-Benachrichtigung erst nach dem Rendern, sonst „Cannot update a component while rendering“
  if (!st.loaded && !st.loading && !st.error) queueMicrotask(() => { void loadS8d(); });
  return s8dTasks(st.requests, { suppliers: s.suppliers ?? [], mine, withDone, today });
});
export { ACTION_LABEL, EVENT_LABEL };
