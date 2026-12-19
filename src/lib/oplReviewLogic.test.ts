// Logik-Tests Paket 2.5: OPL-Besprechungsansicht (Jour-Fixe) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReview, daysBetween, escalatedOpenByArea, parseReviewParams, periodStart, pointPath, reviewPath, reviewPrintPath, type ReviewPorts } from './oplReviewLogic.ts';
import type { SfmMeeting, SfmPoint } from '../types.ts';

const TODAY = '2027-01-15';
const pt = (p: Partial<SfmPoint> & { id: string }): SfmPoint => ({
  nr: p.id.toUpperCase(), createdAt: '2027-01-10T08:00:00Z', raisedBy: 'A', area: 'Montage', cat: 'Q', prio: 'B', title: 'Thema ' + p.id, description: '', article: '', defectId: null,
  sofort: 'x', sofortOwner: 'M. Muster', sofortDue: '2027-01-20', sofortDone: false, lang: '', langOwner: '', langDue: '', measureId: null, langNotNeeded: '', analysisId: null,
  closedAt: null, closeNote: '', meetings: [], ...p,
});
// Stellvertreter für die Regeln aus sfmLogic.ts: der Test prüft nur das Einsammeln, nicht die Regeln selbst
const ports = (o: { esc?: Record<string, string[]>; late?: string[]; langLate?: string[] } = {}): ReviewPorts => ({
  status: (p) => (p.closedAt ? 'erledigt' : p.analysisId ? 'eskaliert' : p.sofort.trim() || p.lang.trim() ? 'in_arbeit' : 'offen'),
  due: (p) => ({ late: !!o.late?.includes(p.id) || !!o.langLate?.includes(p.id), sofortLate: !!o.late?.includes(p.id), langLate: !!o.langLate?.includes(p.id) }),
  escalate: (p) => (p.closedAt || p.analysisId ? [] : o.esc?.[p.id] ?? []),
});
const run = (points: SfmPoint[], o: { days?: 7 | 14 | 28; area?: string; meetings?: SfmMeeting[]; ports?: ReviewPorts } = {}) =>
  buildReview({ points, meetings: o.meetings ?? [], today: TODAY, days: o.days ?? 14, area: o.area ?? 'alle', ports: o.ports ?? ports() });
const meeting = (id: string, closedAt: string | null, decided: { pointId: string; nr: string }[] = []): SfmMeeting => ({
  id, nr: id, startedAt: closedAt ?? TODAY, closedAt, moderator: 'M', teams: [], notes: '', hash: closedAt ? 'h' : '', summary: null,
  discussed: decided.map((d) => ({ ...d, title: 't', decision: 'Beschluss ' + d.nr, at: closedAt ?? TODAY })),
});

test('Datum: Zeitraumgrenze und Tagesdifferenz ohne Zeitzonenfehler', () => {
  assert.equal(periodStart(TODAY, 7), '2027-01-08');
  assert.equal(periodStart('2027-03-01', 28), '2027-02-01');
  assert.equal(daysBetween('2027-01-10T23:59:00Z', TODAY), 5);
});

test('Adresse: Zeitraum und Bereich überleben den Weg über einen Punkt (auch Bereich mit „/“)', () => {
  assert.deepEqual(parseReviewParams(), { days: 14, area: 'alle' });
  assert.deepEqual(parseReviewParams('99', 'alle'), { days: 14, area: 'alle' });
  const p = reviewPath(28, 'Zuschnitt / Sägen');
  assert.equal(p, '/sfm/jourfixe/28/Zuschnitt%20%2F%20S%C3%A4gen');
  const parts = p.split('/').filter(Boolean);
  assert.deepEqual(parseReviewParams(parts[2], parts[3]), { days: 28, area: 'Zuschnitt / Sägen' });
  assert.equal(pointPath('abc', 7, 'alle'), '/sfm/abc/jf/7/alle');
  assert.equal(reviewPrintPath(7, ''), '/sfm/jourfixe/druck/7/alle');
  assert.equal(parseReviewParams('7', '%E0%A4%A').area, '%E0%A4%A'); // kaputte Kodierung wirft nicht
});

