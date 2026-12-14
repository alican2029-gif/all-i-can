// Weiterleitung der App an die lokale KI (Ollama) auf demselben Rechner wie der App-Server.
// Der Browser spricht nur mit der App (gleiche Adresse) – keine CORS-Probleme, und auch Handys im WLAN (npm run handy)
// nutzen die KI des Rechners. Erlaubt sind nur „tags“ und „chat“.
// Zugang wie bei /api/ai (AP D4b): Anmeldung, Firma (Kopfzeile x-allican-org) und mindestens „Bearbeiten“.
import { AI_ERROR, OLLAMA_MAX_BYTES, OLLAMA_RIGHT, OLLAMA_TIMEOUT_MS, ORG_HEADER } from '../../../../src/lib/aiProxyLogic';
import { HttpError, caller, json, str, throttle, userClient } from '../../../../src/lib/server/supa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 200;

const host = () => (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/+$/, '').replace(/^(?!https?:\/\/)/, 'http://');

async function forward(req: Request, name: string) {
  try {
    if (name !== 'tags' && name !== 'chat') throw new HttpError(404, 'Nicht erlaubt');
    if (req.method !== (name === 'chat' ? 'POST' : 'GET')) throw new HttpError(405, 'Nicht erlaubt');
    const c = await caller(req);
    throttle(`ollama:${c.user.id}`, 30);
    const orgId = str(req.headers.get(ORG_HEADER), 40);
    if (!orgId) throw new HttpError(403, AI_ERROR.right);
    const { data: allowed, error } = await userClient(c.token).rpc(OLLAMA_RIGHT, { p_org: orgId });
    if (error || allowed !== true) throw new HttpError(403, AI_ERROR.right);

    const init: RequestInit = { method: req.method, headers: { 'Content-Type': 'application/json' }, redirect: 'error', cache: 'no-store' };
    if (name === 'chat') {
      if (Number(req.headers.get('content-length') ?? 0) > OLLAMA_MAX_BYTES) throw new HttpError(413, AI_ERROR.size);
      const raw = await req.text();
      if (Buffer.byteLength(raw) > OLLAMA_MAX_BYTES) throw new HttpError(413, AI_ERROR.size);
      let body: Record<string, unknown>;
      try { body = JSON.parse(raw) as Record<string, unknown>; } catch { throw new HttpError(400, AI_ERROR.invalid); }
      // Nur die Felder weitergeben, die die App braucht
      init.body = JSON.stringify({ model: body.model, messages: body.messages, stream: false, format: body.format, options: body.options, keep_alive: body.keep_alive });
    }
    const r = await fetch(`${host()}/api/${name}`, { ...init, signal: AbortSignal.timeout(name === 'chat' ? OLLAMA_TIMEOUT_MS : 10_000) });
    return new Response(await r.text(), { status: r.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    const timeout = e instanceof Error && e.name === 'TimeoutError';
    console.error('[ollama]', e instanceof Error ? e.name : 'Fehler');
    return timeout
      ? json({ error: 'Die lokale KI hat nicht rechtzeitig geantwortet (beim ersten Lauf nach dem Start bitte erneut versuchen).' }, 504)
      : json({ error: 'Ollama ist nicht erreichbar. Läuft die Ollama-App auf dem Rechner des App-Servers?' }, 502);
  }
}

export async function GET(req: Request, ctx: { params: Promise<{ name: string }> }) { return forward(req, (await ctx.params).name); }
export async function POST(req: Request, ctx: { params: Promise<{ name: string }> }) { return forward(req, (await ctx.params).name); }
