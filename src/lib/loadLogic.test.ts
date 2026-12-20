// Logik-Tests Paket 5.2: Zählwerte je Person – Doppelzählung, Namensvarianten/Unzugeordnet, abgeschaltete Module, leere Daten, Rechte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Task, TaskSource } from './tasks.ts';
import type { Area } from './perm.ts';
import type { AuditPlanItem, OrgRole, QAudit } from '../types.ts';
import { calEntries } from './auditPlanLogic.ts';
import {
  COUNT_AREAS, LOAD_NOTE, SOURCE_AREA, auditDaysByPerson, canSeeTeamLoad, countTasks, dedupeTasks, findUnassigned, hiddenAreaCount, hiddenAreaText,
  loadLine, loadRow, monthLabel, periodFor, pickRow, roleContext, visibleTasks, type Gate, type LoadRow,
} from './loadLogic.ts';

const TODAY = '2027-03-10';
let n = 0;
const task = (p: Partial<Task> & { source: TaskSource }): Task => ({ id: 't' + ++n, origin: '', title: 'x', sub: '', due: '', to: '/', done: false, ...p });
const all: Gate = { rights: () => true, module: () => true };
const allow = (...a: Area[]): Gate['rights'] => (x) => a.includes(x);

test('Pflichthinweis und Bereichszuordnung vollständig', () => {
  assert.match(LOAD_NOTE, /Nur QMS-Aufgaben in ALL I CAN/);
  assert.match(LOAD_NOTE, /ohne Tagesgeschäft und ohne Urlaub/);
  const sources: TaskSource[] = ['Maßnahme', 'Shopfloor', 'Audit', 'Termin', '8D', 'Prüfauftrag', 'Feststellung', 'Projekt', 'Dokument', 'Anlage', 'Prüfmittel', 'Schulung', 'Wirksamkeit', 'Erstprüfung'];
  for (const s of sources) assert.ok(SOURCE_AREA[s], s);
  assert.equal(Object.keys(SOURCE_AREA).length, sources.length);
  // Quelle der Wahrheit für die Typliste: tasks.ts
  const src = readFileSync(new URL('./tasks.ts', import.meta.url), 'utf8');
  const decl = /export type TaskSource = ([^;]+);/.exec(src)![1].match(/'([^']+)'/g)!.map((x) => x.slice(1, -1));
  assert.deepEqual([...decl].sort(), [...sources].sort());
});

test('Doppelzählung: Audit als Leitung und Termin mit Audit-Bezug zählen einmal; frühere Frist bleibt', () => {
  const a = task({ source: 'Audit', ref: 'audit:7', due: '2027-03-20' });
  const e = task({ source: 'Termin', ref: 'audit:7', due: '2027-03-05' });
  const d = dedupeTasks([a, e]);
  assert.equal(d.length, 1);
  assert.equal(d[0].due, '2027-03-05');
  const c = countTasks([a, e], TODAY);
  assert.deepEqual([c.open, c.late], [1, 1]);
});

test('Kein Zusammenfassen ohne gleichen Vorgang: 8D-Leitung und 8D-Maßnahme, Audit A und Audit B', () => {
  const t = [task({ source: '8D', ref: '8d:1' }), task({ source: 'Maßnahme', ref: 'm:1' }), task({ source: 'Audit', ref: 'audit:1' }), task({ source: 'Audit', ref: 'audit:2' }), task({ source: 'Termin' })];
  const c = countTasks(t, TODAY);
  assert.equal(c.open, 5);
  assert.equal(c.measures, 1);
  assert.equal(c.others, 4);
});

test('Zählwerte: erledigte nie, ohne Frist nicht überfällig, 14-Tage-Grenze', () => {
  const t = [
    task({ source: 'Maßnahme', due: '2027-03-09' }), task({ source: 'Maßnahme', due: TODAY }), task({ source: 'Shopfloor', due: '2027-03-24' }),
    task({ source: 'Projekt', due: '2027-03-25' }), task({ source: 'Termin' }), task({ source: 'Maßnahme', due: '2027-03-01', done: true }),
  ];
  assert.deepEqual(countTasks(t, TODAY), { open: 5, late: 1, soon: 2, measures: 3, others: 2 });
});

test('Leere Daten: keine Fehler, alles 0', () => {
  assert.deepEqual(countTasks([], TODAY), { open: 0, late: 0, soon: 0, measures: 0, others: 0 });
  assert.deepEqual(dedupeTasks([]), []);
  assert.equal(loadRow('A. Meier', [], () => true, TODAY, new Map()).auditDays, 0);
  assert.equal(auditDaysByPerson([], '2027-03').size, 0);
  assert.deepEqual(findUnassigned([], [], () => 'ok', () => true), { groups: [], variants: [] });
  assert.deepEqual(roleContext(undefined, 'a. meier'), []);
});

