// Nur für /api/ai und /api/ollama (D8b): Anlagen-KI. Der Server holt Auszug, Ampel und abstrakten Qualifikationsstatus selbst aus der
// Datenbank (asset_ai_context, im Namen der anrufenden Person geprüft). Aus der Anfrage zählen nur Anlage, Frage und Sprache.
// Gesperrte Anlage oder fehlende Freigabe: kein KI-Aufruf, nur die feste Meldung. Das Protokoll ist rein anlagenbezogen:
// Frage, Antwort, Sprache, Ergebnis – ohne jeden Bezug zu Personen oder Anmeldungen.
import type { SupabaseClient } from '@supabase/supabase-js';
import { AI_ERROR } from '../aiProxyLogic';
import { cleanQuestion, buildExcerpt, checkAnswer, composeReply, isLang, DEFAULT_LANG, type Block, type Guide, type Outcome, type Qual, type Reply } from '../assetChatLogic';
import { shapeAnswer } from '../aiPromptLogic';
import { isUuid } from '../liveBoardLogic';
import { HttpError, str } from './supa';

const REFUSED: Record<string, [number, string]> = {
  recht: [403, AI_ERROR.right],
  aus: [403, 'Die Anlagen-KI ist für diese Firma nicht eingeschaltet.'],
  keine_anlage: [404, 'Anlage nicht gefunden.'],
};

export interface AssetLogEntry { question: string; answer: string; lang: string; outcome: Outcome; qualWarning: boolean; excerptRev: number | null; excerptSha: string; truncated: boolean }
export interface AssetCtx { orgId: string; assetId: string; lang: string; question: string; qual: Qual; ampel: string; excerptText: string; excerptRev: number | null; excerptSha: string; truncated: boolean }
/** Antwort an den Browser – bewusst ohne Kennungen */
export interface AssetChatResponse extends Reply { qual: string; ampel: string; block: Block; truncated: boolean; lang: string }
export type AssetPrepared =
  | { kind: 'blocked'; reply: AssetChatResponse; log: AssetLogEntry; orgId: string; assetId: string }
  | { kind: 'ask'; forward: { action: 'asset_chat'; language: string; context: { excerpt: string; question: string; truncated: boolean; qual: string } }; ctx: AssetCtx };

interface RpcContext {
  result?: string; ampel?: string; qual?: Qual; block?: Block; has_source?: boolean;
  excerpt?: { rev?: number; sha256?: string; text?: string } | null; guides?: Guide[];
}

/** Anfrage prüfen und entscheiden: Sperrmeldung ohne KI-Aufruf oder Frage an die KI. Wirft HttpError bei fehlendem Recht, ausgeschaltetem Schalter, unbekannter Anlage. */
export async function prepareAssetChat(db: SupabaseClient, orgId: string, body: Record<string, unknown>): Promise<AssetPrepared> {
  const assetId = str(body.assetId, 40);
  const question = cleanQuestion(body.question);
  if (!isUuid(assetId) || !question) throw new HttpError(400, AI_ERROR.invalid);
  const lang = isLang(body.language) ? body.language : DEFAULT_LANG;
  const { data, error } = await db.rpc('asset_ai_context', { p_org: orgId, p_asset: assetId, p_with_text: true });
  const r = data as RpcContext | null;
  if (error || !r) throw new HttpError(403, AI_ERROR.right);
  if (r.result !== 'ok') throw new HttpError(...(REFUSED[r.result ?? ''] ?? REFUSED.recht));
  const qual: Qual = r.qual ?? 'unbekannt', ampel = String(r.ampel ?? ''), rev = r.excerpt?.rev ?? null, sha = r.excerpt?.sha256 ?? '';
  const qualWarning = qual === 'nicht_freigegeben';

  // Sperre, fehlende Freigabe, fehlender Auszug: keine Bedienungsantwort, kein KI-Aufruf
  const built = buildExcerpt({ excerpt: r.excerpt?.text ?? null, guides: r.guides ?? [], question });
  const block: Block = r.block ?? (qualWarning ? 'nicht_freigegeben' : !built.text ? 'kein_auszug' : null);
  if (block) {
    const outcome: Outcome = block === 'kein_auszug' ? 'no_excerpt' : 'blocked';
    const reply = composeReply({ lang, qual, block, outcome });
    return { kind: 'blocked', orgId, assetId, reply: { ...reply, qual, ampel, block, truncated: false, lang },
      log: { question, answer: reply.blocks[0]?.text ?? '', lang, outcome: reply.outcome, qualWarning, excerptRev: rev, excerptSha: sha, truncated: false } };
  }
  return {
    kind: 'ask',
    forward: { action: 'asset_chat', language: lang, context: { excerpt: built.text, question, truncated: built.truncated, qual } },
    ctx: { orgId, assetId, lang, question, qual, ampel, excerptText: built.text, excerptRev: rev, excerptSha: sha, truncated: built.truncated },
  };
}

