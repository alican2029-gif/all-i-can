// Anmeldung & Benutzerverwaltung.
// Lokaler Prototyp (ohne Supabase): Passwörter nur gesalzen und mehrfach gehasht (SHA-256, 2 000 Runden) – nie im Klartext.
// Mit Supabase (AP 1b, src/lib/db/cloudAuth.ts): Anmeldung über Supabase Auth; die Sitzung hier hält dann nur die
// Benutzer-ID der angemeldeten Person (setCloudSession), Konten kommen aus der Datenbank – Oberfläche und Rechte bleiben gleich.
import { useSyncExternalStore } from 'react';
import { LEVEL_LABEL, LEVEL_ROLE, type AccessLevel, type Company, type Dept, type SecurityPolicy, type User } from '../types';
import { commit, getState, registerUserName } from './store';
import { sha256, uid } from './util';
import { deptLabel, deptTag } from './masterData';
import { applyPlan, planTemplate, type IndustryKey } from './industryTemplates';
import { cloudEnabled } from './db/env';

const SKEY = 'allican.session';
const COLORS = ['#0e7490', '#7c3aed', '#c2410c', '#15803d', '#be185d', '#1d4ed8', '#a16207', '#0f766e'];
export const DEFAULT_SECURITY: SecurityPolicy = { minPw: 8, sessionMin: 60, maxFailed: 5, lockMin: 15, requireMixed: true };
export const DEFAULT_COMPANY: Company = { name: '', site: '', address: '', claim: 'Alles im Blick. Alles geprüft. Alles verbessert.' };

export const hashPw = (pw: string, salt: string) => { let h = `${salt}:${pw}`; for (let i = 0; i < 2000; i++) h = sha256(h + salt); return h; };
/** Anzeigename wie in allen Modulen verwendet: „A. Beispiel (QS)“ */
export const displayName = (u: Pick<User, 'firstName' | 'lastName' | 'position' | 'dept'>) => {
  const tag = u.position.trim() || (u.dept ? deptTag(u.dept) : '');
  return `${u.firstName.trim().charAt(0).toUpperCase()}. ${u.lastName.trim()}${tag ? ` (${tag})` : ''}`;
};
export const fullName = (u: Pick<User, 'firstName' | 'lastName'>) => `${u.firstName} ${u.lastName}`.trim();
export const initials = (u: Pick<User, 'firstName' | 'lastName'> & { short?: string }) => (u.short?.trim() || `${u.firstName.charAt(0)}${u.lastName.charAt(0)}`).toUpperCase();

export function pwProblems(pw: string, pol: SecurityPolicy = getState().security ?? DEFAULT_SECURITY): string[] {
  const out: string[] = [];
  if (pw.length < pol.minPw) out.push(`mindestens ${pol.minPw} Zeichen`);
  if (pol.requireMixed && !(/[a-zäöü]/.test(pw) && /[A-ZÄÖÜ]/.test(pw) && /\d/.test(pw))) out.push('Groß- und Kleinbuchstaben sowie eine Ziffer');
  return out;
}
export const pwStrength = (pw: string) => Math.min(4, [pw.length >= 8, pw.length >= 12, /[a-z]/.test(pw) && /[A-Z]/.test(pw), /\d/.test(pw), /[^A-Za-z0-9]/.test(pw)].filter(Boolean).length - (pw.length < 8 ? 1 : 0));

// ---------- Sitzung ----------
interface Session { uid: string; at: string; last: number; remember: boolean }
let session: Session | null = cloudEnabled ? null : readSession();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
function readSession(): Session | null {
  try { const raw = sessionStorage.getItem(SKEY) ?? localStorage.getItem(SKEY); return raw ? (JSON.parse(raw) as Session) : null; } catch { return null; }
}
function writeSession(s: Session | null) {
  try {
    sessionStorage.removeItem(SKEY); localStorage.removeItem(SKEY);
    if (s) (s.remember ? localStorage : sessionStorage).setItem(SKEY, JSON.stringify(s));
  } catch { /* privat-Modus */ }
}
/** Tablet (AP 5h): angemeldeter Werker bzw. „Tablet …“ statt des Gerätekontos aus dem Speicher */
let override: User | null = null;
export const setUserOverride = (u: User | null) => { override = u; };
export const currentUser = (): User | null => (session ? (override && override.id === session.uid ? override : getState().users?.find((u) => u.id === session!.uid && u.active) ?? null) : null);
export const currentName = () => { const u = currentUser(); return u ? displayName(u) : null; };
registerUserName(currentName);
export function useSession() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => session);
}
export const useCurrentUser = () => { useSession(); return currentUser(); };

