// Anlagen-KI im Browser (D8b): schickt nur Anlage, Frage und Sprache – nie Handbuch-Text, Qualifikation oder Angaben zur Person.
// Auszug, Sperre und Qualifikationsstatus holt der Server selbst. Fällt die KI aus, zeigt die App die feste Meldung (nie eine Regel-Antwort).
import { aiMode, aiSettings, ollamaEndpoint, ollamaHeaders, OLLAMA_DEFAULT_MODEL, OLLAMA_DEFAULT_URL } from './aiBackend';
import { OLLAMA_TIMEOUT_MS, isOwnOllamaProxy } from './aiProxyLogic';
import { DEFAULT_LANG, composeReply, isLang, t, type Block, type Qual, type Reply } from './assetChatLogic';

export interface AssetChatReply extends Reply { qual: string; ampel: string; block: Block; truncated: boolean; lang: string }
/** Meldung des Servers bei fehlendem Recht, ausgeschalteter Anlagen-KI oder unbekannter Anlage */
export class AssetChatRefused extends Error {}
const relogin = (lang: string, status?: { qual?: string; ampel?: string }): AssetChatReply => ({ ...localUnavailable(lang, status), blocks: [{ kind: 'warn', text: t(lang, 'relogin'), tone: 'yellow' }] });

export interface AssetChatStatus { result: string; asset?: { nr: string; name: string }; ampel?: string; qual?: Qual; block?: Block; has_source?: boolean }

/** Ampel, Qualifikationsstatus und Sperre ohne Text – für die Anzeige vor der ersten Frage */
export async function assetChatStatus(assetId: string): Promise<AssetChatStatus> {
  try {
    const [{ sb }, { cloudState }] = await Promise.all([import('./db/client'), import('./db/cloudAuth')]);
    const orgId = cloudState().orgId;
    if (!orgId) return { result: 'fehler' };
    const { data, error } = await sb().rpc('asset_ai_context', { p_org: orgId, p_asset: assetId, p_with_text: false });
    if (error || !data) return { result: 'fehler' };
    const r = data as AssetChatStatus;
    return { result: r.result ?? 'fehler', asset: r.asset, ampel: r.ampel, qual: r.qual, block: r.block ?? null, has_source: r.has_source };
  } catch { return { result: 'fehler' }; }
}

/** Feste Meldung ohne Netzaufruf (Simulationsmodus, Netzfehler, Zeitüberschreitung) */
export function localUnavailable(language: string, status?: { qual?: string; ampel?: string }): AssetChatReply {
  const lang = isLang(language) ? language : DEFAULT_LANG;
  const qual = status?.qual ?? 'unbekannt';
  return { ...composeReply({ lang, qual, outcome: 'unavailable' }), qual, ampel: status?.ampel ?? '', block: null, truncated: false, lang };
}

/** Frage an die Anlagen-KI. 403 und 404 gehen als Fehlermeldung durch, 401 als „Bitte neu anmelden“, alles andere als „KI nicht verfügbar“. */
export async function assetChatAsk(assetId: string, question: string, language: string, status?: { qual?: string; ampel?: string }): Promise<AssetChatReply> {
  const lang = isLang(language) ? language : DEFAULT_LANG;
  const s = aiSettings(), mode = aiMode(s);
  if (mode === 'sim') return localUnavailable(lang, status);
  try {
    const { accessToken, cloudState } = await import('./db/cloudAuth');
    const orgId = cloudState().orgId;
    if (!orgId) return localUnavailable(lang, status);
    let url = '/api/ai', headers: Record<string, string> = { Authorization: `Bearer ${await accessToken()}` };
    let body: Record<string, unknown> = { orgId, action: 'asset_chat', assetId, question, language: lang };
    if (mode === 'ollama') {
      url = ollamaEndpoint(s.ollamaUrl ?? OLLAMA_DEFAULT_URL, 'chat');
      // Anmeldung und Firma nur an die eigene Weiterleitung
      if (!isOwnOllamaProxy(url, window.location.origin)) return localUnavailable(lang, status);
      headers = await ollamaHeaders(url);
      body = { action: 'asset_chat', assetId, question, language: lang, model: s.ollamaModel || OLLAMA_DEFAULT_MODEL };
    }
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(mode === 'ollama' ? OLLAMA_TIMEOUT_MS + 10_000 : 100_000) });
    const j = (await res.json().catch(() => ({}))) as Partial<AssetChatReply> & { error?: string };
    if (res.status === 401) return relogin(lang, status);
    if ([400, 403, 404].includes(res.status)) throw new AssetChatRefused(j.error || `Fehler ${res.status}`);
    if (!res.ok || !Array.isArray(j.blocks) || !j.outcome) return localUnavailable(lang, status);
    return { outcome: j.outcome, blocks: j.blocks, qual: String(j.qual ?? ''), ampel: String(j.ampel ?? ''), block: j.block ?? null, truncated: !!j.truncated, lang: isLang(j.lang) ? j.lang : lang };
  } catch (e) {
    if (e instanceof AssetChatRefused) throw e;
    if (e instanceof Error && /Sitzung abgelaufen/.test(e.message)) return relogin(lang, status);
    return localUnavailable(lang, status);   // Netz, Zeitüberschreitung, Server nicht erreichbar
  }
}
