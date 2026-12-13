// Aktionen LPA-Durchführung (AP B2). Lokal: commit() mit Audit-Trail. Mit Supabase (Bereich „lpa“): gleiche Prüfungen,
// dann RPC; Nummer, Name, Zeit und Prüfsumme kommen vom Server, den Audit-Eintrag schreibt die Datenbank.
import type { AppState, ChecklistItem, ChecklistVersion, LpaAnswer, LpaLayer, LpaPlan, LpaReport, LpaResult, LpaRun, LpaTemplate, Measure } from '../types';
import { currentName, currentUser } from './auth';
import { lpaCloud } from './cloudWrite';
import { workerState } from './db/worker';
import { shrinkImage } from './dokStore';
import { putFile } from './fileStore';
import { isoDay, zonedParts } from './orgTime';
import { LPA_TARGET_MAX, RHYTHM_LABEL } from './lpaPlanLogic';
import { countResults, finishBlockers, judge, LPA_MAX, LPA_RESULT_LABEL, runItems } from './lpaLogic';
import { canAccess } from './perm';
import { commit, getState, setSlices } from './store';
import { sha256, uuid } from './util';

export type Res = { ok: boolean; msg: string; id?: string };
const OK = (msg: string, id?: string): Res => ({ ok: true, msg, ...(id ? { id } : {}) });
const NO = (msg: string): Res => ({ ok: false, msg });
/** Fehler am Server meldet runQueued selbst („Nicht gespeichert“ + Neuladen) */
const failed = NO('');
const st = () => getState();

export const runsOf = (s: Pick<AppState, 'lpaRuns'> = st()) => s.lpaRuns ?? [];
export const answersOf = (s: Pick<AppState, 'lpaAnswers'> = st()) => s.lpaAnswers ?? [];
/** Freigegebene Stände: mit Supabase aus dem LPA-Bereich (auch für Werker ohne Editor), sonst aus dem Editor */
export const lpaVersionsOf = (s: AppState = st()): ChecklistVersion[] => (lpaCloud() ? s.lpaVersions : s.checklistVersions) ?? [];
export const templatesOf = (s: AppState = st()): LpaTemplate[] => (lpaCloud() ? s.lpaTemplates ?? [] : (s.checklists ?? [])
  .filter((c) => c.kind === 'lpa' && c.active && c.currentVersionId)
  .map((c) => ({ checklistId: c.id, nr: c.nr, versionId: c.currentVersionId!, workplaceId: c.workplaceId })));
export const canRunLpa = () => ['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt'].includes(st().userLevel ?? '') && canAccess(st().role, 'lpa');
/** Nur die durchführende Person ändert ihren Durchgang (der Server prüft dasselbe) */
export function isOwnRun(r: LpaRun): boolean {
  if (!lpaCloud()) return r.byName === (currentName() ?? 'Unbekannt');
  const w = workerState();
  return r.byUser === currentUser()?.id && (!w.device || r.employeeId === w.worker?.employee_id);
}
export const itemsOfRun = (r: LpaRun, versions: ChecklistVersion[]): ChecklistItem[] => {
  const v = versions.find((x) => x.id === r.versionId);
  return v ? runItems(v.items, r.layer) : [];
};
const find = (id: string) => runsOf().find((r) => r.id === id);
const putRun = (r: LpaRun) => { const l = runsOf(); setSlices({ lpaRuns: l.some((x) => x.id === r.id) ? l.map((x) => (x.id === r.id ? r : x)) : [r, ...l] }); };
const putAnswer = (a: LpaAnswer) => setSlices({ lpaAnswers: [...answersOf().filter((x) => !(x.runId === a.runId && x.itemId === a.itemId)), a] });
const audit = (r: LpaRun, text: string) => ({ entityType: 'lpa' as const, entityId: r.id, ref: r.nr, text });

export async function saveLpaPhoto(file: File): Promise<string> {
  const { blob } = await shrinkImage(file, 1600, 0.82);
  const key = `lpa:${uuid()}`;
  await putFile(key, blob);
  return key;
}