test('Leerstand: neutrale Ampel „Noch keine Daten“ statt grün', () => {
  const r = run([]);
  assert.equal(r.ampel.level, 'leer'); assert.equal(r.ampel.text, 'Noch keine Daten'); assert.deepEqual(r.ampel.reasons, []);
  assert.equal(r.scopedCount, 0); assert.equal(r.meetings.length, 0);
  // Bereichsfilter ohne Treffer ist ebenfalls „keine Daten“
  assert.equal(run([pt({ id: 'a' })], { area: 'Stanzerei' }).ampel.level, 'leer');
});

test('Ampel: grün nur mit Daten und ohne Handlungsbedarf, gelb bei Entscheidungen, rot bei Überfälligem', () => {
  assert.equal(run([pt({ id: 'a' })]).ampel.level, 'gruen');
  assert.equal(run([pt({ id: 'a' })], { ports: ports({ esc: { a: ['Wiederholer'] } }) }).ampel.level, 'gelb');
  const rot = run([pt({ id: 'a' })], { ports: ports({ late: ['a'] }) });
  assert.equal(rot.ampel.level, 'rot'); assert.match(rot.ampel.reasons.join(), /1 überfällig/);
  // nur erledigte Punkte: Daten vorhanden → grün, nicht neutral
  assert.equal(run([pt({ id: 'a', closedAt: '2027-01-12T10:00:00Z' })]).ampel.level, 'gruen');
});

test('Zu entscheiden: Gründe kommen aus den hereingereichten Regeln, Reihenfolge Eskalation → überfällig → A ohne Maßnahme', () => {
  const pts = [
    pt({ id: 'a', prio: 'A', sofort: '' }),
    pt({ id: 'b' }),
    pt({ id: 'c', createdAt: '2026-12-20T08:00:00Z' }),
    pt({ id: 'd' }),
    pt({ id: 'e', closedAt: '2027-01-12T10:00:00Z' }),
  ];
  const r = run(pts, { ports: ports({ esc: { c: ['Wiederholer: 1 ähnlicher Punkt'], e: ['darf nie auftauchen'] }, late: ['b'] }) });
  assert.deepEqual(r.decide.map((d) => d.p.id), ['c', 'b', 'a']);
  assert.deepEqual(r.decide[0].reasons, ['Wiederholer: 1 ähnlicher Punkt']);
  assert.ok(r.decide[1].reasons.includes('Sofortmaßnahme überfällig'));
  assert.deepEqual(r.decide[2].reasons, ['Priorität A ohne Sofortmaßnahme']);
  assert.equal(r.decide.some((d) => d.p.id === 'd' || d.p.id === 'e'), false);
});

test('Langfristmaßnahme überfällig wird nicht doppelt genannt, wenn die Eskalationsregel sie schon liefert', () => {
  const p = pt({ id: 'a' });
  const doppelt = run([p], { ports: ports({ langLate: ['a'], esc: { a: ['Langfristmaßnahme überfällig'] } }) });
  assert.deepEqual(doppelt.decide[0].reasons, ['Langfristmaßnahme überfällig']);
  const schon = run([pt({ id: 'a', analysisId: 'an1' })], { ports: ports({ langLate: ['a'] }) });
  assert.deepEqual(schon.decide[0].reasons, ['Langfristmaßnahme überfällig']);
});

test('Zeitraum: neu und erledigt zählen nur im Fenster, offene Punkte unabhängig davon', () => {
  const pts = [
    pt({ id: 'neu', createdAt: '2027-01-14T08:00:00Z' }),
    pt({ id: 'grenze', createdAt: '2027-01-01T08:00:00Z' }), // genau am Fensterstart (14 Tage): zählt nicht mehr als neu
    pt({ id: 'alt', createdAt: '2026-11-01T08:00:00Z' }),
    pt({ id: 'fertig', createdAt: '2026-12-01T08:00:00Z', closedAt: '2027-01-13T10:00:00Z' }),
    pt({ id: 'lange', createdAt: '2026-12-01T08:00:00Z', closedAt: '2026-12-20T10:00:00Z' }),
  ];
  const r14 = run(pts);
  assert.deepEqual(r14.newPoints.map((p) => p.id), ['neu']);
  assert.deepEqual(r14.closedPoints.map((p) => p.id), ['fertig']);
  assert.equal(r14.stats.open, 3);
  const r28 = run(pts, { days: 28 });
  assert.deepEqual(r28.newPoints.map((p) => p.id), ['neu', 'grenze']);
  assert.deepEqual(r28.closedPoints.map((p) => p.id), ['fertig', 'lange']);
});

