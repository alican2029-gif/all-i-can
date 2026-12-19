// Anmeldung über Supabase Auth (AP 1b) – E-Mail + Passwort. Ablauf:
//   Anmelden → Firmen der Person laden → (Auswahl bei mehreren) → Bereiche der Firma laden → Sitzung in auth.ts setzen.
// An-/Abmeldungen protokolliert der Server (audit_event), Fehlversuche die Server-Route /api/auth/failed.
// Konten anlegen geht nur per Einladung (/api/members), Firmen anlegt nur der Betreiber (/api/operator/orgs).
import { useSyncExternalStore } from 'react';
import { LEVEL_LABEL, type AccessLevel, type Company, type Dept, type SecurityPolicy, type User } from '../../types';
import { apply, displayName, registerCloudLogout, setCloudSession } from '../auth';
import { getState, switchOrgStorage } from '../store';
import { clearConnection, loadAreas, reportExpired, runQueued, setActiveOrg } from './adapter';
import { dbMessage, sb } from './client';
import { startLive, stopLive } from './live';
import { appUrl, cloudEnabled } from './env';
import { orgMeta, securityToRow } from './konto';
import { setOrgTimeZone } from '../orgTime';
import { initDevice, resetDevice, workerLogout, workerState } from './worker';
// Bereiche ab AP 1c: registrieren sich beim Import (Adapter + Schreibwege), aktiv je nach Schalter in backends.ts
import './stammdaten';
import './auswahllisten';
import './artikel';
import './lieferanten';
import './kosten';
import './uebergabe';
import './benachrichtigungen';
import './checklisten';
import './lpa';
import './feedback';
import './team';
import './lehrlinge';
import './sitzungen';
import './videos';
import './struktur';
import './schulungen';
import './anlagen';
import './risiken';
import './massnahmen';
import './fehler';
import './shopfloor';
import './fehlerbilder';
import './pruefen';
import './pruefkarten';
import './fmea';
import './audits';
import { isBlocked, showBlockedAfterLogin, switchTargets, type BlockedOrg } from '../deactivationLogic';
import './projekte';
import './dokumente';
import './dateien';
import './doktexte';
import './zeugnisse';
import './kundenfassung';
import './lieferant8d';
import './pareto';

export type CloudPhase = 'init' | 'signedOut' | 'chooseOrg' | 'noOrg' | 'blocked' | 'setPassword' | 'ready';
export interface OrgChoice { id: string; name: string; level: AccessLevel }
export interface CloudState { phase: CloudPhase; userId: string | null; email: string; orgs: OrgChoice[]; blocked: BlockedOrg[]; orgId: string | null; pwMode: 'invite' | 'recovery' | null; notice: string }

let cs: CloudState = { phase: 'init', userId: null, email: '', orgs: [], blocked: [], orgId: null, pwMode: null, notice: '' };
const subs = new Set<() => void>();
const set = (p: Partial<CloudState>) => { cs = { ...cs, ...p }; subs.forEach((f) => f()); };
export const useCloud = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => cs, () => cs);
export const cloudState = () => cs;

const LAST_ORG = 'allican.org';
const me = (): User | null => getState().users.find((u) => u.id === cs.userId && u.active) ?? null;

/** Zugangs-Token für die Server-Routen */
export async function accessToken(): Promise<string> {
  const { data } = await sb().auth.getSession();
  if (!data.session) { reportExpired(); throw new Error('Sitzung abgelaufen – bitte neu anmelden.'); }
  return data.session.access_token;
}
/** Server-Route aufrufen (JSON); Fehlermeldung der Route als Error */
export async function api<T = unknown>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST', signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method, signal, headers: { Authorization: `Bearer ${await accessToken()}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch (e) { throw new Error(dbMessage(e)); }
  const j = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(j.error || `Fehler ${res.status}`);
  return j;
}

async function event(action: 'login' | 'logout', text: string) {
  if (!cs.orgId || !cs.userId) return;
  await sb().rpc('audit_event', { p_org: cs.orgId, p_action: action, p_entity: 'auth', p_entity_id: cs.userId, p_ref: 'Anmeldung', p_text: text });
}

