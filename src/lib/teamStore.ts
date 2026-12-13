// Aktionen Team-Board (AP B9). Lokal: commit() mit Audit-Trail. Mit Supabase (Bereich „team“): gleiche Prüfungen,
// dann RPC; Name, Zeit und Audit-Eintrag kommen vom Server.
import type { AppState, TeamPost } from '../types';
import { currentName } from './auth';
import { teamCloud } from './cloudWrite';
import { workerState } from './db/worker';
import { commit, getState, setSlices } from './store';
import { TEAM_KIND_LABEL, teamPostError, type PersonName, type TeamDraft } from './teamLogic';
import { todayISO, uuid } from './util';

const st = () => getState();
export const postsOf = (s: Pick<AppState, 'teamPosts'> = st()) => s.teamPosts ?? [];
/** Teams aus Arbeitsplätzen und Mitarbeiterstamm (der Server prüft gegen dieselbe Menge) */
export const boardTeams = (s: Pick<AppState, 'workplaces' | 'employees'> = st()) =>
  [...new Set([...(s.workplaces ?? []).filter((w) => w.active).map((w) => w.team), ...(s.employees ?? []).filter((e) => e.active).map((e) => e.team)])].sort((a, b) => a.localeCompare(b, 'de'));
export const boardPeople = (s: AppState = st()): PersonName[] => [...(s.employees ?? []), ...(s.users ?? []).filter((u) => u.kind !== 'device')];
/** Veröffentlichen und Ausblenden ab „Bearbeiten & Freigeben“, nie vom Tablet */
export const canPublish = () => ['host', 'admin', 'freigabe'].includes(st().userLevel ?? '') && !workerState().device;

const put = (p: TeamPost) => { const l = postsOf(); setSlices({ teamPosts: l.some((x) => x.id === p.id) ? l.map((x) => (x.id === p.id ? p : x)) : [...l, p] }); };
const log = (p: TeamPost, text: string) => ({ entityType: 'teampost' as const, entityId: p.id, ref: 'Team-Board', text });
type Res = { ok: boolean; msg: string };

export const actT = {
  async publish(d: TeamDraft): Promise<Res> {
    if (!canPublish()) return { ok: false, msg: 'Veröffentlichen ab „Bearbeiten & Freigeben“.' };
    const err = teamPostError(d, boardTeams(), boardPeople(), todayISO());
    if (err) return { ok: false, msg: err };
    const cloud = teamCloud();
    try {
      if (cloud) put(await cloud.publish(d));
      else {
        const p: TeamPost = { id: uuid(), kind: d.kind, title: d.title.trim(), body: d.body.trim(), team: d.team, date: d.date, hidden: false, hiddenReason: '', createdAt: new Date().toISOString(), createdBy: currentName() ?? 'Unbekannt' };
        commit((s) => ({ ...s, teamPosts: [...(s.teamPosts ?? []), p] }), log(p, `Team-Board veröffentlicht (${TEAM_KIND_LABEL[p.kind]}, Team ${p.team}): ${p.title}`));
      }
    } catch { return { ok: false, msg: '' }; } // Serverfehler meldet runQueued selbst
    return { ok: true, msg: 'Veröffentlicht.' };
  },
  async setHidden(id: string, hidden: boolean, reason = ''): Promise<Res> {
    const p = postsOf().find((x) => x.id === id);
    if (!p || !canPublish()) return { ok: false, msg: 'Ausblenden ab „Bearbeiten & Freigeben“.' };
    if (hidden && reason.trim().length < 3) return { ok: false, msg: 'Bitte einen Grund angeben.' };
    const cloud = teamCloud();
    try {
      if (cloud) put(await cloud.setHidden(id, hidden, reason.trim()));
      else commit((s) => ({ ...s, teamPosts: (s.teamPosts ?? []).map((x) => (x.id === id ? { ...x, hidden, hiddenReason: hidden ? reason.trim() : '' } : x)) }),
        log(p, hidden ? `Team-Board ausgeblendet: ${p.title} – ${reason.trim()}` : `Team-Board wieder eingeblendet: ${p.title}`));
    } catch { return { ok: false, msg: '' }; }
    return { ok: true, msg: hidden ? 'Ausgeblendet.' : 'Wieder sichtbar.' };
  },
};