export const plansOf = (s: Pick<AppState, 'lpaPlans'> = st()) => s.lpaPlans ?? [];
/** Grundlage der Auswertung: mit Supabase vom Server, sonst aus den lokalen Durchgängen */
export function reportOf(s: AppState = st()): LpaReport {
  if (lpaCloud()) return s.lpaReport ?? { today: isoDay(zonedParts(new Date())), runs: [], findings: [] };
  const done = runsOf(s).filter((r) => r.status === 'abgeschlossen');
  const day = (at: string) => isoDay(zonedParts(new Date(at)));
  return {
    today: isoDay(zonedParts(new Date())),
    runs: done.map((r) => ({ checklistId: r.checklistId, workplaceId: r.workplaceId, layer: r.layer, day: day(r.finishedAt!), ok: r.okCount, nok: r.nokCount })),
    findings: done.flatMap((r) => answersOf(s).filter((a) => a.runId === r.id && a.result === 'nok').map((a) => ({
      checklistId: r.checklistId, itemId: a.itemId, layer: r.layer, day: day(r.finishedAt!), text: itemsOfRun(r, lpaVersionsOf(s)).find((i) => i.id === a.itemId)?.text ?? a.itemId }))),
  };
}
export const canPlanLpa = () => ['host', 'admin', 'freigabe'].includes(st().userLevel ?? '') && canAccess(st().role, 'lpa') && !workerState().device;
const putPlan = (p: LpaPlan) => { const l = plansOf(); setSlices({ lpaPlans: l.some((x) => x.id === p.id) ? l.map((x) => (x.id === p.id ? p : x)) : [...l, p] }); };
const samePlace = (a: LpaPlan, b: Pick<LpaPlan, 'checklistId' | 'layer' | 'workplaceId'>) => a.checklistId === b.checklistId && a.layer === b.layer && a.workplaceId === b.workplaceId;
const planAudit = (p: LpaPlan, text: string) => ({ entityType: 'lpa' as const, entityId: p.id, ref: templatesOf().find((t) => t.checklistId === p.checklistId)?.nr ?? 'Plan', text });

