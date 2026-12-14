// Nur für /api/ai und /api/ollama (D5): Die Karten holt der Server selbst aus der Datenbank – aus der Anfrage zählen nur
// Sitzung und Bestätigung. Firmenschalter, Moderationsrecht und Phase prüft live_group_input im Namen der anrufenden Person.
import type { SupabaseClient } from '@supabase/supabase-js';
import { AI_ERROR } from '../aiProxyLogic';
import { groupInputError, prepareGroupInput, sameCards, type AiCard } from '../liveAiLogic';
import { isUuid } from '../liveBoardLogic';
import { HttpError, str } from './supa';

const REFUSED: Record<string, [number, string]> = {
  recht: [403, AI_ERROR.right],
  aus: [403, 'Die Firma hat „KI darf Live-Inhalte auswerten“ nicht eingeschaltet.'],
  phase: [409, 'KI-Vorschläge gibt es erst nach dem Aufdecken.'],
  beendet: [409, 'Die Sitzung ist beendet oder abgelaufen.'],
};

export async function liveGroupInput(db: SupabaseClient, orgId: string, body: Record<string, unknown>) {
  const sessionId = str(body.sessionId, 40);
  if (!isUuid(sessionId)) throw new HttpError(400, AI_ERROR.invalid);
  if (body.confirmed !== true) throw new HttpError(400, 'Der Versand muss von der Moderation bestätigt werden.');
  const { data, error } = await db.rpc('live_group_input', { p_org: orgId, p_session: sessionId });
  const r = data as { result?: string; cards?: AiCard[] } | null;
  if (error || !r) throw new HttpError(403, AI_ERROR.right);
  if (r.result !== 'ok' || !Array.isArray(r.cards)) throw new HttpError(...(REFUSED[r.result ?? ''] ?? REFUSED.recht));
  const problem = groupInputError(r.cards);
  if (problem) throw new HttpError(400, problem);
  const { payload, ids } = prepareGroupInput(r.cards);
  if (!sameCards(body.cardIds, ids)) throw new HttpError(409, 'Die Karten haben sich geändert – bitte erneut bestätigen.');
  return { ids, forward: { app: 'ALL I CAN', language: 'de', context: payload } };
}
