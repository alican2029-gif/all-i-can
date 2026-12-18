// B5: Termin- und Unterweisungs-Erinnerungen (gleiche Regeln wie notify_due_trainings)
import assert from 'node:assert/strict';
import test from 'node:test';
import { dueReminders, dueVerifyReminders, reminderOpen, verifyDedupe, verifyReminderOpen } from './reminderLogic.ts';
import { trainingRecipients, verifyRecipients } from './notifyLogic.ts';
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

// ---------- Wirksamkeits-Nachprüfung (Maßnahmen-Cockpit) ----------
const ms = (p: Partial<import('../types.ts').Measure> = {}): import('../types.ts').Measure => ({ id: 'm1', title: 'Prüfplan anpassen', owner: 'A. Muster (QS)', due: '2026-12-10', done: true, doneAt: '2026-12-09', refType: '8d', refId: 'r1',
  phase: 'D5', createdAt: '2026-12-01T08:00:00Z', verifyDue: '2026-12-18', verifyResult: 'offen', ...p });
test('Nachprüfung: fällig erst bei erledigter Maßnahme, Termin erreicht, ohne Ergebnis', () => {
  const t = '2026-12-18';
  assert.equal(dueVerifyReminders([ms()], t).length, 1);
  assert.equal(dueVerifyReminders([ms({ verifyDue: '2026-12-19' })], t).length, 0, 'Termin noch nicht erreicht');
  assert.equal(dueVerifyReminders([ms({ done: false })], t).length, 0, 'Maßnahme noch nicht erledigt');
  assert.equal(dueVerifyReminders([ms({ verifyResult: 'wirksam' })], t).length, 0, 'schon geprüft');
  assert.equal(dueVerifyReminders([ms({ verifyDue: '' })], t).length, 0, 'kein Termin');
  assert.equal(dueVerifyReminders([ms({ refType: 'risiko' })], t).length, 0, 'Risiko-Maßnahmen gehören nicht dazu');
  const [r] = dueVerifyReminders([ms({ title: 'x'.repeat(200) })], t);
  assert.equal(r.kind, 'info'); assert.equal(r.refType, 'wirksamkeit'); assert.equal(r.refId, 'm1');
  assert.equal(r.dedupeKey, verifyDedupe('m1', '2026-12-18')); assert.equal(r.dedupeKey, 'wirksamkeit:m1:2026-12-18');
  assert.ok(r.title.length <= 120 && r.body.length <= 500);
  assert.match(r.body, /seit 18\.12\.2026 fällig · Verantwortlich: A\. Muster \(QS\)/);
});
test('Nachprüfung: verschobener Termin = neue Erinnerung, geprüft = Anlass erledigt', () => {
  const t = '2026-12-18';
  const key = verifyDedupe('m1', '2026-12-18');
  assert.equal(verifyReminderOpen([ms()], key, t), true);
  assert.equal(verifyReminderOpen([ms({ verifyDue: '2026-12-10' })], key, t), false, 'Termin verschoben: alter Anlass erledigt');
  assert.equal(verifyReminderOpen([ms({ verifyResult: 'nicht_wirksam' })], key, t), false);
  assert.equal(verifyReminderOpen([], key, t), false);
});
test('Nachprüfung: Empfänger ist das Konto der verantwortlichen Person, sonst Host/Administrator/Freigeben', () => {
  const users = [
    { id: 'u1', level: 'bearbeiten' as const, active: true, name: 'A. Muster (QS)' },
    { id: 'u2', level: 'freigabe' as const, active: true, name: 'F. Freigabe (QM)' },
    { id: 'u3', level: 'admin' as const, active: true, name: 'X. Admin' },
    { id: 'u4', level: 'host' as const, active: false, name: 'H. Inaktiv' },
    { id: 'u5', level: 'bearbeiten' as const, active: true, name: 'T. Tablet', kind: 'device' as const },
  ];
  assert.deepEqual(verifyRecipients(users, 'A. Muster (Montage)'), ['u1'], 'Name vor der Klammer');
  assert.deepEqual(verifyRecipients(users, 'a. muster'), ['u1']);
  assert.deepEqual(verifyRecipients(users, 'Extern Lieferant'), ['u2', 'u3'], 'kein Konto: hohe Stufen, aktiv, nur Personen');
  assert.deepEqual(verifyRecipients(users, ''), ['u2', 'u3']);
});