/** Setzt Rolle, Abteilung, Stufe und Bereiche der angemeldeten Person in den App-Zustand (ohne Audit-Rauschen). */
export function apply(u: User, text?: string) {
  commit((s) => ({ ...s, role: LEVEL_ROLE[u.level], dept: u.dept || undefined, userLevel: u.level, allowedAreas: u.areas, me: displayName(u) }), text ? { entityType: 'system', entityId: u.id, ref: 'Anmeldung', text } : []);
}

/** Beim App-Start: Sitzung prüfen (abgelaufen? Benutzer deaktiviert?) und Rechte anwenden */
export function restoreSession() {
  if (cloudLogout) return; // Supabase: cloudAuth.restoreCloud
  const u = currentUser();
  const pol = getState().security ?? DEFAULT_SECURITY;
  if (!session) return;
  if (!u || Date.now() - session.last > pol.sessionMin * 60000) { session = null; writeSession(null); emit(); return; }
  const s = getState();
  if (s.userLevel !== u.level || s.role !== LEVEL_ROLE[u.level] || JSON.stringify(s.allowedAreas ?? null) !== JSON.stringify(u.areas)) apply(u);
}

export function touch() {
  if (!session) return;
  const now = Date.now();
  if (now - session.last > 30000) { session = { ...session, last: now }; if (!cloudLogout) writeSession(session); }
}
export function checkTimeout(): boolean {
  if (!session) return false;
  const pol = getState().security ?? DEFAULT_SECURITY;
  if (Date.now() - session.last > pol.sessionMin * 60000) { logout('Automatisch abgemeldet (Inaktivität)'); return true; }
  return false;
}

export function login(id: string, pw: string, remember: boolean): { ok: boolean; msg?: string; mustChange?: boolean } {
  const s = getState();
  const pol = s.security ?? DEFAULT_SECURITY;
  const key = id.trim().toLowerCase();
  const u = s.users.find((x) => x.personalNr.toLowerCase() === key || (x.email && x.email.toLowerCase() === key));
  if (!u) return { ok: false, msg: 'Personalnummer/E-Mail oder Passwort stimmt nicht.' };
  if (!u.active) return { ok: false, msg: 'Dieses Konto ist deaktiviert. Bitte an die Verwaltung wenden.' };
  if (u.lockedUntil && u.lockedUntil > new Date().toISOString()) return { ok: false, msg: `Zu viele Fehlversuche – gesperrt bis ${new Date(u.lockedUntil).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })} Uhr.` };
  if (hashPw(pw, u.salt) !== u.pwHash) {
    const failed = u.failed + 1;
    const lock = failed >= pol.maxFailed ? new Date(Date.now() + pol.lockMin * 60000).toISOString() : null;
    commit((x) => ({ ...x, users: x.users.map((y) => (y.id === u.id ? { ...y, failed: lock ? 0 : failed, lockedUntil: lock } : y)) }), { entityType: 'system', entityId: u.id, ref: 'Anmeldung', text: `Fehlgeschlagene Anmeldung für ${displayName(u)}${lock ? ` – Konto für ${pol.lockMin} min gesperrt` : ` (${failed}/${pol.maxFailed})`}` });
    return { ok: false, msg: lock ? `Konto für ${pol.lockMin} Minuten gesperrt.` : `Personalnummer/E-Mail oder Passwort stimmt nicht. (${pol.maxFailed - failed} Versuche übrig)` };
  }
  session = { uid: u.id, at: new Date().toISOString(), last: Date.now(), remember };
  writeSession(session);
  commit((x) => ({ ...x, users: x.users.map((y) => (y.id === u.id ? { ...y, failed: 0, lockedUntil: null, lastLogin: new Date().toISOString() } : y)) }));
  apply(u, `Anmeldung: ${displayName(u)} – ${LEVEL_LABEL[u.level]}`);
  emit();
  return { ok: true, mustChange: u.mustChange };
}

