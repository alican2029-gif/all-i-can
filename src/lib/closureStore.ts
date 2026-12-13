// Aktionen Abschluss-Feedback (AP B7). Lokal: commit() mit Audit-Trail. Mit Supabase (Bereich „feedback“):
// gleiche Prüfungen, dann RPC; Name, Zeit und Audit-Eintrag kommen vom Server.
import type { ClosureFeedback, ClosureRef } from '../types';
import { currentName, currentUser } from './auth';
import { closureCloud } from './cloudWrite';
import { closureError, feedbackFor, type ClosureInput } from './closureLogic';
import { canAccess } from './perm';
import { commit, getState, setSlices } from './store';
import { uuid } from './util';

const st = () => getState();
const areaOf = (t: ClosureRef) => (t === '8d' ? '8d' : 'projekte');

/** Ab „Bearbeiten“ mit Zugriff auf den Bereich des Vorgangs (der Server prüft dasselbe) */
export function canGiveClosure(t: ClosureRef): boolean {
  const s = st();
  const area = areaOf(t);
  return ['host', 'admin', 'freigabe', 'bearbeiten'].includes(s.userLevel ?? '') && canAccess(s.role, area) && (!s.allowedAreas || s.allowedAreas.includes(area));
}
export const ownClosure = (list: ClosureFeedback[], t: ClosureRef, id: string) => feedbackFor(list, t, id).find((f) => f.userId === currentUser()?.id);

export const actF = {
  async submit(refType: ClosureRef, ref: { id: string; nr: string }, input: ClosureInput): Promise<{ ok: boolean; msg: string }> {
    if (!canGiveClosure(refType)) return { ok: false, msg: 'Feedback ab „Bearbeiten“ mit Zugriff auf den Vorgang.' };
    const err = closureError(input);
    if (err) return { ok: false, msg: err };
    if (ownClosure(st().closureFeedback ?? [], refType, ref.id)) return { ok: false, msg: 'Du hast zu diesem Vorgang schon Feedback gegeben.' };
    const cloud = closureCloud();
    try {
      if (cloud) {
        const saved = await cloud.submit(refType, ref.id, input);
        setSlices({ closureFeedback: [...(st().closureFeedback ?? []).filter((f) => f.id !== saved.id), saved] });
      } else {
        const f: ClosureFeedback = {
          id: uuid(), refType, refId: ref.id, userId: currentUser()?.id ?? '', byName: currentName() ?? 'Unbekannt',
          goal: input.goal, teamwork: input.teamwork, effort: input.effort, knowledge: input.knowledge,
          wentWell: input.wentWell.trim(), improve: input.improve.trim(), createdAt: new Date().toISOString(),
        };
        commit((s) => ({ ...s, closureFeedback: [...(s.closureFeedback ?? []), f] }),
          { entityType: refType, entityId: ref.id, ref: ref.nr, text: `Abschluss-Feedback abgegeben: Ziel ${f.goal}, Zusammenarbeit ${f.teamwork}, Aufwand ${f.effort}, Wissen ${f.knowledge} (von 5)` });
      }
    } catch { return { ok: false, msg: '' }; } // Serverfehler meldet runQueued selbst
    return { ok: true, msg: 'Danke – dein Feedback ist gespeichert.' };
  },
};
