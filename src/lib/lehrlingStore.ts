// Aktionen Lehrlingsplan (AP B10). Lokal: commit() mit Audit-Trail. Mit Supabase (Bereich „lehrlinge“): gleiche
// Prüfungen, dann RPC; Sichtbarkeit, Name, Zeit und Audit-Eintrag kommen vom Server.
import type { ApprenticeMilestone, ApprenticeStatus, ApprenticeTalk, Apprenticeship, AppState } from '../types';
import { currentName, currentUser, displayName } from './auth';
import { apprenticeCloud } from './cloudWrite';
import { workerState } from './db/worker';
import { apprenticeError, talkError, type ApprenticeDraft } from './lehrlingLogic';
import { commit, getState } from './store';
import { fmtDate, todayISO, uuid } from './util';

const st = () => getState();
/** Anlegen, Ausbildungsperson wechseln, beenden: ab „Bearbeiten & Freigeben“ */
export const canManage = () => ['host', 'admin', 'freigabe'].includes(st().userLevel ?? '') && !workerState().device;
/** Meilensteine und Gespräche: Ausbildungsperson (nicht „Nur lesen“) oder ab Freigabe */
export const canWrite = (a: Apprenticeship) => a.status === 'laufend' && !workerState().device && (canManage() || (a.trainerId === currentUser()?.id && st().userLevel !== 'lesen'));
/** Lokal blendet die App aus, was der Server ohnehin nicht liefert */
export const visibleApprentices = (s: AppState) => (s.apprenticeships ?? []).filter((a) => canManage() || a.trainerId === currentUser()?.id);
export const trainerOptions = (s: AppState) => (s.users ?? []).filter((u) => u.active && u.kind !== 'device' && u.level !== 'lesen').map((u) => ({ id: u.id, name: displayName(u) }));

type Res = { ok: boolean; msg: string };
const done = (msg: string): Res => ({ ok: true, msg });
const fail = (msg = ''): Res => ({ ok: false, msg });
const me = () => currentName() ?? 'Unbekannt';
const log = (a: Apprenticeship, text: string) => ({ entityType: 'lehrling' as const, entityId: a.id, ref: a.employeeName, text });
const apprenticeOf = (id: string) => (st().apprenticeships ?? []).find((a) => a.id === id);
/** Serverfehler meldet runQueued selbst – dann nur ok: false */
const run = async (cloud: (c: NonNullable<ReturnType<typeof apprenticeCloud>>) => Promise<void>, local: () => void, msg: string): Promise<Res> => {
  const c = apprenticeCloud();
  try { if (c) await cloud(c); else local(); } catch { return fail(); }
  return done(msg);
};