// ---------- Start ----------
let started = false;
/** Beim App-Start: Links aus E-Mails auswerten, bestehende Sitzung wiederherstellen */
export async function startCloud() {
  if (started || !cloudEnabled) return;
  started = true;
  registerCloudLogout(signOut);
  sb().auth.onAuthStateChange((ev) => {
    // Sitzung ohne eigenes Abmelden verloren (z. B. Erneuerung fehlgeschlagen, Konto gesperrt)
    if (ev === 'SIGNED_OUT' && cs.phase === 'ready') { reportExpired(); setCloudSession(null); set({ phase: 'signedOut', orgId: null, notice: 'Sitzung abgelaufen – bitte neu anmelden.' }); }
  });
  try {
    if (await handleAuthRedirect()) return;
    const { data } = await sb().auth.getSession();
    if (!data.session) { set({ phase: 'signedOut' }); return; }
    await afterSignIn(data.session.user.id, data.session.user.email ?? '', false);
  } catch (e) {
    set({ phase: 'signedOut', notice: dbMessage(e) });
  }
}

/** Einladungs- und Passwort-Links: Supabase hängt die Tokens als #access_token=… an (kollidiert mit #/… der App) */
async function handleAuthRedirect(): Promise<boolean> {
  const h = window.location.hash.replace(/^#/, '');
  if (!/(^|&)(access_token|error_description)=/.test(h)) return false;
  const q = new URLSearchParams(h);
  history.replaceState(null, '', window.location.pathname + window.location.search + '#/');
  if (q.get('error_description')) {
    set({ phase: 'signedOut', notice: /expired|invalid/i.test(q.get('error_description') ?? '') ? 'Der Link ist abgelaufen oder wurde schon benutzt. Bitte einen neuen anfordern („Passwort vergessen?“).' : q.get('error_description') ?? '' });
    return true;
  }
  const { data, error } = await sb().auth.setSession({ access_token: q.get('access_token') ?? '', refresh_token: q.get('refresh_token') ?? '' });
  if (error || !data.session) { set({ phase: 'signedOut', notice: 'Der Link ist ungültig. Bitte einen neuen anfordern.' }); return true; }
  const type = q.get('type');
  if (type === 'invite' || type === 'recovery') {
    set({ phase: 'setPassword', pwMode: type, userId: data.session.user.id, email: data.session.user.email ?? '' });
    return true;
  }
  // z. B. Bestätigung einer neuen E-Mail-Adresse
  await afterSignIn(data.session.user.id, data.session.user.email ?? '', false, type === 'email_change' ? 'Neue E-Mail-Adresse bestätigt.' : '');
  return true;
}

async function afterSignIn(userId: string, email: string, fresh: boolean, notice = '') {
  const { data, error } = await sb().from('memberships').select('org_id, level, active, organizations!inner(name, active)').eq('user_id', userId).eq('active', true);
  if (error) throw error;
  const orgs: OrgChoice[] = ((data ?? []) as unknown as { org_id: string; level: AccessLevel; organizations: { name: string; active: boolean } }[])
    .filter((r) => r.organizations?.active).map((r) => ({ id: r.org_id, name: r.organizations.name, level: r.level })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const blocked = await loadBlocked();
  set({ userId, email, orgs, blocked, notice });
  let last: string | null = null;
  try { last = localStorage.getItem(LAST_ORG); } catch { /* privat */ }
  // Stillgelegte Firma (7d): klarer Hinweis statt leerer Seite – auch wenn sie die einzige oder zuletzt benutzte war
  if (showBlockedAfterLogin(orgs, blocked, last)) { setActiveOrg(null); set({ phase: 'blocked', orgId: null }); return; }
  if (!orgs.length) { set({ phase: 'noOrg' }); return; }
  const pick = orgs.length === 1 ? orgs[0].id : orgs.find((o) => o.id === last)?.id;
  if (pick) await selectOrg(pick, fresh);
  else set({ phase: 'chooseOrg', notice: notice || '' });
  void fresh;
}

/** Firmen der angemeldeten Person neu lesen (z. B. nachdem der Betreiber eine Firma mit sich selbst als Host angelegt hat) */
export async function refreshOrgs() {
  const { data } = await sb().auth.getSession();
  if (!data.session) { set({ phase: 'signedOut' }); return; }
  await afterSignIn(data.session.user.id, data.session.user.email ?? '', true);
}

/** Firma wählen: lokale Bereiche der Firma öffnen, Supabase-Bereiche laden, Anmeldung protokollieren.
 *  Erst den lokalen Speicher, dann den Server: sonst überschriebe der lokale Stand Werte, die der Server in lokale
 *  Slices mischt (ERP-Name in settings). */
export async function selectOrg(orgId: string, fresh = true) {
  setActiveOrg(orgId);
  switchOrgStorage(orgId);
  await loadAreas(orgId);
  set({ orgId });
  const u = me();
  if (!u) { set({ phase: 'noOrg', notice: 'Dein Konto ist in dieser Firma nicht aktiv.' }); return; }
  try { localStorage.setItem(LAST_ORG, orgId); } catch { /* privat */ }
  setCloudSession(u);
  // Tablet (AP 5h): Gerät, Regeln und laufende Werker-Sitzung laden; ohne Werker nur lesen
  if (u.kind === 'device') await initDevice(orgId, u.id).catch(() => undefined); else resetDevice();
  clearConnection();
  set({ phase: 'ready' });
  startBlockedWatch();
  void startLive(orgId).catch(() => undefined);
  if (fresh) await event('login', u.kind === 'device' ? `Anmeldung: Tablet ${u.lastName}` : `Anmeldung: ${displayName(u)} – ${LEVEL_LABEL[u.level]}`).catch(() => undefined);
}

// ---------- Anmelden, Abmelden, Passwort ----------
export async function signIn(email: string, password: string): Promise<string | null> {
  const mail = email.trim().toLowerCase();
  let r;
  try { r = await sb().auth.signInWithPassword({ email: mail, password }); } catch (e) { return dbMessage(e); }
  if (r.error || !r.data.session) {
    const m = r.error?.message ?? '';
    if (/invalid login credentials/i.test(m)) void fetch('/api/auth/failed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: mail }) }).catch(() => undefined);
    if (/invalid login credentials/i.test(m)) return 'E-Mail oder Passwort stimmt nicht.';
    if (/email not confirmed/i.test(m)) return 'Die E-Mail-Adresse ist noch nicht bestätigt – bitte den Link in der Einladung öffnen.';
    if (/rate limit|too many/i.test(m)) return 'Zu viele Versuche – bitte in einigen Minuten erneut versuchen.';
    return dbMessage(r.error);
  }
  try { await afterSignIn(r.data.session.user.id, r.data.session.user.email ?? mail, true); } catch (e) { return dbMessage(e); }
  return null;
}

export async function signOut(reason = 'Abmeldung') {
  if (workerState().device) {
    // Tablet: „Abmelden“ meldet den Werker ab; das Gerätekonto bleibt angemeldet (Entkoppeln nur über „Tablet entkoppeln“)
    if (reason !== 'Tablet entkoppelt') { await workerLogout(/Inaktivität/.test(reason) ? 'inaktiv' : 'abgemeldet'); return; }
    resetDevice();
  }
  const u = me();
  if (u) await event('logout', `${reason}: ${displayName(u)}`).catch(() => undefined);
  await stopLive();
  await sb().auth.signOut().catch(() => undefined);
  setActiveOrg(null);
  setOrgTimeZone(null);
  set({ phase: 'signedOut', orgId: null, userId: null, orgs: [], blocked: [], notice: reason === 'Abmeldung' ? '' : reason });
}

/** Tablet koppeln (AP 5h): Code aus „Verwaltung → Tablets & PIN“ einlösen; der Server liefert die Sitzung des Gerätekontos */
export async function pairDevice(code: string): Promise<string | null> {
  let res: Response;
  try { res = await fetch('/api/devices/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) }); } catch (e) { return dbMessage(e); }
  const j = (await res.json().catch(() => ({}))) as { error?: string; access_token?: string; refresh_token?: string };
  if (!res.ok || !j.access_token || !j.refresh_token) return j.error || `Fehler ${res.status}`;
  await sb().auth.signOut({ scope: 'local' }).catch(() => undefined);
  const { data, error } = await sb().auth.setSession({ access_token: j.access_token, refresh_token: j.refresh_token });
  if (error || !data.session) return 'Sitzung des Tablets konnte nicht gestartet werden.';
  history.replaceState(null, '', window.location.pathname + window.location.search + '#/');
  try { localStorage.removeItem(LAST_ORG); } catch { /* privat */ }
  try { await afterSignIn(data.session.user.id, data.session.user.email ?? '', true); } catch (e) { return dbMessage(e); }
  return null;
}

/** „Passwort vergessen?“ – Antwort immer gleich, damit niemand prüfen kann, welche E-Mails ein Konto haben */
export async function requestPasswordReset(email: string): Promise<string> {
  await sb().auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: appUrl() }).catch(() => undefined);
  return 'Falls es zu dieser E-Mail ein Konto gibt, ist ein Link zum Festlegen eines neuen Passworts unterwegs (bitte auch im Spam-Ordner nachsehen).';
}

/** Passwort nach Einladung / Passwort-Link setzen (Server prüft die Regeln aller Firmen der Person) */
export async function setInitialPassword(password: string): Promise<string | null> {
  try {
    await api('/api/profile/password', { mode: 'set', password });
    const { data } = await sb().auth.getSession();
    if (!data.session) return 'Sitzung abgelaufen – bitte den Link erneut anfordern.';
    set({ pwMode: null });
    await afterSignIn(data.session.user.id, data.session.user.email ?? '', true, 'Passwort gespeichert.');
    return null;
  } catch (e) { return (e as Error).message; }
}
export async function changePassword(current: string, password: string): Promise<string | null> {
  try { await api('/api/profile/password', { mode: 'change', current, password }); return null; } catch (e) { return (e as Error).message; }
}
/** Neue E-Mail: Supabase schickt Bestätigungslinks an die alte und die neue Adresse */
export async function changeEmail(email: string): Promise<string | null> {
  const { error } = await sb().auth.updateUser({ email: email.trim().toLowerCase() }, { emailRedirectTo: appUrl() });
  return error ? dbMessage(error) : null;
}

// ---------- Eigenes Profil ----------
export interface ProfileInput { firstName: string; lastName: string; short: string; color: string }
export async function updateProfile(p: ProfileInput): Promise<number> {
  const n = await runQueued('konto', async () => {
    const { data, error } = await sb().rpc('profile_update', { p_first_name: p.firstName.trim(), p_last_name: p.lastName.trim(), p_initials: p.short.trim().toUpperCase(), p_color: p.color });
    if (error) throw error;
    return Number(data ?? 0);
  });
  const u = me(); if (u) apply(u);
  return n;
}
export interface LoginEntry { at: string; action: string; text: string }
export async function myLogins(): Promise<LoginEntry[]> {
  if (!cs.orgId) return [];
  const { data, error } = await sb().rpc('my_logins', { p_org: cs.orgId, p_limit: 10 });
  if (error) throw new Error(dbMessage(error));
  return (data ?? []) as LoginEntry[];
}

// ---------- Benutzerverwaltung (Host, Administrator) ----------
export interface MemberInput { email: string; firstName: string; lastName: string; personalNr: string; dept: Dept | ''; position: string; level: AccessLevel; areas: string[] | null; short: string }
export interface InviteResult { status: 'invited' | 'added'; name: string }

/** Neue Person einladen (E-Mail mit Link zum Passwort-Setzen) bzw. vorhandenes Konto zur Firma hinzufügen */
export function inviteMember(p: MemberInput): Promise<InviteResult> {
  return runQueued('konto', () => api<InviteResult>('/api/members', { orgId: cs.orgId, redirectTo: appUrl(), ...p }));
}
export function updateMember(userId: string, p: Partial<MemberInput>) {
  return runQueued('konto', async () => {
    const row: Record<string, unknown> = {};
    if (p.firstName !== undefined) row.first_name = p.firstName.trim();
    if (p.lastName !== undefined) row.last_name = p.lastName.trim();
    if (p.personalNr !== undefined) row.personnel_no = p.personalNr.trim();
    if (p.dept !== undefined) row.dept_code = p.dept || null;
    if (p.position !== undefined) row.position = p.position.trim();
    if (p.level !== undefined) row.level = p.level;
    if (p.areas !== undefined) row.areas = p.areas;
    if (p.short !== undefined) row.initials = p.short.trim().toUpperCase();
    const { data, error } = await sb().from('memberships').update(row).eq('org_id', cs.orgId).eq('user_id', userId).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Keine Berechtigung für diese Änderung.');
    if (userId === cs.userId) { const u = me(); if (u) apply(u); }
  });
}
export const setMemberActive = (userId: string, active: boolean) => runQueued('konto', async () => {
  const { data, error } = await sb().from('memberships').update({ active }).eq('org_id', cs.orgId).eq('user_id', userId).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Keine Berechtigung für diese Änderung.');
});
/** Link zum (neuen) Passwort an die Person schicken – ersetzt das Einmal-Passwort des Prototyps */
export async function sendPasswordLink(email: string): Promise<string | null> {
  if (!email) return 'Für dieses Konto ist keine E-Mail-Adresse bekannt.';
  const { error } = await sb().auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
  return error ? dbMessage(error) : null;
}
/** Host-Rolle übertragen – mit dem eigenen Passwort bestätigt */
export async function transferHost(toUserId: string, password: string): Promise<string | null> {
  const r = await sb().auth.signInWithPassword({ email: cs.email, password }).catch((e: unknown) => ({ error: e, data: null }));
  if (r.error) return 'Passwort zur Bestätigung stimmt nicht.';
  try {
    await runQueued('konto', async () => { const { error } = await sb().rpc('host_transfer', { p_org: cs.orgId, p_to_user: toUserId }); if (error) throw error; });
    const u = me(); if (u) apply(u);
    return null;
  } catch (e) { return (e as Error).message; }
}

// ---------- Unternehmen & Sicherheit ----------
// Name der handelnden Person setzt die Datenbank (AP 1c) – hier wird keiner mitgeschickt
export const saveCompany = (c: Company) => runQueued('konto', async () => {
  const org = cs.orgId!;
  const r1 = await sb().from('organizations').update({ name: c.name.trim() }).eq('id', org);
  if (r1.error) throw r1.error;
  const site = orgMeta()?.siteId;
  if (site && c.site.trim()) { const r2 = await sb().from('sites').update({ name: c.site.trim() }).eq('id', site); if (r2.error) throw r2.error; }
  const r3 = await sb().from('org_settings').update({ company_address: c.address.trim(), claim: c.claim.trim() }).eq('org_id', org);
  if (r3.error) throw r3.error;
});
export const saveSecurity = (p: SecurityPolicy) => runQueued('konto', async () => {
  const { error } = await sb().from('org_settings').update({ security: securityToRow(p) }).eq('org_id', cs.orgId);
  if (error) throw error;
});

// ---------- Stillgelegte Firma (7d) ----------
async function loadBlocked(): Promise<BlockedOrg[]> {
  const { data, error } = await sb().rpc('my_blocked_orgs');
  if (error) return [];   // Funktion fehlt/Netz: wie bisher ohne Hinweis weiter
  return ((data ?? []) as { org_id: string; name: string; deactivated_at: string }[]).map((r) => ({ id: r.org_id, name: r.name, at: r.deactivated_at }));
}

/** Läuft die angemeldete Person in einer Firma, die der Betreiber inzwischen stillgelegt hat? Dann sofort der Sperrhinweis (alle 30 s und beim Zurückkehren ins Fenster). */
export async function checkBlocked() {
  if (cs.phase !== 'ready' || !cs.orgId) return;
  let blocked: BlockedOrg[];
  try { blocked = await loadBlocked(); } catch { return; }
  if (!isBlocked(cs.orgId, blocked)) return;
  await stopLive().catch(() => undefined);
  setActiveOrg(null);
  set({ phase: 'blocked', blocked, orgId: null });
}
let watching = false;
function startBlockedWatch() {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  window.setInterval(() => { void checkBlocked(); }, 30_000);
  window.addEventListener('focus', () => { void checkBlocked(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void checkBlocked(); });
}

/** „Firma wechseln“ vom Sperrhinweis aus: nur zu aktiven Firmen */
export async function leaveBlockedOrg() {
  const targets = switchTargets(cs.orgs, cs.blocked);
  try { localStorage.removeItem(LAST_ORG); } catch { /* privat */ }
  if (targets.length === 1) { await selectOrg(targets[0].id, false); return; }
  set({ phase: targets.length ? 'chooseOrg' : 'noOrg', orgs: targets, notice: '' });
}

// ---------- Betreiber ----------
export const operatorSetOrgStatus = (orgId: string, action: 'deactivate' | 'reactivate', reason: string) =>
  api<{ ok: true }>('/api/operator/orgs', { orgId, action, reason }, 'PATCH');
export interface OperatorOrg { id: string; name: string; slug: string; active: boolean; createdAt: string; setupAt: string | null; industry: string | null; demoData: boolean; members: number; host: string; deactivatedAt?: string | null; deactivatedReason?: string | null }
export const operatorOrgs = () => api<{ orgs: OperatorOrg[] }>('/api/operator/orgs');
