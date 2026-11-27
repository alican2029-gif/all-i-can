// Fehlgeschlagene Anmeldung im Audit-Trail aller Firmen der Person vermerken (AP 1b).
//   POST /api/auth/failed   { email }   →   { ok: true }   (immer gleiche Antwort – verrät nicht, ob es das Konto gibt)
// Der Browser kann das nicht selbst: ohne Anmeldung darf er nichts in den Audit-Trail schreiben. Die Sperre nach
// Fehlversuchen übernimmt Supabase Auth; hier wird nur protokolliert (RPC auth_failed, nur service_role).
import { EMAIL_RE, adminClient, fail, json, readJson, serverReady, str, throttle } from '../../../../src/lib/server/supa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    if (!serverReady()) return json({ ok: true });
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'lokal';
    throttle(`failed:${ip}`, 20);
    const email = str((await readJson<{ email?: unknown }>(req)).email, 254).toLowerCase();
    if (EMAIL_RE.test(email)) {
      throttle(`failed:${email}`, 10);
      const { error } = await adminClient().rpc('auth_failed', { p_email: email });
      if (error) console.error('[auth/failed]', error.message);
    }
    return json({ ok: true });
  } catch (e) { return fail(e); }
}
