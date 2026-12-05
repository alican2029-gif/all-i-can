// Tablet anlegen (AP 5h) – nur Host und Administrator der Firma.
//   POST /api/devices   { orgId, name, scope: 'arbeitsplatz' | 'bereich' | 'frei', workplaceId?, areaKey? }
//     → { id, code, expires_at }   (Koppel-Code, 15 Minuten gültig, wird nur einmal angezeigt)
// Ablauf: Rechte der anrufenden Person prüfen (can_admin) → verstecktes Gerätekonto anlegen (zufällige E-Mail ohne
// Postfach, zufälliges Passwort, das niemand kennt) → device_register IM NAMEN der anrufenden Person (Mitgliedschaft
// der Art „device“, Tablet, Koppel-Code, Audit-Trail). Schlägt die Registrierung fehl, bleibt das Konto ungenutzt
// (kein Löschen; es hat keine Mitgliedschaft und kann sich nirgends anmelden).
import { randomBytes, randomUUID } from 'node:crypto';
import { HttpError, adminClient, caller, fail, json, readJson, str, throttle, userClient } from '../../../src/lib/server/supa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SCOPES = ['arbeitsplatz', 'bereich', 'frei'];

export async function POST(req: Request) {
  try {
    const c = await caller(req);
    throttle(`device:${c.user.id}`, 20);
    const b = await readJson<Record<string, unknown>>(req);
    const orgId = str(b.orgId, 40), name = str(b.name, 60), scope = str(b.scope, 20);
    const workplaceId = str(b.workplaceId, 40) || null, areaKey = str(b.areaKey, 120) || null;
    if (name.length < 2) throw new HttpError(400, 'Name des Tablets: 2–60 Zeichen.');
    if (!SCOPES.includes(scope)) throw new HttpError(400, 'Einsatzort ungültig.');

    const asUser = userClient(c.token);
    const { data: ok, error: e1 } = await asUser.rpc('can_admin', { p_org: orgId });
    if (e1) throw e1;
    if (!ok) throw new HttpError(403, 'Tablets verwalten Host und Administrator.');

    const admin = adminClient();
    const { data: created, error: e2 } = await admin.auth.admin.createUser({
      email: `geraet-${randomUUID()}@geraete.allican.invalid`, password: randomBytes(32).toString('base64url'), email_confirm: true,
      user_metadata: { kind: 'device', name }, app_metadata: { kind: 'device' },
    });
    if (e2 || !created.user) throw new HttpError(400, `Gerätekonto nicht angelegt: ${e2?.message ?? 'unbekannt'}`);

    const { data, error: e3 } = await asUser.rpc('device_register', {
      p_org: orgId, p_user: created.user.id, p_name: name, p_scope: scope,
      p_workplace: scope === 'arbeitsplatz' ? workplaceId : null, p_area: scope === 'bereich' ? areaKey : null,
    });
    if (e3) throw new HttpError(400, e3.message);
    return json(data);
  } catch (e) { return fail(e); }
}