export const actL = {
  async create(d: ApprenticeDraft): Promise<Res> {
    if (!canManage()) return fail('Anlegen ab „Bearbeiten & Freigeben“.');
    const err = apprenticeError(d, st().apprenticeships ?? []);
    if (err) return fail(err);
    return run((c) => c.create(d), () => {
      const e = (st().employees ?? []).find((x) => x.id === d.employeeId)!;
      const a: Apprenticeship = { id: uuid(), employeeId: d.employeeId, employeeName: `${e.firstName} ${e.lastName}`, occupation: d.occupation.trim(), start: d.start, end: d.end, trainerId: d.trainerId, trainerName: trainerOptions(st()).find((t) => t.id === d.trainerId)?.name ?? '', status: 'laufend', closedReason: '' };
      commit((s) => ({ ...s, apprenticeships: [...(s.apprenticeships ?? []), a] }), log(a, `Lehrverhältnis angelegt: ${a.occupation}, Ausbildung durch ${a.trainerName}`));
    }, 'Lehrverhältnis angelegt.');
  },
  async update(id: string, p: { trainerId?: string; status?: ApprenticeStatus; reason?: string }): Promise<Res> {
    const a = apprenticeOf(id);
    if (!a || !canManage()) return fail('Ändern ab „Bearbeiten & Freigeben“.');
    if (p.status === 'abgebrochen' && (p.reason ?? '').trim().length < 3) return fail('Bitte einen Grund angeben.');
    return run((c) => c.update(id, p), () => {
      const trainerName = p.trainerId ? trainerOptions(st()).find((t) => t.id === p.trainerId)?.name ?? '' : a.trainerName;
      commit((s) => ({ ...s, apprenticeships: (s.apprenticeships ?? []).map((x) => (x.id === id ? { ...x, trainerId: p.trainerId ?? x.trainerId, trainerName, status: p.status ?? x.status, closedReason: p.reason ?? x.closedReason } : x)) }),
        log(a, p.status ? `Lehrverhältnis ${p.status}` : `Ausbildungsperson gewechselt: ${trainerName}`));
    }, 'Gespeichert.');
  },
  async addMilestone(id: string, m: { year: number; title: string; due: string; skillId: string | null }): Promise<Res> {
    const a = apprenticeOf(id);
    if (!a || !canWrite(a)) return fail('Keine Berechtigung für diesen Plan.');
    if (m.title.trim().length < 3 || !m.due || m.due < a.start) return fail('Meilenstein (mindestens 3 Zeichen) und Termin innerhalb der Lehrzeit angeben.');
    return run((c) => c.addMilestone(id, m), () => {
      const x: ApprenticeMilestone = { id: uuid(), apprenticeshipId: id, year: m.year, title: m.title.trim(), due: m.due, skillId: m.skillId, doneAt: null, doneBy: '', note: '', cancelled: false };
      commit((s) => ({ ...s, apprenticeMilestones: [...(s.apprenticeMilestones ?? []), x] }), log(a, `Meilenstein angelegt (Lehrjahr ${x.year}): ${x.title}`));
    }, 'Meilenstein angelegt.');
  },
  async setMilestone(mid: string, action: 'erfuellt' | 'gestrichen', note = ''): Promise<Res> {
    const m = (st().apprenticeMilestones ?? []).find((x) => x.id === mid);
    const a = m && apprenticeOf(m.apprenticeshipId);
    if (!m || !a || !canWrite(a) || m.doneAt || m.cancelled) return fail('Keine Berechtigung oder schon abgeschlossen.');
    if (action === 'gestrichen' && note.trim().length < 3) return fail('Bitte einen Grund angeben.');
    return run((c) => c.setMilestone(mid, action, note.trim()), () => {
      commit((s) => ({ ...s, apprenticeMilestones: (s.apprenticeMilestones ?? []).map((x) => (x.id === mid ? { ...x, ...(action === 'erfuellt' ? { doneAt: todayISO() } : { cancelled: true }), doneBy: me(), note: note.trim() } : x)) }),
        log(a, `Meilenstein ${action === 'erfuellt' ? 'erfüllt' : 'gestrichen'}: ${m.title}`));
    }, action === 'erfuellt' ? 'Als erfüllt festgehalten.' : 'Gestrichen.');
  },
  async addTalk(id: string, d: { date: string; good: string; goals: string }): Promise<Res> {
    const a = apprenticeOf(id);
    if (!a || !canWrite(a)) return fail('Keine Berechtigung für diesen Plan.');
    const err = talkError(d, a.start, todayISO());
    if (err) return fail(err);
    return run((c) => c.addTalk(id, d), () => {
      const t: ApprenticeTalk = { id: uuid(), apprenticeshipId: id, date: d.date, good: d.good.trim(), goals: d.goals.trim(), createdAt: new Date().toISOString(), createdBy: me() };
      // Inhalt steht bewusst nicht im Audit-Trail
      commit((s) => ({ ...s, apprenticeTalks: [...(s.apprenticeTalks ?? []), t] }), log(a, `Feedbackgespräch vom ${fmtDate(d.date)} festgehalten`));
    }, 'Gespräch festgehalten.');
  },
};
