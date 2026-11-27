// Supabase-Typen für „Schulungen & Qualifikationen“ (passend zu supabase/migrations/*_schulungen.sql + *_fachdaten_cloud.sql)
// + Umwandlung Zeile ⇄ App. Lesen per select; Kontaktdaten (Telefon, E-Mail, SMS-Einwilligung) liegen getrennt in
// employee_contacts – nur Bearbeiter+ lesen sie (Leser sehen leere Felder). Schreiben: Mitarbeitende über RPC employee_save
// (mit Kontaktdaten in einem Schritt) und employee_retire, Qualifikationen und direkt eingetragene Nachweise per insert/update,
// Schulungstermine über training_session_plan / _complete / _cancel. created_by / updated_by und die Gültigkeit eines Nachweises
// setzt seit AP 1d die Datenbank. Die Erinnerungen holt ausschließlich der Server (/api/notify-training, GET mit CRON_SECRET) über
// training_due_notifications() mit dem service_role-Key – dieser Key gehört nie ins Frontend.
import type { AuditEntry, Employee, Skill, SkillCategory, TrainingRecord, TrainingSession, TrainingStatus } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';

interface Stamp { created_at: string; created_by: string; updated_at: string; updated_by: string }
export interface EmployeeRow extends Stamp {
  id: string; org_id: string; first_name: string; last_name: string; personal_nr: string; team: string; position: string;
  start_date: string; extra_skills: string[]; exempt_skills: string[]; active: boolean; left_at: string | null; left_reason: string;
}
export interface EmployeeContactRow { employee_id: string; org_id: string; phone: string; email: string; sms_consent: boolean; consent_at: string | null }
export interface SkillRow extends Stamp {
  id: string; org_id: string; name: string; category: SkillCategory; interval_months: number; teams: string[]; onboarding_day: 30 | 60 | 90 | null;
  /** Arbeitsplatz als Text, solange die Arbeitsplätze noch lokal liegen (1f) */
  workplace_id: string | null; min_qualified: number; description: string; active: boolean;
}
export interface TrainingRecordRow extends Stamp {
  id: string; org_id: string; employee_id: string; skill_id: string; status: TrainingStatus; trained_at: string | null; trainer: string;
  valid_until: string | null; session_id: string | null; effective: boolean; note: string;
}
export interface TrainingSessionRow extends Stamp {
  id: string; org_id: string; skill_id: string; date: string; time: string; duration_min: number; location: string; trainer: string;
  participants: string[]; status: 'geplant' | 'durchgefuehrt' | 'abgesagt'; note: string; done_at: string | null;
}
/** Zeile der Ansicht training_matrix (Ampel berechnet, nie gespeichert) */
export interface TrainingMatrixRow {
  org_id: string; employee_id: string; skill_id: string; team: string; required: boolean;
  trained_at: string | null; valid_until: string | null; trainer: string | null; record_id: string | null; ampel: 'gruen' | 'gelb' | 'rot' | 'grau';
}
/** Ergebnis von training_due_notifications() – nur für den Server-Lauf */
export interface TrainingNotificationRow { key: string; kind: 'ablauf' | 'termin'; channel: 'sms' | 'email'; to: string; name: string; subject: string; text: string }

