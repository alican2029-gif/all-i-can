// Logik-Tests Paket 2.4b: Belastungskalender, Verschieben/Stornieren – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calEntries, clashFor, conflictLine, dayCount, daysOf, loadByPerson, loadLevel, monthCounts, moveError, cancelError, movedBadge, termError, termText, weekdaysOf, yearDays } from './auditPlanLogic.ts';
import type { AuditPlanItem, QAudit } from '../types.ts';

const plan = (p: Partial<AuditPlanItem> & { id: string }): AuditPlanItem => ({
  kind: 'prozess', title: 'Plan ' + p.id, scope: '', processId: null, start: '2027-03-01', end: '2027-03-01', lead: 'A. Auditor', auditee: '', status: 'geplant', planYear: 2027,
  moveCount: 0, cancelReason: '', overrideReason: '', members: [], events: [], createdAt: '', ...p,
});
const au = (p: Partial<QAudit> & { id: string }): QAudit => ({
  nr: 'AU-1', kind: 'prozess', title: 'Audit ' + p.id, scope: '', chapters: [], date: '2027-03-01', lead: 'A. Auditor', team: '', auditee: '', createdAt: '', status: 'geplant',
  questions: [], answers: {}, findings: [], summary: '', strengths: '', releasedBy: '', releasedAt: '', hash: '', ...p,
});
const load = (entries: ReturnType<typeof calEntries>, name = 'a. auditor') => loadByPerson(entries, 2027).find((l) => l.key === name)!;

test('Tage: mehrtägig, Wochenende, Monatsgrenze', () => {
  assert.deepEqual(daysOf('2027-03-05', '2027-03-08'), ['2027-03-05', '2027-03-06', '2027-03-07', '2027-03-08']);
  assert.deepEqual(weekdaysOf('2027-03-05', '2027-03-08'), ['2027-03-05', '2027-03-08']);
  assert.equal(dayCount('2027-03-05'), 1);
  assert.deepEqual(daysOf('2027-03-05', '2027-03-01'), ['2027-03-05']);
  assert.equal(termText('2027-03-01', '2027-03-03'), '01.03.2027 – 03.03.2027 (3 Tage)');
});

test('Ampel: gelb ab 6, rot ab 10', () => {
  assert.deepEqual([0, 5, 6, 9, 10, 20].map(loadLevel), ['ok', 'ok', 'gelb', 'gelb', 'rot', 'rot']);
});

test('Belastung zählt Leitung und Co-Auditor, nicht Fachexperte/Beobachter/Betreuer', () => {
  const e = calEntries([plan({ id: '1', start: '2027-03-01', end: '2027-03-02', members: [
    { id: 'm1', person: 'C. Co', role: 'co_auditor' }, { id: 'm2', person: 'F. Fach', role: 'fachexperte' }, { id: 'm3', person: 'B. Beo', role: 'beobachter' }, { id: 'm4', person: 'T. Betreuer', role: 'betreuer' },
  ] })], []);
  const l = loadByPerson(e, 2027);
  assert.equal(l.find((x) => x.key === 'a. auditor')!.months[2], 2);
  assert.equal(l.find((x) => x.key === 'c. co')!.months[2], 2);
  for (const k of ['f. fach', 'b. beo', 't. betreuer']) { const x = l.find((p) => p.key === k)!; assert.equal(yearDays(x), 0); assert.equal(x.support[2], 1); }
});

test('Wochenende zählt nicht in die Monatslast, wird aber gekennzeichnet', () => {
  const e = calEntries([plan({ id: '1', start: '2027-03-06', end: '2027-03-07' })], []);
  const l = load(e);
  assert.equal(yearDays(l), 0);
  assert.equal(l.weekendEntries.length, 1);
});

