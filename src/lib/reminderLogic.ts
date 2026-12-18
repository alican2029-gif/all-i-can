// Termin- und Unterweisungs-Erinnerungen (B5) – reine Logik ohne Store, auch unter `node --test`.
// Gleiche Regeln wie notify_due_trainings in der Datenbank; verschickt wird über die Glocke und /api/notify (n8n).
import type { AppState, Employee, Measure, Skill, TrainingRecord } from '../types.ts';
import { dueVerifications } from './measureVerifyLogic.ts';

/** Vorlauf vor Ablauf in Tagen (wie WARN_DAYS der Ampel) und vor Schulungsbeginn in Stunden */
const EXPIRY_DAYS = 30;
const SESSION_HOURS = 24;

export interface Reminder {
  kind: 'termin' | 'unterweisung';
  refType: 'schulung_termin' | 'unterweisung';
  /** Termin- bzw. Nachweis-ID */
  refId: string;
  dedupeKey: string;
  /** Kopfzeile und Text für die Verantwortlichen */
  title: string; body: string;
}
type ToUtc = (date: string, time: string) => number;
type Data = Pick<AppState, 'employees' | 'skills' | 'trainingRecords' | 'trainingSessions'>;

const localStart: ToUtc = (d, t) => new Date(`${d}T${t || '00:00'}:00`).getTime();
const isoDay = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dmy = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.');
const name = (e: Employee) => `${e.firstName} ${e.lastName}`;
const required = (e: Employee, k: Skill) => !e.exemptSkills.includes(k.id) && (e.extraSkills.includes(k.id) || k.teams.includes('*') || k.teams.includes(e.team));
const latest = (s: Data, employeeId: string, skillId: string): TrainingRecord | undefined => (s.trainingRecords ?? [])
  .filter((r) => r.employeeId === employeeId && r.skillId === skillId && r.status === 'geschult' && r.trainedAt)
  .sort((a, b) => (b.trainedAt ?? '').localeCompare(a.trainedAt ?? ''))[0];
const planned = (s: Data, employeeId: string, skillId: string, today: string) => (s.trainingSessions ?? [])
  .some((x) => x.status === 'geplant' && x.skillId === skillId && x.participants.includes(employeeId) && x.date >= today);

/** Was jetzt fällig ist: (a) Schulung beginnt in den nächsten 24 Stunden, (b) Pflicht-Qualifikation läuft in ≤ 30 Tagen ab, ohne geplanten Termin. */
export function dueReminders(s: Data, nowMs = Date.now(), toUtc: ToUtc = localStart): Reminder[] {
  const today = isoDay(nowMs); const limit = isoDay(nowMs + EXPIRY_DAYS * 864e5);
  const people = (s.employees ?? []).filter((e) => e.active);
  const out: Reminder[] = [];
  for (const x of (s.trainingSessions ?? []).filter((y) => y.status === 'geplant')) {
    const start = toUtc(x.date, x.time);
    if (start <= nowMs || start - nowMs > SESSION_HOURS * 3600_000) continue;
    const names = people.filter((e) => x.participants.includes(e.id)).map(name).sort((a, b) => a.localeCompare(b, 'de'));
    if (!names.length) continue;
    const skill = (s.skills ?? []).find((y) => y.id === x.skillId)?.name ?? '';
    const body = `${dmy(x.date)} um ${x.time} Uhr${x.location ? `, ${x.location}` : ''}${x.trainer ? ` · Trainer: ${x.trainer}` : ''} · Teilnehmende: ${names.join(', ')}`;
    out.push({ kind: 'termin', refType: 'schulung_termin', refId: x.id, dedupeKey: `termin:${x.id}`, title: `Schulung: ${skill.slice(0, 90)}`, body: body.slice(0, 500) });
  }
  for (const e of people) for (const k of (s.skills ?? []).filter((y) => y.active)) {
    const r = latest(s, e.id, k.id);
    if (!r?.validUntil || r.validUntil < today || r.validUntil > limit || !required(e, k) || planned(s, e.id, k.id, today)) continue;
    out.push({ kind: 'unterweisung', refType: 'unterweisung', refId: r.id, dedupeKey: `unterweisung:${r.id}`,
      title: `Nachschulung fällig: ${name(e)} – ${k.name}`.slice(0, 120), body: `Läuft am ${dmy(r.validUntil)} ab, noch kein Termin geplant.` });
  }
  return out;
}

/** Besteht der Anlass einer früheren Erinnerung noch? (sonst: erledigt, offene Mail entfällt) */
export function reminderOpen(s: Data, refType: string, refId: string, nowMs = Date.now(), toUtc: ToUtc = localStart): boolean {
  if (refType === 'schulung_termin') {
    const x = (s.trainingSessions ?? []).find((y) => y.id === refId);
    return !!x && x.status === 'geplant' && toUtc(x.date, x.time) > nowMs;
  }
  const r = (s.trainingRecords ?? []).find((y) => y.id === refId);
  const e = r && (s.employees ?? []).find((y) => y.id === r.employeeId && y.active);
  const k = r && (s.skills ?? []).find((y) => y.id === r.skillId && y.active);
  if (!r || !e || !k || latest(s, e.id, k.id)?.id !== refId) return false;
  const today = isoDay(nowMs);
  return required(e, k) && !!r.validUntil && r.validUntil <= isoDay(nowMs + EXPIRY_DAYS * 864e5) && !planned(s, e.id, k.id, today);
}

// ---------- Wirksamkeits-Nachprüfung (Maßnahmen-Cockpit) ----------
// Gleiche Regeln wie notify_due_verifications in der Datenbank: Maßnahme erledigt, Nachprüfungstermin erreicht, noch kein Ergebnis.
export interface VerifyReminder {
  kind: 'info';
  refType: 'wirksamkeit';
  /** Maßnahmen-ID */
  refId: string;
  /** enthält den Termin: wird der Termin verschoben, ist eine neue Erinnerung möglich */
  dedupeKey: string;
  title: string; body: string;
  /** verantwortliche Person (Text) – Empfänger sind ihr Konto, sonst Host/Administrator/Freigeben */
  owner: string;
}
export const verifyDedupe = (id: string, due: string) => `wirksamkeit:${id}:${due}`;
export function dueVerifyReminders(measures: Measure[], today: string): VerifyReminder[] {
  return dueVerifications(measures, today).map((m) => ({
    kind: 'info' as const, refType: 'wirksamkeit' as const, refId: m.id, dedupeKey: verifyDedupe(m.id, m.verifyDue ?? ''), owner: m.owner,
    title: `Wirksamkeit prüfen: ${m.title}`.slice(0, 120),
    body: `Nachprüfung seit ${dmy(m.verifyDue ?? '')} fällig${m.owner.trim() ? ` · Verantwortlich: ${m.owner.trim().slice(0, 80)}` : ''} · Ergebnis im Maßnahmen-Cockpit eintragen.`.slice(0, 500),
  }));
}
/** Besteht der Anlass einer früheren Nachprüfungs-Erinnerung noch? (sonst erledigt, offene Mail entfällt) */
export const verifyReminderOpen = (measures: Measure[], dedupeKey: string, today: string): boolean => dueVerifyReminders(measures, today).some((r) => r.dedupeKey === dedupeKey);
