// Bereich „schulungen“ (AP 1d, Schritt 3): Mitarbeitende, Qualifikationen, Schulungstermine und Nachweise aus Supabase.
// Tabellen und RPCs aus supabase/migrations/*_schulungen.sql (+ *_fachdaten_cloud.sql), Mapper in ../skillDb.ts.
//   Lesen:     employees, skills, training_sessions, training_records (Bearbeiter, QM-Leitung, Leser – nicht Melder);
//              employee_contacts nur Bearbeiter+ (RLS – für Leser bleiben Telefon und E-Mail leer);
//              Audit-Einträge aus audit_trail_v (entity_type 'schulung').
//   Schreiben: Bearbeiter+ (can_edit) – Mitarbeitende über employee_save / employee_retire, Qualifikationen und direkt eingetragene
//              Nachweise per insert/update (RLS), Termine über training_session_plan / _complete / _cancel (je eine Transaktion).
// Den Namen der handelnden Person, die Gültigkeit der Nachweise und den Audit-Eintrag (audit_log) setzt die Datenbank.
import type { AppState, Employee, Skill, TrainingQuizOverview, TrainingRecord, TrainingSession } from '../../types';
import { registerSchulungWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import { catLabel } from '../picklists';
import {
  contactPayload, employeeFromRow, employeePayload, recordFromRow, recordToInsert, schulungAuditEntry, sessionFromRow, sessionPayload, skillFromRow, skillToInsert, skillToUpdate,
  type EmployeeContactRow, type EmployeeRow, type SkillRow, type TrainingRecordRow, type TrainingSessionRow,
} from '../skillDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { pageAll } from './paging';
import { loadBulkAuditCloud } from './massenbearbeitung';

const AREA = 'schulungen' as const;
/** So viele Protokolleinträge werden für die Anzeige geladen (neueste zuerst) – ein Termin schreibt je Teilnehmer eine Zeile */
const AUDIT_LIMIT = 800;

async function loadSchulungen(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [emps, contacts, skills, sessions, records, audit] = await Promise.all([
    pageAll(() => c.from('employees').select('*').eq('org_id', orgId).order('last_name')),
    c.from('employee_contacts').select('*').eq('org_id', orgId),
    c.from('skills').select('*').eq('org_id', orgId).order('name'),
    pageAll(() => c.from('training_sessions').select('*').eq('org_id', orgId).order('date')),
    c.from('training_records').select('*').eq('org_id', orgId).order('created_at'),
    c.from('audit_trail_v').select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash')
      .eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'schulung').order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [emps, contacts, skills, sessions, records, audit]) if (r.error) throw r.error;
  const cmap = new Map(((contacts.data ?? []) as EmployeeContactRow[]).map((x) => [x.employee_id, x]));
  const employees = ((emps.data ?? []) as EmployeeRow[]).map((e) => employeeFromRow(e, cmap.get(e.id)));
  const skillList = ((skills.data ?? []) as SkillRow[]).map(skillFromRow);
  const trainingSessions = ((sessions.data ?? []) as TrainingSessionRow[]).map(sessionFromRow);
  const trainingRecords = ((records.data ?? []) as TrainingRecordRow[]).map(recordFromRow);
  const by = <X extends { id: string }>(l: X[]) => { const m = new Map(l.map((x) => [x.id, x])); return (id: string) => m.get(id); };
  const look = { employee: by(employees), skill: by(skillList), session: by(trainingSessions), record: by(trainingRecords), catLabel: (id: string) => catLabel('qualiKategorien', id) };
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map((r) => schulungAuditEntry(r, look)).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return { employees, skills: skillList, trainingSessions, trainingRecords, serverAudit: { [AREA]: [...(await loadBulkAuditCloud(orgId, ['qualifikationen'])), ...entries].sort((a, b) => b.ts.localeCompare(a.ts)) } };
}

registerAdapter({ area: AREA, slices: ['employees', 'skills', 'trainingSessions', 'trainingRecords', 'serverAudit'], load: loadSchulungen });

// ---------- Schreiben ----------
const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
/** Update ohne Treffer: Supabase meldet bei fehlendem Recht (RLS) keinen Fehler, sondern ändert einfach nichts */
const changed = (r: { data: unknown[] | null; error: unknown }) => {
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
};
const rpc = async (fn: string, args: Record<string, unknown>) => { const { error } = await sb().rpc(fn, args); if (error) throw error; };

registerSchulungWriter({
  active: () => backendOf(AREA) === 'supabase',

  saveEmployee: (e: Employee, withContact: boolean) => runQueued(AREA, () => rpc('employee_save', { p_org: org(), p_employee: employeePayload(e), p_contact: withContact ? contactPayload(e) : null })),

  retireEmployee: (id: string, reason: string) => runQueued(AREA, () => rpc('employee_retire', { p_employee: id, p_reason: reason.trim() })),

  saveSkill: (k: Skill, isNew: boolean) => runQueued(AREA, async () => {
    const o = org();
    if (isNew) { const { error } = await sb().from('skills').insert(skillToInsert(k, o)); if (error) throw error; }
    else changed(await sb().from('skills').update(skillToUpdate(k)).eq('org_id', o).eq('id', k.id).select('id'));
  }),

  recordTraining: (r: TrainingRecord) => runQueued(AREA, async () => {
    const { error } = await sb().from('training_records').insert(recordToInsert(r, org()));
    if (error) throw error;
  }),

  planSession: (t: TrainingSession) => runQueued(AREA, () => rpc('training_session_plan', { p_org: org(), p_session: sessionPayload(t) })),

  completeSession: (id: string, attended: string[], effective: boolean, note: string, quiz?: { id: string; reason: string }) =>
    runQueued(AREA, () => {
      const args = { p_session: id, p_attended: attended, p_effective: effective, p_note: note.trim() };
      return quiz ? rpc('training_session_complete_quiz', { ...args, p_quiz: quiz.id, p_reason: quiz.reason.trim() }) : rpc('training_session_complete', args);
    }),

  cancelSession: (id: string, reason: string) => runQueued(AREA, () => rpc('training_session_cancel', { p_session: id, p_reason: reason.trim() })),
});

/** Quiz-Versuche eines Termins und der bestätigte Nachweis (4d-2); ohne Server leer */
export async function quizOverview(sessionId: string): Promise<TrainingQuizOverview> {
  if (backendOf(AREA) !== 'supabase' || backendOf('sitzungen') !== 'supabase') return { attempts: [], confirmation: null };
  const { data, error } = await sb().rpc('training_quiz_overview', { p_session: sessionId });
  if (error) throw error;
  return data as TrainingQuizOverview;
}
