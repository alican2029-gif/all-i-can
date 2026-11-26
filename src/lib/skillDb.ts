// Supabase-Typen für „Schulungen & Qualifikationen“ (passend zu supabase/migrations/*_schulungen.sql) + Umwandlung Zeile ⇄ App.
// Vorbereitet für den Umstieg: Die App nutzt im Prototyp noch den Browser-Speicher. Beim Umstieg
//   const supabase = createClient<SkillDatabase>(url, anonKey)   // nur anon/publishable Key im Frontend
// Kontaktdaten (Telefon, E-Mail, SMS-Einwilligung) liegen getrennt in employee_contacts – nur Bearbeiter lesen sie.
// Die Erinnerungen holt ausschließlich der Server (/api/notify-training, GET mit CRON_SECRET) über
// training_due_notifications() mit dem service_role-Key – dieser Key gehört nie ins Frontend.
import type { Employee, Skill, SkillCategory, TrainingRecord, TrainingSession, TrainingStatus } from '../types';

export interface EmployeeRow {
  id: string; org_id: string; first_name: string; last_name: string; personal_nr: string; team: string; position: string;
  start_date: string; extra_skills: string[]; exempt_skills: string[]; active: boolean; left_at: string | null; created_at: string; created_by: string;
}
export interface EmployeeContactRow { employee_id: string; org_id: string; phone: string; email: string; sms_consent: boolean; consent_at: string | null }
export interface SkillRow {
  id: string; org_id: string; name: string; category: SkillCategory; interval_months: number; teams: string[]; onboarding_day: 30 | 60 | 90 | null;
  workplace_id: string | null; min_qualified: number; description: string; active: boolean; created_at: string; created_by: string;
}
export interface TrainingRecordRow {
  id: string; org_id: string; employee_id: string; skill_id: string; status: TrainingStatus; trained_at: string | null; trainer: string;
  valid_until: string | null; session_id: string | null; effective: boolean; note: string; created_at: string; created_by: string;
}
export interface TrainingSessionRow {
  id: string; org_id: string; skill_id: string; date: string; time: string; duration_min: number; location: string; trainer: string;
  participants: string[]; status: 'geplant' | 'durchgefuehrt' | 'abgesagt'; note: string; created_at: string; created_by: string; done_at: string | null;
}
/** Zeile der Ansicht training_matrix (Ampel berechnet, nie gespeichert) */
export interface TrainingMatrixRow {
  org_id: string; employee_id: string; skill_id: string; team: string; required: boolean;
  trained_at: string | null; valid_until: string | null; trainer: string | null; record_id: string | null; ampel: 'gruen' | 'gelb' | 'rot' | 'grau';
}
/** Ergebnis von training_due_notifications() – nur für den Server-Lauf */
export interface TrainingNotificationRow { key: string; kind: 'ablauf' | 'termin'; channel: 'sms' | 'email'; to: string; name: string; subject: string; text: string }

type Insert<R, Opt extends keyof R> = Omit<R, Opt> & Partial<Pick<R, Opt>>;

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface SkillDatabase {
  public: {
    Tables: {
      employees: { Row: EmployeeRow; Insert: Insert<EmployeeRow, 'id' | 'personal_nr' | 'position' | 'extra_skills' | 'exempt_skills' | 'active' | 'left_at' | 'created_at'>; Update: Partial<Omit<EmployeeRow, 'id' | 'org_id' | 'created_at' | 'created_by'>>; Relationships: [] };
      employee_contacts: { Row: EmployeeContactRow; Insert: Insert<EmployeeContactRow, 'phone' | 'email' | 'sms_consent' | 'consent_at'>; Update: Partial<Omit<EmployeeContactRow, 'employee_id' | 'org_id'>>; Relationships: [] };
      skills: { Row: SkillRow; Insert: Insert<SkillRow, 'id' | 'interval_months' | 'teams' | 'onboarding_day' | 'workplace_id' | 'min_qualified' | 'description' | 'active' | 'created_at'>; Update: Partial<Omit<SkillRow, 'id' | 'org_id' | 'created_at' | 'created_by'>>; Relationships: [] };
      training_records: { Row: TrainingRecordRow; Insert: Insert<TrainingRecordRow, 'id' | 'trained_at' | 'valid_until' | 'session_id' | 'effective' | 'note' | 'created_at'>; Update: Partial<Pick<TrainingRecordRow, 'status' | 'trained_at' | 'valid_until' | 'effective' | 'note' | 'trainer'>>; Relationships: [] };
      training_sessions: { Row: TrainingSessionRow; Insert: Insert<TrainingSessionRow, 'id' | 'status' | 'note' | 'created_at' | 'done_at'>; Update: Partial<Omit<TrainingSessionRow, 'id' | 'org_id' | 'created_at' | 'created_by'>>; Relationships: [] };
    };
    Views: { training_matrix: { Row: TrainingMatrixRow; Relationships: [] } };
    Functions: {
      training_due_notifications: { Args: Record<string, never>; Returns: TrainingNotificationRow[] };
      training_mark_notified: { Args: { p_key: string; p_channel: 'sms' | 'email' }; Returns: undefined };
    };
    Enums: { training_status: TrainingStatus; session_status: TrainingSession['status'] };
    CompositeTypes: Record<string, never>;
  };
}

