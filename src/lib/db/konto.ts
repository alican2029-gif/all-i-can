// Bereich „konto“ (AP 1b): Benutzer (memberships + RPC member_contacts), Unternehmen (organizations, Hauptstandort, org_settings)
// und Sicherheitsregeln (org_settings.security) aus Supabase. Typen passend zu supabase/migrations/*_core.sql,
// *_stammdaten.sql und *_anbindung.sql. Schreiben über cloudAuth.ts (runQueued), nie direkt aus der Oberfläche.
import { loadKiEntries } from './ki';
import { loadBrandingEntries } from './branding';
import type { AccessLevel, AppState, Company, Dept, SecurityPolicy, User } from '../../types';
import { setOrgTimeZone } from '../orgTime';
import { getActiveOrg, registerAdapter, reloadArea, runQueued } from './adapter';
import { sb } from './client';
import { PIN_RULES_DEFAULT } from '../pinLogic';
import { notifyOf } from '../notifyLogic';
import { EMPTY_BRANDING, brandingFromRow } from '../brandingLogic';

export interface MembershipRow {
  id: string; org_id: string; user_id: string; level: AccessLevel; areas: string[] | null; personnel_no: string; employee_id: string | null;
  first_name: string; last_name: string; initials: string; position: string; dept_code: string | null; home_site_id: string | null; color: string;
  must_change_pw: boolean; active: boolean; kind?: 'person' | 'device'; created_at: string; created_by: string | null; updated_at: string; updated_by: string | null;
}
export interface MemberViewRow extends MembershipRow { email: string | null; last_sign_in_at: string | null }
export interface OrgSettingsRow {
  org_id: string; erp_name: string; industry: 'metall' | 'kunststoff' | 'lebensmittel' | null; timezone: string; company_address: string; claim: string;
  security: { minPw: number; sessionMin: number; requireMixed: boolean; pinLen?: number; pinMaxFailed?: number; pinLockMin?: number; workerIdleMin?: number; workerMaxH?: number }; notify?: { handoverRemindMin: number; mail: boolean; handoverTo: string[] }; setup_at: string | null; demo_data: boolean; ai_live_content?: boolean; ai_asset_chat?: boolean; ai_provider?: 'sim' | 'n8n' | 'ollama'; ai_model?: string; updated_at: string; updated_by: string;   // updated_by setzt die Datenbank
}
export interface OrgMeta { orgId: string; slug: string; timezone: string; industry: OrgSettingsRow['industry']; demoData: boolean; setupAt: string | null; siteId: string | null }

export const DEFAULT_CLAIM = 'Alles im Blick. Alles geprüft. Alles verbessert.';
// Sperre nach Fehlversuchen übernimmt Supabase Auth – die beiden Werte bleiben nur für die lokale Anzeige
const AUTH_LOCK = { maxFailed: 5, lockMin: 15 };

/** Mitgliedschaft (+ E-Mail/letzte Anmeldung für Host/Admin) → Benutzer der App. id = Supabase-Benutzer-ID. */
export function userFromRow(r: MembershipRow, v?: Pick<MemberViewRow, 'email' | 'last_sign_in_at'>): User {
  return {
    id: r.user_id, personalNr: r.personnel_no, firstName: r.first_name, lastName: r.last_name, email: v?.email ?? '', phone: '',
    dept: (r.dept_code ?? '') as Dept | '', position: r.position, site: '', level: r.level, areas: r.areas, active: r.active,
    pwHash: '', salt: '', mustChange: false, createdAt: r.created_at, createdBy: '', lastLogin: v?.last_sign_in_at ?? null,
    failed: 0, lockedUntil: null, color: r.color, short: r.initials || undefined, kind: r.kind ?? 'person',
  };
}
export const securityFromRow = (r: OrgSettingsRow | null): SecurityPolicy => ({
  minPw: r?.security.minPw ?? 8, sessionMin: r?.security.sessionMin ?? 60, requireMixed: r?.security.requireMixed ?? true, ...AUTH_LOCK,
  ...PIN_RULES_DEFAULT, ...pick(r?.security),
});
const PIN_KEYS = ['pinLen', 'pinMaxFailed', 'pinLockMin', 'workerIdleMin', 'workerMaxH'] as const;
const pick = (x?: Partial<Record<(typeof PIN_KEYS)[number], number>>) => Object.fromEntries(PIN_KEYS.filter((k) => typeof x?.[k] === 'number').map((k) => [k, x![k]]));
export const securityToRow = (p: SecurityPolicy): OrgSettingsRow['security'] => ({
  minPw: Math.round(p.minPw), sessionMin: Math.round(p.sessionMin), requireMixed: p.requireMixed,
  ...Object.fromEntries(PIN_KEYS.filter((k) => typeof p[k] === 'number').map((k) => [k, Math.round(p[k]!)])),
});

