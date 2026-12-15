// KI-Anbindung zentral: eingebaute Simulation, lokale KI (Ollama auf diesem Rechner) oder n8n (über /api/ai).
// HAFTUNG: Was hier zurückkommt, ist immer nur ein Entwurf – übernommen wird erst nach „Prüfen & übernehmen“.
import { buildOllamaRequest, parseJson, shapeAnswer } from './aiPromptLogic';
import { getState } from './store';
import { OLLAMA_TIMEOUT_MS, ORG_HEADER, aiForwardBody, effectiveAiSettings, isOwnOllamaProxy } from './aiProxyLogic';
import type { Settings } from '../types';

type Obj = Record<string, unknown>;
export type AiMode = 'sim' | 'n8n' | 'ollama';
/** Standard: über den App-Server (gleiche Adresse wie die App) – keine CORS-Probleme, funktioniert auch am Handy im WLAN.
 *  Alternativ direkt, z. B. http://localhost:11434 (dann muss Ollama den Browser-Zugriff erlauben). */
export const OLLAMA_DEFAULT_URL = '/api/ollama';
export const ollamaEndpoint = (base: string, name: 'tags' | 'chat') => {
  const b = (base || OLLAMA_DEFAULT_URL).trim().replace(/\/+$/, '');
  return /\/api\/ollama$/.test(b) ? `${b}/${name}` : `${b}/api/${name}`;
};
export const OLLAMA_DEFAULT_MODEL = 'qwen2.5:7b';

/** Gültige KI-Einstellung: Anbieter/Modell der Firma (Datenbank), sonst die dieses Geräts. Wer neu zeichnen muss, abonniert settings und aiConfig. */
export const aiSettings = (): Settings => effectiveAiSettings(getState().settings, getState().aiConfig);

export function aiMode(s: Settings = aiSettings()): AiMode {
  const p = s.aiProvider ?? 'sim';
  if (p === 'ollama' && !(s.ollamaModel ?? OLLAMA_DEFAULT_MODEL)) return 'sim';
  return p;
}
export const AI_LABEL: Record<AiMode, string> = { sim: 'Simulationsmodus', n8n: 'n8n über den App-Server', ollama: 'Lokale KI (Ollama)' };
export const AI_SHORT: Record<AiMode, string> = { sim: 'Simulation', n8n: 'n8n', ollama: 'Lokale KI' };

/** Anmeldung und Firma für die eigene Ollama-Weiterleitung; bei direkter Ollama-Adresse bleibt beides im Browser */
export async function ollamaHeaders(url: string): Promise<Record<string, string>> {
  if (!isOwnOllamaProxy(url, window.location.origin)) return {};
  const { accessToken, cloudState } = await import('./db/cloudAuth');
  const orgId = cloudState().orgId;
  if (!orgId) throw new Error('Die lokale KI braucht die Anmeldung mit Datenbank');
  return { Authorization: `Bearer ${await accessToken()}`, [ORG_HEADER]: orgId };
}

/** Aufruf von /api/ai mit Anmeldung und gewählter Firma */
async function serverAi<T>(body: Obj, signal: AbortSignal): Promise<T> {
  const { api, cloudState } = await import('./db/cloudAuth');
  const orgId = cloudState().orgId;
  if (!orgId) throw new Error('n8n braucht die Anmeldung mit Datenbank');
  return api<T>('/api/ai', { ...body, orgId }, 'POST', signal);
}

/** Verbindungstest n8n (Verwaltung) */
export async function pingN8n(): Promise<{ ok: boolean; msg: string }> {
  try {
    const r = await serverAi<{ ok?: boolean }>({ action: 'ping' }, AbortSignal.timeout(50000));
    return r.ok ? { ok: true, msg: 'Verbindung zu n8n steht.' } : { ok: false, msg: 'n8n antwortet, aber nicht wie der ALL-I-CAN-Workflow.' };
  } catch (e) {
    return { ok: false, msg: (e as Error).message };
  }
}