type Insert<R, Opt extends keyof R> = Omit<R, Opt> & Partial<Pick<R, Opt>>;
type Auto = keyof Stamp;
export interface EmployeePayload { id: string; firstName?: string; lastName?: string; personalNr?: string; team?: string; position?: string; startDate?: string; extraSkills?: string[]; exemptSkills?: string[] }
export interface ContactPayload { phone: string; email: string; smsConsent: boolean }
export interface SessionPayload { id: string; skillId: string; date: string; time: string; durationMin: number; location: string; trainer: string; participants: string[]; note: string }

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface SkillDatabase {
  public: {
    Tables: {
      employees: { Row: EmployeeRow; Insert: never; Update: never; Relationships: [] };
      employee_contacts: { Row: EmployeeContactRow; Insert: never; Update: never; Relationships: [] };
      skills: { Row: SkillRow; Insert: Insert<SkillRow, Auto | 'interval_months' | 'teams' | 'onboarding_day' | 'workplace_id' | 'min_qualified' | 'description' | 'active'>; Update: Partial<Omit<SkillRow, 'id' | 'org_id' | Auto>>; Relationships: [] };
      training_records: { Row: TrainingRecordRow; Insert: Insert<TrainingRecordRow, Auto | 'trained_at' | 'valid_until' | 'session_id' | 'effective' | 'note'>; Update: never; Relationships: [] };
      training_sessions: { Row: TrainingSessionRow; Insert: never; Update: never; Relationships: [] };
    };
    Views: { training_matrix: { Row: TrainingMatrixRow; Relationships: [] } };
    Functions: {
      employee_save: { Args: { p_org: string; p_employee: EmployeePayload; p_contact: ContactPayload | null }; Returns: string };
      employee_retire: { Args: { p_employee: string; p_reason: string }; Returns: { sessions: number; cancelled: number } };
      training_session_plan: { Args: { p_org: string; p_session: SessionPayload }; Returns: string };
      training_session_complete: { Args: { p_session: string; p_attended: string[]; p_effective: boolean; p_note: string }; Returns: { trained: number; absent: number } };
      training_session_cancel: { Args: { p_session: string; p_reason: string }; Returns: undefined };
      training_due_notifications: { Args: Record<string, never>; Returns: TrainingNotificationRow[] };
      training_mark_notified: { Args: { p_key: string; p_channel: 'sms' | 'email' }; Returns: undefined };
    };
    Enums: { training_status: TrainingStatus; session_status: TrainingSession['status'] };
    CompositeTypes: Record<string, never>;
  };
}

// ---------- Zeile → App ----------
export const employeeFromRow = (r: EmployeeRow, c?: EmployeeContactRow | null): Employee => ({
  id: r.id, firstName: r.first_name, lastName: r.last_name, personalNr: r.personal_nr, team: r.team, position: r.position, startDate: r.start_date,
  phone: c?.phone ?? '', email: c?.email ?? '', smsConsent: !!c?.sms_consent,
  extraSkills: r.extra_skills ?? [], exemptSkills: r.exempt_skills ?? [], active: r.active, leftAt: r.left_at, createdAt: r.created_at, createdBy: r.created_by,
});
export const skillFromRow = (r: SkillRow): Skill => ({
  id: r.id, name: r.name, category: r.category, intervalMonths: r.interval_months, teams: r.teams ?? [], onboardingDay: r.onboarding_day,
  workplaceId: r.workplace_id, minQualified: r.min_qualified, description: r.description, active: r.active, createdAt: r.created_at, createdBy: r.created_by,
});
export const recordFromRow = (r: TrainingRecordRow): TrainingRecord => ({
  id: r.id, employeeId: r.employee_id, skillId: r.skill_id, status: r.status, trainedAt: r.trained_at, trainer: r.trainer, validUntil: r.valid_until,
  sessionId: r.session_id, effective: r.effective, note: r.note, createdAt: r.created_at, createdBy: r.created_by,
});
export const sessionFromRow = (r: TrainingSessionRow): TrainingSession => ({
  id: r.id, skillId: r.skill_id, date: r.date, time: r.time.slice(0, 5), durationMin: r.duration_min, location: r.location, trainer: r.trainer,
  participants: r.participants ?? [], status: r.status, note: r.note, createdAt: r.created_at, createdBy: r.created_by, doneAt: r.done_at,
});

// ---------- App → Zeile / RPC ----------
type T = SkillDatabase['public']['Tables'];
export const employeePayload = (e: Employee): EmployeePayload => ({
  id: e.id, firstName: e.firstName.trim(), lastName: e.lastName.trim(), personalNr: e.personalNr.trim(), team: e.team.trim(), position: e.position.trim(),
  startDate: e.startDate, extraSkills: e.extraSkills, exemptSkills: e.exemptSkills,
});
export const contactPayload = (e: Employee): ContactPayload => ({ phone: e.phone.trim(), email: e.email.trim(), smsConsent: e.smsConsent && e.phone.replace(/\D/g, '').length >= 6 });
export const skillToUpdate = (s: Skill): T['skills']['Update'] => ({
  name: s.name.trim(), category: s.category, interval_months: s.intervalMonths, teams: s.teams, onboarding_day: s.onboardingDay,
  workplace_id: s.workplaceId, min_qualified: s.minQualified, description: s.description.trim(), active: s.active,
});
export const skillToInsert = (s: Skill, orgId: string): T['skills']['Insert'] => ({ id: s.id, org_id: orgId, ...skillToUpdate(s), name: s.name.trim(), category: s.category });
/** Direkt eingetragener Nachweis (status geschult) – die Gültigkeit rechnet der Server aus dem Intervall */
export const recordToInsert = (r: TrainingRecord, orgId: string): T['training_records']['Insert'] => ({
  id: r.id, org_id: orgId, employee_id: r.employeeId, skill_id: r.skillId, status: r.status, trained_at: r.trainedAt, trainer: r.trainer.trim(),
  session_id: r.sessionId, effective: r.effective, note: r.note.trim(),
});
export const sessionPayload = (s: TrainingSession): SessionPayload => ({
  id: s.id, skillId: s.skillId, date: s.date, time: s.time, durationMin: s.durationMin, location: s.location.trim(), trainer: s.trainer.trim(), participants: s.participants, note: s.note.trim(),
});

