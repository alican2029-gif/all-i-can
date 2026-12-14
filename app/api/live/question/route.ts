// Anonyme Q&A (4e-1):  POST { token, text } stellt eine Frage · POST { token, withdraw: questionId } zieht die eigene zurück
import { isUuid, cleanText } from '../../../../src/lib/liveBoardLogic';
import { questionOk, QA_ERRORS } from '../../../../src/lib/liveQaLogic';
import { isToken } from '../../../../src/lib/liveSessionLogic';
import { HttpError, readJson, str, throttle } from '../../../../src/lib/server/supa';
import { guestFail, liveRpc, qaResult, tokenHash } from '../../../../src/lib/server/live';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const b = await readJson<Record<string, unknown>>(req);
    const token = str(b.token, 100);
    if (!isToken(token)) throw new HttpError(400, 'Ungültige Anfrage.');
    const hash = tokenHash(token);
    throttle(`live-question:${hash}`, 30);
    const withdraw = str(b.withdraw, 40);
    if (withdraw) {
      if (!isUuid(withdraw)) throw new HttpError(400, 'Ungültige Anfrage.');
      return qaResult((await liveRpc<{ result: string }>('live_question_withdraw', { p_token_hash: hash, p_question: withdraw })).result);
    }
    // nicht kürzen: zu lange Texte werden abgelehnt
    const text = cleanText(str(b.text, 1000));
    if (!questionOk(text)) throw new HttpError(...QA_ERRORS.ungueltig);
    return qaResult((await liveRpc<{ result: string }>('live_question_add', { p_token_hash: hash, p_text: text })).result);
  } catch (e) { return guestFail(e); }
}
