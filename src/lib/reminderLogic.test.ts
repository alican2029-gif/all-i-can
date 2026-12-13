// B5: Termin- und Unterweisungs-Erinnerungen (gleiche Regeln wie notify_due_trainings)
import assert from 'node:assert/strict';
import test from 'node:test';
import { dueReminders, reminderOpen } from './reminderLogic.ts';
import { trainingRecipients } from './notifyLogic.ts';
import type { AppState } from '../types.ts';

const now = Date.parse('2026-12-14T08:00:00');
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const state = (over: Partial<AppState> = {}) => ({
  employees: [{ id: 'e1', firstName: 'Erika', lastName: 'Muster', team: 'Montage', active: true, extraSkills: [], exemptSkills: [] }],
  skills: [{ id: 'k1', name: 'Kran', category: 'x', teams: ['*'], active: true }],
  trainingRecords: [{ id: 'r1', employeeId: 'e1', skillId: 'k1', status: 'geschult', trainedAt: day(-355), validUntil: day(10) }],
  trainingSessions: [], ...over,
}) as unknown as AppState;
const session = (date: string, status = 'geplant') => ({ id: 's1', skillId: 'k1', date, time: '10:00', location: 'Raum 1', trainer: 'T. Trainer', participants: ['e1'], status });

test('ablaufende Pflicht ohne Termin erinnert, mit Termin nicht', () => {
  const due = dueReminders(state());
  assert.equal(due.length, 1);
  assert.equal(due[0].dedupeKey, 'unterweisung:r1');
  assert.match(due[0].title, /Erika Muster – Kran/);
  const planned = state({ trainingSessions: [session(day(5))] as unknown as AppState['trainingSessions'] });
  assert.equal(dueReminders(planned).length, 0);
  assert.equal(reminderOpen(planned, 'unterweisung', 'r1'), false);
  assert.equal(reminderOpen(state(), 'unterweisung', 'r1'), true);
});

test('Termin in den nächsten 24 Stunden, Absage erledigt', () => {
  const s = state({ trainingRecords: [], trainingSessions: [session('2026-12-14')] as unknown as AppState['trainingSessions'] });
  const due = dueReminders(s, now);
  assert.equal(due.length, 1);
  assert.match(due[0].body, /Teilnehmende: Erika Muster/);
  assert.equal(dueReminders(s, now - 48 * 3600_000).length, 0);
  assert.equal(reminderOpen(s, 'schulung_termin', 's1', now), true);
  assert.equal(reminderOpen(state({ trainingSessions: [session('2026-12-14', 'abgesagt')] as unknown as AppState['trainingSessions'] }), 'schulung_termin', 's1', now), false);
});

test('Verantwortliche: ab Freigabe, nur Personen mit Bereich Schulungen', () => {
  const u = (id: string, level: string, extra: object = {}) => ({ id, level: level as never, active: true, ...extra });
  assert.deepEqual(trainingRecipients([u('a', 'host'), u('b', 'bearbeiten'), u('c', 'freigabe', { areas: ['uebergabe'] }), u('d', 'admin', { kind: 'device' })]), ['a']);
});
