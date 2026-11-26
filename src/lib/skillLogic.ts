// Schulungen & Qualifikationen – reine Logik: Ampel je Person × Qualifikation, Onboarding, Engpässe, fällige Erinnerungen.
// Die Ampel wird immer berechnet (nie gespeichert): Grün = gültig, Gelb = läuft in ≤ 30 Tagen ab, Rot = Pflicht und
// nicht geschult bzw. abgelaufen, Grau = für diese Person nicht relevant.
import type { AppState, Employee, Skill, TrainingRecord, TrainingSession } from '../types';
import { catHasFlag, catNameIn, catRank } from './picklistDefs';
import { addMonths } from './dokLogic';
import { addDays, daysBetween, todayISO } from './util';
import type { IcsEvent } from './ics';

export const WARN_DAYS = 30;
export type SkillAmpel = 'gruen' | 'gelb' | 'rot' | 'grau';
export const AMPEL_TXT: Record<SkillAmpel, string> = { gruen: 'Freigegeben', gelb: 'Läuft bald ab', rot: 'Fehlt / abgelaufen', grau: 'Nicht relevant' };

export const empName = (e: Pick<Employee, 'firstName' | 'lastName'>) => `${e.firstName} ${e.lastName}`;
/** Kurzname wie im Rest der App („A. Exempel“) – damit landen Termine in „Meine Aufgaben“ der passenden Person */
export const empKey = (e: Pick<Employee, 'firstName' | 'lastName'>) => `${e.firstName.trim()[0] ?? ''}. ${e.lastName.trim()}`;
export const intervalLabel = (m: number) => (!m ? 'einmalig' : m === 12 ? 'jährlich' : m % 12 === 0 ? `alle ${m / 12} Jahre` : `alle ${m} Monate`);
export const validUntilFrom = (trainedAt: string, months: number) => (months > 0 ? addMonths(trainedAt, months) : null);

export const isRequired = (e: Employee, k: Skill) => !e.exemptSkills.includes(k.id) && (e.extraSkills.includes(k.id) || k.teams.includes('*') || k.teams.includes(e.team));

