import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ACT_ACTIONS, ACT_REF_TYPES, DEPUTY_MAX_DAYS, DEPUTY_NOTE_MAX, actRefOf, checkDeputyInput, daysBetween, isDeputizableTask, levelWarning, myDeputy, representing, stateOf,
  actLine, docApprovalGuard, unseenReturns, type DeputyReturn, type DeputyRow,
} from './deputyLogic.ts';

const SQL = readFileSync(new URL('../../supabase/migrations/20261215170000_vertretung.sql', import.meta.url), 'utf8');
const listOf = (re: RegExp) => [...(SQL.match(re)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('Grenzen und Listen stimmen mit der Migration überein', () => {
  assert.match(SQL, new RegExp(`valid_to - valid_from <= ${DEPUTY_MAX_DAYS - 1}\\)`));
  assert.match(SQL, new RegExp(`char_length\\(note\\) <= ${DEPUTY_NOTE_MAX}`));
  assert.deepEqual(listOf(/ref_type\s+text not null check \(ref_type in \(([^)]*)\)/), [...ACT_REF_TYPES]);
  assert.deepEqual(listOf(/action\s+text not null check \(action in \(([^)]*)\)/), [...ACT_ACTIONS]);
  // dieselbe Liste noch einmal in deputy_act_log (zweiter Schutz)
  assert.deepEqual(listOf(/if p_ref_type not in \(([^)]*)\)/), [...ACT_REF_TYPES]);
  assert.deepEqual(listOf(/if p_action not in \(([^)]*)\)/), [...ACT_ACTIONS]);
  for (const nie of ['unterweisung', 'schulung', 'lesebestaetigung', 'dokread']) assert.ok(!ACT_REF_TYPES.includes(nie as never), nie);
});

test('Aufgabenarten: nur vertretbare Aktionen haben eine Bezugsart', () => {
  assert.equal(actRefOf('measure'), 'massnahme');
  assert.equal(actRefOf('sofort'), 'sfm');
  assert.equal(actRefOf('ptask'), 'projekt');
  assert.equal(actRefOf('pms'), 'projekt');
  assert.equal(actRefOf('event'), 'audit');
  assert.equal(actRefOf('dokread'), null);
  assert.equal(isDeputizableTask({ source: 'Schulung' }), false);
  assert.equal(isDeputizableTask({ source: 'Dokument', action: { kind: 'dokread' } }), false);
  assert.equal(isDeputizableTask({ source: 'Maßnahme', action: { kind: 'measure' } }), true);
  assert.equal(isDeputizableTask({ source: 'Audit' }), true);
});

const row = (o: Partial<DeputyRow>): DeputyRow => ({
  id: 'x', absentUser: 'A', absentName: 'A. A', absentLevel: 'freigabe', deputyUser: 'B', deputyName: 'B. B', deputyLevel: 'bearbeiten', from: '2026-12-15', to: '2026-12-20',
  note: '', revokedAt: null, revokedBy: null, seenAt: null, createdBy: '', createdAt: '', state: 'aktiv', ...o,
});
const input = (o: Partial<{ absent: string; deputy: string; from: string; to: string; note: string }> = {}) => ({ absent: 'C', deputy: 'D', from: '2026-12-16', to: '2026-12-18', note: '', ...o });

test('Eingabeprüfung spiegelt die Server-Regeln', () => {
  const t = '2026-12-15';
  assert.equal(checkDeputyInput(input(), [], t, false), null);
  assert.match(checkDeputyInput(input({ absent: '' }), [], t, false)!, /wählen/);
  assert.match(checkDeputyInput(input({ deputy: 'C' }), [], t, false)!, /selbst vertreten/);
  assert.match(checkDeputyInput(input({ from: '2026-12-18', to: '2026-12-16' }), [], t, false)!, /Ende liegt vor/);
  assert.equal(daysBetween('2026-12-15', '2027-03-08'), 83);
  assert.equal(checkDeputyInput(input({ from: '2026-12-15', to: '2027-03-08' }), [], t, false), null, '84 Tage erlaubt');
  assert.match(checkDeputyInput(input({ from: '2026-12-15', to: '2027-03-09' }), [], t, false)!, /12 Wochen/, '85 Tage zu lang');
  assert.match(checkDeputyInput(input({ from: '2026-12-14' }), [], t, false)!, /Vergangenheit/);
  assert.equal(checkDeputyInput(input({ from: '2026-12-14' }), [], t, true), null, 'Administrator darf nachtragen');
  assert.match(checkDeputyInput(input({ note: 'x'.repeat(201) }), [], t, false)!, /zu lang/);
  assert.match(checkDeputyInput(input(), [], t, false, [{ user: 'Z', name: 'Z', level: 'lesen' }])!, /aktives Personenkonto/);
});

