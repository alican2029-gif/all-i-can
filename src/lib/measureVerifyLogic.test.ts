// Logik-Tests Maßnahmentyp, Änderungs-Block (6.3 / 8.5.6) und Wirksamkeits-Nachprüfung – Start: npm run test:logic
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_CHANGE, addWeeks, approveError, changeMissing, changeOf, dueVerifications, kindOf, mayComplete, openVerifications, quickBase, supportsExtras, verifyCloseError, verifyDaysLate,
  verifyDueError, verifyOpen, verifyState,
} from './measureVerifyLogic.ts';
import { changeFromRow, changeToRow, diffMeasures, measureFromRow, measureToInsert, type MeasureRow } from './measureRowLogic.ts';
import type { Measure } from '../types.ts';

const U1 = '11111111-1111-4111-8111-111111111111';
const m = (p: Partial<Measure> = {}): Measure => ({ id: U1, title: 'Prüfplan anpassen', owner: 'A. Muster (QS)', due: '2026-12-10', done: false, doneAt: null, refType: '8d', refId: 'r1', phase: 'D5', createdAt: '2026-12-01T08:00:00Z', ...p });

test('Typ: fehlt = Korrektur; Risiko-Maßnahmen und Beschlüsse tragen keine Extras', () => {
  assert.equal(kindOf(m()), 'korrektur');
  assert.equal(kindOf(m({ kind: 'aenderung' })), 'aenderung');
  assert.equal(supportsExtras(m()), true);
  assert.equal(supportsExtras(m({ refType: 'risiko' })), false);
  assert.equal(supportsExtras(m({ refType: 'review' })), false);
});

test('Änderungs-Block: Freigabe nur mit Zweck, Folgen und Ressourcen; erledigt erst nach Freigabe', () => {
  const a = m({ kind: 'aenderung' });
  assert.deepEqual(changeMissing(EMPTY_CHANGE), ['Zweck der Änderung', 'Folgen / Integrität des QM-Systems', 'Ressourcen und Betroffene']);
  assert.match(approveError(a) ?? '', /Bitte zuerst ausfüllen: Zweck/);
  assert.equal(approveError(m()), 'Nur Änderungen werden freigegeben.');
  const full = m({ kind: 'aenderung', change: { ...EMPTY_CHANGE, purpose: 'Intervall 2 h', consequences: 'Prüfplan neu', resources: '2 Prüfer' } });
  assert.equal(approveError(full), null);
  assert.equal(changeMissing({ purpose: ' ab ', consequences: 'xyz', resources: 'xyz' }).length, 1, 'mindestens 3 Zeichen, Leerzeichen zählen nicht');
  assert.equal(mayComplete(full), false);
  const ok = m({ kind: 'aenderung', change: { ...changeOf(full), approved: true, approvedBy: 'F. Freigabe', approvedAt: '2026-12-02T10:00:00Z' } });
  assert.equal(mayComplete(ok), true);
  assert.match(approveError(ok) ?? '', /bereits freigegeben/);
  assert.equal(mayComplete(m()), true, 'Korrektur/Vorbeugung ohne Freigabeschritt');
});

test('Nachprüfung: Zustände, Fälligkeit erst nach Erledigung', () => {
  const t = '2026-12-18';
  assert.equal(verifyState(m(), t), 'keine');
  assert.equal(verifyState(m({ verifyDue: '2026-12-30', verifyResult: 'offen' }), t), 'geplant');
  assert.equal(verifyState(m({ verifyDue: '2026-12-10', verifyResult: 'offen', done: false }), t), 'geplant', 'nicht erledigt: noch nicht fällig');
  assert.equal(verifyState(m({ verifyDue: '2026-12-18', verifyResult: 'offen', done: true }), t), 'faellig');
  assert.equal(verifyState(m({ verifyDue: '2026-12-10', verifyResult: 'offen', done: true }), t), 'ueberfaellig');
  assert.equal(verifyState(m({ verifyDue: '2026-12-10', verifyResult: 'wirksam', done: true }), t), 'wirksam');
  assert.equal(verifyState(m({ verifyDue: '2026-12-10', verifyResult: 'nicht_wirksam', done: true }), t), 'nicht_wirksam');
  assert.equal(verifyOpen(m({ verifyDue: '2026-12-10' })), true, 'Ergebnis fehlt = offen');
  assert.equal(verifyOpen(m({ verifyDue: '2026-12-10', verifyResult: 'wirksam' })), false);
  assert.equal(verifyDaysLate('2026-12-10', '2026-12-18'), 8);
  assert.equal(verifyDaysLate('2026-12-20', '2026-12-18'), 0);
});

test('Schnellwahl +4 / +8 Wochen und Terminprüfung', () => {
  assert.equal(addWeeks('2026-12-18', 4), '2027-01-15');
  assert.equal(addWeeks('2026-12-18', 8), '2027-02-12');
  assert.equal(addWeeks('2026-02-20', 1), '2026-02-27');
  assert.equal(quickBase(m({ doneAt: '2026-12-05' }), '2026-12-18'), '2026-12-05');
  assert.equal(quickBase(m(), '2026-12-18'), '2026-12-18');
  assert.equal(verifyDueError('2026-11-30', '2026-12-01T08:00:00Z'), 'Der Nachprüfungstermin liegt vor dem Anlegen der Maßnahme.');
  assert.equal(verifyDueError('2026-12-01', '2026-12-01T08:00:00Z'), null);
  assert.equal(verifyDueError('', '2026-12-01T08:00:00Z'), 'Bitte ein Datum wählen.');
});

