// Server-Lauf der Benachrichtigungen (AP 5j) – aufgerufen von n8n (Ablauf n8n/ALL-I-CAN_Benachrichtigungen_n8n.json, alle 15 min).
// Die Mail verschickt n8n über den eigenen SMTP-Server; diese Route liefert nur die Inhalte und nimmt das Ergebnis entgegen.
//   POST /api/notify  { "action": "run" }                                → fällige Erinnerungen anlegen (alle Firmen) + offene Mails liefern
//   POST /api/notify  { "action": "mark", "results": [{ id, ok, error }] } → Ergebnis des Versands zurückmelden
// Nur mit  Authorization: Bearer <CRON_SECRET>. Umgebungsvariablen nur auf dem Server: CRON_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
// NEXT_PUBLIC_APP_URL (für den Link in der Mail). Keine weiteren Dienste.
import { timingSafeEqual } from 'node:crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const env = (k: string) => (process.env[k] ?? '').trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NO_STORE = { 'Cache-Control': 'no-store' };

function authorized(req: Request): boolean {
  const secret = env('CRON_SECRET');
  if (secret.length < 24) return false;
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${env('SUPABASE_URL').replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args), signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`Supabase ${fn}: ${r.status}`);
  return r.json() as Promise<T>;
}
interface MailRow { id: string; org_name: string; to_email: string; to_name: string; subject: string; text: string; link: string }

export async function POST(req: Request): Promise<Response> {
  if (!authorized(req)) return Response.json({ error: 'Nicht berechtigt' }, { status: 401 });
  if (!env('SUPABASE_URL') || !env('SUPABASE_SERVICE_ROLE_KEY')) return Response.json({ error: 'Supabase ist nicht angebunden (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY).' }, { status: 501 });
  let body: { action?: unknown; results?: unknown; limit?: unknown };
  try { body = await req.json(); } catch { return Response.json({ error: 'Kein gültiges JSON' }, { status: 400 }); }
  try {
    if (body.action === 'run') {
      const run = await rpc<{ neu: number }>('notify_run', {});
      const limit = typeof body.limit === 'number' ? Math.max(1, Math.min(500, Math.round(body.limit))) : 100;
      const app = (env('NEXT_PUBLIC_APP_URL') || '').replace(/\/+$/, '');
      const rows = await rpc<MailRow[]>('notify_mail_due', { p_limit: limit });
      const mails = rows.map((m) => ({
        id: m.id, to: m.to_email, name: m.to_name, subject: m.subject,
        text: `${m.text}${app && m.link ? `\n\nÖffnen: ${app}/#${m.link}` : ''}\n\n– Automatische Nachricht von ALL I CAN. Antworten auf diese Mail werden nicht gelesen.`,
      }));
      return Response.json({ neu: run.neu, mails }, { headers: NO_STORE });
    }
    if (body.action === 'mark') {
      const list = Array.isArray(body.results) ? body.results.slice(0, 500) : [];
      const out: { id: string; status: string }[] = [];
      for (const x of list) {
        const o = (x ?? {}) as Record<string, unknown>;
        if (typeof o.id !== 'string' || !UUID.test(o.id)) continue;
        const ok = o.ok === true;
        const status = await rpc<string>('notify_mail_mark', { p_id: o.id, p_ok: ok, p_error: ok ? '' : String(o.error ?? 'Fehler').slice(0, 300) });
        out.push({ id: o.id, status });
      }
      return Response.json({ gemeldet: out.length, results: out }, { headers: NO_STORE });
    }
    return Response.json({ error: 'Unbekannte Aktion (run | mark)' }, { status: 400 });
  } catch (e) {
    console.error('[api/notify]', (e as Error).message);
    return Response.json({ error: 'Server-Lauf fehlgeschlagen (Einzelheiten im Server-Protokoll).' }, { status: 502, headers: NO_STORE });
  }
}
