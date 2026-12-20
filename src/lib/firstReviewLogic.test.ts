// Logik-Tests Paket 5.3a: Abteilungs-Erstprüfung – Eintritt, Austritt, Mehrfach-Abteilung, einheitliche Zählung, Frist/Eskalation, 5.1-Regeln unberührt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Defect, Department, PersonDept } from '../types.ts';
import {
  officialState, applyClarify, entersClarify, ACTION_LABEL, REASON_MIN, applyDecision, applyEntry, applyRelease, canDecide, clampDays, countInFirstReview, decideError, enters, inFirstReview, leavesOnChange,
  officialDefects, overdueDays, personDepts, reviewNote, reviewTasks,
} from './firstReviewLogic.ts';
import { SOURCE_AREA, countTasks, visibleTasks, type Gate } from './loadLogic.ts';
import type { Task } from './tasks.ts';
import { closeReasonMin, DIRECTION_REASON_MIN, shortReasonRequired } from './directionLogic.ts';

const TODAY = '2027-03-10';
const dep = (code: string, on = true, days = 14): Department => ({ code, name: code, active: true, firstReview: on, firstReviewDays: days });
let n = 0;
const defect = (p: Partial<Defect> = {}): Defect => ({
  id: 'd' + ++n, nr: 'F-' + n, createdAt: '2027-03-01T08:00:00Z', reporterRole: 'melder', reporter: 'M', article: 'Gehäuse', batch: '', errorType: 'Kratzer', location: 'Montage',
  blocked: false, qty: 1, description: '', photos: [], status: 'offen', direction: 'intern', ...p,
} as Defect);
const as = (list: PersonDept[]) => list;
const pd = (userId: string, dept: string, o: Partial<PersonDept> = {}): PersonDept => ({ id: userId + dept, userId, dept, active: true, validFrom: '2027-01-01', validTo: null, ...o });

test('Eintritt: nur intern, nicht gesperrt, Abteilung und Firmenschalter an', () => {
  assert.equal(enters(defect(), dep('MO'), true), true);
  assert.equal(enters(defect({ direction: undefined }), dep('MO'), true), true, 'ohne Richtung gilt intern (wie der Server)');
  assert.equal(enters(defect({ direction: 'kunde' }), dep('MO'), true), false);
  assert.equal(enters(defect({ direction: 'lieferant' }), dep('MO'), true), false);
  assert.equal(enters(defect({ blocked: true }), dep('MO'), true), false);
  assert.equal(enters(defect(), dep('MO', false), true), false, 'Abteilung aus');
  assert.equal(enters(defect(), dep('MO'), false), false, 'Firmenschalter aus = wie vorher');
  assert.equal(enters(defect(), undefined, true), false, 'Melder ohne Abteilung');
});

test('Eintritt setzt Abteilung und Frist (10–14 Tage, Standard 14)', () => {
  assert.equal(applyEntry(defect(), dep('MO', true, 12), TODAY).reviewDue, '2027-03-22');
  assert.equal(applyEntry(defect(), { code: 'MO', name: 'M', active: true, firstReview: true }, TODAY).reviewDue, '2027-03-24');
  assert.equal(clampDays(3), 10); assert.equal(clampDays(99), 14); assert.equal(clampDays(undefined), 14); assert.equal(clampDays(11.4), 11);
  const e = applyEntry(defect(), dep('MO'), TODAY);
  assert.equal(e.reviewState, 'erstpruefung'); assert.equal(e.reviewDept, 'MO');
});

test('Richtungswechsel auf Kunde/Lieferant und Sofort-Sperre beenden die Erstprüfung sofort', () => {
  const e = applyEntry(defect(), dep('MO'), TODAY);
  assert.match(leavesOnChange(e, { direction: 'kunde' })!, /Kunde/);
  assert.match(leavesOnChange(e, { direction: 'lieferant' })!, /Lieferant/);
  assert.match(leavesOnChange(e, { blocked: true })!, /Sperre/);
  assert.equal(leavesOnChange(e, { direction: 'intern' }), null);
  assert.equal(leavesOnChange(e, { blocked: false }), null);
  assert.equal(leavesOnChange(defect(), { direction: 'kunde' }), null, 'nicht in Erstprüfung: nichts zu beenden');
  const r = applyRelease(e, 'Richtung auf Kunde umgestellt', '2027-03-10T09:00:00Z');
  assert.equal(r.reviewState, 'freigegeben'); assert.equal(r.reviewBy, 'System'); assert.match(r.reviewReason!, /Kunde/);
  assert.equal(r.status, 'offen', 'Status bleibt, nur die Erstprüfung endet');
});