// ---------- Audit-Trail aus audit_log (AP 1d) ----------
// audit_row schreibt je Zeile (entity_type 'schulung', entity_id = id der Zeile, changes {feld: {old, new}}); Kontaktdaten nur mit
// Feldnamen (entity_id = Mitarbeiter). Für die Anzeige wird daraus ein Eintrag wie im lokalen Audit-Trail; Nachweise erscheinen
// bei der Person (entityId = Mitarbeiter), damit sie in deren Historie stehen.
type Change = { old?: unknown; new?: unknown };
export interface SchulungLookup {
  employee(id: string): Employee | undefined; skill(id: string): Skill | undefined; session(id: string): TrainingSession | undefined; record(id: string): TrainingRecord | undefined;
  catLabel(id: string): string;
}
const fmt = (iso: unknown) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('.') : '–');
const show = (v: unknown) => (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) ? '(leer)' : `„${Array.isArray(v) ? v.join(', ') : String(v)}“`);
const interval = (m: unknown) => { const n = Number(m); return !n ? 'einmalig' : n === 12 ? 'jährlich' : n % 12 === 0 ? `alle ${n / 12} Jahre` : `alle ${n} Monate`; };
const EMP_FIELD: Record<string, string> = { first_name: 'Vorname', last_name: 'Nachname', personal_nr: 'Pers.-Nr.', team: 'Team', position: 'Funktion', start_date: 'Eintritt' };
const SKILL_FIELD: Record<string, string> = { name: 'Bezeichnung', description: 'Beschreibung', min_qualified: 'Mindestens freigegeben je Team', onboarding_day: 'Onboarding bis Tag' };

