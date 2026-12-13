// Bereich „lpa“ (AP B2): LPA-Durchführung aus Supabase. Tabellen und RPCs aus supabase/migrations/*_lpa.sql, Mapper in ../lpaDb.ts.
//   Lesen:     Startliste per RPC lpa_templates, freigegebene LPA-Stände, Durchgänge und Antworten (RLS), Audit (entity_type lpa).
//   Schreiben: nur per RPC (ab „Begrenzt bearbeiten“, am Tablet mit angemeldetem Werker).
// Setzt checklisten, massnahmen und dateien (Fotos) voraus.
import type { AppState } from '../../types';
import { versionFromRow, type ChecklistVersionRow } from '../checklistDb';
import { registerLpaWriter } from '../cloudWrite';
import { answerFromRow, lpaAuditEntry, planFromRow, reportFromRow, runFromRow, templateFromRow, type LpaAnswerRow, type LpaPlanRow, type LpaReportRow, type LpaRunRow, type LpaTemplateRow } from '../lpaDb';
import type { AuditTrailRow } from '../masterDataDb';
import { backendOf, getActiveOrg, registerAdapter, reloadArea, runQueued } from './adapter';
import { sb } from './client';

const AREA = 'lpa' as const;
const AUDIT_COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';
const RUN_LIMIT = 200;
const org = (): string => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.'); return o; };
const one = <T>(r: { data: unknown; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };

async function load(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [templates, runs, audit, plans, report] = await Promise.all([
    c.rpc('lpa_templates', { p_org: orgId }),
    c.from('lpa_runs').select('*').eq('org_id', orgId).order('started_at', { ascending: false }).limit(RUN_LIMIT),
    c.from('audit_trail_v').select(AUDIT_COLS).eq('org_id', orgId).eq('entity_type', 'lpa').order('at', { ascending: false }).limit(800),
    c.from('lpa_plans').select('*').eq('org_id', orgId).order('created_at'),
    c.rpc('lpa_report', { p_org: orgId }),
  ]);
  const t = one<LpaTemplateRow[]>(templates) ?? [];
  const r = one<LpaRunRow[]>(runs);
  const versionIds = [...new Set([...t.map((x) => x.version_id), ...r.map((x) => x.version_id)])];
  const [versions, answers] = await Promise.all([
    versionIds.length ? c.from('checklist_versions').select('*').in('id', versionIds) : Promise.resolve({ data: [], error: null }),
    r.length ? c.from('lpa_answers').select('*').in('run_id', r.map((x) => x.id)) : Promise.resolve({ data: [], error: null }),
  ]);
  return {
    lpaPlans: one<LpaPlanRow[]>(plans).map(planFromRow),
    lpaReport: reportFromRow(one<LpaReportRow>(report)),
    lpaTemplates: t.map(templateFromRow),
    lpaVersions: one<ChecklistVersionRow[]>(versions).map(versionFromRow),
    lpaRuns: r.map(runFromRow),
    lpaAnswers: one<LpaAnswerRow[]>(answers).map(answerFromRow),
    serverAudit: { [AREA]: one<AuditTrailRow[]>(audit).map(lpaAuditEntry).reverse() },
  };
}
registerAdapter({ area: AREA, slices: ['lpaPlans', 'lpaReport', 'lpaTemplates', 'lpaVersions', 'lpaRuns', 'lpaAnswers', 'serverAudit'], load });

registerLpaWriter({
  active: () => backendOf(AREA) === 'supabase',
  start: (checklistId, workplaceId, layer) => runQueued(AREA, async () => runFromRow(one<LpaRunRow>(await sb().rpc('lpa_start', { p_checklist: checklistId, p_workplace: workplaceId, p_layer: layer })))),
  answer: (runId, a) => runQueued(AREA, async () => answerFromRow(one<LpaAnswerRow>(await sb().rpc('lpa_answer', {
    p_run: runId, p_item: a.itemId, p_result: a.result, p_value: a.value, p_note: a.note, p_photo: a.photoKey, p_fixed: a.fixedNow })))),
  finish: (runId) => runQueued(AREA, async () => runFromRow(one<LpaRunRow>(await sb().rpc('lpa_finish', { p_run: runId })))),
  cancel: (runId, reason) => runQueued(AREA, async () => runFromRow(one<LpaRunRow>(await sb().rpc('lpa_cancel', { p_run: runId, p_reason: reason })))),
  createPlan: (p) => runQueued(AREA, async () => planFromRow(one<LpaPlanRow>(await sb().rpc('lpa_plan_create', {
    p_checklist: p.checklistId, p_workplace: p.workplaceId, p_layer: p.layer, p_rhythm: p.rhythm, p_target: p.target, p_owner: p.owner, p_valid_from: p.validFrom || null })))),
  updatePlan: (id, owner, active) => runQueued(AREA, async () => planFromRow(one<LpaPlanRow>(await sb().rpc('lpa_plan_update', { p_plan: id, p_owner: owner, p_active: active })))),
  measure: (runId, itemId, title, owner, due) => runQueued(AREA, async () => {
    const a = answerFromRow(one<LpaAnswerRow>(await sb().rpc('lpa_measure', { p_run: runId, p_item: itemId, p_title: title, p_owner: owner, p_due: due || null })));
    await reloadArea('massnahmen').catch(() => undefined);
    return a;
  }),
});
