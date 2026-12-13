import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ApprenticeMilestone, Apprenticeship } from '../types';
import { apprenticeError, apprenticeYear, milestoneState, nextTalk, planStatus, plusMonths, talkError } from './lehrlingLogic.ts';

const a: Apprenticeship = { id: 'a', employeeId: 'e', employeeName: 'L. Beispiel', occupation: 'Metalltechnik', start: '2026-09-01', end: '2030-02-28', trainerId: 't', trainerName: 'T', status: 'laufend', closedReason: '' };
const m = (p: Partial<ApprenticeMilestone>): ApprenticeMilestone => ({ id: 'm', apprenticeshipId: 'a', year: 1, title: 'x', due: '2027-06-01', skillId: null, doneAt: null, doneBy: '', note: '', cancelled: false, ...p });

test('Monate, Lehrjahr, nächstes Gespräch', () => {
  assert.equal(plusMonths('2026-11-30', 3), '2027-02-28');
  assert.equal(apprenticeYear('2026-09-01', '2027-08-31'), 1);
  assert.equal(apprenticeYear('2026-09-01', '2027-09-01'), 2);
  assert.equal(nextTalk(a, []), '2026-12-01');
  assert.equal(nextTalk(a, [{ id: '1', apprenticeshipId: 'a', date: '2026-12-10', good: '', goals: '', createdAt: '', createdBy: '' }]), '2027-03-10');
});

test('Meilensteine und Ampel', () => {
  const t = '2026-12-13';
  assert.equal(milestoneState(m({ due: '2026-12-01' }), t), 'ueberfaellig');
  assert.equal(milestoneState(m({ due: '2027-01-05' }), t), 'bald');
  assert.equal(milestoneState(m({ due: '2026-12-01', skillDoneAt: '2026-11-01' }), t), 'erfuellt');
  assert.equal(planStatus(a, [m({ due: '2026-12-01' })], [], t).ampel, 'rot');
  assert.equal(planStatus(a, [], [], t).ampel, 'gelb');
  assert.equal(planStatus({ ...a, status: 'abgeschlossen' }, [m({ due: '2026-12-01' })], [], t).ampel, 'gruen');
});

test('Prüfungen', () => {
  const d = { employeeId: 'e', occupation: 'Metalltechnik', start: '2026-09-01', end: '2030-02-28', trainerId: 't' };
  assert.equal(apprenticeError(d, []), null);
  assert.match(apprenticeError(d, [a])!, /läuft schon/);
  assert.match(apprenticeError({ ...d, end: '2026-01-01' }, [])!, /Ende/);
  assert.match(talkError({ date: '2027-01-01', good: 'gut', goals: 'mehr' }, a.start, '2026-12-13')!, /Gesprächsdatum/);
  assert.equal(talkError({ date: '2026-12-01', good: 'gut', goals: 'mehr' }, a.start, '2026-12-13'), null);
});