export const actL = {
  async createPlan(p: Omit<LpaPlan, 'id' | 'active'>): Promise<Res> {
    if (!canPlanLpa()) return NO('Den LPA-Plan pflegen ab „Bearbeiten & Freigeben“.');
    const t = templatesOf().find((x) => x.checklistId === p.checklistId);
    const v = t && lpaVersionsOf().find((x) => x.id === t.versionId);
    if (!v) return NO('Bitte eine freigegebene LPA-Checkliste wählen.');
    if (!runItems(v.items, p.layer).length) return NO(`Für Layer ${p.layer} gibt es keine Prüfpunkte.`);
    if (!Number.isInteger(p.target) || p.target < 1 || p.target > LPA_TARGET_MAX) return NO(`Soll: 1 bis ${LPA_TARGET_MAX} Audits.`);
    if (plansOf().some((x) => x.active && samePlace(x, p))) return NO('Dafür gibt es schon einen aktiven Plan.');
    const w = lpaCloud();
    if (w) { try { putPlan(await w.createPlan(p)); return OK('Plan angelegt.'); } catch { return failed; } }
    const plan: LpaPlan = { ...p, owner: p.owner.trim(), validFrom: p.validFrom || isoDay(zonedParts(new Date())), id: uuid(), active: true };
    commit((s) => ({ ...s, lpaPlans: [...(s.lpaPlans ?? []), plan] }), planAudit(plan, `LPA-Plan angelegt: Layer ${plan.layer}, ${plan.target} je ${RHYTHM_LABEL[plan.rhythm]}, gültig ab ${plan.validFrom}`));
    return OK('Plan angelegt.');
  },

  async updatePlan(id: string, owner: string, active: boolean): Promise<Res> {
    const p = plansOf().find((x) => x.id === id);
    if (!p || !canPlanLpa()) return NO('Den LPA-Plan pflegen ab „Bearbeiten & Freigeben“.');
    if (active && !p.active && plansOf().some((x) => x.active && samePlace(x, p))) return NO('Dafür gibt es schon einen aktiven Plan.');
    const done = active === p.active ? 'Plan geändert.' : active ? 'Plan wieder aktiviert.' : 'Plan deaktiviert.';
    const w = lpaCloud();
    if (w) { try { putPlan(await w.updatePlan(id, owner.trim(), active)); return OK(done); } catch { return failed; } }
    const next = { ...p, owner: owner.trim(), active };
    commit((s) => ({ ...s, lpaPlans: (s.lpaPlans ?? []).map((x) => (x.id === id ? next : x)) }), planAudit(next, `LPA-${done.replace('.', '')}: Layer ${next.layer}`));
    return OK(done);
  },

  async start(checklistId: string, workplaceId: string | null, layer: LpaLayer): Promise<Res> {
    if (!canRunLpa()) return NO('LPA durchführen dürfen alle außer Lesern.');
    const t = templatesOf().find((x) => x.checklistId === checklistId);
    const v = t && lpaVersionsOf().find((x) => x.id === t.versionId);
    if (!t || !v) return NO('Bitte eine freigegebene LPA-Checkliste wählen.');
    if (!runItems(v.items, layer).length) return NO(`Für Layer ${layer} gibt es keine Prüfpunkte.`);
    const w = lpaCloud();
    if (w) { try { const r = await w.start(checklistId, workplaceId, layer); putRun(r); return OK('', r.id); } catch { return failed; } }
    const by = currentName() ?? 'Unbekannt';
    const open = runsOf().find((r) => r.status === 'offen' && r.versionId === v.id && r.layer === layer && r.workplaceId === workplaceId && r.byName === by);
    if (open) return OK('', open.id);
    const at = new Date().toISOString();
    const n = runsOf().reduce((m, r) => Math.max(m, Number(r.nr.split('-')[2]) || 0), 0) + 1;
    const r: LpaRun = { id: uuid(), nr: `LPA-${at.slice(0, 4)}-${String(n).padStart(3, '0')}`, checklistId, versionId: v.id, title: v.title, layer, workplaceId,
      byName: by, byUser: currentUser()?.id ?? null, employeeId: null, startedAt: at, finishedAt: null, status: 'offen', okCount: 0, nokCount: 0, naCount: 0, cancelReason: '', hash: null };
    commit((s) => ({ ...s, lpaRuns: [r, ...(s.lpaRuns ?? [])] }), audit(r, `LPA gestartet: ${r.title} (Version ${v.version}, Layer ${layer})`));
    return OK('', r.id);
  },

  async answer(runId: string, item: ChecklistItem, p: { result: LpaResult; value: string; note: string; photoKey: string | null; fixedNow: boolean }): Promise<Res> {
    const r = find(runId);
    if (!r || r.status !== 'offen') return NO('Der Durchgang ist nicht mehr offen.');
    if (!canRunLpa() || !isOwnRun(r)) return NO('Diesen Durchgang führt eine andere Person.');
    const j = judge(item, p.result, p.value);
    if (j.error) return NO(j.error);
    if (p.note.length > LPA_MAX.note) return NO(`Notiz höchstens ${LPA_MAX.note} Zeichen.`);
    const data = { itemId: item.id, result: j.result, value: j.value, note: p.note.trim(), photoKey: p.photoKey, fixedNow: p.fixedNow && j.result === 'nok' };
    const w = lpaCloud();
    if (w) { try { putAnswer(await w.answer(runId, data)); return OK(''); } catch { return failed; } }
    const old = answersOf().find((a) => a.runId === runId && a.itemId === item.id);
    const a: LpaAnswer = { ...data, id: old?.id ?? uuid(), runId, measureId: old?.measureId ?? null, answeredBy: currentName() ?? 'Unbekannt', answeredAt: new Date().toISOString() };
    commit((s) => ({ ...s, lpaAnswers: [...(s.lpaAnswers ?? []).filter((x) => x.id !== a.id), a] }),
      audit(r, `„${item.text}“: ${LPA_RESULT_LABEL[a.result]}${a.value ? ` – ${a.value}` : ''}${a.note ? ` – ${a.note}` : ''}`));
    return OK('');
  },

  async finish(runId: string): Promise<Res> {
    const r = find(runId);
    if (!r || r.status !== 'offen') return NO('Der Durchgang ist nicht mehr offen.');
    const items = itemsOfRun(r, lpaVersionsOf());
    const answers = answersOf().filter((a) => a.runId === runId);
    const block = finishBlockers(items, answers); if (block.length) return NO(block[0]);
    const w = lpaCloud();
    if (w) { try { putRun(await w.finish(runId)); return OK(`${r.nr} abgeschlossen.`); } catch { return failed; } }
    const n = countResults(answers);
    const done: LpaRun = { ...r, status: 'abgeschlossen', finishedAt: new Date().toISOString(), okCount: n.ok, nokCount: n.nok, naCount: n.na, hash: sha256(JSON.stringify([r.nr, r.versionId, r.layer, answers])) };
    commit((s) => ({ ...s, lpaRuns: (s.lpaRuns ?? []).map((x) => (x.id === runId ? done : x)) }), audit(r, `LPA abgeschlossen: ${n.ok} i. O., ${n.nok} n. i. O., ${n.na} entfällt`));
    return OK(`${r.nr} abgeschlossen.`);
  },

  async cancel(runId: string, reason: string): Promise<Res> {
    const r = find(runId);
    if (!r || r.status !== 'offen') return NO('Der Durchgang ist nicht mehr offen.');
    if (reason.trim().length < 3) return NO('Bitte kurz begründen.');
    const w = lpaCloud();
    if (w) { try { putRun(await w.cancel(runId, reason.trim())); return OK('Durchgang abgebrochen.'); } catch { return failed; } }
    const done: LpaRun = { ...r, status: 'abgebrochen', finishedAt: new Date().toISOString(), cancelReason: reason.trim() };
    commit((s) => ({ ...s, lpaRuns: (s.lpaRuns ?? []).map((x) => (x.id === runId ? done : x)) }), audit(r, `LPA abgebrochen: ${reason.trim()}`));
    return OK('Durchgang abgebrochen.');
  },

  async measure(runId: string, itemId: string, title: string, owner: string, due: string): Promise<Res> {
    const r = find(runId);
    const a = answersOf().find((x) => x.runId === runId && x.itemId === itemId);
    if (!r || r.status === 'abgebrochen' || !a || a.result !== 'nok') return NO('Maßnahmen gibt es nur zu Abweichungen.');
    if (a.measureId) return NO('Zu diesem Punkt gibt es schon eine Maßnahme.');
    if (title.trim().length < 3) return NO('Bitte die Maßnahme beschreiben.');
    const w = lpaCloud();
    if (w) { try { putAnswer(await w.measure(runId, itemId, title.trim().slice(0, LPA_MAX.title), owner.trim(), due)); return OK('Maßnahme angelegt – sie steht im Maßnahmen-Cockpit.'); } catch { return failed; } }
    const m: Measure = { id: uuid(), title: title.trim(), owner: owner.trim(), due, done: false, doneAt: null, refType: 'lpa', refId: runId, phase: 'LPA', createdAt: new Date().toISOString() };
    commit((s) => ({ ...s, measures: [...s.measures, m], lpaAnswers: (s.lpaAnswers ?? []).map((x) => (x.id === a.id ? { ...x, measureId: m.id } : x)) }), audit(r, `Maßnahme angelegt: ${m.title}`));
    return OK('Maßnahme angelegt – sie steht im Maßnahmen-Cockpit.');
  },
};
