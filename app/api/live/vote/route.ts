// Workshop-Board (4c-1):  POST { token, card, on }  → Punkt geben oder zurücknehmen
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
    const card = str(b.card, 40);
    if (!isToken(token) || !isUuid(card) || typeof b.on !== 'boolean') throw new HttpError(400, 'Ungültige Anfrage.');
    const hash = tokenHash(token);
    throttle(`live-vote:${hash}`, 60);
    return boardResult((await liveRpc<{ result: string }>('live_vote', { p_token_hash: hash, p_card: card, p_on: b.on })).result);
  } catch (e) { return guestFail(e); }
}
