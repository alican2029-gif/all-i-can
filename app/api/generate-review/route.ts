// KI-Bewertung der Managementbewertung (ISO 9001 9.3) über Claude – NUR serverseitig.
//
//   POST /api/generate-review   { orgId, kennzahlen: {...} }   →   { text, model }   (angemeldet, Mitglied, „Bearbeiten“ oder höher)
//
// Ablauf: Das Frontend sammelt die Kennzahlen (src/lib/reviewLogic.ts → aiPayload: nur Zahlen, Fehlerarten, Lieferanten – keine Personen)
// und schickt sie hierher. Die Route prüft und begrenzt die Daten, baut den Auftrag (src/lib/reviewPrompt.ts – dieselbe Datei wie im Browser)
// und ruft die Anthropic Messages API auf. Die Antwort ist IMMER ein Entwurf: übernommen wird sie erst mit „Prüfen & übernehmen“.
//
// Umgebungsvariablen (nur Server, .env.local – nie NEXT_PUBLIC_, nie im Repository):
//   ANTHROPIC_API_KEY   ohne Schlüssel antwortet die Route mit 501 und die App nutzt die eingebauten Regeln
//   REVIEW_MODEL        optional, Standard claude-sonnet-5-5
//
// Kein @anthropic-ai/sdk nötig: ein einfacher fetch auf die Messages API (Netzwerk für npm war hier gesperrt; weniger Abhängigkeiten).
// Mit installiertem SDK ginge dasselbe so:
//   const client = new Anthropic();   // liest ANTHROPIC_API_KEY
//   const msg = await client.messages.create({ model, max_tokens: 1200, system: REVIEW_SYSTEM, messages: [{ role: 'user', content: prompt }] });
//
// Schutz wie bei /api/ai: Anmeldung (401), Mitgliedschaft und Recht über die Datenbank (403), Drosselung je Person, Größenlimit.
import { AI_ERROR, aiRight } from '../../../src/lib/aiProxyLogic';
import { MAX_PAYLOAD, REVIEW_SYSTEM, cleanSummary, reviewUserPrompt, sanitizePayload } from '../../../src/lib/reviewPrompt';
import { requireFeatures } from '../../../src/lib/server/features';
import { HttpError, caller, json, str, throttle, userClient } from '../../../src/lib/server/supa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const env = (k: string) => (process.env[k] ?? '').trim();

/** Wirft 401/403/413/400/501, bevor irgendetwas Geld kostet */
async function gate(req: Request): Promise<{ key: string; kennzahlen: object }> {
  const c = await caller(req);
  throttle(`review:${c.user.id}`, 5);
  if (Number(req.headers.get('content-length') ?? 0) > MAX_PAYLOAD * 2) throw new HttpError(413, 'Kennzahlen zu groß');
  const raw = await req.text();
  if (raw.length > MAX_PAYLOAD) throw new HttpError(413, 'Kennzahlen zu groß');
  let body: { orgId?: unknown; kennzahlen?: unknown } | null;
  try { body = JSON.parse(raw); } catch { throw new HttpError(400, AI_ERROR.invalid); }
  const orgId = str(body?.orgId, 40);
  if (!orgId) throw new HttpError(400, AI_ERROR.invalid);
  const { data: allowed, error } = await userClient(c.token).rpc(aiRight('review_summary')!, { p_org: orgId });
  if (error || allowed !== true) throw new HttpError(403, AI_ERROR.right);
  await requireFeatures(userClient(c.token), orgId, ['managementbewertung']);   // Modul an (7a)
  const key = env('ANTHROPIC_API_KEY');
  if (!key) throw new HttpError(501, 'Server-KI nicht eingerichtet (ANTHROPIC_API_KEY fehlt) – die App verwendet die eingebauten Regeln.');
  const kennzahlen = body?.kennzahlen;
  if (!kennzahlen || typeof kennzahlen !== 'object') throw new HttpError(400, 'Feld „kennzahlen“ fehlt');
  return { key, kennzahlen };
}

export async function POST(req: Request): Promise<Response> {
  let key: string, kennzahlen: object;
  try { ({ key, kennzahlen } = await gate(req)); } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error('[review]', e instanceof Error ? e.name : 'Fehler');
    return json({ error: 'Serverfehler' }, 500);
  }
  const payload = sanitizePayload(kennzahlen);
  const model = env('REVIEW_MODEL') || 'claude-sonnet-5-5';
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: 1200, system: REVIEW_SYSTEM, messages: [{ role: 'user', content: reviewUserPrompt(payload) }] }),
      signal: AbortSignal.timeout(50_000),
    });
    if (!r.ok) return Response.json({ error: `KI-Dienst antwortet mit ${r.status}` }, { status: 502 });
    const j = (await r.json()) as { content?: { type: string; text?: string }[]; model?: string };
    const text = cleanSummary((j.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n'));
    if (!text) return Response.json({ error: 'Leere Antwort' }, { status: 502 });
    return Response.json({ text, model: j.model ?? model }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: (e as Error).name === 'TimeoutError' ? 'Zeitüberschreitung' : 'KI-Dienst nicht erreichbar' }, { status: 502 });
  }
}
