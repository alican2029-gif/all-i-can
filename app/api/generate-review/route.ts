// KI-Bewertung der Managementbewertung (ISO 9001 9.3) über Claude – NUR serverseitig.
//
//   POST /api/generate-review   { kennzahlen: {...} }   →   { text, model }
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
// Schutz (die App hat im Prototyp keine Server-Anmeldung): nur gleicher Ursprung, Größenlimit, einfache Drosselung je IP.
// Beim Umstieg auf Supabase Auth hier zusätzlich das Zugriffstoken prüfen (Rolle mindestens „Bearbeiten“).
import { MAX_PAYLOAD, REVIEW_SYSTEM, cleanSummary, reviewUserPrompt, sanitizePayload } from '../../../src/lib/reviewPrompt';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const env = (k: string) => (process.env[k] ?? '').trim();
const hits = new Map<string, number[]>();
const LIMIT = 10, WINDOW = 10 * 60_000;

function throttled(ip: string): boolean {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW);
  list.push(now);
  hits.set(ip, list);
  return list.length > LIMIT;
}
function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // Aufruf ohne Browser (z. B. curl im Haus) – wird durch Drosselung begrenzt
  try { return new URL(origin).host === (req.headers.get('x-forwarded-host') ?? req.headers.get('host')); } catch { return false; }
}

export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return Response.json({ error: 'Nur aus der App erlaubt' }, { status: 403 });
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'lokal';
  if (throttled(ip)) return Response.json({ error: 'Zu viele Anfragen – bitte in einigen Minuten erneut versuchen' }, { status: 429 });
  const key = env('ANTHROPIC_API_KEY');
  if (!key) return Response.json({ error: 'Server-KI nicht eingerichtet (ANTHROPIC_API_KEY fehlt) – die App verwendet die eingebauten Regeln.' }, { status: 501 });
  const raw = await req.text();
  if (raw.length > MAX_PAYLOAD) return Response.json({ error: 'Kennzahlen zu groß' }, { status: 413 });
  let body: { kennzahlen?: unknown };
  try { body = JSON.parse(raw); } catch { return Response.json({ error: 'Kein gültiges JSON' }, { status: 400 }); }
  if (!body.kennzahlen || typeof body.kennzahlen !== 'object') return Response.json({ error: 'Feld „kennzahlen“ fehlt' }, { status: 400 });
  const payload = sanitizePayload(body.kennzahlen);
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
