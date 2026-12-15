// Anlagen-KI, QM-Seite (D8c): Handbuch-Auszüge, Lückenbericht und KI-Protokoll aus Supabase. Nur mit Datenbank-Anmeldung;
// lokal wird nichts im Browser gespeichert. Rechte erzwingen die Datenbank-Funktionen (asset_excerpt_save/-release, asset_ai_gaps,
// asset_ai_log_list/-redact); Fehlermeldungen der Datenbank gehen verständlich durch dbMessage.
// Der Firmenschalter (org_settings.ai_asset_chat) liegt im Bereich „konto“ (konto.ts; geschaltet über setFeature → feature_flag_set).
import { cloudEnabled } from './env';
import { backendOf, getActiveOrg } from './adapter';
import { dbMessage, sb } from './client';
import { gapOf, type GapRow, type LogRow } from '../assetChatUiLogic';

export interface ExcerptRow { id: string; asset_id: string; rev: number; status: 'entwurf' | 'gueltig' | 'ersetzt'; body: string; sha256: string; created_at: string; created_by: string; updated_at: string; released_at: string | null; released_by: string }

/** Gibt es eine Datenbank-Anmeldung für die Anlagen? (sonst „Nur mit Datenbank-Anmeldung verfügbar“) */
export const assetChatAvailable = () => cloudEnabled && backendOf('anlagen') === 'supabase' && !!getActiveOrg();
const org = () => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.'); return o; };
const fail = (e: unknown): never => { throw new Error(dbMessage(e)); };

export async function excerptList(assetId: string): Promise<ExcerptRow[]> {
  const r = await sb().from('asset_manual_excerpts').select('*').eq('org_id', org()).eq('asset_id', assetId).order('rev', { ascending: false });
  if (r.error) fail(r.error);
  return (r.data ?? []) as ExcerptRow[];
}
/** Entwurf speichern (legt Revision an oder überschreibt den offenen Entwurf) – ab „Bearbeiten“ */
export async function excerptSave(assetId: string, body: string): Promise<string> {
  const r = await sb().rpc('asset_excerpt_save', { p_org: org(), p_asset: assetId, p_body: body });
  if (r.error) fail(r.error);
  return String(r.data);
}
/** Entwurf freigeben – erst ab „Freigeben“ */
export async function excerptRelease(excerptId: string): Promise<void> {
  const r = await sb().rpc('asset_excerpt_release', { p_org: org(), p_excerpt: excerptId });
  if (r.error) fail(r.error);
}
export async function gaps(since?: string): Promise<GapRow[]> {
  const r = await sb().rpc('asset_ai_gaps', { p_org: org(), p_since: since ?? null });
  if (r.error) fail(r.error);
  return ((r.data ?? []) as Record<string, unknown>[]).map(gapOf);
}
export async function logList(assetId?: string, limit = 200): Promise<LogRow[]> {
  const r = await sb().rpc('asset_ai_log_list', { p_org: org(), p_asset: assetId ?? null, p_limit: limit });
  if (r.error) fail(r.error);
  return (r.data ?? []) as LogRow[];
}
export async function logRedact(id: string): Promise<void> {
  const r = await sb().rpc('asset_ai_log_redact', { p_org: org(), p_id: id });
  if (r.error) fail(r.error);
}
