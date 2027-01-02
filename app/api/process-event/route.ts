// Prozess-Ereignisse (AP D3b): Der Browser meldet den Schritt eines Prüfauftrags, der App-Server ruft den Betreiber-Webhook.
//   POST /api/process-event { orgId, event, auftrag }  →  { sent }   (angemeldet, Mitglied, „Begrenzt bearbeiten“ oder höher)
// Adresse und Geheimnis stehen ausschließlich in .env.local (PROCESS_WEBHOOK_URL, PROCESS_WEBHOOK_SECRET) und werden nie
// aus der Anfrage übernommen. Ohne beide Werte: { sent: false }. Inhalte werden nicht protokolliert.
import { AI_ERROR, AI_SECRET_HEADER } from '../../../src/lib/aiProxyLogic';
import { PROCESS_MAX_BYTES, isProcessEvent, processConfig, processForwardBody } from '../../../src/lib/processEventLogic';
import { requireFeatures } from '../../../src/lib/server/features';
import { HttpError, caller, json, str, throttle, userClient } from '../../../src/lib/server/supa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const DOWN = 'Prozess-Webhook nicht erreichbar.';

export async function POST(req: Request) {
  try {
    const c = await caller(req);
    throttle(`event:${c.user.id}`, 600);   // viele Prüfaufträge können kurz hintereinander angelegt werden (Wareneingang, Tablet)
    if (Number(req.headers.get('content-length') ?? 0) > PROCESS_MAX_BYTES) throw new HttpError(413, AI_ERROR.size);
    const raw = await req.text();
    if (Buffer.byteLength(raw) > PROCESS_MAX_BYTES) throw new HttpError(413, AI_ERROR.size);
    let body: { orgId?: unknown; event?: unknown; auftrag?: unknown } | null;
    try { body = JSON.parse(raw); } catch { throw new HttpError(400, AI_ERROR.invalid); }
    const orgId = str(body?.orgId, 40), event = str(body?.event, 60), order = body?.auftrag;
    if (!orgId || !isProcessEvent(event) || !order || typeof order !== 'object' || Array.isArray(order)) throw new HttpError(400, AI_ERROR.invalid);

    const db = userClient(c.token);
    const { data: allowed, error } = await db.rpc('can_report', { p_org: orgId });
    if (error || allowed !== true) throw new HttpError(403, 'Für diese Aktion fehlt das Recht.');
    await requireFeatures(db, orgId, ['pruef']);   // Modul an (7a)

    const cfg = processConfig(process.env);
    if (!cfg) return json({ sent: false });
    const { data: by } = await db.rpc('actor_name', { p_org: orgId });   // der Name kommt aus der Datenbank, nicht vom Browser
    const res = await fetch(cfg.url, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10_000),
      headers: { 'Content-Type': 'application/json', [AI_SECRET_HEADER]: cfg.secret },
      body: JSON.stringify(processForwardBody(event, orgId, typeof by === 'string' ? by : '', order as Record<string, unknown>)),
    });
    if (!res.ok) { console.error('[event]', `Webhook HTTP ${res.status}`); throw new HttpError(502, DOWN); }
    return json({ sent: true });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error('[event]', e instanceof Error ? e.name : 'Fehler');
    return json({ error: DOWN }, 502);
  }
}