/** Ein Eintrag aus audit_trail_v (source 'audit', entity_type 'schulung') → Eintrag für den Audit-Trail; null = nicht anzeigen */
export function schulungAuditEntry(r: AuditTrailRow, look: SchulungLookup): AuditEntry | null {
  if (r.entity_type !== 'schulung') return null;
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const nw = (k: string) => ch[k]?.new;
  const isNew = r.action === 'insert';
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, entityType: 'schulung' as const, hash: r.hash };
  const empName = (id: unknown) => { const e = id ? look.employee(String(id)) : undefined; return e ? `${e.firstName} ${e.lastName}` : 'Mitarbeiter'; };
  const skillName = (id: unknown) => (id ? look.skill(String(id))?.name ?? 'Qualifikation' : 'Qualifikation');
  const skillNames = (v: unknown) => (Array.isArray(v) ? v.map(skillName).join(', ') : '');
  const e = look.employee(r.entity_id), k = look.skill(r.entity_id), s = look.session(r.entity_id), rec = look.record(r.entity_id);
  let entityId = r.entity_id, ref: string, text: string;
  if (e) {
    ref = `${e.firstName} ${e.lastName}`;
    if (!r.changes || 'fields' in ch) text = r.text;                              // Kontaktdaten: nur Feldnamen
    else if (isNew) text = `Mitarbeiter angelegt: ${String(nw('first_name'))} ${String(nw('last_name'))} · Team ${String(nw('team'))} · Eintritt ${fmt(nw('start_date'))}`;
    else if ('active' in ch && nw('active') === false) text = `Ausgetreten / inaktiv: ${show(nw('left_reason') ?? '')} – Nachweise bleiben erhalten, aus geplanten Schulungen entfernt`;
    else {
      const parts = Object.keys(EMP_FIELD).filter((x) => x in ch).map((x) => `${EMP_FIELD[x]}: ${show(x === 'start_date' ? fmt(ch[x].old) : ch[x].old)} → ${show(x === 'start_date' ? fmt(ch[x].new) : ch[x].new)}`);
      if ('extra_skills' in ch) parts.push(`Zusätzliche Pflicht: ${show(skillNames(ch.extra_skills.old))} → ${show(skillNames(ch.extra_skills.new))}`);
      if ('exempt_skills' in ch) parts.push(`Nicht relevant: ${show(skillNames(ch.exempt_skills.old))} → ${show(skillNames(ch.exempt_skills.new))}`);
      if (!parts.length) return null;
      text = parts.join(' · ');
    }
  } else if (k) {
    ref = k.name;
    if (isNew) text = `Qualifikation angelegt: ${String(nw('name'))} · ${look.catLabel(String(nw('category')))} · ${interval(nw('interval_months'))} · Pflicht für ${Array.isArray(nw('teams')) && (nw('teams') as string[]).includes('*') ? 'alle' : (nw('teams') as string[] | undefined)?.join(', ') || 'niemand (nur einzeln)'}`;
    else if ('active' in ch) text = `Qualifikation ${nw('active') ? 'reaktiviert' : 'deaktiviert'}: ${k.name}`;
    else {
      const parts = Object.keys(SKILL_FIELD).filter((x) => x in ch).map((x) => `${SKILL_FIELD[x]}: ${show(ch[x].old)} → ${show(ch[x].new)}`);
      if ('category' in ch) parts.push(`Kategorie: ${show(look.catLabel(String(ch.category.old)))} → ${show(look.catLabel(String(ch.category.new)))}`);
      if ('interval_months' in ch) parts.push(`Gültigkeit: ${interval(ch.interval_months.old)} → ${interval(ch.interval_months.new)} (bestehende Nachweise behalten ihr Ablaufdatum)`);
      if ('teams' in ch) parts.push(`Pflicht für: ${show(ch.teams.old)} → ${show(ch.teams.new)}`);
      if ('workplace_id' in ch) parts.push('Arbeitsplatz geändert');
      if (!parts.length) return null;
      text = parts.join(' · ');
    }
  } else if (s) {
    ref = skillName(s.skillId);
    const parts = Array.isArray(nw('participants')) ? (nw('participants') as string[]) : s.participants;
    if (isNew) text = `Schulung geplant: ${ref} am ${fmt(nw('date'))} ${String(nw('time') ?? '').slice(0, 5)} (${String(nw('duration_min'))} min), ${String(nw('location'))}, Trainer ${String(nw('trainer'))} · ${parts.length} Teilnehmer: ${parts.map(empName).join(', ')}`;
    else if (nw('status') === 'durchgefuehrt') text = `Schulung durchgeführt: ${ref} am ${fmt(s.date)}${'note' in ch && nw('note') ? ` · ${show(nw('note'))}` : ''}`;
    else if (nw('status') === 'abgesagt') text = `Schulung abgesagt (${fmt(s.date)}): ${show(nw('note') ?? s.note)}`;
    else if ('participants' in ch) text = `Teilnehmer geändert (${fmt(s.date)}): ${parts.map(empName).join(', ') || '–'}`;
    else return null;
  } else if (rec) {
    entityId = rec.employeeId; ref = empName(rec.employeeId);
    const sk = skillName(rec.skillId);
    if (isNew && nw('status') === 'geschult') text = `Schulung eingetragen: ${sk} am ${fmt(nw('trained_at'))} durch ${show(nw('trainer'))}${rec.validUntil ? ` · gültig bis ${fmt(rec.validUntil)}` : ' · unbefristet'} · Wirksamkeit bestätigt${nw('note') ? ` · ${show(nw('note'))}` : ''}`;
    else if (isNew) text = `Schulung geplant: ${sk}${rec.sessionId && look.session(rec.sessionId) ? ` am ${fmt(look.session(rec.sessionId)!.date)}` : ''}`;
    else if (nw('status') === 'geschult') text = `Schulung absolviert: ${sk} am ${fmt(rec.trainedAt)}${rec.validUntil ? ` · gültig bis ${fmt(rec.validUntil)}` : ' · unbefristet'} · Wirksamkeit bestätigt`;
    else if (nw('status') === 'abgesagt') text = `Schulung ${rec.note === 'nicht teilgenommen' ? 'nicht teilgenommen' : 'abgesagt'}: ${sk}${rec.note && rec.note !== 'nicht teilgenommen' ? ` (${rec.note})` : ''}`;
    else return null;
  } else {
    ref = r.ref || 'Schulungen';
    text = r.text || 'Geändert';
  }
  return { ...base, entityId, ref, text };
}
