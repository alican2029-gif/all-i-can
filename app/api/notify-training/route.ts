// Erinnerungen für Schulungen per SMS (Twilio) und E-Mail (Resend).
// Regeln (gleich in App und Datenbank): Pflicht-Qualifikation läuft in ≤ 30 Tagen ab, oder Schulung beginnt in den nächsten 24 Stunden.
//
// Zwei Wege – bewusst getrennt, damit niemand über die App beliebige SMS an beliebige Nummern auslösen kann:
//   POST /api/notify-training   (Knopf in der App)   → nur VORSCHAU: prüft und zählt die Nachrichten, verschickt nichts.
//   GET  /api/notify-training   (täglicher Cron-Lauf) → echter Versand. Nur mit  Authorization: Bearer <CRON_SECRET>.
//        Liest die fälligen Nachrichten selbst aus Supabase (RPC training_due_notifications), verschickt sie und
//        protokolliert jede in training_notifications (kein Doppelversand). ?dry=1 = nur anzeigen.
//
// Umgebungsvariablen (nur auf dem Server, z. B. .env.local – nie in der App, nie ins Repository):
//   CRON_SECRET                                  langes Zufallswort für den Cron-Aufruf
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY      nur serverseitig (umgeht RLS – deshalb nur hier, nie im Browser)
//   RESEND_API_KEY, MAIL_FROM                    E-Mail, z. B. MAIL_FROM="ALL I CAN <schulung@eure-domain.at>"
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM   SMS, Absender im Format +43…
// Fehlt etwas, wird der jeweilige Kanal übersprungen und das in der Antwort gemeldet.
import { timingSafeEqual } from 'node:crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Channel = 'sms' | 'email';
interface Item { key: string; kind: 'ablauf' | 'termin'; channel: Channel; to: string; name: string; subject: string; text: string }

const env = (k: string) => (process.env[k] ?? '').trim();
const mailOk = () => !!(env('RESEND_API_KEY') && env('MAIL_FROM'));
const smsOk = () => !!(env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN') && env('TWILIO_FROM'));
const isE164 = (p: string) => /^\+[1-9]\d{6,14}$/.test(p.replace(/[\s/()-]/g, ''));
const isMail = (m: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

function cleanItems(raw: unknown): Item[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 500).map((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const channel: Channel = o.channel === 'sms' ? 'sms' : 'email';
    return { key: str(o.key, 200), kind: o.kind === 'termin' ? 'termin' : 'ablauf', channel, to: str(o.to, 200).trim(), name: str(o.name, 120), subject: str(o.subject, 200), text: str(o.text, channel === 'sms' ? 320 : 4000) } as Item;
  }).filter((i) => i.key && i.to && i.text);
}
const reasonInvalid = (i: Item) => (i.channel === 'sms' ? (isE164(i.to) ? '' : 'Telefonnummer nicht im Format +43…') : isMail(i.to) ? '' : 'E-Mail-Adresse ungültig');

// ---------- Versand ----------
async function sendSms(to: string, text: string): Promise<void> {
  const sid = env('TWILIO_ACCOUNT_SID');
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${sid}:${env('TWILIO_AUTH_TOKEN')}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: to.replace(/[\s/()-]/g, ''), From: env('TWILIO_FROM'), Body: text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`Twilio ${r.status}`);
}
async function sendMail(to: string, subject: string, text: string): Promise<void> {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env('MAIL_FROM'), to: [to], subject, text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
}
async function supabaseRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${env('SUPABASE_URL').replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args), signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`Supabase ${fn}: ${r.status}`);
  return r.json() as Promise<T>;
}
function authorized(req: Request): boolean {
  const secret = env('CRON_SECRET');
  if (secret.length < 24) return false;
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}
const status = () => ({ email: mailOk() ? 'eingerichtet' : 'nicht eingerichtet (RESEND_API_KEY, MAIL_FROM)', sms: smsOk() ? 'eingerichtet' : 'nicht eingerichtet (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM)' });

/** Knopf in der App: nur Vorschau. Prüft Format und Kanal, verschickt nichts. */
export async function POST(req: Request): Promise<Response> {
  let body: { items?: unknown };
  try { body = await req.json(); } catch { return Response.json({ error: 'Kein gültiges JSON' }, { status: 400 }); }
  const items = cleanItems(body.items);
  const checked = items.map((i) => ({ key: i.key, channel: i.channel, name: i.name, problem: reasonInvalid(i) || ((i.channel === 'sms' ? smsOk() : mailOk()) ? '' : 'Kanal nicht eingerichtet') }));
  return Response.json({
    mode: 'vorschau', count: items.length, sms: items.filter((i) => i.channel === 'sms').length, email: items.filter((i) => i.channel === 'email').length,
    problems: checked.filter((c) => c.problem), dienste: status(),
    note: `${items.length} Nachricht${items.length === 1 ? '' : 'en'} geprüft. Verschickt wird nur beim täglichen Server-Lauf (Cron mit CRON_SECRET) aus der Datenbank – E-Mail: ${status().email}; SMS: ${status().sms}.`,
  }, { headers: { 'Cache-Control': 'no-store' } });
}

/** Täglicher Lauf (Cron): liest fällige Nachrichten aus Supabase, verschickt und protokolliert sie. */
export async function GET(req: Request): Promise<Response> {
  if (!authorized(req)) return Response.json({ error: 'Nicht berechtigt' }, { status: 401 });
  if (!env('SUPABASE_URL') || !env('SUPABASE_SERVICE_ROLE_KEY')) return Response.json({ error: 'Supabase ist noch nicht angebunden (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY). Im Prototyp liegen die Daten im Browser – dort „Jetzt prüfen“ nutzen.', dienste: status() }, { status: 501 });
  const dry = new URL(req.url).searchParams.get('dry') === '1';
  let items: Item[];
  try { items = cleanItems(await supabaseRpc<unknown>('training_due_notifications', {})); } catch (e) { return Response.json({ error: (e as Error).message }, { status: 502 }); }
  const result = { mode: dry ? 'vorschau' : 'versand', gesamt: items.length, gesendet: 0, uebersprungen: [] as { key: string; grund: string }[], fehler: [] as { key: string; grund: string }[] };
  for (const i of items) {
    const bad = reasonInvalid(i) || ((i.channel === 'sms' ? smsOk() : mailOk()) ? '' : 'Kanal nicht eingerichtet');
    if (bad) { result.uebersprungen.push({ key: i.key, grund: bad }); continue; }
    if (dry) continue;
    try {
      if (i.channel === 'sms') await sendSms(i.to, i.text); else await sendMail(i.to, i.subject, i.text);
      await supabaseRpc('training_mark_notified', { p_key: i.key, p_channel: i.channel });
      result.gesendet++;
    } catch (e) { result.fehler.push({ key: i.key, grund: (e as Error).message }); }
  }
  return Response.json({ ...result, dienste: status() }, { headers: { 'Cache-Control': 'no-store' } });
}
