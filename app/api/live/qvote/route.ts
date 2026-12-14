// Anonyme Q&A (4e-1):  POST { token, question, on } – eine Stimme je Frage und Gast, zurücknehmbar.
import { isUuid } from '../../../../src/lib/liveBoardLogic';
import { isToken } from '../../../../src/lib/liveSessionLogic';
import { HttpError, readJson, str, throttle } from '../../../../src/lib/server/supa';
import { guestFail, liveRpc, qaResult, tokenHash } from '../../../../src/lib/server/live';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const b = await readJson<Record<string, unknown>>(req);
    const token = str(b.token, 100);
    const question = str(b.question, 40);
    if (!isToken(token) || !isUuid(question) || typeof b.on !== 'boolean') throw new HttpError(400, 'Ungültige Anfrage.');
    const hash = tokenHash(token);
    throttle(`live-qvote:${hash}`, 60);
    return qaResult((await liveRpc<{ result: string }>('live_question_vote', { p_token_hash: hash, p_question: question, p_on: b.on })).result);
  } catch (e) { return guestFail(e); }
}
