// Beitritt ohne Konto (4b):  POST { code, nickname? }  → { token, title, no }
import { cleanNickname, createFailureGate, normalizeCode } from '../../../../src/lib/liveSessionLogic';
import { HttpError, UNKNOWN_IP, json, readJson, str, throttle } from '../../../../src/lib/server/supa';
import { ipLimit } from '../../../../src/lib/clientIpLogic';
import { clientIp, guestFail, liveRpc, newToken, tokenHash } from '../../../../src/lib/server/live';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const gateKnown = createFailureGate();
const gateUnknown = createFailureGate(200);   // ohne bekannte Adresse (Proxy nicht eingestellt): gemeinsamer Eimer mit hoher Grenze
const INVALID = 'Code ungültig oder abgelaufen.';

export async function POST(req: Request) {
  try {
    const ip = clientIp(req);
    const gate = ip === UNKNOWN_IP ? gateUnknown : gateKnown;
    if (gate.blocked(ip)) throw new HttpError(429, 'Zu viele falsche Codes – bitte 5 Minuten warten.');
    throttle(`live-join:${ip}`, ipLimit(ip, 120));
    const b = await readJson<Record<string, unknown>>(req);
    const code = normalizeCode(str(b.code, 20));
    if (!code) { gate.fail(ip); throw new HttpError(400, INVALID); }
    const token = newToken();
    const d = await liveRpc<{ result: 'ok' | 'voll' | 'ungueltig' | 'gesperrt'; title?: string; no?: number }>('live_join',
      { p_code: code, p_token_hash: tokenHash(token), p_nickname: cleanNickname(str(b.nickname, 100)) });
    if (d.result === 'gesperrt') throw new HttpError(403, 'Der Beitritt ist gesperrt – bitte bei der Moderation melden.');
    if (d.result === 'voll') throw new HttpError(409, 'Die Sitzung ist voll.');
    if (d.result !== 'ok') { gate.fail(ip); throw new HttpError(400, INVALID); }
    return json({ token, title: d.title, no: d.no });
  } catch (e) { return guestFail(e); }
}
