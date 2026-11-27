// Eigenes Passwort setzen oder ändern (AP 1b). Supabase kennt nur eine Passwortregel für das ganze Projekt – jede Firma
// hat aber eigene Regeln (org_settings.security). Deshalb läuft das Speichern hier: strengste Regel aller Firmen der
// Person prüfen, dann mit service_role setzen.
//   POST /api/profile/password   { mode: 'change', current, password }   bisheriges Passwort wird geprüft
//   POST /api/profile/password   { mode: 'set', password }                nur direkt nach Einladungs-/Passwort-Link (≤ 60 min)
import { HttpError, adminClient, anonClient, caller, fail, json, pwProblems, readJson, strictestPolicy, throttle, userClient } from '../../../../src/lib/server/supa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const LINK_METHODS = new Set(['invite', 'recovery', 'otp', 'magiclink', 'email/signup']);

export async function POST(req: Request) {
  try {
    const c = await caller(req);
    throttle(`pw:${c.user.id}`, 6);
    const b = await readJson<{ mode?: unknown; current?: unknown; password?: unknown }>(req);
    const password = typeof b.password === 'string' ? b.password : '';
    if (b.mode === 'set') {
      const fresh = c.amr.some((a) => LINK_METHODS.has(a.method) && Date.now() / 1000 - a.timestamp < 3600);
      if (!fresh) throw new HttpError(403, 'Bitte das bisherige Passwort angeben (Link ist älter als 60 Minuten).');
    } else if (b.mode === 'change') {
      const current = typeof b.current === 'string' ? b.current : '';
      const r = await anonClient().auth.signInWithPassword({ email: c.user.email ?? '', password: current });
      if (r.error) throw new HttpError(400, 'Das bisherige Passwort stimmt nicht.');
      if (current === password) throw new HttpError(400, 'Das neue Passwort muss sich vom alten unterscheiden.');
    } else throw new HttpError(400, 'Unbekannte Aktion.');
    const pr = pwProblems(password, await strictestPolicy(c.user.id));
    if (pr.length) throw new HttpError(400, 'Neues Passwort braucht: ' + pr.join(', '));
    const { error } = await adminClient().auth.admin.updateUserById(c.user.id, { password });
    if (error) throw new HttpError(400, /weak|pwned|leaked/i.test(error.message) ? 'Dieses Passwort ist zu unsicher (z. B. aus bekannten Datenlecks) – bitte ein anderes wählen.' : error.message);
    // Protokoll in allen Firmen der Person
    const a = adminClient();
    const { data: ms } = await a.from('memberships').select('org_id').eq('user_id', c.user.id).eq('active', true);
    await Promise.all((ms ?? []).map((m: { org_id: string }) => userAudit(c.token, m.org_id, c.user.id, b.mode === 'set' ? 'Passwort festgelegt' : 'Passwort geändert')));
    return json({ ok: true });
  } catch (e) { return fail(e); }
}

/** Eintrag im Namen der Person (audit_event prüft die Mitgliedschaft) */
async function userAudit(token: string, org: string, uid: string, text: string) {
  await userClient(token).rpc('audit_event', { p_org: org, p_action: 'system', p_entity: 'auth', p_entity_id: uid, p_ref: 'Verwaltung', p_text: text });
}