test('Ergebnis eintragen: erledigt, Begründung bei „nicht wirksam“, nur einmal', () => {
  const base = { done: true, verifyDue: '2026-12-10', verifyResult: 'offen' as const };
  assert.equal(verifyCloseError(base, 'wirksam', ''), null);
  assert.match(verifyCloseError(base, 'nicht_wirksam', 'kurz') ?? '', /begründen/);
  assert.equal(verifyCloseError(base, 'nicht_wirksam', 'Fehler tritt weiter auf'), null);
  assert.match(verifyCloseError({ ...base, done: false }, 'wirksam', '') ?? '', /erledigt/);
  assert.match(verifyCloseError({ ...base, verifyDue: '', verifyResult: null }, 'wirksam', '') ?? '', /termin/);
  assert.match(verifyCloseError({ ...base, verifyResult: 'wirksam' }, 'wirksam', '') ?? '', /schon abgeschlossen/);
});

test('Offene und fällige Nachprüfungen (8D-Anzeige, Meine Aufgaben)', () => {
  const list = [
    m({ id: 'a', verifyDue: '2026-12-10', verifyResult: 'offen', done: true }),
    m({ id: 'b', verifyDue: '2026-12-30', verifyResult: 'offen', done: true }),
    m({ id: 'c', verifyDue: '2026-12-10', verifyResult: 'offen', done: false }),
    m({ id: 'd', verifyDue: '2026-12-10', verifyResult: 'wirksam', done: true }),
    m({ id: 'e', refId: 'r2', verifyDue: '2026-12-05', verifyResult: 'offen', done: true }),
    m({ id: 'f', refType: 'risiko', verifyDue: '2026-12-05', verifyResult: 'offen', done: true }),
  ];
  assert.deepEqual(openVerifications(list, '8d', 'r1').map((x) => x.id), ['a', 'c', 'b']);
  assert.deepEqual(dueVerifications(list, '2026-12-18').map((x) => x.id), ['e', 'a'], 'erledigt + Termin erreicht + ohne Ergebnis, nicht für Risiko-Maßnahmen');
});

test('Zeile ⇄ App: Alt-Daten bleiben Korrektur, Freigabe-Person kommt vom Server', () => {
  const row: MeasureRow = { id: U1, org_id: 'o', ref_type: '8d', ref_id: 'r1', phase: 'D5', title: 'T', owner: 'O', due: '2026-12-10', done_at: null, removed: false, created_at: '2026-12-01T08:00:00Z',
    created_by: '', updated_at: '', updated_by: '', measure_kind: 'korrektur', change_meta: {}, verify_due: null, verify_result: null, verify_at: null, verify_by: '', verify_note: '' };
  const a = measureFromRow(row);
  assert.equal(a.kind, 'korrektur'); assert.equal(a.change, undefined); assert.equal(a.verifyDue, ''); assert.equal(a.verifyResult, null);
  const b = measureFromRow({ ...row, measure_kind: 'aenderung', change_meta: { purpose: 'P', consequences: 'F', resources: 'R', approved: true, approved_by: 'F. Freigabe', approved_at: '2026-12-02T10:00:00Z' },
    verify_due: '2027-01-15', verify_result: 'offen' });
  assert.deepEqual(b.change, { purpose: 'P', consequences: 'F', resources: 'R', approved: true, approvedBy: 'F. Freigabe', approvedAt: '2026-12-02T10:00:00Z' });
  assert.equal(b.verifyDue, '2027-01-15'); assert.equal(b.verifyResult, 'offen');
  assert.deepEqual(changeToRow(b.change), { purpose: 'P', consequences: 'F', resources: 'R', approved: true }, 'approved_by/approved_at schickt der Client nie');
  assert.equal(changeFromRow({}), undefined);
  const ins = measureToInsert(m({ kind: 'vorbeugung', verifyDue: '2027-01-15' }), 'o');
  assert.equal(ins.measure_kind, 'vorbeugung'); assert.equal(ins.verify_due, '2027-01-15');
  assert.equal('measure_kind' in measureToInsert(m(), 'o'), false, 'Standard Korrektur: Spalte bleibt beim Server-Default');
  const insChange = measureToInsert(m({ kind: 'aenderung', change: { ...EMPTY_CHANGE, purpose: 'P', approved: true } }), 'o');
  assert.equal(insChange.change_meta && 'approved' in insChange.change_meta && insChange.change_meta.approved !== undefined, false, 'keine Freigabe beim Anlegen');
});

test('Diff: Typ, Block, Termin und Ergebnis als Update, Freigabe-Felder nie', () => {
  const o = m();
  const ops = (n: Measure) => diffMeasures([o], [n]);
  assert.deepEqual(ops(m()), []);
  assert.deepEqual(ops(m({ kind: 'vorbeugung' })), [{ kind: 'update', id: U1, patch: { measure_kind: 'vorbeugung' } }]);
  assert.deepEqual(ops(m({ verifyDue: '2027-01-15' })), [{ kind: 'update', id: U1, patch: { verify_due: '2027-01-15' } }]);
  const closed = ops(m({ verifyDue: '2027-01-15', verifyResult: 'nicht_wirksam', verifyNote: 'weiter Fehler' }))[0];
  assert.deepEqual(closed.kind === 'update' && closed.patch, { verify_due: '2027-01-15', verify_result: 'nicht_wirksam', verify_note: 'weiter Fehler' });
  const withOffen = ops(m({ verifyDue: '2027-01-15', verifyResult: 'offen' }))[0];
  assert.equal(withOffen.kind === 'update' && 'verify_result' in withOffen.patch, false, '„offen“ setzt der Server selbst');
  const chg = ops(m({ kind: 'aenderung', change: { ...EMPTY_CHANGE, purpose: 'P' } }))[0];
  assert.deepEqual(chg.kind === 'update' && chg.patch, { measure_kind: 'aenderung', change_meta: { purpose: 'P' } });
});
