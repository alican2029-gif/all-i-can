// Täglicher Wartungslauf (AP H4). Auslösen mit n8n (n8n/ALL-I-CAN_Wartung_n8n.json) ODER einem einfachen Linux-Cronjob:
//   curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" -H "Content-Type: application/json" -d '{"action":"daily"}' https://<app>/api/maintenance
// Aktion `daily`:
//   1. Anlagen-KI-Protokoll: Frage und Antwort älter als 90 Tage werden je Firma geschwärzt (`asset_ai_log_expire`; Zähler und Kennzahlen bleiben).
//      Alle Firmen, auch stillgelegte – die Datensparsamkeit gilt weiter.
//   2. Abgelaufene Live-Sitzungen beenden (`live_sessions_close_expired` ohne Firma).
// Ein Fehler bei einer Firma bricht den Lauf für die übrigen nicht ab. Die Antwort enthält nur Zähler; Einzelheiten stehen im Server-Protokoll.
// Nur mit Authorization: Bearer <CRON_SECRET>. Variablen nur auf dem Server: CRON_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, optional AI_LOG_RETENTION_DAYS (nie unter 30).
import { cronAuthorized } from '../../../src/lib/server/cronAuth';
import { parseJsonObject } from '../../../src/lib/jsonBodyLogic';
import { emptyTotals, retentionCutoff, retentionDays } from '../../../src/lib/maintenanceLogic';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const env = (k: string) => (process.env[k] ?? '').trim();
const NO_STORE = { 'Cache-Control': 'no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function supa<T>(path: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<T> {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  const r = await fetch(`${env('SUPABASE_URL').replace(/\/+$/, '')}/rest/v1/${path}`, {
    method: init.method, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body), signal: AbortSignal.timeout(20_000), cache: 'no-store',
  });
  if (!r.ok) throw new Error(`${path.split('?')[0]}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

export async function POST(req: Request): Promise<Response> {
  if (!cronAuthorized(req)) return Response.json({ error: 'Nicht berechtigt' }, { status: 401, headers: NO_STORE });
  if (!env('SUPABASE_URL') || !env('SUPABASE_SERVICE_ROLE_KEY')) return Response.json({ error: 'Supabase ist nicht angebunden.' }, { status: 501, headers: NO_STORE });
  const parsed = await parseJsonObject(req);
  if (!parsed) return Response.json({ error: 'Kein gültiges JSON-Objekt' }, { status: 400, headers: NO_STORE });
  const body = parsed as { action?: unknown };
  if (body.action !== 'daily') return Response.json({ error: 'Unbekannte Aktion (daily)' }, { status: 400, headers: NO_STORE });

  const t = emptyTotals();
  const fail = (what: string, e: unknown) => { t.fehler += 1; console.error(`[maintenance] ${what}:`, e instanceof Error ? e.message : 'Fehler'); };

  // 1. KI-Protokoll je Firma
  const before = retentionCutoff(new Date(), retentionDays(env('AI_LOG_RETENTION_DAYS')));
  let orgs: string[] = [];
  try { orgs = (await supa<{ id: string }[]>('organizations?select=id&order=id&limit=5000', { method: 'GET' })).map((o) => o.id).filter((id) => UUID.test(id)); } catch (e) { fail('Firmenliste', e); }
  for (const id of orgs) {
    try {
      const n = await supa<number>('rpc/asset_ai_log_expire', { method: 'POST', body: { p_org: id, p_before: before } });
      t.firmen += 1; t.geschwaerzt += typeof n === 'number' ? n : 0;
    } catch (e) { fail('KI-Protokoll einer Firma', e); }
  }

  // 2. abgelaufene Live-Sitzungen (je Aufruf höchstens 100; wiederholen, solange voll)
  for (let i = 0; i < 5; i += 1) {
    try {
      const n = await supa<number>('rpc/live_sessions_close_expired', { method: 'POST', body: {} });
      const c = typeof n === 'number' ? n : 0;
      t.live_geschlossen += c;
      if (c < 100) break;
    } catch (e) { fail('Live-Sitzungen', e); break; }
  }
  return Response.json(t, { status: 200, headers: NO_STORE });
}
