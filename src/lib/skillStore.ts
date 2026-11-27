// Schulungen & Qualifikationen – Aktionen. Jede Änderung mit Audit-Trail (Person, Zeit, Prüfsummen-Kette).
// Schulungsnachweise werden nie gelöscht oder überschrieben: geplant → geschult bzw. abgesagt, sonst neuer Eintrag.
// Mit Supabase (Bereich „schulungen“, AP 1d): gleiche Prüfungen, dann Store sofort ändern und im Hintergrund speichern –
// den Audit-Eintrag und die Gültigkeit der Nachweise setzt die Datenbank, siehe src/lib/cloudWrite.ts und src/lib/db/schulungen.ts.
// Neue Datensätze bekommen eine UUID (Schlüssel der Supabase-Tabellen).
import type { AppState, Employee, Skill, TrainingRecord, TrainingSession } from '../types';
import { empName, intervalLabel, validUntilFrom } from './skillLogic';
import { catFor } from './picklistDefs';
import { catLabel } from './picklists';
import { background, schulungCloud, type SchulungWriter } from './cloudWrite';
import { commit, getState, setSlices } from './store';
import { me } from './pruefStore';
import { permsFor } from './perm';
import { clip, todayISO, uuid } from './util';
import { toast } from './toast';

const now = () => new Date().toISOString();
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const can = () => { const s = getState(); return permsFor(s.role, s.userLevel).editDok; };
const deny = () => { toast('Das dürfen Bearbeiter und QM-Leitung.', 'warn'); return false as const; };
const log = (id: string, ref: string, text: string) => ({ entityType: 'schulung' as const, entityId: id, ref, text });
const skillName = (id: string) => (getState().skills ?? []).find((k) => k.id === id)?.name ?? id;
const empOf = (id: string) => (getState().employees ?? []).find((e) => e.id === id);
const fmt = (iso: string) => iso.split('-').reverse().join('.');
type SkillSlices = Pick<AppState, 'employees' | 'skills' | 'trainingRecords' | 'trainingSessions'>;
/** Speichern: lokal mit Audit-Eintrag; mit Supabase Store sofort ändern und `cloud` im Hintergrund ausführen */
function save(fn: (x: AppState) => Partial<SkillSlices>, entry: ReturnType<typeof log>, cloud: (w: SchulungWriter) => Promise<void>) {
  const w = schulungCloud();
  if (w) { setSlices(fn(getState())); background(cloud(w)); return; }
  commit((x) => ({ ...x, ...fn(x) }), entry);
}

export type EmployeeDraft = Pick<Employee, 'firstName' | 'lastName' | 'personalNr' | 'team' | 'position' | 'startDate' | 'phone' | 'email' | 'smsConsent' | 'extraSkills' | 'exemptSkills'>;
export const emptyEmployee = (): EmployeeDraft => ({ firstName: '', lastName: '', personalNr: '', team: '', position: '', startDate: todayISO(), phone: '', email: '', smsConsent: false, extraSkills: [], exemptSkills: [] });
export function employeeBlockers(d: EmployeeDraft, exceptId?: string): string[] {
  const out: string[] = [];
  if (!d.firstName.trim() || !d.lastName.trim()) out.push('Vor- und Nachname');
  if (!d.team.trim()) out.push('Team');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.startDate)) out.push('Eintrittsdatum');
  if (d.personalNr.trim() && (getState().employees ?? []).some((e) => e.id !== exceptId && e.personalNr === d.personalNr.trim())) out.push('Personalnummer gibt es schon');
  if (d.smsConsent && d.phone.replace(/[^\d]/g, '').length < 6) out.push('Für SMS eine Telefonnummer eintragen');
  if (d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) out.push('E-Mail-Adresse prüfen');
  return out;
}
export type SkillDraft = Pick<Skill, 'name' | 'category' | 'intervalMonths' | 'teams' | 'onboardingDay' | 'workplaceId' | 'minQualified' | 'description'>;
export const emptySkill = (): SkillDraft => ({ name: '', category: catFor('qualiKategorien', null, getState()), intervalMonths: 0, teams: [], onboardingDay: null, workplaceId: null, minQualified: 0, description: '' });
export function skillBlockers(d: SkillDraft, exceptId?: string): string[] {
  const out: string[] = [];
  if (d.name.trim().length < 3) out.push('Bezeichnung (mind. 3 Zeichen)');
  if (!d.category) out.push('Kategorie');
  if ((getState().skills ?? []).some((k) => k.id !== exceptId && k.active && k.name.trim().toLowerCase() === d.name.trim().toLowerCase())) out.push('Bezeichnung gibt es schon');
  if (!Number.isInteger(d.intervalMonths) || d.intervalMonths < 0 || d.intervalMonths > 120) out.push('Gültigkeit 0–120 Monate');
  if (d.onboardingDay && !d.teams.length) out.push('Onboarding nur mit Pflicht-Teams');
  return out;
}

