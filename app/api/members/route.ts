// Person in eine Firma einladen (AP 1b) – nur Host und Administrator der Firma.
//   POST /api/members   { orgId, redirectTo, email, firstName, lastName, personalNr, dept, position, level, areas, short }
//     → { status: 'invited' | 'added', name }
// Ablauf: Rechte der anrufenden Person prüfen (can_admin) → neues Konto per Einladungs-Mail anlegen (Link zum
// Passwort-Setzen) bzw. vorhandenes Konto zur E-Mail finden → Mitgliedschaft IM NAMEN der anrufenden Person anlegen,
// damit Datenbank-Regeln (memberships_guard, RLS) und Audit-Trail genau wie in der App greifen.
import { EMAIL_RE, HttpError, adminClient, caller, fail, json, readJson, str, throttle, userClient } from '../../../src/lib/server/supa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const LEVELS = ['admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'];

export async function POST(req: Request) {
  try {
    const c = await caller(req);
    throttle(`invite:${c.user.id}`, 20);
    const b = await readJson<Record<string, unknown>>(req);
    const orgId = str(b.orgId, 40), email = str(b.email, 254).toLowerCase();
    const firstName = str(b.firstName, 60), lastName = str(b.lastName, 60), personalNr = str(b.personalNr, 30);
    const level = str(b.level, 20), position = str(b.position, 40), dept = str(b.dept, 6), short = str(b.short, 4).toUpperCase();
    const areas = Array.isArray(b.areas) ? b.areas.filter((x): x is string => typeof x === 'string').slice(0, 60) : null;
    const redirectTo = str(b.redirectTo, 300);
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'E-Mail-Adresse ungültig.');
    if (!firstName || !lastName) throw new HttpError(400, 'Vor- und Nachname fehlen.');
    if (!LEVELS.includes(level)) throw new HttpError(400, 'Rechte-Stufe ungültig (Host wird nur übertragen).');
    if (!/^https?:\/\//.test(redirectTo)) throw new HttpError(400, 'Adresse der App fehlt.');

    const asUser = userClient(c.token);
    const { data: ok, error: e1 } = await asUser.rpc('can_admin', { p_org: orgId });
    if (e1) throw e1;
    if (!ok) throw new HttpError(403, 'Benutzer einladen dürfen Host und Administrator.');

    // Konto suchen bzw. per Einladung anlegen
    const admin = adminClient();
    const { data: existing, error: e2 } = await admin.rpc('user_id_by_email', { p_email: email });
    if (e2) throw e2;
    let userId = existing as string | null;
    let status: 'invited' | 'added' = 'added';
    if (!userId) {
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo, data: { first_name: firstName, last_name: lastName } });
      if (error || !data.user) throw new HttpError(400, error?.message && /rate limit/i.test(error.message) ? 'E-Mail-Limit erreicht – bitte später erneut einladen (eingebauter Supabase-Versand: wenige Mails pro Stunde).' : `Einladung nicht möglich: ${error?.message ?? 'unbekannt'}`);
      userId = data.user.id;
      status = 'invited';
    }

    const { error: e3 } = await asUser.from('memberships').insert({
      org_id: orgId, user_id: userId, level, areas, first_name: firstName, last_name: lastName, personnel_no: personalNr,
      position, dept_code: dept || null, initials: short,
    });
    if (e3) {
      if (/memberships_org_id_user_id/.test(e3.message)) throw new HttpError(409, 'Diese Person ist bereits Mitglied der Firma (ggf. deaktiviert – dann wieder aktivieren).');
      if (/personnel/.test(e3.message)) throw new HttpError(409, 'Personalnummer ist in dieser Firma schon vergeben.');
      if (/dept/.test(e3.message) && /foreign key/.test(e3.message)) throw new HttpError(400, `Abteilung ${dept} ist in der Datenbank nicht angelegt.`);
      throw new HttpError(400, e3.message);
    }
    return json({ status, name: `${firstName} ${lastName}` });
  } catch (e) { return fail(e); }
}
