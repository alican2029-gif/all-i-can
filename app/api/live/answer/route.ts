// Live-Quiz (4d-1):  POST { token, question, option } – eine Antwort je Person und Frage, nur solange die Frage offen ist.
import { isUuid } from '../../../../src/lib/liveBoardLogic';
import { isToken } from '../../../../src/lib/liveSessionLogic';
import { HttpError, readJson, str, throttle } from '../../../../src/lib/server/supa';
import { guestFail, liveRpc, quizResult, tokenHash } from '../../../../src/lib/server/live';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const b = await readJson<Record<string, unknown>>(req);
    const token = str(b.token, 100);
    const question = str(b.question, 40);
    const option = Number(b.option);
    if (!isToken(token) || !isUuid(question) || !Number.isInteger(option) || option < 1 || option > 4) throw new HttpError(400, 'Ungültige Anfrage.');
    const hash = tokenHash(token);
    throttle(`live-answer:${hash}`, 30);
    return quizResult((await liveRpc<{ result: string }>('live_quiz_answer', { p_token_hash: hash, p_question: question, p_option: option })).result);
  } catch (e) { return guestFail(e); }
}