/** Antwort des Modells (rohes JSON-Objekt) formen, prüfen und für den Browser aufbauen */
export function completeAssetChat(raw: unknown, ctx: AssetCtx): { reply: AssetChatResponse; log: AssetLogEntry } {
  const shaped = shapeAnswer('asset_chat', (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>);
  const checked = checkAnswer(shaped, { excerptText: ctx.excerptText, question: ctx.question });
  return finish(ctx, composeReply({ lang: ctx.lang, qual: ctx.qual, block: null, outcome: checked.outcome, answer: checked.answer, quote: checked.quote, truncated: ctx.truncated }), checked.answer);
}
/** KI nicht erreichbar, nicht eingerichtet, Zeitüberschreitung oder leere Antwort: feste Meldung statt Antwort */
export function unavailableAssetChat(ctx: AssetCtx): { reply: AssetChatResponse; log: AssetLogEntry } {
  return finish(ctx, composeReply({ lang: ctx.lang, qual: ctx.qual, block: null, outcome: 'unavailable', truncated: ctx.truncated }), '');
}
function finish(ctx: AssetCtx, reply: Reply, answer: string) {
  const text = reply.outcome === 'answered' ? answer : (reply.blocks.find((b) => b.kind === 'warn')?.text ?? '');
  return {
    reply: { ...reply, qual: ctx.qual, ampel: ctx.ampel, block: null as Block, truncated: ctx.truncated, lang: ctx.lang },
    log: { question: ctx.question, answer: text, lang: ctx.lang, outcome: reply.outcome, qualWarning: false, excerptRev: ctx.excerptRev, excerptSha: ctx.excerptSha, truncated: ctx.truncated },
  };
}

/** Protokoll schreiben (nur Betreiber-Funktion, NACH der Rechteprüfung). Fehler blockieren die Antwort nie und werden nur als Name geloggt. */
export async function logAssetChat(admin: SupabaseClient, orgId: string, assetId: string, e: AssetLogEntry, provider: 'n8n' | 'ollama'): Promise<void> {
  try {
    const { error } = await admin.rpc('asset_ai_log_write', {
      p_org: orgId, p_asset: assetId, p_question: e.question, p_answer: e.answer, p_lang: e.lang, p_outcome: e.outcome,
      p_qual_warning: e.qualWarning, p_excerpt_rev: e.excerptRev, p_excerpt_sha: e.excerptSha, p_truncated: e.truncated, p_provider: provider,
    });
    if (error) console.error('[asset_chat] Protokoll', error.code ?? 'Fehler');
  } catch (err) { console.error('[asset_chat] Protokoll', err instanceof Error ? err.name : 'Fehler'); }
}

/** Ganzer Ablauf für beide Routen. `ask` liefert das rohe Modell-Ergebnis oder null/wirft, wenn die KI nicht antwortet. */
export async function runAssetChat(db: SupabaseClient, admin: SupabaseClient, orgId: string, body: Record<string, unknown>, provider: 'n8n' | 'ollama',
  ask: (forward: Extract<AssetPrepared, { kind: 'ask' }>['forward']) => Promise<unknown>): Promise<AssetChatResponse> {
  const prep = await prepareAssetChat(db, orgId, body);
  if (prep.kind === 'blocked') { await logAssetChat(admin, prep.orgId, prep.assetId, prep.log, provider); return prep.reply; }
  let raw: unknown = null;
  try { raw = await ask(prep.forward); } catch (e) { console.error('[asset_chat]', e instanceof Error ? e.name : 'Fehler'); }
  const done = raw && typeof raw === 'object' && Object.keys(raw).length ? completeAssetChat(raw, prep.ctx) : unavailableAssetChat(prep.ctx);
  await logAssetChat(admin, prep.ctx.orgId, prep.ctx.assetId, done.log, provider);
  return done.reply;
}