export interface Cell { ampel: SkillAmpel; required: boolean; last: TrainingRecord | null; planned: TrainingSession | null; validUntil: string | null; days: number | null; label: string }
/** Status einer Person für eine Qualifikation */
export function cellOf(s: Pick<AppState, 'trainingRecords' | 'trainingSessions'>, e: Employee, k: Skill, today = todayISO()): Cell {
  const required = isRequired(e, k);
  const recs = (s.trainingRecords ?? []).filter((r) => r.employeeId === e.id && r.skillId === k.id);
  const last = recs.filter((r) => r.status === 'geschult' && r.trainedAt).sort((a, b) => (b.trainedAt ?? '').localeCompare(a.trainedAt ?? ''))[0] ?? null;
  const planned = (s.trainingSessions ?? []).filter((x) => x.status === 'geplant' && x.skillId === k.id && x.participants.includes(e.id) && x.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
  const validUntil = last ? last.validUntil : null;
  const days = validUntil ? daysBetween(today, validUntil) : null;
  let ampel: SkillAmpel; let label: string;
  if (!last) { ampel = required ? 'rot' : 'grau'; label = required ? 'Nicht geschult' : 'Nicht relevant'; }
  else if (days !== null && days < 0) { ampel = required ? 'rot' : 'grau'; label = `Abgelaufen seit ${fmtD(validUntil!)}`; }
  else if (days !== null && days <= WARN_DAYS) { ampel = 'gelb'; label = `Läuft am ${fmtD(validUntil!)} ab (${days} Tage)`; }
  else { ampel = 'gruen'; label = validUntil ? `Gültig bis ${fmtD(validUntil)}` : `Geschult am ${fmtD(last.trainedAt!)} (unbefristet)`; }
  if (planned) label += ` · Schulung geplant ${fmtD(planned.date)}`;
  return { ampel, required, last, planned, validUntil, days, label };
}
export const fmtD = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.');

/** Aktive Qualifikationen, gruppiert in der gepflegten Reihenfolge der Qualifikations-Kategorien */
export const activeSkills = (s: Pick<AppState, 'skills'> & Partial<Pick<AppState, 'picklists'>>) => { const rank = catRank('qualiKategorien', s); return (s.skills ?? []).filter((k) => k.active).sort((a, b) => rank(a.category) - rank(b.category) || a.name.localeCompare(b.name, 'de')); };
export const activeEmployees = (s: Pick<AppState, 'employees'>) => (s.employees ?? []).filter((e) => e.active).sort((a, b) => a.team.localeCompare(b.team, 'de') || a.lastName.localeCompare(b.lastName, 'de'));
export const teamsOfEmployees = (s: Pick<AppState, 'employees'>) => [...new Set(activeEmployees(s).map((e) => e.team))];

// ---------- Onboarding (90 Tage) ----------
export interface OnbItem { skill: Skill; due: string; done: boolean; doneAt: string | null; overdue: boolean; cell: Cell }
export interface Onboarding { day: number; items: OnbItem[]; done: number; total: number; active: boolean; overdue: number }
/** Onboarding-Plan: alle Pflicht-Qualifikationen mit Onboarding-Tag. „aktiv“ in den ersten 120 Tagen – danach zählt nur noch die Matrix. */
export function onboardingOf(s: Pick<AppState, 'skills' | 'trainingRecords' | 'trainingSessions'>, e: Employee, today = todayISO()): Onboarding {
  const day = Math.max(0, daysBetween(e.startDate, today));
  const items = activeSkills(s).filter((k) => k.onboardingDay && isRequired(e, k)).map((k) => {
    const cell = cellOf(s, e, k, today);
    const due = addDays(k.onboardingDay!, new Date(e.startDate + 'T12:00:00'));
    const done = !!cell.last;
    return { skill: k, due, done, doneAt: cell.last?.trainedAt ?? null, overdue: !done && due < today, cell };
  }).sort((a, b) => a.due.localeCompare(b.due));
  const doneN = items.filter((i) => i.done).length;
  return { day, items, done: doneN, total: items.length, active: items.length > 0 && day <= 120, overdue: items.filter((i) => i.overdue).length };
}

// ---------- Kennzahlen & Engpässe (KI-Regeln) ----------
export interface SkillStat { skill: Skill; required: number; ok: number; warn: number; missing: number; qualified: number; pct: number }
export function skillStats(s: AppState, team?: string, today = todayISO()): SkillStat[] {
  const emps = activeEmployees(s).filter((e) => !team || e.team === team);
  return activeSkills(s).map((k) => {
    let req = 0, ok = 0, warn = 0, missing = 0, qual = 0;
    emps.forEach((e) => { const c = cellOf(s, e, k, today); if (c.required) { req++; if (c.ampel === 'gruen') ok++; else if (c.ampel === 'gelb') warn++; else missing++; } if (c.ampel === 'gruen' || c.ampel === 'gelb') qual++; });
    return { skill: k, required: req, ok, warn, missing, qualified: qual, pct: req ? Math.round(((ok + warn) / req) * 100) : 100 };
  });
}

export interface SkillHint { id: string; level: 'kritisch' | 'warn' | 'info'; title: string; text: string; skillId?: string; employeeIds?: string[] }
/** Regelbasierte Hinweise für den KI-Assistenten (immer Vorschlag, z. B. „Schulung mit diesen Personen planen“) */
export function skillHints(s: AppState, today = todayISO()): SkillHint[] {
  const out: SkillHint[] = [];
  const emps = activeEmployees(s);
  for (const k of activeSkills(s)) {
    const cells = emps.map((e) => ({ e, c: cellOf(s, e, k, today) }));
    const due = cells.filter((x) => x.c.required && (x.c.ampel === 'rot' || x.c.ampel === 'gelb') && !x.c.planned);
    if (due.length >= 3) out.push({ id: `grp-${k.id}`, level: 'warn', title: `Sammelschulung „${k.name}“`, text: `${due.length} Personen brauchen „${k.name}“ (fehlt, abgelaufen oder läuft ab) und haben noch keinen Termin. Eine gemeinsame Schulung spart Zeit.`, skillId: k.id, employeeIds: due.map((x) => x.e.id) });
    if (k.minQualified > 0) {
      const teams = k.teams.includes('*') ? [...new Set(emps.map((e) => e.team))] : k.teams;
      for (const t of teams) {
        const q = cells.filter((x) => x.e.team === t && (x.c.ampel === 'gruen' || x.c.ampel === 'gelb')).length;
        if (q < k.minQualified) out.push({ id: `min-${k.id}-${t}`, level: q === 0 ? 'kritisch' : 'warn', title: `Engpass ${t}: ${k.name}`, text: `Nur ${q} von mindestens ${k.minQualified} Personen im Team ${t} sind für „${k.name}“ freigegeben – bei Urlaub oder Krankheit steht ${catHasFlag('qualiKategorien', k.category, 'workplace', s) ? 'die Maschine' : 'die Aufgabe'}. Vertretung schulen.`, skillId: k.id, employeeIds: cells.filter((x) => x.e.team === t && x.c.ampel !== 'gruen' && x.c.ampel !== 'gelb' && !x.c.planned).map((x) => x.e.id).slice(0, 3) });
      }
    }
  }
  for (const e of emps) {
    const o = onboardingOf(s, e, today);
    if (o.active && o.overdue) out.push({ id: `onb-${e.id}`, level: 'kritisch', title: `Onboarding überfällig: ${empName(e)}`, text: `Tag ${o.day} seit Eintritt – ${o.overdue} Pflichtschulung${o.overdue === 1 ? '' : 'en'} aus dem Einarbeitungsplan sind überfällig (${o.items.filter((i) => i.overdue).map((i) => i.skill.name).join(', ')}).`, employeeIds: [e.id] });
  }
  const sessionsOld = (s.trainingSessions ?? []).filter((x) => x.status === 'geplant' && x.date < today);
  if (sessionsOld.length) out.push({ id: 'old', level: 'warn', title: 'Schulungen ohne Ergebnis', text: `${sessionsOld.length} Termin${sessionsOld.length === 1 ? '' : 'e'} liegen in der Vergangenheit, sind aber nicht als durchgeführt erfasst – Teilnahme eintragen, sonst bleibt die Matrix rot.` });
  const rank = { kritisch: 0, warn: 1, info: 2 } as const;
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

/** Wer sollte zu dieser Schulung? (Pflicht + fehlt/abgelaufen/läuft ab, noch ohne Termin) */
export function suggestParticipants(s: AppState, skillId: string, today = todayISO()): string[] {
  const k = (s.skills ?? []).find((x) => x.id === skillId);
  if (!k) return [];
  return activeEmployees(s).filter((e) => { const c = cellOf(s, e, k, today); return c.required && c.ampel !== 'gruen' && !c.planned; }).map((e) => e.id);
}

// ---------- Kalender ----------
export function sessionEvent(s: AppState, x: TrainingSession, withAttendees = true): IcsEvent {
  const k = (s.skills ?? []).find((y) => y.id === x.skillId);
  const people = (s.employees ?? []).filter((e) => x.participants.includes(e.id));
  return {
    uid: `schulung-${x.id}`, date: x.date, time: x.time, durationMin: x.durationMin,
    title: `Schulung: ${k?.name ?? 'Schulung'}`, location: x.location,
    description: [`Thema: ${k?.name ?? '–'} (${k ? catNameIn('qualiKategorien', k.category, s) : ''})`, k?.description ? k.description : '', `Trainer: ${x.trainer}`, `Teilnehmer: ${people.map(empName).join(', ')}`, x.note ? `Hinweis: ${x.note}` : '', 'Erstellt mit ALL I CAN'].filter(Boolean).join('\n'),
    organizer: { name: x.trainer },
    attendees: withAttendees ? people.map((e) => ({ name: empName(e), email: e.email || undefined })) : [],
    sequence: x.status === 'abgesagt' ? 1 : 0, cancelled: x.status === 'abgesagt',
  };
}

// ---------- Erinnerungen (SMS / E-Mail) ----------
export interface NotifyItem { key: string; kind: 'ablauf' | 'termin'; channel: 'sms' | 'email'; to: string; name: string; subject: string; text: string }
/** Was jetzt fällig ist: (a) Pflicht-Qualifikation läuft in ≤ 30 Tagen ab, (b) Schulungstermin in den nächsten 24 Stunden.
 *  SMS nur mit Einwilligung und Telefonnummer, sonst E-Mail, sonst nichts. Der Schlüssel verhindert Doppelversand. */
export function dueNotifications(s: AppState, nowMs = Date.now(), toUtc?: (d: string, t: string) => number): NotifyItem[] {
  const today = new Date(nowMs); const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const out: NotifyItem[] = [];
  const chan = (e: Employee, key: string, kind: NotifyItem['kind'], subject: string, text: string) => {
    if (e.smsConsent && e.phone.replace(/[^\d]/g, '').length >= 6) out.push({ key: `${key}:sms`, kind, channel: 'sms', to: e.phone, name: empName(e), subject, text: text.length > 300 ? text.slice(0, 297) + '…' : text });
    else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.email.trim())) out.push({ key: `${key}:email`, kind, channel: 'email', to: e.email.trim(), name: empName(e), subject, text });
  };
  for (const e of activeEmployees(s)) for (const k of activeSkills(s)) {
    const c = cellOf(s, e, k, iso);
    if (c.required && c.ampel === 'gelb' && c.last && !c.planned) chan(e, `ablauf:${c.last.id}:${e.id}`, 'ablauf', `Nachschulung: ${k.name}`, `Hallo ${e.firstName}, deine Qualifikation „${k.name}“ läuft am ${fmtD(c.validUntil!)} ab. Bitte Termin für die Nachschulung vereinbaren. – ALL I CAN`);
  }
  for (const x of (s.trainingSessions ?? []).filter((y) => y.status === 'geplant')) {
    const start = toUtc ? toUtc(x.date, x.time) : new Date(`${x.date}T${x.time || '00:00'}:00`).getTime();
    if (start <= nowMs || start - nowMs > 24 * 3600_000) continue;
    const k = (s.skills ?? []).find((y) => y.id === x.skillId);
    for (const e of (s.employees ?? []).filter((y) => y.active && x.participants.includes(y.id))) chan(e, `termin:${x.id}:${e.id}`, 'termin', `Erinnerung Schulung: ${k?.name ?? ''}`, `Hallo ${e.firstName}, Erinnerung: Schulung „${k?.name ?? ''}“ am ${fmtD(x.date)} um ${x.time} Uhr, ${x.location}. Trainer: ${x.trainer}. – ALL I CAN`);
  }
  return out;
}