/** Eine KI-Anfrage an das eingestellte Ziel. Liefert die Antwort im n8n-Format oder wirft einen Fehler. */
export async function remoteAi(body: Obj, timeoutMs = 120000): Promise<Obj> {
  const s = aiSettings();
  const mode = aiMode(s);
  const ctl = new AbortController();
  // Lokal rechnen dauert, beim ersten Lauf nach dem Modellstart besonders (etwas länger als der Server wartet)
  const to = setTimeout(() => ctl.abort(), mode === 'ollama' ? Math.max(timeoutMs, OLLAMA_TIMEOUT_MS + 10_000) : timeoutMs);
  try {
    // n8n nur über den App-Server: Adresse und Geheimnis kennt der Browser nicht
    if (mode === 'n8n') return await serverAi<Obj>(body, ctl.signal);
    if (mode === 'ollama') {
      const action = String(body.action ?? '');
      const url = ollamaEndpoint(s.ollamaUrl ?? OLLAMA_DEFAULT_URL, 'chat');
      const res = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(await ollamaHeaders(url)) }, signal: ctl.signal,
        // Eigene Weiterleitung: nur Aktion und Daten schicken – den Prompt baut der Server, sonst wäre die Rechteprüfung je Aktion wertlos
        body: JSON.stringify(isOwnOllamaProxy(url, window.location.origin)
          ? { ...aiForwardBody(action, body), model: s.ollamaModel || OLLAMA_DEFAULT_MODEL }
          : buildOllamaRequest(body, s.ollamaModel || OLLAMA_DEFAULT_MODEL)),
      });
      const j = (await res.json().catch(() => ({}))) as { message?: { content?: string }; error?: string };
      if (!res.ok || j.error) throw new Error(j.error || `Ollama antwortet mit HTTP ${res.status}`);
      return shapeAnswer(action, parseJson(j.message?.content ?? ''));
    }
    throw new Error('Keine KI eingestellt');
  } finally { clearTimeout(to); }
}

/** KI-Gruppenvorschläge (D5): nur über die App-Routen – sie holen die Karten selbst und prüfen Schalter und Bestätigung */
export async function remoteGroupAi(sessionId: string, cardIds: string[]): Promise<Obj> {
  const s = aiSettings();
  const mode = aiMode(s);
  const body = { action: 'live_group', sessionId, cardIds, confirmed: true };
  const signal = AbortSignal.timeout(mode === 'ollama' ? OLLAMA_TIMEOUT_MS + 10_000 : 50_000);
  if (mode === 'n8n') return serverAi<Obj>(body, signal);
  if (mode === 'ollama') {
    const url = ollamaEndpoint(s.ollamaUrl ?? OLLAMA_DEFAULT_URL, 'chat');
    if (!isOwnOllamaProxy(url, window.location.origin)) throw new Error('Gruppenvorschläge gehen nur über die Ollama-Weiterleitung der App (Adresse /api/ollama).');
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(await ollamaHeaders(url)) }, signal,
      body: JSON.stringify({ ...body, model: s.ollamaModel || OLLAMA_DEFAULT_MODEL }),
    });
    const j = (await res.json().catch(() => ({}))) as Obj;
    if (!res.ok) throw new Error(String(j.error ?? `Ollama antwortet mit HTTP ${res.status}`));
    return j;
  }
  throw new Error('Keine KI eingestellt');
}

/** Lokale KI prüfen: läuft Ollama, welche Modelle gibt es? */
export async function pingOllama(url: string): Promise<{ ok: boolean; msg: string; models: string[] }> {
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 12000);
    const target = ollamaEndpoint(url, 'tags');
    const r = await fetch(target, { headers: await ollamaHeaders(target), signal: ctl.signal });
    clearTimeout(to);
    const j = (await r.json().catch(() => ({}))) as { models?: { name: string }[]; error?: string };
    if (r.status === 401 || r.status === 403) return { ok: false, msg: j.error || 'Keine Berechtigung für die lokale KI.', models: [] };
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    const models = (j.models ?? []).map((m) => m.name);
    return { ok: r.ok && models.length > 0, msg: models.length ? `Ollama läuft – ${models.length} Modell(e) gefunden.` : 'Ollama läuft, aber es ist kein Modell installiert (Terminal: ollama pull qwen2.5:7b).', models };
  } catch (e) {
    return { ok: false, msg: `Keine Verbindung zu Ollama: ${(e as Error).message}. Bitte prüfen: Läuft die Ollama-App (Symbol in der Menüleiste)? Ist ALL I CAN mit „npm run dev“ bzw. dem Start-Symbol gestartet (die Testseite allein reicht nicht)?`, models: [] };
  }
}
