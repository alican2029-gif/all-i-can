// Bereich „feedback“ (AP B7): Abschluss-Feedback aus Supabase (supabase/migrations/*_abschluss_feedback.sql).
//   Lesen: closure_feedback (RLS: wer den Vorgang sieht). Schreiben: nur closure_feedback_submit.
// Den Audit-Eintrag (entity_type 8d bzw. projekt) laden die Bereiche „fehler“ und „projekte“ – deshalb dort neu laden.
import type { AppState, ClosureFeedback, ClosureRef } from '../../types';
import { registerClosureWriter } from '../cloudWrite';
import { backendOf, getActiveOrg, registerAdapter, reloadArea, runQueued } from './adapter';
import { sb } from './client';

const AREA = 'feedback' as const;
interface Row { id: string; ref_type: ClosureRef; ref_id: string; user_id: string; by_name: string; goal: number; teamwork: number; effort: number; knowledge: number; went_well: string; improve: string; created_at: string }
const fromRow = (r: Row): ClosureFeedback => ({ id: r.id, refType: r.ref_type, refId: r.ref_id, userId: r.user_id, byName: r.by_name, goal: r.goal, teamwork: r.teamwork, effort: r.effort, knowledge: r.knowledge, wentWell: r.went_well, improve: r.improve, createdAt: r.created_at });
const one = <T>(r: { data: unknown; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };

async function load(orgId: string): Promise<Partial<AppState>> {
  const rows = one<Row[]>(await sb().from('closure_feedback').select('*').eq('org_id', orgId).order('created_at').limit(2000));
  return { closureFeedback: rows.map(fromRow) };
}
registerAdapter({ area: AREA, slices: ['closureFeedback'], load });

registerClosureWriter({
  active: () => backendOf(AREA) === 'supabase' && !!getActiveOrg(),
  submit: (refType, refId, x) => runQueued(AREA, async () => {
    const saved = fromRow(one<Row>(await sb().rpc('closure_feedback_submit', {
      p_ref_type: refType, p_ref_id: refId, p_goal: x.goal, p_teamwork: x.teamwork, p_effort: x.effort, p_knowledge: x.knowledge, p_well: x.wentWell, p_improve: x.improve })));
    await reloadArea(refType === '8d' ? 'fehler' : 'projekte').catch(() => undefined);
    return saved;
  }),
});
