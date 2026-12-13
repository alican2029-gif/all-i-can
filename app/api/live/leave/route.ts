// Abmelden (4b):  POST { token }
import { isToken } from '../../../../src/lib/liveSessionLogic';
import { HttpError, json, readJson, str, throttle } from '../../../../src/lib/server/supa';
import { guestFail, liveRpc, tokenHash } from '../../../../src/lib/server/live';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const token = str((await readJson<Record<string, unknown>>(req)).token, 100);
    if (!isToken(token)) throw new HttpError(400, 'Ungültige Anfrage.');
    const hash = tokenHash(token);
    throttle(`live-leave:${hash}`, 10);
    await liveRpc('live_leave', { p_token_hash: hash });
    return json({ ok: true });
  } catch (e) { return guestFail(e); }
}