// ---------- Supabase-Sitzung (AP 1b) ----------
let cloudLogout: ((reason: string) => Promise<void>) | null = null;
/** cloudAuth meldet sich an: Abmelden läuft dann über Supabase (Protokoll serverseitig) */
export const registerCloudLogout = (f: (reason: string) => Promise<void>) => { cloudLogout = f; };
/** Tablet (AP 5h): Abmelden betrifft nur den Werker – das Gerätekonto bleibt angemeldet */
let keepSession: () => boolean = () => false;
export const registerKeepSession = (f: () => boolean) => { keepSession = f; };
/** Angemeldete Person aus Supabase übernehmen (Konto liegt bereits in getState().users) bzw. Sitzung beenden */
export function setCloudSession(u: User | null) {
  if (u) {
    const same = session?.uid === u.id;
    session = { uid: u.id, at: same && session ? session.at : new Date().toISOString(), last: same && session ? session.last : Date.now(), remember: true };
    apply(u);
  } else {
    session = null;
    commit((s) => ({ ...s, userLevel: undefined, allowedAreas: null, role: 'leser' }));
  }
  emit();
}

export function logout(reason = 'Abmeldung') {
  const u = currentUser();
  if (cloudLogout && keepSession()) { if (session) session = { ...session, last: Date.now() }; void cloudLogout(reason); return; }
  if (cloudLogout) { void cloudLogout(reason); session = null; commit((s) => ({ ...s, userLevel: undefined, allowedAreas: null, role: 'leser' })); emit(); return; }
  if (u) commit((s) => s, { entityType: 'system', entityId: u.id, ref: 'Anmeldung', text: `${reason}: ${displayName(u)}` });
  session = null; writeSession(null);
  commit((s) => ({ ...s, userLevel: undefined, allowedAreas: null, role: 'leser' }));
  emit();
}

// ---------- Benutzer anlegen & pflegen ----------
export type UserInput = Pick<User, 'personalNr' | 'firstName' | 'lastName' | 'email' | 'phone' | 'dept' | 'position' | 'site' | 'level' | 'areas'>;
function mkUser(p: UserInput, pw: string, by: string, mustChange: boolean, n: number): User {
  const salt = uid() + uid();
  return { ...p, personalNr: p.personalNr.trim(), firstName: p.firstName.trim(), lastName: p.lastName.trim(), email: p.email.trim(), id: uid(), active: true, salt, pwHash: hashPw(pw, salt), mustChange, createdAt: new Date().toISOString(), createdBy: by, lastLogin: null, failed: 0, lockedUntil: null, color: COLORS[n % COLORS.length] };
}
export function validateUser(p: UserInput, exceptId?: string): string[] {
  const s = getState();
  const out: string[] = [];
  if (!p.firstName.trim() || !p.lastName.trim()) out.push('Vor- und Nachname');
  if (!/^[A-Za-z0-9-]{2,12}$/.test(p.personalNr.trim())) out.push('Personalnummer (2–12 Zeichen, Buchstaben/Ziffern)');
  if (s.users.some((u) => u.id !== exceptId && u.personalNr.toLowerCase() === p.personalNr.trim().toLowerCase())) out.push('Personalnummer ist schon vergeben');
  if (p.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email.trim())) out.push('E-Mail-Adresse ungültig');
  if (p.email.trim() && s.users.some((u) => u.id !== exceptId && u.email.toLowerCase() === p.email.trim().toLowerCase())) out.push('E-Mail ist schon vergeben');
  return out;
}

const DEMO: [string, string, string, Dept | '', string, AccessLevel][] = [
  ['Anna', 'Beispiel', '1002', 'QS', 'QS', 'freigabe'], ['Max', 'Muster', '1003', 'TE', 'Technik', 'bearbeiten'], ['Karin', 'Vorlage', '1004', 'EK', 'Einkauf', 'bearbeiten'],
  ['Markus', 'Probe', '1005', 'WE', 'Wareneingang', 'begrenzt'], ['Andreas', 'Exempel', '1006', '', 'Montage', 'begrenzt'], ['Robert', 'Fiktiv', '1007', '', 'Stanzerei', 'begrenzt'], ['Eva', 'Extern', '9001', '', 'Auditorin extern', 'lesen'],
];
export const DEMO_PW = 'Demo2026!';