// ---------- Umwandlung ----------
export const employeeFromRow = (r: EmployeeRow, c?: EmployeeContactRow | null): Employee => ({
  id: r.id, firstName: r.first_name, lastName: r.last_name, personalNr: r.personal_nr, team: r.team, position: r.position, startDate: r.start_date,
  phone: c?.phone ?? '', email: c?.email ?? '', smsConsent: !!c?.sms_consent,
  extraSkills: r.extra_skills ?? [], exemptSkills: r.exempt_skills ?? [], active: r.active, leftAt: r.left_at, createdAt: r.created_at, createdBy: r.created_by,
});
export const employeeToRow = (e: Employee, orgId: string): { employee: EmployeeRow; contact: EmployeeContactRow } => ({
  employee: {
    id: e.id, org_id: orgId, first_name: e.firstName, last_name: e.lastName, personal_nr: e.personalNr, team: e.team, position: e.position, start_date: e.startDate,
    extra_skills: e.extraSkills, exempt_skills: e.exemptSkills, active: e.active, left_at: e.leftAt, created_at: e.createdAt, created_by: e.createdBy,
  },
  contact: { employee_id: e.id, org_id: orgId, phone: e.phone, email: e.email, sms_consent: e.smsConsent && !!e.phone, consent_at: e.smsConsent ? new Date().toISOString() : null },
});
export const skillFromRow = (r: SkillRow): Skill => ({
  id: r.id, name: r.name, category: r.category, intervalMonths: r.interval_months, teams: r.teams ?? [], onboardingDay: r.onboarding_day,
  workplaceId: r.workplace_id, minQualified: r.min_qualified, description: r.description, active: r.active, createdAt: r.created_at, createdBy: r.created_by,
});
export const skillToRow = (s: Skill, orgId: string): SkillRow => ({
  id: s.id, org_id: orgId, name: s.name, category: s.category, interval_months: s.intervalMonths, teams: s.teams, onboarding_day: s.onboardingDay,
  workplace_id: s.workplaceId, min_qualified: s.minQualified, description: s.description, active: s.active, created_at: s.createdAt, created_by: s.createdBy,
});
export const recordFromRow = (r: TrainingRecordRow): TrainingRecord => ({
  id: r.id, employeeId: r.employee_id, skillId: r.skill_id, status: r.status, trainedAt: r.trained_at, trainer: r.trainer, validUntil: r.valid_until,
  sessionId: r.session_id, effective: r.effective, note: r.note, createdAt: r.created_at, createdBy: r.created_by,
});
export const recordToRow = (t: TrainingRecord, orgId: string): TrainingRecordRow => ({
  id: t.id, org_id: orgId, employee_id: t.employeeId, skill_id: t.skillId, status: t.status, trained_at: t.trainedAt, trainer: t.trainer, valid_until: t.validUntil,
  session_id: t.sessionId, effective: t.effective, note: t.note, created_at: t.createdAt, created_by: t.createdBy,
});
export const sessionFromRow = (r: TrainingSessionRow): TrainingSession => ({
  id: r.id, skillId: r.skill_id, date: r.date, time: r.time.slice(0, 5), durationMin: r.duration_min, location: r.location, trainer: r.trainer,
  participants: r.participants ?? [], status: r.status, note: r.note, createdAt: r.created_at, createdBy: r.created_by, doneAt: r.done_at,
});
export const sessionToRow = (s: TrainingSession, orgId: string): TrainingSessionRow => ({
  id: s.id, org_id: orgId, skill_id: s.skillId, date: s.date, time: s.time, duration_min: s.durationMin, location: s.location, trainer: s.trainer,
  participants: s.participants, status: s.status, note: s.note, created_at: s.createdAt, created_by: s.createdBy, done_at: s.doneAt,
});
