// Weiterleitung der App an die lokale KI (Ollama) auf demselben Rechner wie der App-Server.
// Der Browser spricht nur mit der App (gleiche Adresse) – keine CORS-Probleme, und auch Handys im WLAN (npm run handy)
// nutzen die KI des Rechners. Erlaubt sind nur „tags“ und „chat“.
// Zugang wie bei /api/ai (AP D4b): Anmeldung, Firma (Kopfzeile x-allican-org) und Recht je Aktion (aiRight).
// Der Prompt entsteht hier aus Aktion und Daten; fertige Nachrichten aus dem Browser werden nie weitergereicht.
import { buildOllamaRequest, canOllama, parseJson } from '../../../../src/lib/aiPromptLogic';
import { checkGroupAnswer } from '../../../../src/lib/liveAiLogic';
import { redactScanAnswer } from '../../../../src/lib/scanRedact';
import { liveGroupInput } from '../../../../src/lib/server/liveGroup';
import { runAssetChat } from '../../../../src/lib/server/assetChat';
import { AI_ERROR, OLLAMA_MAX_BYTES, OLLAMA_NO_VISION, OLLAMA_TAGS_RIGHT, ollamaMaxBytes, scanInvalid, OLLAMA_TIMEOUT_MS, ORG_HEADER, aiForwardBody, aiRight, importTooLong, type AiRight } from '../../../../src/lib/aiProxyLogic';
import { aiActionFeatures } from '../../../../src/lib/featureLogic';
import { requireFeatures } from '../../../../src/lib/server/features';
import { HttpError, adminClient, caller, json, str, throttle, userClient } from '../../../../src/lib/server/supa';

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

    let right: AiRight = OLLAMA_TAGS_RIGHT;
    let body: Record<string, unknown> = {};
    let action = '';
    if (name === 'chat') {
      // Bilder (import_scan) brauchen eine größere Grenze als Text; vorab gilt die größte, danach die der Aktion
      const most = ollamaMaxBytes('import_scan');
      if (Number(req.headers.get('content-length') ?? 0) > most) throw new HttpError(413, AI_ERROR.size);
      const raw = await req.text();
      if (Buffer.byteLength(raw) > most) throw new HttpError(413, AI_ERROR.size);
      try { body = JSON.parse(raw) as Record<string, unknown>; } catch { throw new HttpError(Buffer.byteLength(raw) > OLLAMA_MAX_BYTES ? 413 : 400, Buffer.byteLength(raw) > OLLAMA_MAX_BYTES ? AI_ERROR.size : AI_ERROR.invalid); }
      action = str(body?.action, 40);
      if (Buffer.byteLength(raw) > ollamaMaxBytes(action)) throw new HttpError(413, AI_ERROR.size);
      const needed = canOllama(action) ? aiRight(action) : null;
      if (!needed) throw new HttpError(400, AI_ERROR.action);
      right = needed;
    }
    const { data: allowed, error } = await userClient(c.token).rpc(right, { p_org: orgId });
    if (error || allowed !== true) throw new HttpError(403, AI_ERROR.right);
    if (name === 'chat') await requireFeatures(userClient(c.token), orgId, aiActionFeatures(action));   // Modul der Aktion an (7a)
    if (name === 'chat' && importTooLong(action, body)) throw new HttpError(413, AI_ERROR.size);
    if (name === 'chat' && scanInvalid(action, body)) throw new HttpError(413, AI_ERROR.scan);
    // Fotos und Scans: nur mit einem Modell, das Bilder lesen kann – sonst klare Meldung statt eines kryptischen Fehlers
    if (action === 'import_scan') {
      const model = str(body.model, 100);
      const info = await fetch(`${host()}/api/show`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }), redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10_000) });
      const caps = info.ok ? ((await info.json()) as { capabilities?: string[] }).capabilities : undefined;
      if (!Array.isArray(caps) || !caps.includes('vision')) throw new HttpError(422, OLLAMA_NO_VISION(model));
    }

    // Anlagen-KI (D8b): Auszug, Sperre und Qualifikation holt der Server selbst; fällt Ollama aus, gibt es die feste Meldung (HTTP 200)
    if (name === 'chat' && action === 'asset_chat') {
      const model = str(body.model, 100);
      return json(await runAssetChat(userClient(c.token), adminClient(), orgId, body, 'ollama', async (forward) => {
        const r = await fetch(`${host()}/api/chat`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
          body: JSON.stringify(buildOllamaRequest(aiForwardBody(action, forward), model)),
        });
        if (!r.ok) return null;
        return parseJson(((await r.json()) as { message?: { content?: string } }).message?.content ?? '');
      }));
    }

    const init: RequestInit = { method: req.method, headers: { 'Content-Type': 'application/json' }, redirect: 'error', cache: 'no-store' };
    // Live-Inhalte (D5): Karten, Firmenschalter und Bestätigung prüft der Server; Kartendaten aus der Anfrage zählen nicht
    const live = action === 'live_group' ? await liveGroupInput(userClient(c.token), orgId, body) : null;
    if (name === 'chat') init.body = JSON.stringify(buildOllamaRequest(aiForwardBody(action, live?.forward ?? body), str(body.model, 100)));
    const r = await fetch(`${host()}/api/${name}`, { ...init, signal: AbortSignal.timeout(name === 'chat' ? OLLAMA_TIMEOUT_MS : 10_000) });
    if (live) {
      if (!r.ok) throw new HttpError(502, 'Die lokale KI konnte die Anfrage nicht bearbeiten.');
      const j = (await r.json()) as { message?: { content?: string } };
      return json({ groups: checkGroupAnswer(parseJson(j.message?.content ?? ''), live.ids) });
    }
    if (name === 'chat' && action === 'import_scan' && r.ok) {   // Nachschwärzung von Namen (D7b-Härtung)
      const j = (await r.json().catch(() => ({}))) as { message?: Record<string, unknown> };
      return json({ ...j, message: { ...(j.message ?? {}), content: JSON.stringify(redactScanAnswer(parseJson(String(j.message?.content ?? '')))) } });
    }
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