test('Entscheidung: Freigabe, begründetes Schließen ab 15 Zeichen, nichts wird gelöscht', () => {
  assert.equal(REASON_MIN, 15);
  assert.match(decideError('schliessen', 'zu kurz')!, /15/);
  assert.equal(decideError('schliessen', 'x'.repeat(14)) !== null, true);
  assert.equal(decideError('schliessen', ' ' + 'x'.repeat(15) + ' '), null);
  assert.equal(decideError('freigeben', ''), null);
  assert.equal(ACTION_LABEL.schliessen, 'Begründet schließen');
  const e = applyEntry(defect(), dep('MO'), TODAY);
  const f = applyDecision(e, 'freigeben', '', 'A. Beispiel', '2027-03-11T08:00:00Z');
  assert.equal(f.reviewState, 'freigegeben'); assert.equal(f.status, 'offen'); assert.equal(f.closure, undefined);
  const c = applyDecision(e, 'schliessen', 'Teil lag im Toleranzbereich', 'A. Beispiel', '2027-03-11T08:00:00Z');
  assert.equal(c.reviewState, 'geschlossen'); assert.equal(c.status, 'freigegeben');
  assert.equal(c.closure?.kind, 'sofort'); assert.equal(c.closure?.reason, 'Teil lag im Toleranzbereich'); assert.equal(c.reviewBy, 'A. Beispiel');
});

test('5.1-Abschlussregeln für Kunde/Lieferant bleiben unverändert', () => {
  assert.equal(closeReasonMin('kunde'), 15); assert.equal(closeReasonMin('lieferant'), 10); assert.equal(closeReasonMin('intern'), 10);
  assert.equal(shortReasonRequired('kunde'), true); assert.equal(shortReasonRequired('intern'), false);
  assert.equal(DIRECTION_REASON_MIN, 15);
  assert.equal(enters(defect({ direction: 'kunde' }), dep('MO'), true), false, 'Kundenfall nie in der Erstprüfung');
});

test('Mehrfach-Abteilung: Hauptabteilung + aktive Zuordnungen, Entziehen über active/validTo', () => {
  const list = as([pd('u1', 'EK'), pd('u1', 'LO', { active: false, validTo: '2027-02-01' }), pd('u1', 'QS', { validTo: '2027-03-09' }), pd('u1', 'TE', { validFrom: '2027-03-11' }), pd('u2', 'ZU')]);
  assert.deepEqual(personDepts('u1', 'MO', list, TODAY).sort(), ['EK', 'MO']);
  assert.deepEqual(personDepts('u1', 'MO', list, '2027-03-11').sort(), ['EK', 'MO', 'TE']);
  assert.deepEqual(personDepts('u1', null, undefined, TODAY), []);
  assert.deepEqual(personDepts('u2', '', list, TODAY), ['ZU']);
  assert.deepEqual(personDepts('u1', 'MO', [pd('u1', 'MO')], TODAY), ['MO'], 'doppelt = einmal');
});

test('Entscheidungsrecht: QM oder Abteilung mit Bearbeitungsrecht; Melder und Leser nicht', () => {
  const e = applyEntry(defect(), dep('MO'), TODAY);
  assert.equal(canDecide(e, { qm: false, depts: ['MO'], canEdit: true }, true), true);
  assert.equal(canDecide(e, { qm: false, depts: ['EK'], canEdit: true }, true), false, 'andere Abteilung');
  assert.equal(canDecide(e, { qm: true, depts: [], canEdit: true }, true), true);
  assert.equal(canDecide(e, { qm: false, depts: ['MO'], canEdit: false }, true), false, 'Melder/Leser');
  assert.equal(canDecide(e, { qm: true, depts: [], canEdit: true }, false), false, 'Firmenschalter aus');
  assert.equal(canDecide(applyDecision(e, 'freigeben', '', 'x', 'y'), { qm: true, depts: [], canEdit: true }, true), false, 'bereits entschieden');
});

test('Einheitliche Zählung: Erstprüfung zählt für alle nicht – „zzgl. n in Erstprüfung“', () => {
  const a = applyEntry(defect(), dep('MO'), TODAY), b = applyEntry(defect(), dep('EK'), TODAY);
  const free = applyDecision(applyEntry(defect(), dep('MO'), TODAY), 'freigeben', '', 'x', 'y'), plain = defect(), kd = defect({ direction: 'kunde' });
  const all = [a, b, free, plain, kd];
  assert.equal(officialDefects(all, true).length, 3);
  assert.deepEqual(officialDefects(all, true).map((d) => d.id), [free.id, plain.id, kd.id]);
  assert.equal(officialDefects(all, false).length, 5, 'Schalter aus: alles zählt wie vorher');
  assert.equal(countInFirstReview(all, true), 2, 'QM sieht alle');
  assert.equal(countInFirstReview(all, true, ['MO']), 1, 'Abteilung nur die eigene');
  assert.equal(countInFirstReview(all, true, []), 0);
  assert.equal(countInFirstReview(all, false), 0);
  assert.equal(reviewNote(2), 'zzgl. 2 in Erstprüfung'); assert.equal(reviewNote(0), '');
  assert.equal(inFirstReview(a, true), true); assert.equal(inFirstReview(a, false), false);
});

