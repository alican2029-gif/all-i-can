// KI-Bewertung der Managementbewertung. Reihenfolge:
//   1. In der Verwaltung eingestellte KI (Ollama im Haus oder n8n-Webhook) – Aktion „review_summary“
//   2. sonst die Server-Route /api/generate-review (Claude über ANTHROPIC_API_KEY auf dem Server – nie im Browser; nur angemeldet)
//   3. sonst / bei Fehlern die eingebauten Regeln (ruleSummary) – rechnet nichts hinzu
// An die KI gehen nur Kennzahlen (aiPayload), keine Personennamen. Jede Antwort wird auf Zahlen geprüft, die nicht in den Kennzahlen stehen.
import { AI_SHORT, aiMode, remoteAi } from './aiBackend';
import { aiPayload, reviewYears, ruleSummary, type ReviewData } from './reviewLogic';
import { cleanSummary, unknownNumbers } from './reviewPrompt';

export interface ReviewAiResult { text: string; source: string; note?: string; unknown: string[] }

const valid = (t: string) => t.length >= 200 && t.split(/\n{2,}/).length >= 2;

export async function aiReviewSummary(d: ReviewData): Promise<ReviewAiResult> {
  const payload = aiPayload(d);
  const years = reviewYears(d);
  const done = (text: string, source: string, note?: string): ReviewAiResult => ({ text, source, note, unknown: unknownNumbers(text, payload, years) });
  const rules = (note?: string) => done(ruleSummary(d), 'Eingebaute Regeln', note);
  const mode = aiMode();
  if (mode !== 'sim') {
    try {
      const data = await remoteAi({ app: 'ALL I CAN – QM & QS Suite', version: 1, action: 'review_summary', language: 'de', context: { kennzahlen: payload } }, mode === 'ollama' ? 180000 : 60000);
      const text = cleanSummary(data);
      if (!valid(text)) throw new Error('Antwort zu kurz oder ohne Absätze');
      return done(text, AI_SHORT[mode]);
    } catch (e) {
      return rules(`${AI_SHORT[mode]} lieferte keine brauchbare Bewertung (${(e as Error).message}). Es gilt die regelbasierte Bewertung.`);
    }
  }
  try {
    const { accessToken, cloudState } = await import('./db/cloudAuth');
    const orgId = cloudState().orgId;
    if (!orgId) return rules();   // ohne Anmeldung mit Datenbank gibt es keine Server-KI
    const r = await fetch('/api/generate-review', { method: 'POST', headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, kennzahlen: payload }), signal: AbortSignal.timeout(60000) });
    if (r.status === 404 || r.status === 501) return rules();   // Route fehlt (reiner Prototyp) oder kein Schlüssel auf dem Server
    const j = (await r.json().catch(() => ({}))) as { text?: string; model?: string; error?: string };
    if (!r.ok) return rules(`Server-KI: ${j.error ?? r.status}. Es gilt die regelbasierte Bewertung.`);
    const text = cleanSummary(j.text ?? '');
    if (!valid(text)) return rules('Server-KI lieferte keine brauchbare Bewertung. Es gilt die regelbasierte Bewertung.');
    return done(text, `Claude (Server${j.model ? `, ${j.model}` : ''})`);
  } catch {
    return rules();
  }
}
