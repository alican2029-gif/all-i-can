// PIN-Login für Werker am Tablet (AP 5h, nur mit Supabase). Das Tablet ist mit seinem eigenen Gerätekonto angemeldet;
// Werker melden sich mit Personalnummer + PIN an (RPC worker_login). Die Werker-Sitzung hängt serverseitig an der Sitzung
// des Tablet-Kontos (JWT session_id) – im Browser liegt kein Geheimnis. Ohne Werker gilt das Tablet in der App als
// „Nur lesen“, mit Werker als „Begrenzt bearbeiten“; Namen im Audit-Trail setzt der Server („Werker · Tablet …“).
// Inaktivität: nach workerIdleMin ohne Bedienung meldet die App ab (der Server lässt die Sitzung ohnehin ablaufen).
import { useSyncExternalStore } from 'react';
import type { User } from '../../types';
import { registerKeepSession, setCloudSession, setUserOverride } from '../auth';
import { commit, getState } from '../store';
import { deviceHome, PIN_RULES_DEFAULT, type PinRules } from '../pinLogic';
import { go, getRoute } from '../router';
import { dbMessage, sb } from './client';

export interface DeviceInfo { id: string; name: string; scope: 'arbeitsplatz' | 'bereich' | 'frei'; workplace_id: string | null; area_key: string | null; place_name: string }
export interface WorkerInfo { session_id: string; employee_id: string; name: string; first_name: string; last_name: string; team: string; must_change: boolean; started_at: string }
export interface WorkerState { orgId: string | null; device: DeviceInfo | null; worker: WorkerInfo | null; rules: PinRules; lastActivity: number; dialog: boolean }

let st: WorkerState = { orgId: null, device: null, worker: null, rules: { ...PIN_RULES_DEFAULT }, lastActivity: Date.now(), dialog: false };
const subs = new Set<() => void>();
const set = (p: Partial<WorkerState>) => { st = { ...st, ...p }; subs.forEach((f) => f()); };
export const useWorker = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => st, () => st);
export const workerState = () => st;
export const isDeviceMode = () => !!st.device;
export const openWorkerLogin = (open = true) => set({ dialog: open });
registerKeepSession(() => !!st.device);

/** Konto des Tablets aus dem Store (users enthält die eigene Mitgliedschaft) */
const deviceUser = (): User | null => {
  const s = getState();
  const id = s.users.find((u) => u.kind === 'device' && u.active && u.id === currentUid)?.id;
  return id ? s.users.find((u) => u.id === id) ?? null : null;
};
let currentUid: string | null = null;

/** Sitzung in der App: Tablet ohne Werker = Nur lesen; mit Werker = Begrenzt bearbeiten, Name des Werkers */
function applySession() {
  const u = deviceUser();
  if (!u) return;
  const w = st.worker;
  const v: User = w
    ? { ...u, level: 'begrenzt', firstName: w.first_name, lastName: w.last_name, position: w.team, short: undefined }
    : { ...u, level: 'lesen', firstName: 'Tablet', lastName: st.device?.name ?? u.lastName, position: '' };
  setUserOverride(v);
  if ((getState().meEmployeeId ?? null) !== (w?.employee_id ?? null)) commit((s) => ({ ...s, meEmployeeId: w?.employee_id }));
  setCloudSession(v);
}

/** Nach der Firmenwahl: ist dieses Konto ein Tablet? Dann Gerät, Regeln und laufende Werker-Sitzung laden. */
export async function initDevice(orgId: string, userId: string): Promise<boolean> {
  currentUid = userId;
  const { data, error } = await sb().rpc('worker_current', { p_org: orgId });
  if (error || !data) { set({ orgId: null, device: null, worker: null }); return false; }
  const j = data as { device: DeviceInfo; rules: PinRules; worker: WorkerInfo | null };
  set({ orgId, device: j.device, rules: { ...PIN_RULES_DEFAULT, ...j.rules }, worker: j.worker, lastActivity: Date.now() });
  applySession();
  startTimers();
  const r = getRoute().parts[0] ?? '';
  if (!r || r === 'start') go(deviceHome(j.device));
  return true;
}
export function resetDevice() {
  stopTimers(); currentUid = null; setUserOverride(null);
  if (getState().meEmployeeId) commit((s) => ({ ...s, meEmployeeId: undefined }));
  set({ orgId: null, device: null, worker: null, dialog: false });
}

export type LoginResult = { ok: true; mustChange: boolean } | { ok: false; msg: string };
export async function workerLogin(personnel: string, pin: string): Promise<LoginResult> {
  if (!st.orgId) return { ok: false, msg: 'Dieses Gerät ist kein gekoppeltes Tablet.' };
  const { data, error } = await sb().rpc('worker_login', { p_org: st.orgId, p_personnel: personnel.trim(), p_pin: pin });
  if (error) return { ok: false, msg: dbMessage(error) };
  const j = data as { ok: boolean; msg?: string; must_change?: boolean };
  if (!j.ok) return { ok: false, msg: j.msg ?? 'Anmeldung nicht möglich.' };
  await reload();
  return { ok: true, mustChange: !!j.must_change };
}

