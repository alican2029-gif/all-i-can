// Nur für Server-Routen (app/api/**): Supabase mit service_role (umgeht RLS – deshalb prüft jede Route selbst,
// wer anruft). Die Schlüssel stehen in .env.local ohne NEXT_PUBLIC_-Präfix und gelangen nie in den Browser.
import { publicMessage } from './errorLogic';
import { BAD_BODY_MESSAGE, parseJsonObject } from '../jsonBodyLogic';
import { UNKNOWN_IP, ipConfigFromEnv, ipLimit, resolveClientIp } from '../clientIpLogic';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

if (typeof window !== 'undefined') throw new Error('src/lib/server/supa.ts darf nur auf dem Server laufen');

const env = (k: string) => (process.env[k] ?? '').trim();
const url = () => (env('SUPABASE_URL') || env('NEXT_PUBLIC_SUPABASE_URL')).replace(/\/+$/, '');
const publicKey = () => env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY') || env('NEXT_PUBLIC_SUPABASE_ANON_KEY');
const secretKey = () => env('SUPABASE_SECRET_KEY') || env('SUPABASE_SERVICE_ROLE_KEY');

export const serverReady = () => !!(url() && publicKey() && secretKey());
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;

/** Client mit service_role (Betreiber-Rechte) */
export const adminClient = (): SupabaseClient => createClient(url(), secretKey(), opts);
/** Client im Namen der anrufenden Person – RLS und Trigger prüfen wie im Browser */
export const userClient = (accessToken: string): SupabaseClient =>
  createClient(url(), publicKey(), { ...opts, global: { headers: { Authorization: `Bearer ${accessToken}` } } });
/** Client ohne Anmeldung (z. B. Passwort prüfen) */
export const anonClient = (): SupabaseClient => createClient(url(), publicKey(), opts);

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export function fail(e: unknown) {
  if (e instanceof HttpError) { console.error(`[api] ${e.status}`, e.message); return json({ error: e.message }, e.status); }
  const raw = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  console.error('[api]', raw);                                   // Einzelheiten nur ins Server-Protokoll
  const p = publicMessage(e);
  return json({ error: p.message }, p.userFacing ? 400 : 500);   // nach außen nie Datenbank- oder Systemtexte (H3)
}

/** HttpError aus einem Datenbank-/Auth-Fehler: Einzelheiten ins Protokoll, nach außen nur die freigegebene Meldung */
export function dbError(e: unknown, prefix = ''): HttpError {
  const raw = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  console.error('[api] db', raw);
  const p = publicMessage(e);
  return new HttpError(p.userFacing ? 400 : 500, `${prefix}${p.message}`);
}

export interface Caller { user: User; token: string; amr: { method: string; timestamp: number }[] }
/** Anrufende Person aus dem Bearer-Token (von Supabase geprüft) */
export async function caller(req: Request): Promise<Caller> {
  if (!serverReady()) throw new HttpError(503, 'Supabase ist auf dem Server nicht eingerichtet (.env.local).');
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'Nicht angemeldet.');
  const { data, error } = await adminClient().auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'Sitzung abgelaufen – bitte neu anmelden.');
  let amr: Caller['amr'] = [];
  try { amr = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).amr ?? []; } catch { /* ohne amr */ }
  return { user: data.user, token, amr };
}

/** Betreiber = Benutzer-ID in OPERATOR_USER_IDS (kommagetrennt) */
export const isOperator = (userId: string) => env('OPERATOR_USER_IDS').split(',').map((x) => x.trim()).filter(Boolean).includes(userId);

export async function readJson<T>(req: Request): Promise<T> {
  const b = await parseJsonObject(req);   // nur ein JSON-Objekt; null, Array, Text, Zahl, leer → 400 (QA-Lauf 1, F2)
  if (!b) throw new HttpError(400, BAD_BODY_MESSAGE);
  return b as T;
}
export const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Einfache Bremse je Schlüssel (pro Server-Prozess): höchstens n Aufrufe je Minute */
const hits = new Map<string, number[]>();
export function throttle(key: string, n: number) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < 60000);
  if (list.length >= n) throw new HttpError(429, 'Zu viele Anfragen – bitte kurz warten.');
  list.push(now); hits.set(key, list);
  if (hits.size > 5000) hits.clear();
}

/** Echte Client-Adresse hinter dem Reverse-Proxy (nur über CLIENT_IP_HEADER bzw. TRUSTED_PROXY_HOPS, sonst „unbekannt“; siehe clientIpLogic.ts) */
let warned = false;
export function clientIp(req: Request): string {
  const cfg = ipConfigFromEnv(process.env);
  if (!cfg.header && !cfg.hops && process.env.NODE_ENV === 'production' && !warned) {
    warned = true;
    console.warn('[api] CLIENT_IP_HEADER bzw. TRUSTED_PROXY_HOPS nicht gesetzt: Bremsen je Adresse arbeiten mit einem gemeinsamen Eimer (höhere Grenzen). Hinter einem Reverse-Proxy bitte einstellen (docs/BETRIEB.md).');
  }
  return resolveClientIp((n) => req.headers.get(n), cfg);
}
/** Bremse je Client-Adresse; bei unbekannter Adresse gelten höhere Grenzen, damit nicht ein Gerät das ganze Werk aussperrt */
export function throttleIp(prefix: string, req: Request, n: number): string {
  const ip = clientIp(req);
  throttle(`${prefix}:${ip}`, ipLimit(ip, n));
  return ip;
}
export { UNKNOWN_IP };

/** Strengste Passwortregel aller aktiven Firmen der Person */
export async function strictestPolicy(userId: string): Promise<{ minPw: number; requireMixed: boolean }> {
  const a = adminClient();
  const { data: ms } = await a.from('memberships').select('org_id').eq('user_id', userId).eq('active', true);
  const ids = (ms ?? []).map((m: { org_id: string }) => m.org_id);
  if (!ids.length) return { minPw: 8, requireMixed: true };
  const { data } = await a.from('org_settings').select('security').in('org_id', ids);
  return (data ?? []).reduce((acc: { minPw: number; requireMixed: boolean }, r: { security: { minPw?: number; requireMixed?: boolean } }) =>
    ({ minPw: Math.max(acc.minPw, r.security?.minPw ?? 8), requireMixed: acc.requireMixed || !!r.security?.requireMixed }), { minPw: 8, requireMixed: false });
}
export function pwProblems(pw: string, pol: { minPw: number; requireMixed: boolean }): string[] {
  const out: string[] = [];
  if (pw.length < pol.minPw) out.push(`mindestens ${pol.minPw} Zeichen`);
  if (pol.requireMixed && !(/[a-zäöü]/.test(pw) && /[A-ZÄÖÜ]/.test(pw) && /\d/.test(pw))) out.push('Groß- und Kleinbuchstaben sowie eine Ziffer');
  if (pw.length > 72) out.push('höchstens 72 Zeichen');
  return out;
}