let meta: OrgMeta | null = null;
export const orgMeta = () => meta;

async function loadKonto(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [org, site, settings, members, view, feat, brand] = await Promise.all([
    c.from('organizations').select('id, name, slug').eq('id', orgId).single(),
    c.from('sites').select('id, name, address').eq('org_id', orgId).eq('is_main', true).maybeSingle(),
    c.from('org_settings').select('*').eq('org_id', orgId).maybeSingle(),
    c.from('memberships').select('*').eq('org_id', orgId),
    c.rpc('member_contacts', { p_org: orgId }),   // E-Mail + letzte Anmeldung; leer für alle außer Host/Admin
    c.rpc('feature_flags_get', { p_org: orgId }),   // Module & Funktionen der Firma (7a); alle aktiven Mitglieder dürfen lesen
    c.rpc('branding_get', { p_org: orgId }),   // Logo und Akzentfarbe (7b); nur angemeldete Mitglieder, nie anon
  ]);
  for (const r of [org, site, settings, members, view]) if (r.error) throw r.error;
  const s = settings.data as OrgSettingsRow | null;
  const extra = new Map(((view.data ?? []) as Pick<MemberViewRow, 'user_id' | 'email' | 'last_sign_in_at'>[]).map((v) => [v.user_id, v]));
  const users = ((members.data ?? []) as MembershipRow[]).map((r) => userFromRow(r, extra.get(r.user_id)));
  const o = org.data as { id: string; name: string; slug: string };
  const st = site.data as { id: string; name: string; address: string } | null;
  meta = { orgId, slug: o.slug, timezone: s?.timezone ?? 'Europe/Vienna', industry: s?.industry ?? null, demoData: !!s?.demo_data, setupAt: s?.setup_at ?? null, siteId: st?.id ?? null };
  setOrgTimeZone(meta.timezone);   // Tag/Schicht einer Meldung in der Zeitzone der Firma (wie fsk_counts in der Datenbank)
  const company: Company = { name: o.name, site: st?.name ?? '', address: s?.company_address || st?.address || '', claim: s?.claim ?? DEFAULT_CLAIM };
  return { users, company, security: securityFromRow(s), notify: notifyOf(s?.notify), aiLive: !!s?.ai_live_content, aiAsset: !!s?.ai_asset_chat, features: featuresOf(feat.data), aiConfig: s?.ai_provider ? { provider: s.ai_provider, model: s.ai_model ?? '' } : undefined, serverAudit: { ki: await loadKiEntries(orgId), branding: await loadBrandingEntries(orgId) }, branding: brand.error ? EMPTY_BRANDING : brandingFromRow(brand.data) };
}

/** Antwort von feature_flags_get → nur echte Schalter (boolean); alles andere fällt auf den Standard zurück */
const featuresOf = (d: unknown): Record<string, boolean> | undefined => {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return undefined;
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(d)) if (typeof v === 'boolean') out[k] = v;
  return out;
};

registerAdapter({ area: 'konto', slices: ['users', 'company', 'security', 'notify', 'aiLive', 'aiAsset', 'features', 'aiConfig', 'serverAudit', 'branding'], load: loadKonto });

/** Modul oder KI-Schalter der Firma ändern (7a): einziger Weg ist feature_flag_set – prüft Rechte (Host/Admin, nie Tablet), Abhängigkeiten und schreibt den Audit-Trail */
export const setFeatureCloud = (key: string, value: boolean) => runQueued('konto', async () => {
  const orgId = getActiveOrg();
  if (!orgId) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  const r = await sb().rpc('feature_flag_set', { p_org: orgId, p_key: key, p_value: value });
  if (r.error) throw r.error;
  await reloadArea('konto').catch(() => undefined);
  // Live-Sitzungen werden bei ausgeschaltetem Modul gar nicht geladen – beim Ein- und Ausschalten neu laden
  if (key === 'live') await reloadArea('sitzungen').catch(() => undefined);
});

/** KI-Anbieter und Ollama-Modell der Firma (D5b) – ändern dürfen nur Host und Administratoren (RLS), Protokoll per Trigger */
export const setAiConfig = (provider: 'sim' | 'n8n' | 'ollama', model: string) => runQueued('konto', async () => {
  const orgId = getActiveOrg();
  if (!orgId) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  const r = await sb().from('org_settings').update({ ai_provider: provider, ai_model: model }).eq('org_id', orgId).select('org_id');
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error('Keine Berechtigung (nur Host und Administratoren).');
});