test('Überschneidung: Tag zählt einmal, Zeitkonflikt wird gemeldet', () => {
  const e = calEntries([plan({ id: '1', start: '2027-03-01', end: '2027-03-03' })], [au({ id: 'x', date: '2027-03-03', endDate: '2027-03-04', lead: 'a.  AUDITOR' })]);
  const l = load(e);
  assert.equal(l.months[2], 4); // 1., 2., 3., 4. – der 3. nur einmal
  assert.equal(l.conflicts.length, 1);
  assert.equal(l.conflicts[0].date, '2027-03-03');
  assert.match(conflictLine(l), /1 Tag doppelt belegt/);
});

test('Plan und echtes Audit: übernommener Plan zählt nicht doppelt, Storno zählt nicht', () => {
  const e = calEntries([plan({ id: '1', status: 'uebernommen', auditId: 'x' }), plan({ id: '2', status: 'storniert', cancelReason: 'Kunde sagt ab, neuer Termin 2028' })], [au({ id: 'x' })]);
  assert.equal(e.length, 1);
  assert.equal(e[0].source, 'audit');
  assert.equal(yearDays(load(e)), 1);
});

test('Verschobener Eintrag bleibt „geplant“ und zählt im neuen Zeitraum', () => {
  const p = plan({ id: '1', start: '2027-05-03', end: '2027-05-03', movedFrom: '2027-03-01', moveCount: 1 });
  const e = calEntries([p], []);
  const l = load(e);
  assert.equal(l.months[2], 0);
  assert.equal(l.months[4], 1);
  assert.equal(e[0].moved, true);
  assert.match(movedBadge(p), /verschoben – vorher ab 01.03.2027/);
});

test('Zählung nur im gewählten Jahr', () => {
  const e = calEntries([plan({ id: '1', start: '2026-12-30', end: '2027-01-04' })], []);
  const l = load(e);
  assert.equal(l.months[0], 2); // 1. Jan (Fr) und 4. Jan (Mo); 2./3. Jan Wochenende
});

test('Mehrere Einträge mit Mitgliedern: Leitung zugleich Mitglied wird nicht doppelt gezählt', () => {
  const e = calEntries([plan({ id: '1', members: [{ id: 'm', person: 'a. auditor (QS)', role: 'beobachter' }] })], []);
  assert.equal(e[0].persons.length, 1);
  assert.equal(e[0].persons[0].role, 'lead');
});

test('Zeitkonflikt vor dem Speichern anzeigen', () => {
  const e = calEntries([plan({ id: '1', start: '2027-03-01', end: '2027-03-02' })], []);
  assert.equal(clashFor(e, ['A. Auditor'], '2027-03-02', '2027-03-05').length, 1);
  assert.equal(clashFor(e, ['A. Auditor'], '2027-03-03', '2027-03-05').length, 0);
  assert.equal(clashFor(e, ['A. Auditor'], '2027-03-02', '2027-03-05', 'plan:1').length, 0);
});

test('Monatszähler trennt Plan und Audit', () => {
  const e = calEntries([plan({ id: '1' })], [au({ id: 'x', date: '2027-03-15' })]);
  assert.deepEqual(monthCounts(e, 2027)[2], { plan: 1, audit: 1 });
});

test('Verschieben/Stornieren: Grund, Termin, Status', () => {
  const p = plan({ id: '1' });
  assert.equal(termError('2027-03-02', '2027-03-01'), 'Das Ende liegt vor dem Beginn.');
  assert.match(moveError(p, '2027-04-01', '2027-04-01', 'kurz') ?? '', /15 Zeichen/);
  assert.match(moveError(p, '2027-03-01', '2027-03-01', 'Lieferantentermin verschoben') ?? '', /unverändert/);
  assert.equal(moveError(p, '2027-04-01', '2027-04-02', 'Lieferantentermin verschoben'), null);
  assert.match(moveError({ ...p, status: 'storniert' }, '2027-04-01', '2027-04-01', 'Lieferantentermin verschoben') ?? '', /offener/);
  assert.match(cancelError(p, 'zu kurz') ?? '', /15 Zeichen/);
  assert.equal(cancelError(p, 'Prozess wird stillgelegt, Audit entfällt'), null);
  assert.match(cancelError({ ...p, status: 'uebernommen' }, 'Prozess wird stillgelegt, Audit entfällt') ?? '', /offener/);
});
