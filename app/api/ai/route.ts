// KI-Zugang (AP D3a): Der Browser spricht nur mit dieser Route, nie direkt mit n8n.
//   GET  /api/ai                        → { configured }            (angemeldet)
//   POST /api/ai { orgId, action, … }   → Antwort des n8n-Workflows  (angemeldet, Mitglied, Recht je Aktion)
// Adresse und Geheimnis stehen ausschließlich in .env.local (N8N_AI_WEBHOOK_URL, N8N_AI_WEBHOOK_SECRET) und
// werden nie aus der Anfrage übernommen. Inhalte werden nicht protokolliert, Fehler nach außen sind neutral.
import { AI_ERROR, AI_SECRET_HEADER, aiConfig, aiForwardBody, aiMaxBytes, aiRight, aiTimeoutMs, importTooLong, scanInvalid } from '../../../src/lib/aiProxyLogic';
import { parseJson } from '../../../src/lib/aiPromptLogic';
import { redactScanAnswer } from '../../../src/lib/scanRedact';
import { checkGroupAnswer } from '../../../src/lib/liveAiLogic';
import { runAssetChat } from '../../../src/lib/server/assetChat';
import { liveGroupInput } from '../../../src/lib/server/liveGroup';
import { aiActionFeatures } from '../../../src/lib/featureLogic';
import { requireFeatures } from '../../../src/lib/server/features';
import { HttpError, adminClient, caller, json, str, throttle, userClient } from '../../../src/lib/server/supa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 100;

function fail(e: unknown) {
  if (e instanceof HttpError) return json({ error: e.message }, e.status);
  const name = e instanceof Error ? e.name : 'Fehler';
  console.error('[ai]', name);
  return json({ error: name === 'TimeoutError' ? AI_ERROR.timeout : AI_ERROR.down }, 502);
}

export async function GET(req: Request) {
  try {
    await caller(req);
    return json({ configured: !!aiConfig(process.env) });
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  try {
    const c = await caller(req);
    throttle(`ai:${c.user.id}`, 30);
    if (Number(req.headers.get('content-length') ?? 0) > aiMaxBytes('drawing_dimensions')) throw new HttpError(413, AI_ERROR.size);
    const raw = await req.text();
    const bytes = Buffer.byteLength(raw);
    if (bytes > aiMaxBytes('drawing_dimensions')) throw new HttpError(413, AI_ERROR.size);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch { throw new HttpError(400, AI_ERROR.invalid); }
    const action = str(body?.action, 40), orgId = str(body?.orgId, 40);
    const right = aiRight(action);
    if (!right) throw new HttpError(400, AI_ERROR.action);
    if (bytes > aiMaxBytes(action)) throw new HttpError(413, AI_ERROR.size);
    if (!orgId) throw new HttpError(400, AI_ERROR.invalid);

    // Rechte prüft die Datenbank im Namen der anrufenden Person (Mitgliedschaft, Stufe; Tablet nur mit angemeldetem Werker)
    const { data: allowed, error } = await userClient(c.token).rpc(right, { p_org: orgId });
    if (error || allowed !== true) throw new HttpError(403, AI_ERROR.right);
    // Modul der Aktion muss für die Firma an sein (7a); die Meldung verrät nichts über Rechte, da das Recht vorher geprüft wurde
    await requireFeatures(userClient(c.token), orgId, aiActionFeatures(action));
    if (importTooLong(action, body)) throw new HttpError(413, AI_ERROR.size);
    if (scanInvalid(action, body)) throw new HttpError(413, AI_ERROR.scan);

    // Anlagen-KI (D8b): Auszug, Sperre und Qualifikation holt der Server selbst; fällt die KI aus, gibt es die feste Meldung (HTTP 200)
    if (action === 'asset_chat') {
      return json(await runAssetChat(userClient(c.token), adminClient(), orgId, body, 'n8n', async (forward) => {
        const cfg = aiConfig(process.env);
        if (!cfg) return null;
        const res = await fetch(cfg.url, {
          method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(aiTimeoutMs(action)),
          headers: { 'Content-Type': 'application/json', [AI_SECRET_HEADER]: cfg.secret },
          body: JSON.stringify(aiForwardBody(action, forward)),
        });
        if (!res.ok) { console.error('[ai]', action, `n8n HTTP ${res.status}`); return null; }
        return parseJson(await res.text());
      }));
    }

    // Live-Inhalte (D5): Karten, Firmenschalter und Bestätigung prüft der Server; Kartendaten aus der Anfrage zählen nicht
    const live = action === 'live_group' ? await liveGroupInput(userClient(c.token), orgId, body) : null;

    const cfg = aiConfig(process.env);
    if (!cfg) throw new HttpError(503, AI_ERROR.off);
    const res = await fetch(cfg.url, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(aiTimeoutMs(action)),
      headers: { 'Content-Type': 'application/json', [AI_SECRET_HEADER]: cfg.secret },
      body: JSON.stringify(aiForwardBody(action, live?.forward ?? body)),
    });
    if (!res.ok) { console.error('[ai]', action, `n8n HTTP ${res.status}`); throw new HttpError(502, AI_ERROR.down); }
    const text = await res.text();
    if (!text) throw new HttpError(502, AI_ERROR.down);
    let answer: unknown;
    try { answer = JSON.parse(text); } catch { return live ? json({ groups: [] }) : json(action === 'import_scan' ? redactScanAnswer({ text }) : { text: text.slice(0, 20_000) }); }
    if (action === 'import_scan') return json(redactScanAnswer(answer));   // Nachschwärzung von Namen (D7b-Härtung)
    return json(live ? { groups: checkGroupAnswer(answer, live.ids) } : answer);
  } catch (e) { return fail(e); }
}