/** Zustand vom Server neu lesen (nach An-/Abmelden, PIN-Wechsel) */
export async function reload() {
  if (!st.orgId) return;
  const { data, error } = await sb().rpc('worker_current', { p_org: st.orgId });
  if (error || !data) return;
  const j = data as { device: DeviceInfo; rules: PinRules; worker: WorkerInfo | null };
  set({ device: j.device, rules: { ...PIN_RULES_DEFAULT, ...j.rules }, worker: j.worker, lastActivity: Date.now() });
  applySession();
}

export async function changePin(oldPin: string, newPin: string): Promise<string | null> {
  if (!st.orgId) return 'Dieses Gerät ist kein gekoppeltes Tablet.';
  const { data, error } = await sb().rpc('worker_pin_change', { p_org: st.orgId, p_old: oldPin, p_new: newPin });
  if (error) return dbMessage(error);
  const j = data as { ok: boolean; msg?: string; locked?: boolean };
  if (j.locked) await reload();
  if (!j.ok) return j.msg ?? 'PIN nicht geändert.';
  await reload();
  return null;
}

export async function workerLogout(reason: 'abgemeldet' | 'inaktiv' = 'abgemeldet') {
  if (!st.orgId) return;
  await sb().rpc('worker_logout', { p_org: st.orgId, p_reason: reason }).then(() => undefined, () => undefined);
  set({ worker: null, dialog: false });
  applySession();
  if (st.device) go(deviceHome(st.device));
}

// ---------- Aktivität & Inaktivität ----------
let pingT: ReturnType<typeof setInterval> | null = null;
let lastPing = 0;
const onAct = () => {
  st.lastActivity = Date.now();
  // höchstens jede Minute an den Server melden, nur mit angemeldetem Werker
  if (st.worker && st.orgId && Date.now() - lastPing > 60000) {
    lastPing = Date.now();
    void sb().rpc('worker_ping', { p_org: st.orgId }).then(({ data }) => { if (data === false && st.worker) void workerLogout('inaktiv'); }, () => undefined);
  }
};
// Tablet: die allgemeine Startseite führt immer zurück an den Einsatzort
const homeGuard = () => { const r = getRoute().parts[0] ?? ''; if (st.device && (!r || r === 'start')) go(deviceHome(st.device)); };
function startTimers() {
  stopTimers();
  window.addEventListener('hashchange', homeGuard);
  ['pointerdown', 'keydown'].forEach((e) => window.addEventListener(e, onAct, { passive: true }));
  pingT = setInterval(() => {
    if (st.worker && Date.now() - st.lastActivity > st.rules.workerIdleMin * 60000) void workerLogout('inaktiv');
    else subs.forEach((f) => f());   // Restzeit-Anzeige
  }, 15000);
}
function stopTimers() {
  window.removeEventListener('hashchange', homeGuard);
  ['pointerdown', 'keydown'].forEach((e) => window.removeEventListener(e, onAct));
  if (pingT) clearInterval(pingT);
  pingT = null;
}

// ---------- Verwaltung (Host/Administrator) ----------
export interface DeviceRow extends DeviceInfo { org_id: string; user_id: string; active: boolean; paired_at: string | null; last_seen_at: string | null; pair_expires_at: string | null; created_at: string; created_by: string; paused_until: string | null }
export interface PairCode { id: string; code: string; expires_at: string }
export async function listDevices(orgId: string): Promise<DeviceRow[]> {
  const { data, error } = await sb().from('shopfloor_devices').select('*').eq('org_id', orgId).order('name');
  if (error) throw new Error(dbMessage(error));
  return (data ?? []) as DeviceRow[];
}
export async function newDeviceCode(id: string): Promise<PairCode> {
  const { data, error } = await sb().rpc('device_new_code', { p_device: id });
  if (error) throw new Error(dbMessage(error));
  return data as PairCode;
}
export async function updateDevice(id: string, name: string, scope: DeviceInfo['scope'], workplaceId: string | null, areaKey: string | null) {
  const { error } = await sb().rpc('device_update', { p_device: id, p_name: name, p_scope: scope, p_workplace: workplaceId, p_area: areaKey });
  if (error) throw new Error(dbMessage(error));
}
export async function setDeviceActive(id: string, active: boolean, reason = '') {
  const { error } = await sb().rpc('device_set_active', { p_device: id, p_active: active, p_reason: reason });
  if (error) throw new Error(dbMessage(error));
}

// ---------- PIN je Mitarbeiter (ab Bearbeiten & Freigeben; Status ab Bearbeiten) ----------
export interface PinStatus { employee_id: string; must_change: boolean; failed: number; locked_until: string | null; set_at: string; set_by: string; changed_at: string | null }
export async function pinStatus(orgId: string): Promise<Map<string, PinStatus>> {
  const { data, error } = await sb().rpc('pin_status', { p_org: orgId });
  if (error) throw new Error(dbMessage(error));
  return new Map(((data ?? []) as PinStatus[]).map((r) => [r.employee_id, r]));
}
export async function issuePin(employeeId: string): Promise<string> {
  const { data, error } = await sb().rpc('pin_issue', { p_employee: employeeId });
  if (error) throw new Error(dbMessage(error));
  return String(data);
}
export async function unlockPin(employeeId: string): Promise<void> {
  const { error } = await sb().rpc('pin_unlock', { p_employee: employeeId });
  if (error) throw new Error(dbMessage(error));
}
