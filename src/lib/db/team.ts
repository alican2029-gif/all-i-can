// Bereich „team“ (AP B9): Team-Board aus Supabase (supabase/migrations/*_team_board.sql).
//   Lesen: team_posts (RLS: alle Mitglieder; Ausgeblendetes nur für Freigebende), Audit (entity_type teampost).
//   Schreiben: nur team_post_publish / team_post_set_hidden.
// Setzt schulungen und pruefkarten voraus (Teams und Namensprüfung am Server).
import type { AppState, AuditEntry, TeamPost, TeamPostKind } from '../../types';
import { registerTeamWriter } from '../cloudWrite';
import { auditRoleOf, type AuditTrailRow } from '../masterDataDb';
import { backendOf, getActiveOrg, registerAdapter, reloadArea, runQueued } from './adapter';
import { sb } from './client';

const AREA = 'team' as const;
const AUDIT_COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';
interface Row { id: string; kind: TeamPostKind; title: string; body: string; team: string; event_date: string; hidden: boolean; hidden_reason: string; created_at: string; created_by: string }
const fromRow = (r: Row): TeamPost => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, team: r.team, date: r.event_date, hidden: r.hidden, hiddenReason: r.hidden_reason, createdAt: r.created_at, createdBy: r.created_by });
const entry = (r: AuditTrailRow): AuditEntry => ({ id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash, entityType: 'teampost', entityId: r.entity_id, ref: r.ref ?? '', text: r.text });
const one = <T>(r: { data: unknown; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };

async function load(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [posts, audit] = await Promise.all([
    c.from('team_posts').select('*').eq('org_id', orgId).order('event_date', { ascending: false }).limit(300),
    c.from('audit_trail_v').select(AUDIT_COLS).eq('org_id', orgId).eq('entity_type', 'teampost').order('at', { ascending: false }).limit(300),
  ]);
  return { teamPosts: one<Row[]>(posts).map(fromRow), serverAudit: { [AREA]: one<AuditTrailRow[]>(audit).map(entry).reverse() } };
}
registerAdapter({ area: AREA, slices: ['teamPosts', 'serverAudit'], load });

const orgId = (): string => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.'); return o; };
const saved = async (r: { data: unknown; error: unknown }) => {
  const p = fromRow(one<Row>(r));
  await reloadArea(AREA).catch(() => undefined);
  return p;
};
registerTeamWriter({
  active: () => backendOf(AREA) === 'supabase',
  publish: (d) => runQueued(AREA, async () => saved(await sb().rpc('team_post_publish', { p_org: orgId(), p_kind: d.kind, p_title: d.title, p_body: d.body, p_team: d.team, p_date: d.date }))),
  setHidden: (id, hidden, reason) => runQueued(AREA, async () => saved(await sb().rpc('team_post_set_hidden', { p_post: id, p_hidden: hidden, p_reason: reason }))),
});