test('Abgeschaltete Module: Prüfauftrag (pruef) und Projekt (projekte) fallen heraus, andere bleiben', () => {
  const t = [task({ source: 'Prüfauftrag' }), task({ source: 'Projekt' }), task({ source: 'Maßnahme' })];
  const g: Gate = { rights: () => true, module: (a) => a !== 'pruef' && a !== 'projekte' };
  assert.deepEqual(visibleTasks(t, g).map((x) => x.source), ['Maßnahme']);
  // pruef_lager und zeugnis sind keine Aufgabenquellen und nie Teil der Zählbereiche
  assert.ok(!COUNT_AREAS.includes('zeugnis') && !COUNT_AREAS.includes('pruef_lager'));
  for (const s of Object.values(SOURCE_AREA)) assert.ok(s !== ('zeugnis' as Area));
});

test('Rechte: Zählwerte nur aus sichtbaren Bereichen; Zahl der verborgenen Bereiche hängt nicht vom Inhalt ab', () => {
  const g: Gate = { rights: allow('capa', 'sfm'), module: () => true };
  const mit = [task({ source: 'Audit', due: '2027-01-01' }), task({ source: 'Maßnahme' })];
  const ohne = [task({ source: 'Maßnahme' })];
  const r1 = loadRow('A. Meier', mit, (a) => g.rights(a) && g.module(a), TODAY, null);
  const r2 = loadRow('A. Meier', ohne, (a) => g.rights(a) && g.module(a), TODAY, null);
  assert.deepEqual([r1.open, r1.late], [1, 0]); // das überfällige Audit ist nicht zu erkennen
  assert.deepEqual([r1.open, r1.late], [r2.open, r2.late]);
  assert.equal(hiddenAreaCount(g), COUNT_AREAS.length - 2);
  assert.equal(hiddenAreaCount(g), hiddenAreaCount({ ...g })); // unabhängig von Daten
  assert.equal(hiddenAreaCount(all), 0);
  assert.equal(hiddenAreaText(0), '');
  assert.match(hiddenAreaText(1), /1 Bereich für dich nicht sichtbar/);
  assert.match(hiddenAreaText(4), /4 Bereiche für dich nicht sichtbar/);
});

test('Ausgeschaltete Module zählen nicht als „nicht sichtbar“', () => {
  const g: Gate = { rights: (a) => a !== 'audit', module: (a) => a !== 'pruef' && a !== 'projekte' };
  assert.equal(hiddenAreaCount(g), 1);
});

test('Wer sieht fremde Zählwerte: nur Bearbeitung und QM-Leitung', () => {
  assert.deepEqual((['melder', 'leser', 'bearbeiter', 'leitung'] as const).map(canSeeTeamLoad), [false, false, true, true]);
});

const row = (name: string, key: string, open = 3): LoadRow => ({ key, name, open, late: 1, soon: 1, measures: 1, others: 2, auditDays: 2 });
test('Picker-Rechte: eigene Zeile für alle, fremde nur mit Team-Recht, nie an der Team-Übersicht vorbei', () => {
  const others = new Map([['b. koch', row('B. Koch (QS)', 'b. koch')]]);
  const own = row('A. Meier', 'a. meier', 5);
  const base = { ownKey: 'a. meier', own, others };
  assert.equal(pickRow({ ...base, teamView: false }, 'A. Meier (QS)')?.row.open, 5);
  assert.equal(pickRow({ ...base, teamView: false }, 'B. Koch'), null);
  assert.equal(pickRow({ ...base, teamView: true }, 'B. Koch')?.mine, false);
  assert.equal(pickRow({ ...base, teamView: true }, ''), null);
  assert.equal(pickRow({ ...base, teamView: true }, 'Unbekannt'), null);
});

test('Kurzzeile: Zeitraum immer beschriftet, Monat aus Kontextdatum sonst aktueller Monat', () => {
  assert.equal(monthLabel('2027-03'), 'März 2027');
  assert.equal(periodFor('2027-11-04', TODAY), '2027-11');
  assert.equal(periodFor('', TODAY), '2027-03');
  assert.equal(periodFor(null, TODAY), '2027-03');
  assert.equal(periodFor('kaputt', TODAY), '2027-03');
  const r = row('A', 'a');
  assert.equal(loadLine(r, '2027-03'), '3 offen, 1 überfällig · 2 Audit-Tage (März 2027)');
  assert.equal(loadLine({ ...r, late: 0, auditDays: 1 }, '2027-11'), '3 offen · 1 Audit-Tag (Nov. 2027)');
  assert.equal(loadLine({ ...r, auditDays: null }, '2027-03'), '3 offen, 1 überfällig');
});

const plan = (p: Partial<AuditPlanItem> & { id: string }): AuditPlanItem => ({
  kind: 'prozess', title: 'Plan ' + p.id, scope: '', processId: null, start: '2027-03-01', end: '2027-03-01', lead: 'A. Auditor', auditee: '', status: 'geplant', planYear: 2027,
  moveCount: 0, cancelReason: '', overrideReason: '', members: [], events: [], createdAt: '', ...p,
});
const au = (p: Partial<QAudit> & { id: string }): QAudit => ({
  nr: 'AU-1', kind: 'prozess', title: 'Audit ' + p.id, scope: '', chapters: [], date: '2027-03-01', lead: 'A. Auditor', team: '', auditee: '', createdAt: '', status: 'geplant',
  questions: [], answers: {}, findings: [], summary: '', strengths: '', releasedBy: '', releasedAt: '', hash: '', ...p,
});

