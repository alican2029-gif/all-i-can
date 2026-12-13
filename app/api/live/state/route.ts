// Stand der eigenen Sitzung (4b):  POST { token }  → { state, … } – wird von der Gast-Seite regelmäßig abgefragt.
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
    throttle(`live-state:${hash}`, 60);
    return json(await liveRpc('live_state', { p_token_hash: hash }));
  } catch (e) { return guestFail(e); }
}
