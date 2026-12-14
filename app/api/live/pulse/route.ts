// Stimmungsbild / Puls-Check (4e-2):  POST { token, answers } – je Frage 1–5 oder null („Keine Angabe“), eine Abgabe je Gast.
import { isToken } from '../../../../src/lib/liveSessionLogic';
import { answersOk, PULSE_ERRORS } from '../../../../src/lib/livePulseLogic';
import { HttpError, readJson, str, throttle } from '../../../../src/lib/server/supa';
import { guestFail, liveRpc, pulseResult, tokenHash } from '../../../../src/lib/server/live';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const b = await readJson<Record<string, unknown>>(req);
    const token = str(b.token, 100);
    if (!isToken(token)) throw new HttpError(400, 'Ungültige Anfrage.');
    if (!answersOk(b.answers)) throw new HttpError(...PULSE_ERRORS.ungueltig);
    const hash = tokenHash(token);
    throttle(`live-pulse:${hash}`, 10);
    return pulseResult((await liveRpc<{ result: string }>('live_pulse_submit', { p_token_hash: hash, p_answers: b.answers })).result);
  } catch (e) { return guestFail(e); }
}