export function setupHost(p: Omit<UserInput, 'level' | 'areas'>, pw: string, company: Company, demoTeam: boolean, industry: IndustryKey = 'metall') {
  const host = mkUser({ ...p, level: 'host', areas: null }, pw, 'Ersteinrichtung', false, 0);
  const team = demoTeam ? DEMO.map(([f, l, nr, dept, pos, level], i) => mkUser({ firstName: f, lastName: l, personalNr: nr, email: '', phone: '', dept, position: pos, site: company.site, level, areas: null }, DEMO_PW, displayName(host), false, i + 1)) : [];
  // Branchen-Vorlage (Paket 4a): bei der Ersteinrichtung immer „Angleichen“ – von Beispieldaten benutzte Einträge bleiben aktiv
  const tpl = applyPlan(getState(), planTemplate(getState(), industry, 'angleichen'));
  commit((s) => ({ ...applyPlan(s, planTemplate(s, industry, 'angleichen')).state, users: [host, ...team], company, security: s.security ?? DEFAULT_SECURITY }), [
    { entityType: 'system', entityId: host.id, ref: 'Verwaltung', text: `Ersteinrichtung: Host-Konto ${displayName(host)} (Personalnummer ${host.personalNr}) angelegt${company.name ? `, Unternehmen ${company.name}` : ''}` },
    ...(team.length ? [{ entityType: 'system' as const, entityId: 'users', ref: 'Verwaltung', text: `Beispiel-Team mit ${team.length} Benutzern angelegt (Testpasswort)` }] : []),
    ...tpl.logs,
  ]);
  return login(p.personalNr, pw, false);
}

const by = () => currentName() ?? 'System';
const isAdmin = () => { const u = currentUser(); return !!u && (u.level === 'host' || u.level === 'admin'); };