test('Audit-Tage: Übernommener Plan nur einmal; Wochenende und Folgemonat nicht im Monat; Hinweis-Rollen zählen nicht', () => {
  const e = calEntries(
    [plan({ id: 'p', status: 'uebernommen', auditId: 'x', start: '2027-03-01', end: '2027-03-02' }), plan({ id: 'q', start: '2027-03-30', end: '2027-04-02', members: [{ id: 'm', person: 'B. Beobachter (QS)', role: 'beobachter' }] })],
    [au({ id: 'x', date: '2027-03-01', endDate: '2027-03-02' })],
  );
  const d = auditDaysByPerson(e, '2027-03');
  assert.equal(d.get('a. auditor'), 4); // 01.+02.03. (einmal) + 30.+31.03.
  assert.equal(d.get('b. beobachter'), undefined);
  assert.equal(auditDaysByPerson(e, '2027-04').get('a. auditor'), 2); // 01.+02.04. (Do/Fr)
  // Wochenende: 06./07.03.2027 (Sa/So)
  const w = calEntries([plan({ id: 'w', start: '2027-03-06', end: '2027-03-07' })], []);
  assert.equal(auditDaysByPerson(w, '2027-03').get('a. auditor'), undefined);
});

test('Audit-Tage werden nie in „offen“ eingerechnet', () => {
  const r = loadRow('A. Auditor', [task({ source: 'Audit', ref: 'audit:1' })], () => true, TODAY, new Map([['a. auditor', 6]]));
  assert.equal(r.open, 1);
  assert.equal(r.auditDays, 6);
});

test('Stellen (org_roles) sind nur Kontext: Inhaber und Stellvertretung, nur aktive', () => {
  const roles = [
    { id: '1', title: 'QM-Beauftragte', holder: 'A. Meier (QS)', deputy: 'B. Koch', active: true },
    { id: '2', title: 'Leitung Montage', holder: 'B. Koch', deputy: '', active: true },
    { id: '3', title: 'Alt', holder: 'A. Meier', deputy: '', active: false },
  ] as unknown as OrgRole[];
  assert.deepEqual(roleContext(roles, 'a. meier'), ['QM-Beauftragte']);
  assert.deepEqual(roleContext(roles, 'b. koch'), ['Leitung Montage', 'QM-Beauftragte (Stellvertretung)']);
  assert.deepEqual(roleContext(roles, 'x'), []);
});

test('Unzugeordnet: Freitext, deaktiviert, nur Leser; Externe und leere Namen fallen heraus; Einträge verlinkt', () => {
  const owners = [
    { name: 'Frau Unbekannt', area: 'capa' as Area, label: 'M-1', to: '/capa' }, { name: 'Frau Unbekannt', area: 'sfm' as Area, label: 'S-1', to: '/sfm/1' },
    { name: 'C. Weg', area: 'audit' as Area, label: 'AU-1', to: '/audit/1' }, { name: 'Extern GmbH', area: 'capa' as Area, label: 'M-2', to: '/capa' },
    { name: 'L. Leser', area: 'termine' as Area, label: 'T', to: '/termine' }, { name: 'A. Meier', area: 'capa' as Area, label: 'M-3', to: '/capa' },
  ];
  const st = (x: string) => (x === 'Frau Unbekannt' ? 'unbekannt' : x === 'C. Weg' ? 'inaktiv' : x === 'L. Leser' ? 'leser' : x.startsWith('Extern') ? 'extern' : 'ok');
  const u = findUnassigned(owners, ['A. Meier (QS)'], st, () => true);
  assert.deepEqual(u.groups.map((g) => [g.name, g.status, g.items.length]), [['C. Weg', 'inaktiv', 1], ['Frau Unbekannt', 'unbekannt', 2], ['L. Leser', 'leser', 1]]);
  assert.deepEqual(u.groups[1].items.map((i) => i.to), ['/capa', '/sfm/1']);
});

test('Unzugeordnet: Einträge aus nicht sichtbaren Bereichen erscheinen nicht', () => {
  const owners = [{ name: 'Frau Unbekannt', area: 'audit' as Area, label: 'AU-1', to: '/audit/1' }];
  assert.equal(findUnassigned(owners, [], () => 'unbekannt', allow('capa')).groups.length, 0);
  assert.equal(findUnassigned(owners, [], () => 'unbekannt', allow('audit')).groups.length, 1);
});

test('Schreibvarianten und Klammer-Kollision erscheinen in der Prüfung', () => {
  const owners = [
    { name: 'A Meier', area: 'capa' as Area, label: 'M', to: '/capa' }, { name: 'K. Lang (Montage)', area: 'capa' as Area, label: 'M', to: '/capa' },
  ];
  const u = findUnassigned(owners, ['A. Meier (QS)', 'K. Lang (QS)'], () => 'ok', () => true);
  assert.deepEqual(u.variants.map((v) => v.kind).sort(), ['klammer', 'schreibweise']);
});