export const actS = {
  // ---------- Mitarbeitende ----------
  addEmployee(d: EmployeeDraft): Employee | null {
    if (!can()) { deny(); return null; }
    const bl = employeeBlockers(d);
    if (bl.length) { toast(`Bitte prüfen: ${bl.join(', ')}`, 'warn'); return null; }
    const e: Employee = { ...d, firstName: d.firstName.trim(), lastName: d.lastName.trim(), personalNr: d.personalNr.trim(), team: d.team.trim(), position: d.position.trim(), phone: d.phone.trim(), email: d.email.trim(), id: uuid(), active: true, leftAt: null, createdAt: now(), createdBy: me() };
    save((x) => ({ employees: [...(x.employees ?? []), e] }), log(e.id, empName(e), `Mitarbeiter angelegt: ${empName(e)} · Team ${e.team} · Eintritt ${fmt(e.startDate)}${e.smsConsent ? ' · SMS-Einwilligung ja' : ''}`), (w) => w.saveEmployee(e, true));
    return e;
  },
  updateEmployee(id: string, patch: Partial<EmployeeDraft>): boolean {
    const e = empOf(id);
    if (!e) return false;
    if (!can()) return deny();
    const next = { ...e, ...patch };
    const bl = employeeBlockers(next, id);
    if (bl.length) { toast(`Bitte prüfen: ${bl.join(', ')}`, 'warn'); return false; }
    const L: Record<string, string> = { firstName: 'Vorname', lastName: 'Nachname', personalNr: 'Pers.-Nr.', team: 'Team', position: 'Funktion', startDate: 'Eintritt', phone: 'Telefon', email: 'E-Mail', smsConsent: 'SMS-Einwilligung', extraSkills: 'Zusätzliche Pflicht', exemptSkills: 'Nicht relevant' };
    const keys = (Object.keys(patch) as (keyof EmployeeDraft)[]).filter((k) => JSON.stringify(e[k]) !== JSON.stringify(next[k]));
    if (!keys.length) return false;
    const val = (k: keyof EmployeeDraft, v: unknown) => (k === 'smsConsent' ? (v ? 'ja' : 'nein') : Array.isArray(v) ? show(v.map(skillName).join(', ')) : show(v));
    const withContact = keys.some((k) => k === 'phone' || k === 'email' || k === 'smsConsent');
    save((x) => ({ employees: (x.employees ?? []).map((y) => (y.id === id ? next : y)) }), log(id, empName(next), keys.map((k) => `${L[k]}: ${val(k, e[k])} → ${val(k, next[k])}`).join(' · ')),
      (w) => w.saveEmployee(next, withContact));
    return true;
  },
  /** Austritt statt Löschen – Schulungsnachweise bleiben (Aufbewahrung). Aus geplanten Terminen genommen (deren geplante Nachweise →
   *  abgesagt „ausgetreten“); ein Termin, in dem nur diese Person eingeplant war, wird abgesagt (wie employee_retire auf dem Server). */
  retireEmployee(id: string, reason: string): boolean {
    const e = empOf(id);
    if (!e || !e.active) return false;
    if (!can()) return deny();
    if (reason.trim().length < 5) { toast('Bitte einen Grund angeben.', 'warn'); return false; }
    save((x) => {
      const planned = new Set((x.trainingSessions ?? []).filter((t) => t.status === 'geplant' && t.participants.includes(id)).map((t) => t.id));
      return {
        employees: (x.employees ?? []).map((y) => (y.id === id ? { ...y, active: false, leftAt: todayISO() } : y)),
        trainingSessions: (x.trainingSessions ?? []).map((t) => (!planned.has(t.id) ? t : t.participants.length === 1
          ? { ...t, status: 'abgesagt' as const, note: `${t.note ? t.note + ' · ' : ''}Abgesagt: einziger Teilnehmer ausgetreten` }
          : { ...t, participants: t.participants.filter((p) => p !== id) })),
        trainingRecords: (x.trainingRecords ?? []).map((r) => (r.employeeId === id && r.status === 'geplant' && r.sessionId && planned.has(r.sessionId) ? { ...r, status: 'abgesagt' as const, note: 'ausgetreten' } : r)),
      };
    }, log(id, empName(e), `Ausgetreten / inaktiv: ${show(reason.trim())} – Nachweise bleiben erhalten, aus geplanten Schulungen entfernt`), (w) => w.retireEmployee(id, reason));
    return true;
  },

  // ---------- Qualifikationen ----------
  addSkill(d: SkillDraft): Skill | null {
    if (!can()) { deny(); return null; }
    const bl = skillBlockers(d);
    if (bl.length) { toast(`Bitte prüfen: ${bl.join(', ')}`, 'warn'); return null; }
    const k: Skill = { ...d, name: d.name.trim(), description: d.description.trim(), id: uuid(), active: true, createdAt: now(), createdBy: me() };
    save((x) => ({ skills: [...(x.skills ?? []), k] }), log(k.id, k.name, `Qualifikation angelegt: ${k.name} · ${catLabel('qualiKategorien', k.category)} · ${intervalLabel(k.intervalMonths)} · Pflicht für ${k.teams.includes('*') ? 'alle' : k.teams.join(', ') || 'niemand (nur einzeln)'}${k.onboardingDay ? ` · Onboarding bis Tag ${k.onboardingDay}` : ''}`), (w) => w.saveSkill(k, true));
    return k;
  },
  updateSkill(id: string, patch: Partial<SkillDraft & { active: boolean }>): boolean {
    const k = (getState().skills ?? []).find((y) => y.id === id);
    if (!k) return false;
    if (!can()) return deny();
    const next = { ...k, ...patch };
    const bl = skillBlockers(next, id);
    if (bl.length && patch.active !== false) { toast(`Bitte prüfen: ${bl.join(', ')}`, 'warn'); return false; }
    const keys = (Object.keys(patch) as (keyof typeof patch)[]).filter((x) => JSON.stringify((k as unknown as Record<string, unknown>)[x]) !== JSON.stringify((next as unknown as Record<string, unknown>)[x]));
    if (!keys.length) return false;
    // Gültigkeit geändert → bestehende Nachweise behalten ihr damaliges Ablaufdatum (revisionssicher); neue Schulungen nutzen die neue Gültigkeit
    save((x) => ({ skills: (x.skills ?? []).map((y) => (y.id === id ? next : y)) }), log(id, next.name, keys.map((x) => (x === 'category' ? `Kategorie: ${show(catLabel('qualiKategorien', k.category))} → ${show(catLabel('qualiKategorien', next.category))}` : `${x}: ${show(JSON.stringify((k as unknown as Record<string, unknown>)[x]))} → ${show(JSON.stringify((next as unknown as Record<string, unknown>)[x]))}`)).join(' · ')), (w) => w.saveSkill(next, false));
    return true;
  },

  // ---------- Schulung direkt eintragen (z. B. Einweisung an der Maschine) ----------
  recordTraining(employeeId: string, skillId: string, p: { trainedAt: string; trainer: string; effective: boolean; note: string }): TrainingRecord | null {
    const e = empOf(employeeId); const k = (getState().skills ?? []).find((y) => y.id === skillId);
    if (!e || !k) return null;
    if (!can()) { deny(); return null; }
    const miss = [!/^\d{4}-\d{2}-\d{2}$/.test(p.trainedAt) && 'Datum', p.trainedAt > todayISO() && 'Datum liegt in der Zukunft (dafür „Schulung planen“)', p.trainer.trim().length < 2 && 'Trainer', !p.effective && 'Wirksamkeit bestätigen'].filter(Boolean);
    if (miss.length) { toast(`Bitte prüfen: ${miss.join(', ')}`, 'warn'); return null; }
    const r: TrainingRecord = { id: uuid(), employeeId, skillId, status: 'geschult', trainedAt: p.trainedAt, trainer: p.trainer.trim(), validUntil: validUntilFrom(p.trainedAt, k.intervalMonths), sessionId: null, effective: true, note: p.note.trim(), createdAt: now(), createdBy: me() };
    save((x) => ({ trainingRecords: [...(x.trainingRecords ?? []), r] }), log(employeeId, empName(e), `Schulung eingetragen: ${k.name} am ${fmt(p.trainedAt)} durch ${show(r.trainer)}${r.validUntil ? ` · gültig bis ${fmt(r.validUntil)}` : ' · unbefristet'} · Wirksamkeit bestätigt${r.note ? ` · ${show(r.note)}` : ''}`), (w) => w.recordTraining(r));
    return r;
  },

  // ---------- Schulungs-Planer ----------
  planSession(p: Omit<TrainingSession, 'id' | 'status' | 'createdAt' | 'createdBy' | 'doneAt'>): TrainingSession | null {
    if (!can()) { deny(); return null; }
    const k = (getState().skills ?? []).find((y) => y.id === p.skillId);
    const miss = [!k && 'Qualifikation', (!/^\d{4}-\d{2}-\d{2}$/.test(p.date) || p.date < todayISO()) && 'Datum (heute oder später)', !/^\d{2}:\d{2}$/.test(p.time) && 'Uhrzeit', (p.durationMin < 15 || p.durationMin > 600) && 'Dauer 15–600 Minuten', !p.location.trim() && 'Ort', p.trainer.trim().length < 2 && 'Trainer', !p.participants.length && 'mindestens eine Person'].filter(Boolean);
    if (miss.length || !k) { toast(`Bitte prüfen: ${miss.join(', ')}`, 'warn'); return null; }
    const t: TrainingSession = { ...p, location: p.location.trim(), trainer: p.trainer.trim(), note: p.note.trim(), id: uuid(), status: 'geplant', createdAt: now(), createdBy: me(), doneAt: null };
    const recs: TrainingRecord[] = t.participants.map((eid) => ({ id: uuid(), employeeId: eid, skillId: k.id, status: 'geplant', trainedAt: null, trainer: t.trainer, validUntil: null, sessionId: t.id, effective: false, note: '', createdAt: now(), createdBy: me() }));
    const names = t.participants.map((id) => { const e = empOf(id); return e ? empName(e) : id; });
    save((x) => ({ trainingSessions: [...(x.trainingSessions ?? []), t], trainingRecords: [...(x.trainingRecords ?? []), ...recs] }),
      log(t.id, k.name, `Schulung geplant: ${k.name} am ${fmt(t.date)} ${t.time} (${t.durationMin} min), ${t.location}, Trainer ${t.trainer} · ${names.length} Teilnehmer: ${clip(names.join(', '), 200)}`),
      (w) => w.planSession(t));
    return t;
  },
  /** Durchgeführt: anwesende Teilnehmer → geschult (gültig ab Termin), abwesende → abgesagt (bleiben rot und brauchen einen neuen Termin) */
  completeSession(id: string, attended: string[], effective: boolean, note: string): boolean {
    const st = getState();
    const t = (st.trainingSessions ?? []).find((x) => x.id === id);
    const k = t && (st.skills ?? []).find((y) => y.id === t.skillId);
    if (!t || !k || t.status !== 'geplant') return false;
    if (!can()) return deny();
    if (t.date > todayISO()) { toast('Der Termin liegt noch in der Zukunft.', 'warn'); return false; }
    if (attended.length && !effective) { toast('Bitte die Wirksamkeit bestätigen (Verständnis geprüft, z. B. Vorführen an der Maschine oder Fragen).', 'warn'); return false; }
    const vu = validUntilFrom(t.date, k.intervalMonths);
    const set = new Set(attended);
    save((x) => ({
      trainingSessions: (x.trainingSessions ?? []).map((y) => (y.id === id ? { ...y, status: 'durchgefuehrt', doneAt: now(), note: note.trim() ? `${y.note ? y.note + ' · ' : ''}${note.trim()}` : y.note } : y)),
      trainingRecords: (x.trainingRecords ?? []).map((r) => (r.sessionId === id && r.status === 'geplant' ? (set.has(r.employeeId) ? { ...r, status: 'geschult', trainedAt: t.date, validUntil: vu, effective: true } : { ...r, status: 'abgesagt', note: 'nicht teilgenommen' }) : r)),
    }), log(id, k.name, `Schulung durchgeführt: ${k.name} am ${fmt(t.date)} · anwesend ${attended.length}/${t.participants.length}${attended.length < t.participants.length ? ` (gefehlt: ${t.participants.filter((p) => !set.has(p)).map((p) => { const e = empOf(p); return e ? empName(e) : p; }).join(', ')})` : ''} · Wirksamkeit ${effective ? 'bestätigt' : '–'}${vu ? ` · gültig bis ${fmt(vu)}` : ''}${note.trim() ? ` · ${show(note.trim())}` : ''}`),
      (w) => w.completeSession(id, attended, effective, note));
    return true;
  },
  cancelSession(id: string, reason: string): boolean {
    const t = (getState().trainingSessions ?? []).find((x) => x.id === id);
    if (!t || t.status !== 'geplant') return false;
    if (!can()) return deny();
    if (reason.trim().length < 5) { toast('Bitte einen Grund angeben.', 'warn'); return false; }
    save((x) => ({
      trainingSessions: (x.trainingSessions ?? []).map((y) => (y.id === id ? { ...y, status: 'abgesagt', note: `${y.note ? y.note + ' · ' : ''}Abgesagt: ${reason.trim()}` } : y)),
      trainingRecords: (x.trainingRecords ?? []).map((r) => (r.sessionId === id && r.status === 'geplant' ? { ...r, status: 'abgesagt', note: 'Termin abgesagt' } : r)),
    }), log(id, skillName(t.skillId), `Schulung abgesagt (${fmt(t.date)}): ${show(reason.trim())}`), (w) => w.cancelSession(id, reason));
    return true;
  },
};
