// Betreiber: Firmen anzeigen und neue Firma anlegen (AP 1b). Betreiber = Benutzer-ID in OPERATOR_USER_IDS (.env.local).
//   GET  /api/operator/orgs   → { orgs: [...] }
//   POST /api/operator/orgs   { name, slug, siteName, timezone, industry, demo, redirectTo,
//                               host: { email, firstName, lastName },
//                               setup: { p_departments, p_locations, p_lists, p_tpl_lists, p_tpl_shifts },     (aus orgSetup.ts)
//                               demoData?: { groups, products, variants, rules, norms } }
//     → { orgId, host: 'invited' | 'added', setup, demo }
// Ablauf: Host einladen bzw. vorhandenes Konto finden → org_create → org_setup (Startwerte + Branchen-Vorlage) →
// optional demo_seed + demo_seed_content (AP 1k: alle Fachbereiche) + demo_seed_suppliers (AP 3g) + demo_seed_ap5 (AP 5g) + demo_seed_phase_a (AP 5l) + demo_seed_phase_b (B12) + demo_seed_phase_c (4f). Nichts wird gelöscht: Bricht ein Schritt ab, bleibt die Firma „Einrichtung unvollständig“ und
// derselbe Aufruf mit demselben Kürzel setzt die Einrichtung fort (jeder Schritt ist wiederholbar).
import { EMAIL_RE, HttpError, adminClient, caller, fail, isOperator, json, readJson, str, throttle } from '../../../../src/lib/server/supa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const INDUSTRIES = ['metall', 'kunststoff', 'lebensmittel'];
// Läufe dieses Servers pro Kürzel: ein zweiter gleichzeitiger Aufruf (Doppelklick) wird abgewiesen (7c)
const running = new Set<string>();

async function operator(req: Request) {
  const c = await caller(req);
  if (!isOperator(c.user.id)) throw new HttpError(403, 'Nur für den Betreiber (OPERATOR_USER_IDS).');
  return c;
}

export async function GET(req: Request) {
  try {
    await operator(req);
    const a = adminClient();
    const [orgs, settings, members] = await Promise.all([
      a.from('organizations').select('id, name, slug, active, created_at, deactivated_at, deactivated_reason').order('created_at', { ascending: false }),
      a.from('org_settings').select('org_id, setup_at, industry, demo_data'),
      a.from('memberships').select('org_id, level, active, first_name, last_name'),
    ]);
    for (const r of [orgs, settings, members]) if (r.error) throw r.error;
    type S = { org_id: string; setup_at: string | null; industry: string | null; demo_data: boolean };
    type M = { org_id: string; level: string; active: boolean; first_name: string; last_name: string };
    const set = new Map(((settings.data ?? []) as S[]).map((s) => [s.org_id, s]));
    const mem = (members.data ?? []) as M[];
    return json({
      orgs: ((orgs.data ?? []) as { id: string; name: string; slug: string; active: boolean; created_at: string; deactivated_at: string | null; deactivated_reason: string | null }[]).map((o) => {
        const h = mem.find((m) => m.org_id === o.id && m.level === 'host' && m.active);
        return {
          id: o.id, name: o.name, slug: o.slug, active: o.active, createdAt: o.created_at, deactivatedAt: o.deactivated_at, deactivatedReason: o.deactivated_reason, setupAt: set.get(o.id)?.setup_at ?? null,
          industry: set.get(o.id)?.industry ?? null, demoData: !!set.get(o.id)?.demo_data,
          members: mem.filter((m) => m.org_id === o.id && m.active).length, host: h ? `${h.first_name} ${h.last_name}` : '–',
        };
      }),
    });
  } catch (e) { return fail(e); }
}

