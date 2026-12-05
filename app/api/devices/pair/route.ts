// Tablet koppeln (AP 5h) – ohne Anmeldung, nur mit dem Koppel-Code aus „Verwaltung → Tablets & PIN“.
//   POST /api/devices/pair   { code }  → { access_token, refresh_token }
// Der Code ist 8 Zeichen lang (32 Zeichen Alphabet), 15 Minuten gültig und nur einmal einlösbar (device_pair_claim, nur
// service_role; in der Datenbank nur als SHA-256). Danach setzt der Server ein neues, zufälliges Passwort für das
// Gerätekonto und meldet es an – das Tablet bekommt nur die Sitzung, das Passwort kennt niemand.
// Bremse: je Absender-Adresse höchstens 10 Versuche je Minute; falsche Codes bekommen immer dieselbe Antwort.
import { randomBytes } from 'node:crypto';
import { HttpError, adminClient, anonClient, fail, json, readJson, str, throttle } from '../../../../src/lib/server/supa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'lokal';
    throttle(`pair:${ip}`, 10);
    const b = await readJson<Record<string, unknown>>(req);
    const code = str(b.code, 20);
    const admin = adminClient();
    const { data, error } = await admin.rpc('device_pair_claim', { p_code: code });
    if (error) throw error;
    const d = data as { user_id: string } | null;
    if (!d) throw new HttpError(400, 'Code ungültig oder abgelaufen – bitte in der Verwaltung einen neuen Code erzeugen.');
    const { data: u, error: e1 } = await admin.auth.admin.getUserById(d.user_id);
    if (e1 || !u.user?.email) throw new HttpError(400, 'Gerätekonto nicht gefunden.');
    const password = randomBytes(32).toString('base64url');
    const { error: e2 } = await admin.auth.admin.updateUserById(d.user_id, { password });
    if (e2) throw new HttpError(400, `Kopplung nicht möglich: ${e2.message}`);
    const { data: s, error: e3 } = await anonClient().auth.signInWithPassword({ email: u.user.email, password });
    if (e3 || !s.session) throw new HttpError(400, `Kopplung nicht möglich: ${e3?.message ?? 'keine Sitzung'}`);
    return json({ access_token: s.session.access_token, refresh_token: s.session.refresh_token });
  } catch (e) { return fail(e); }
}
