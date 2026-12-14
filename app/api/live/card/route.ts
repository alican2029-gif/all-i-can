// Workshop-Board (4c-1):  POST { token, column, text } legt eine Karte an · POST { token, withdraw: cardId } zieht die eigene zurück
import { isUuid } from '../../../../src/lib/liveBoardLogic';
import { isToken } from '../../../../src/lib/liveSessionLogic';
import { HttpError, readJson, str, throttle } from '../../../../src/lib/server/supa';
import { boardResult, guestFail, liveRpc, tokenHash } from '../../../../src/lib/server/live';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const b = await readJson<Record<string, unknown>>(req);
    const token = str(b.token, 100);
    if (!isToken(token)) throw new HttpError(400, 'Ungültige Anfrage.');
    const hash = tokenHash(token);
    throttle(`live-card:${hash}`, 30);
    const withdraw = str(b.withdraw, 40);
    if (withdraw) {
      if (!isUuid(withdraw)) throw new HttpError(400, 'Ungültige Anfrage.');
      return boardResult((await liveRpc<{ result: string }>('live_card_withdraw', { p_token_hash: hash, p_card: withdraw })).result);
    }
    const column = Number(b.column);
    if (!Number.isInteger(column)) throw new HttpError(400, 'Ungültige Anfrage.');
    // nicht kürzen: zu lange Texte lehnt die Datenbank ab
    return boardResult((await liveRpc<{ result: string }>('live_card_add', { p_token_hash: hash, p_column: column, p_text: str(b.text, 1000) })).result);
  } catch (e) { return guestFail(e); }
}