test('Alterung: vier Stufen, älteste zuerst, jeder offene Punkt genau einmal', () => {
  const mk = (id: string, d: string) => pt({ id, createdAt: d + 'T08:00:00Z' });
  const r = run([mk('a', '2027-01-15'), mk('b', '2027-01-08'), mk('c', '2027-01-07'), mk('d', '2026-12-31'), mk('e', '2026-12-30'), mk('f', '2026-10-01')]);
  assert.deepEqual(r.aging.map((b) => b.points.map((p) => p.id)), [['b', 'a'], ['c'], ['e', 'd'], ['f']]);
  assert.equal(r.aging.reduce((n, b) => n + b.points.length, 0), r.stats.open);
});

test('Bereichsfilter wirkt auf Kennzahlen, Listen, Bereichstabelle und Beschlüsse', () => {
  const pts = [pt({ id: 'a', area: 'Montage' }), pt({ id: 'b', area: 'Stanzerei', prio: 'A' }), pt({ id: 'c', area: 'Stanzerei' })];
  const ms = [meeting('m1', '2027-01-14T07:00:00Z', [{ pointId: 'a', nr: 'A' }, { pointId: 'b', nr: 'B' }])];
  const alle = run(pts, { meetings: ms });
  assert.equal(alle.stats.open, 3); assert.deepEqual(alle.byArea.map((x) => x.area), ['Stanzerei', 'Montage']);
  assert.equal(alle.meetings[0].decisions.length, 2);
  const st = run(pts, { area: 'Stanzerei', meetings: ms });
  assert.equal(st.stats.open, 2); assert.equal(st.scopedCount, 2); assert.deepEqual(st.byArea.map((x) => x.area), ['Stanzerei']);
  assert.deepEqual(st.meetings[0].decisions.map((d) => d.nr), ['B']);
});

test('Tagesmeetings: nur abgeschlossene im Fenster, neuestes zuerst; keine im Zeitraum → leere Liste (kein leerer Tabellenkopf)', () => {
  const ms = [
    meeting('alt', '2026-12-01T07:00:00Z'), meeting('laeuft', null), meeting('m1', '2027-01-12T07:00:00Z'), meeting('m2', '2027-01-14T07:00:00Z'),
  ];
  const r = run([pt({ id: 'a' })], { meetings: ms });
  assert.deepEqual(r.meetings.map((x) => x.m.id), ['m2', 'm1']);
  assert.equal(run([pt({ id: 'a' })], { meetings: [ms[0], ms[1]] }).meetings.length, 0);
});

test('Altbestand: fehlende Verantwortliche und Fristen werden als Lücke gezeigt, nie ausgeblendet', () => {
  const r = run([pt({ id: 'a', sofortOwner: '' }), pt({ id: 'b', sofortDue: '' }), pt({ id: 'c', sofort: '', sofortOwner: '', sofortDue: '' }), pt({ id: 'd', sofortOwner: '', closedAt: '2027-01-10T08:00:00Z' })]);
  assert.deepEqual(r.gaps.noOwner.map((p) => p.id), ['a']);
  assert.deepEqual(r.gaps.noDue.map((p) => p.id), ['b']);
});

test('Hilfsfunktion: eskalierte offene Punkte je Bereich (nur offene mit Analyse)', () => {
  const l = escalatedOpenByArea([
    pt({ id: 'a', area: 'Montage', analysisId: 'x' }), pt({ id: 'b', area: 'Montage', analysisId: 'y' }), pt({ id: 'c', area: 'Stanzerei', analysisId: 'z' }),
    pt({ id: 'd', area: 'Stanzerei' }), pt({ id: 'e', area: 'Stanzerei', analysisId: 'q', closedAt: '2027-01-02T08:00:00Z' }),
  ]);
  assert.deepEqual(l, [{ area: 'Montage', count: 2, nrs: ['A', 'B'] }, { area: 'Stanzerei', count: 1, nrs: ['C'] }]);
  assert.deepEqual(escalatedOpenByArea([]), []);
});