// PATCH { orgId, action: 'deactivate' | 'reactivate', reason } – Firma stilllegen bzw. wieder öffnen (7d). Nie löschen; Grund Pflicht (10–500 Zeichen).
export async function PATCH(req: Request) {
  try {
    const c = await operator(req);
    throttle(`orgstatus:${c.user.id}`, 20);
    const b = await readJson<Record<string, unknown>>(req);
    const orgId = str(b.orgId, 40), action = str(b.action, 20), reason = str(b.reason, 500);
    if (!/^[0-9a-f-]{36}$/i.test(orgId)) throw new HttpError(400, 'Firma fehlt.');
    if (action !== 'deactivate' && action !== 'reactivate') throw new HttpError(400, 'Aktion: deactivate oder reactivate.');
    if (reason.length < 10) throw new HttpError(400, 'Grund angeben (mindestens 10 Zeichen).');
    const { error } = await adminClient().rpc(action === 'deactivate' ? 'org_deactivate' : 'org_reactivate', { p_org: orgId, p_reason: reason });
    if (error) throw new HttpError(400, error.message);
    return json({ ok: true });
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  try {
    const c = await operator(req);
    throttle(`orgs:${c.user.id}`, 10);
    const b = await readJson<Record<string, unknown>>(req);
    const name = str(b.name, 80), slug = str(b.slug, 40).toLowerCase(), siteName = str(b.siteName, 80) || 'Hauptstandort';
    const timezone = str(b.timezone, 60) || 'Europe/Vienna', industry = str(b.industry, 20), redirectTo = str(b.redirectTo, 300);
    const host = (b.host ?? {}) as Record<string, unknown>;
    const email = str(host.email, 254).toLowerCase(), firstName = str(host.firstName, 60), lastName = str(host.lastName, 60);
    const setup = (b.setup ?? {}) as Record<string, unknown>;
    if (!name) throw new HttpError(400, 'Firmenname fehlt.');
    if (!/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(slug)) throw new HttpError(400, 'Kürzel: Kleinbuchstaben, Ziffern, Bindestrich (z. B. muster-fertigung).');
    if (!INDUSTRIES.includes(industry)) throw new HttpError(400, 'Branche fehlt.');
    if (!EMAIL_RE.test(email) || !firstName || !lastName) throw new HttpError(400, 'Host: E-Mail, Vor- und Nachname angeben.');
    if (!/^https?:\/\//.test(redirectTo)) throw new HttpError(400, 'Adresse der App fehlt.');
    // 7c „Demo-Firma in einem Klick“: nur Demo-Kürzel, Name mit „(Demo)“, immer mit Demo-Daten
    if (b.kind === 'demo') {
      if (!/^demo-\d{6}-\d{1,3}$/.test(slug) || !name.includes('(Demo)') || b.demo !== true) throw new HttpError(400, 'Demo-Firma: Kürzel demo-JJMMTT-n, Name mit „(Demo)“ und Demo-Daten sind Pflicht.');
    }
    if (running.has(slug)) throw new HttpError(409, `Für „${slug}“ läuft bereits eine Einrichtung – bitte kurz warten.`);
    running.add(slug);
    try {
    const a = adminClient();

    // 1. Host-Konto
    const { data: found, error: e1 } = await a.rpc('user_id_by_email', { p_email: email });
    if (e1) throw e1;
    let userId = found as string | null;
    let hostStatus: 'invited' | 'added' = 'added';
    if (!userId) {
      const { data, error } = await a.auth.admin.inviteUserByEmail(email, { redirectTo, data: { first_name: firstName, last_name: lastName } });
      if (error || !data.user) throw new HttpError(400, `Einladung nicht möglich: ${error?.message ?? 'unbekannt'}`);
      userId = data.user.id; hostStatus = 'invited';
    }

    // 2. Firma (oder unvollständige Einrichtung mit gleichem Kürzel fortsetzen)
    const { data: prev, error: e2 } = await a.from('organizations').select('id, active').eq('slug', slug).maybeSingle();
    if (e2) throw e2;
    if (prev && !(prev as { active: boolean }).active) throw new HttpError(409, `Firma „${slug}“ ist deaktiviert – erst reaktivieren, dann fortsetzen.`);
    let orgId = (prev as { id: string } | null)?.id ?? null;
    if (orgId) {
      // gleiche Firma nur mit demselben Host fortsetzen (org_setup und demo_seed ändern Vorhandenes nicht)
      const { data: h } = await a.from('memberships').select('user_id').eq('org_id', orgId).eq('level', 'host').eq('active', true).maybeSingle();
      if ((h as { user_id: string } | null)?.user_id !== userId) throw new HttpError(409, `Kürzel „${slug}“ ist schon vergeben.`);
    } else {
      const { data, error } = await a.rpc('org_create', { p_name: name, p_slug: slug, p_host_user: userId, p_first_name: firstName, p_last_name: lastName, p_site_code: 'HQ', p_site_name: siteName });
      if (error) throw new HttpError(400, `Firma anlegen: ${error.message}`);
      orgId = data as string;
      // Startprofil „QMS-Kern“ (Lehrlingsplan, Team-Board, Live, Anlagen, Schichtübergabe, Lagerplatz-Teil geparkt); nichts wird gelöscht, Host/Admin schalten einzeln wieder ein
      const pf = await a.rpc('org_apply_profile', { p_org: orgId, p_profile: 'qms_kern' });
      if (pf.error) throw new HttpError(400, `Firma angelegt, Startprofil fehlgeschlagen (Host wendet es unter Verwaltung → Module & Funktionen an): ${pf.error.message}`);
    }

    // 3. Startwerte + Branchen-Vorlage
    const { data: res, error: e3 } = await a.rpc('org_setup', {
      p_org: orgId, p_departments: setup.p_departments ?? [], p_locations: setup.p_locations ?? [], p_lists: setup.p_lists ?? {},
      p_industry: industry, p_tpl_lists: setup.p_tpl_lists ?? {}, p_tpl_shifts: setup.p_tpl_shifts ?? null, p_timezone: timezone,
    });
    if (e3) throw new HttpError(400, `Firma angelegt, Einrichtung unvollständig (erneut „Anlegen“ setzt fort): ${e3.message}`);

    // 4. Demo-Daten
    let demo: unknown = null;
    if (b.demo === true) {
      const d = (b.demoData ?? {}) as Record<string, unknown>;
      const { data, error } = await a.rpc('demo_seed', { p_org: orgId, p_groups: d.groups ?? [], p_products: d.products ?? [], p_variants: d.variants ?? [] });
      if (error) throw new HttpError(400, `Firma eingerichtet, Demo-Daten fehlgeschlagen (erneut „Anlegen“ versucht es noch einmal): ${error.message}`);
      // AP 1k: alle übrigen Fachbereiche (nur Bereiche ohne Daten – erneutes „Anlegen“ ergänzt, ändert aber nichts Vorhandenes)
      const c = await a.rpc('demo_seed_content', { p_org: orgId, p_extra: { rules: d.rules ?? [], norms: d.norms ?? [] } });
      if (c.error) throw new HttpError(400, `Firma eingerichtet, Demo-Daten unvollständig (erneut „Anlegen“ setzt fort): ${c.error.message}`);
      // AP 3g: Lieferanten, Lieferantenaudit, Fehlerkosten und Einsparung (ebenfalls nur, wo noch nichts da ist)
      const l = await a.rpc('demo_seed_suppliers', { p_org: orgId });
      if (l.error) throw new HttpError(400, `Firma eingerichtet, Demo-Daten Lieferanten unvollständig (erneut „Anlegen“ setzt fort): ${l.error.message}`);
      // AP 5g: Unterweisung, Bildanleitung und Schichtübergaben (ebenfalls nur, wo noch nichts da ist)
      const a5 = await a.rpc('demo_seed_ap5', { p_org: orgId });
      if (a5.error) throw new HttpError(400, `Firma eingerichtet, Demo-Daten AP 5 unvollständig (erneut „Anlegen“ setzt fort): ${a5.error.message}`);
      // 5l: Erinnerung bei nicht übernommener Schichtübergabe in der Glocke (ohne Mailversand)
      const pa = await a.rpc('demo_seed_phase_a', { p_org: orgId });
      if (pa.error) throw new HttpError(400, `Firma eingerichtet, Demo-Daten Phase A unvollständig (erneut „Anlegen“ setzt fort): ${pa.error.message}`);
      // B12: LPA, Schulungstermin, Abschluss-Feedback, Team-Board, Lehrlingsplan
      const pb = await a.rpc('demo_seed_phase_b', { p_org: orgId });
      if (pb.error) throw new HttpError(400, `Firma eingerichtet, Demo-Daten Phase B unvollständig (erneut „Anlegen“ setzt fort): ${pb.error.message}`);
      // 4f: Workshop-Board, Quiz, Q&A und zwei Puls-Checks (fiktive Spitznamen)
      const pc = await a.rpc('demo_seed_phase_c', { p_org: orgId });
      if (pc.error) throw new HttpError(400, `Firma eingerichtet, Demo-Daten Phase C unvollständig (erneut „Anlegen“ setzt fort): ${pc.error.message}`);
      demo = { artikel: data, bereiche: c.data, lieferanten: l.data, ap5: a5.data, phaseA: pa.data, phaseB: pb.data, phaseC: pc.data };
    }
    return json({ orgId, host: hostStatus, setup: res, demo });
    } finally { running.delete(slug); }
  } catch (e) { return fail(e); }
}