test('Überschneidung und Ketten', () => {
  const t = '2026-12-15';
  const live = [row({ absentUser: 'C', deputyUser: 'X', from: '2026-12-17', to: '2026-12-19' })];
  assert.match(checkDeputyInput(input(), live, t, false)!, /bereits eine Vertretung/);
  assert.equal(checkDeputyInput(input({ from: '2026-12-20', to: '2026-12-22' }), live, t, false), null, 'außerhalb des Zeitraums');
  // D ist im Zeitraum selbst abwesend
  assert.match(checkDeputyInput(input(), [row({ absentUser: 'D', deputyUser: 'X', from: '2026-12-16', to: '2026-12-16' })], t, false)!, /selbst abwesend/);
  // C vertritt im Zeitraum jemand anderen
  assert.match(checkDeputyInput(input(), [row({ absentUser: 'Y', deputyUser: 'C', from: '2026-12-18', to: '2026-12-30' })], t, false)!, /jemand anderen/);
  // beendete Vertretungen zählen nicht
  assert.equal(checkDeputyInput(input(), [row({ absentUser: 'C', deputyUser: 'X', from: '2026-12-17', to: '2026-12-19', revokedAt: '2026-12-15T08:00:00Z' })], t, false), null);
});

test('Zustand, Zusammenführung, Rechte-Hinweis', () => {
  assert.equal(stateOf({ from: '2026-12-15', to: '2026-12-20', revokedAt: null }, '2026-12-15'), 'aktiv');
  assert.equal(stateOf({ from: '2026-12-16', to: '2026-12-20', revokedAt: null }, '2026-12-15'), 'geplant');
  assert.equal(stateOf({ from: '2026-12-01', to: '2026-12-14', revokedAt: null }, '2026-12-15'), 'abgelaufen');
  assert.equal(stateOf({ from: '2026-12-15', to: '2026-12-20', revokedAt: 'x' }, '2026-12-15'), 'beendet');
  const rows = [row({ id: '1' }), row({ id: '2', absentUser: 'E', from: '2026-12-16' }), row({ id: '3', absentUser: 'F', revokedAt: 'x' }), row({ id: '4', absentUser: 'G', deputyUser: 'Q' })];
  const l = { me: 'B', rows, today: '2026-12-15' };
  assert.deepEqual(representing(l).map((r) => r.id), ['1']);
  assert.deepEqual(representing({ ...l, me: null }), []);
  assert.equal(myDeputy({ me: 'A', rows, today: '2026-12-15' })?.id, '1');
  assert.equal(myDeputy({ me: 'Z', rows, today: '2026-12-15' }), null);
  assert.match(levelWarning('freigabe', 'bearbeiten')!, /Rechte ändern sich nicht/);
  assert.equal(levelWarning('bearbeiten', 'freigabe'), null);
  assert.equal(levelWarning('bearbeiten', 'bearbeiten'), null);
  assert.equal(levelWarning(null, 'lesen'), null);
});

test('Rückkehr-Übersicht: nur ungesehene, begonnene Zeiträume; Zeilen je Handlung', () => {
  const r = (o: Partial<DeputyReturn>): DeputyReturn => ({ id: 'r', from: '2026-12-01', to: '2026-12-10', deputyName: 'B. B', revokedAt: null, seenAt: null, state: 'abgelaufen', acts: [], ...o });
  const a = { refType: 'massnahme', refId: 'm1', label: 'M-1 Schrauben', action: 'erledigt', at: '2026-12-05T08:00:00Z' };
  assert.deepEqual(unseenReturns([r({ id: '1' }), r({ id: '2', seenAt: 'x' }), r({ id: '3', state: 'geplant' }), r({ id: '4', state: 'aktiv' }), r({ id: '5', state: 'aktiv', acts: [a] }), r({ id: '6', state: 'beendet' })]).map((x) => x.id), ['1', '5', '6']);
  assert.equal(actLine(a), 'Maßnahme · M-1 Schrauben – erledigt');
  assert.equal(actLine({ refType: 'sfm', label: '', action: 'zurueckgewiesen' }), 'Shopfloor-Punkt – zurückgewiesen');
});

test('Vier-Augen in Vertretung: selbst erstellte Dokumentfassung bleibt gesperrt', () => {
  assert.deepEqual(docApprovalGuard(false, [{ absentName: 'A. A' }]), { blocked: false, message: null });
  assert.deepEqual(docApprovalGuard(true, []), { blocked: false, message: null });
  const g = docApprovalGuard(true, [{ absentName: 'A. A' }, { absentName: 'C. C' }]);
  assert.equal(g.blocked, true);
  assert.match(g.message!, /A\. A, C\. C/);
  assert.match(g.message!, /dritte Person/);
});