export const actU = {
  add(p: UserInput, pw: string): User | null {
    if (!isAdmin() || p.level === 'host') return null;
    const s = getState();
    const u = mkUser(p, pw, by(), true, s.users.length);
    commit((x) => ({ ...x, users: [...x.users, u] }), { entityType: 'system', entityId: u.id, ref: 'Verwaltung', text: `Benutzer angelegt: ${fullName(u)} (${u.personalNr}) – ${LEVEL_LABEL[u.level]}${u.areas ? `, Bereiche: ${u.areas.join(', ')}` : ''}` });
    return u;
  },
  update(id: string, p: Partial<UserInput>) {
    const me = currentUser();
    const old = getState().users.find((u) => u.id === id);
    if (!old || !me) return;
    const self = me.id === id;
    if (!isAdmin() && !self) return;
    if (old.level === 'host' && me.level !== 'host') return;
    if (p.level === 'host' || (self && p.level && p.level !== old.level)) return; // Stufe der eigenen Person / Host nicht änderbar
    const L: Record<string, string> = { personalNr: 'Personalnummer', firstName: 'Vorname', lastName: 'Nachname', email: 'E-Mail', phone: 'Telefon', dept: 'Abteilung', position: 'Funktion', site: 'Standort', level: 'Rechte-Stufe', areas: 'Bereiche' };
    const fmt = (k: string, v: unknown) => (k === 'level' ? LEVEL_LABEL[v as AccessLevel] : k === 'dept' ? (v ? deptLabel(v as Dept) : '–') : k === 'areas' ? (v ? (v as string[]).join(', ') : 'alle der Stufe') : String(v ?? '') || '–');
    const lines = (Object.keys(p) as (keyof UserInput)[]).filter((k) => JSON.stringify(old[k]) !== JSON.stringify(p[k])).map((k) => `${fullName(old)} – ${L[k]}: ${fmt(k, old[k])} → ${fmt(k, p[k])}`);
    if (!lines.length) return;
    commit((s) => ({ ...s, users: s.users.map((u) => (u.id === id ? { ...u, ...p } : u)) }), lines.map((text) => ({ entityType: 'system' as const, entityId: id, ref: 'Verwaltung', text })));
    if (self || id === session?.uid) { const nu = getState().users.find((u) => u.id === id); if (nu) apply(nu); }
  },
  setActive(id: string, active: boolean) {
    const u = getState().users.find((x) => x.id === id);
    if (!u || !isAdmin() || u.level === 'host' || u.id === session?.uid) return;
    commit((s) => ({ ...s, users: s.users.map((x) => (x.id === id ? { ...x, active, failed: 0, lockedUntil: null } : x)) }), { entityType: 'system', entityId: id, ref: 'Verwaltung', text: `Benutzer ${fullName(u)} ${active ? 'aktiviert' : 'deaktiviert'}` });
  },
  unlock(id: string) {
    const u = getState().users.find((x) => x.id === id);
    if (!u || !isAdmin()) return;
    commit((s) => ({ ...s, users: s.users.map((x) => (x.id === id ? { ...x, failed: 0, lockedUntil: null } : x)) }), { entityType: 'system', entityId: id, ref: 'Verwaltung', text: `Sperre aufgehoben: ${fullName(u)}` });
  },
  /** Einmal-Passwort vergeben – muss bei der nächsten Anmeldung geändert werden */
  resetPassword(id: string): string | null {
    const u = getState().users.find((x) => x.id === id);
    const me = currentUser();
    if (!u || !me || !isAdmin() || (u.level === 'host' && me.level !== 'host')) return null;
    const tmp = `Start-${Math.random().toString(36).slice(2, 6).toUpperCase()}${Math.floor(10 + Math.random() * 89)}`;
    const salt = uid() + uid();
    commit((s) => ({ ...s, users: s.users.map((x) => (x.id === id ? { ...x, salt, pwHash: hashPw(tmp, salt), mustChange: true, failed: 0, lockedUntil: null } : x)) }), { entityType: 'system', entityId: id, ref: 'Verwaltung', text: `Passwort zurückgesetzt für ${fullName(u)} (Einmal-Passwort, Änderung bei nächster Anmeldung Pflicht)` });
    return tmp;
  },
  changePassword(oldPw: string, newPw: string): string | null {
    const u = currentUser();
    if (!u) return 'Nicht angemeldet.';
    if (hashPw(oldPw, u.salt) !== u.pwHash) return 'Das bisherige Passwort stimmt nicht.';
    const pr = pwProblems(newPw);
    if (pr.length) return 'Neues Passwort braucht: ' + pr.join(', ');
    if (oldPw === newPw) return 'Das neue Passwort muss sich vom alten unterscheiden.';
    const salt = uid() + uid();
    commit((s) => ({ ...s, users: s.users.map((x) => (x.id === u.id ? { ...x, salt, pwHash: hashPw(newPw, salt), mustChange: false } : x)) }), { entityType: 'system', entityId: u.id, ref: 'Verwaltung', text: `Passwort geändert: ${fullName(u)}` });
    emit();
    return null;
  },
  remove(id: string): boolean {
    const u = getState().users.find((x) => x.id === id);
    if (!u || !isAdmin() || u.level === 'host' || u.lastLogin || u.id === session?.uid) return false;
    commit((s) => ({ ...s, users: s.users.filter((x) => x.id !== id) }), { entityType: 'system', entityId: id, ref: 'Verwaltung', text: `Benutzer gelöscht (nie angemeldet): ${fullName(u)} (${u.personalNr})` });
    return true;
  },
  /** Host-Rolle übertragen: der bisherige Host wird Administrator */
  transferHost(id: string, pw: string): string | null {
    const me = currentUser();
    const t = getState().users.find((x) => x.id === id);
    if (!me || me.level !== 'host' || !t || !t.active || t.id === me.id) return 'Nicht möglich.';
    if (hashPw(pw, me.salt) !== me.pwHash) return 'Passwort zur Bestätigung stimmt nicht.';
    commit((s) => ({ ...s, users: s.users.map((x) => (x.id === me.id ? { ...x, level: 'admin' } : x.id === id ? { ...x, level: 'host', areas: null } : x)) }), { entityType: 'system', entityId: id, ref: 'Verwaltung', text: `Host-Rolle übertragen: ${fullName(me)} → ${fullName(t)}` });
    const nu = getState().users.find((x) => x.id === me.id); if (nu) apply(nu);
    return null;
  },
  setCompany(c: Company) {
    const old = getState().company;
    if (!isAdmin() || JSON.stringify(old) === JSON.stringify(c)) return;
    commit((s) => ({ ...s, company: c }), { entityType: 'system', entityId: 'company', ref: 'Verwaltung', text: `Unternehmensdaten geändert: ${c.name || '–'}, ${c.site || '–'}` });
  },
  setSecurity(p: SecurityPolicy) {
    const me = currentUser();
    if (!me || me.level !== 'host') return;
    commit((s) => ({ ...s, security: p }), { entityType: 'system', entityId: 'security', ref: 'Verwaltung', text: `Sicherheitsrichtlinie: Passwort ≥ ${p.minPw} Zeichen${p.requireMixed ? ' (gemischt)' : ''}, Abmeldung nach ${p.sessionMin} min Inaktivität, Sperre nach ${p.maxFailed} Fehlversuchen für ${p.lockMin} min` });
  },
};