test('Frist und Eskalation: Abteilung bekommt alle offenen, QM zusätzlich die überfälligen', () => {
  const late = { ...applyEntry(defect(), dep('MO'), '2027-02-01'), nr: 'F-late' };       // Frist 2027-02-15
  const open = { ...applyEntry(defect(), dep('MO'), TODAY), nr: 'F-open' };
  const other = { ...applyEntry(defect(), dep('EK'), '2027-02-01'), nr: 'F-other' };    // überfällig, andere Abteilung
  const otherOpen = applyEntry(defect(), dep('EK'), TODAY);
  const list = [open, late, other, otherOpen];
  assert.equal(overdueDays(late, TODAY), 23); assert.equal(overdueDays(open, TODAY), 0);
  const dept = reviewTasks(list, { qm: false, depts: ['MO'], canEdit: true }, true, TODAY);
  assert.deepEqual(dept.map((t) => t.nr), ['F-late', 'F-open'], 'sortiert nach Frist');
  assert.equal(dept[0].overdue, true); assert.equal(dept[0].escalated, false); assert.equal(dept[1].overdue, false);
  const qm = reviewTasks(list, { qm: true, depts: [], canEdit: true }, true, TODAY);
  assert.deepEqual(qm.map((t) => t.nr), ['F-late', 'F-other'], 'QM: nur überfällige (Eskalation)');
  assert.equal(qm.every((t) => t.escalated), true);
  const both = reviewTasks(list, { qm: true, depts: ['MO'], canEdit: true }, true, TODAY);
  assert.equal(both.find((t) => t.nr === 'F-late')!.escalated, false, 'eigene Abteilung: keine Eskalation');
  assert.equal(reviewTasks(list, { qm: true, depts: ['MO'], canEdit: true }, false, TODAY).length, 0, 'Firmenschalter aus: keine Aufgaben');
  assert.equal(reviewTasks([...list, defect()], { qm: false, depts: ['MO'], canEdit: true }, true, TODAY).length, 2, 'normale Meldungen ohne Erstprüfung bleiben draußen');
});

test('Zählwerte (loadLogic): Erstprüfungs-Aufgaben zählen im Bereich Fehler, überfällige als überfällig', () => {
  assert.equal(SOURCE_AREA['Erstprüfung'], 'fehler');
  const t = (id: string, due: string): Task => ({ id, source: 'Erstprüfung', origin: 'F', title: 'x', sub: '', due, to: '/', done: false });
  const c = countTasks([t('1', '2027-03-01'), t('2', '2027-03-20')], TODAY);
  assert.equal(c.open, 2); assert.equal(c.late, 1);
  const gate: Gate = { rights: (a) => a === 'fehler', module: () => true };
  assert.equal(visibleTasks([t('1', '')], gate).length, 1);
  assert.equal(visibleTasks([t('1', '')], { rights: () => false, module: () => true }).length, 0, 'ohne Recht im Bereich Fehler nicht gezählt');
});

test('Klärfall: Melder ganz ohne Abteilung geht ins QM statt still durchzurutschen', () => {
  const deps = [dep('MO'), dep('EK', false)];
  assert.equal(entersClarify(defect(), [], deps, true), true);
  assert.equal(entersClarify(defect(), ['EK'], deps, true), false, 'Abteilung ohne Erstprüfung: kein Klärfall');
  assert.equal(entersClarify(defect(), [], [dep('EK', false)], true), false, 'keine Abteilung mit Erstprüfung');
  assert.equal(entersClarify(defect(), [], deps, false), false, 'Firmenschalter aus');
  assert.equal(entersClarify(defect({ direction: 'kunde' }), [], deps, true), false);
  assert.equal(entersClarify(defect({ blocked: true }), [], deps, true), false);
  const c = applyClarify(defect(), TODAY);
  assert.equal(c.reviewState, 'erstpruefung'); assert.equal(c.reviewDept, undefined); assert.equal(c.reviewDue, '2027-03-24');
  assert.equal(canDecide(c, { qm: false, depts: ['MO'], canEdit: true }, true), false, 'Abteilung entscheidet den Klärfall nicht');
  assert.equal(canDecide(c, { qm: true, depts: [], canEdit: true }, true), true);
  assert.equal(reviewTasks([c], { qm: false, depts: ['MO'], canEdit: true }, true, TODAY).length, 0);
  assert.equal(reviewTasks([c], { qm: true, depts: [], canEdit: true }, true, TODAY).length, 1, 'QM bekommt den Klärfall sofort');
});

test('Nebenansichten: Erstprüfungen zählen für alle gleich nicht mit, Schalter aus = unverändert', () => {
  const a = defect({ id: 'a' }); const b = defect({ id: 'b', reviewState: 'erstpruefung', reviewDept: 'MO' }); const c = defect({ id: 'c', reviewState: 'freigegeben' });
  const on = { defects: [a, b, c], features: { erstpruefung: true } };
  assert.deepEqual(officialState(on).defects.map((d) => d.id), ['a', 'c']);
  const off = { defects: [a, b, c], features: {} };
  assert.equal(officialState(off), off, 'Schalter aus: dasselbe Objekt, nichts gefiltert');
  assert.equal(officialState({ defects: [a, c], features: { erstpruefung: true } }).defects.length, 2);
});
