import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionDraftText, deltaText, filterRounds, meanText, pointText, pulseDepts, pulseOverview, pulseSnapshot, type TrendRound } from './pulseTrendLogic.ts';

const res = (key: string, mean: number | null, n: number | null, no = 1) => ({ no, text: key ? `Vorlage ${key}` : 'Freie Frage', templateKey: key, shown: mean !== null, n, mean });
const round = (id: string, date: string, dept: string, participants: number, results: TrendRound['results']): TrendRound =>
  ({ sessionId: id, nr: `LIVE-${id}`, title: id, closedAt: `${date}T10:00:00Z`, deptCode: dept, department: dept ? `Abt ${dept}` : '', participants, comparable: participants >= 3, results });
const all = { from: '2026-01-01', to: '2026-12-31', dept: 'all' };

test('Runden unter 3 Teilnehmenden und Fragen unter n = 3 erzeugen keinen Wert', () => {
  const o = pulseOverview([
    round('1', '2026-03-01', 'M', 4, [res('sicherheit', 4, 4)]),
    round('2', '2026-04-01', 'M', 2, [res('sicherheit', null, null)]),
    round('3', '2026-05-01', 'M', 5, [res('sicherheit', null, 2)]),
  ], all);
  assert.equal(o.series.length, 1);
  assert.equal(o.series[0].points.length, 1);
  assert.deepEqual(o.excluded.map((x) => x.reason).sort(), ['frage', 'runde']);
  assert.equal(o.rounds, 3); assert.equal(o.usable, 2);
});
test('nie ein 0,00-Schnitt: ohne Werte keine Reihe', () => {
  const o = pulseOverview([round('1', '2026-03-01', 'M', 2, [res('sicherheit', null, null)])], all);
  assert.equal(o.series.length, 0);
  assert.equal(o.excluded[0].reason, 'runde');
});
test('nur Vorlagen-Fragen mit gleichem Schlüssel werden verglichen, freie Fragen nie', () => {
  const o = pulseOverview([
    round('1', '2026-03-01', 'M', 4, [res('sicherheit', 4, 4, 1), res('', 2, 4, 2), res('material', 3, 4, 3)]),
    round('2', '2026-04-01', 'M', 4, [res('sicherheit', 3.5, 4, 1), res('', 5, 4, 2)]),
  ], all);
  assert.deepEqual(o.series.map((x) => x.key).sort(), ['material', 'sicherheit']);
  assert.equal(o.series.find((x) => x.key === 'sicherheit')!.points.length, 2);
  assert.equal(o.excluded.filter((x) => x.reason === 'frei').length, 2);
});
test('Bereiche werden nie gemischt: je Bereich eine eigene Reihe', () => {
  const rs = [round('1', '2026-03-01', 'M', 4, [res('sicherheit', 4, 4)]), round('2', '2026-04-01', 'V', 5, [res('sicherheit', 2, 5)]), round('3', '2026-05-01', '', 6, [res('sicherheit', 3, 6)])];
  const o = pulseOverview(rs, all);
  assert.equal(o.series.length, 3);
  assert.ok(o.series.every((x) => x.points.length === 1 && x.delta === null));
  assert.equal(pulseOverview(rs, { ...all, dept: 'V' }).series.length, 1);
  assert.equal(pulseOverview(rs, { ...all, dept: '' }).series[0].department, 'ohne Bereich');
  assert.deepEqual(pulseDepts(rs).map((d) => d.code).sort(), ['', 'M', 'V']);
});
test('Zeitraum filtert über das Datum der Auswertung', () => {
  const rs = [round('1', '2026-03-01', 'M', 4, [res('sicherheit', 4, 4)]), round('2', '2026-06-30', 'M', 4, [res('sicherheit', 4, 4)])];
  assert.equal(filterRounds(rs, { from: '2026-06-30', to: '2026-06-30', dept: 'all' }).length, 1);
  assert.equal(filterRounds(rs, { from: '2026-07-01', to: '2026-12-31', dept: 'all' }).length, 0);
});
test('Auffälligkeiten: niedrig und Rückgang, nur mit mindestens zwei Punkten für den Rückgang', () => {
  const o = pulseOverview([
    round('1', '2026-03-01', 'M', 4, [res('sicherheit', 4.5, 4, 1), res('material', 2.67, 4, 2)]),
    round('2', '2026-04-01', 'M', 4, [res('sicherheit', 3.9, 4, 1)]),
    round('3', '2026-05-01', 'M', 4, [res('sicherheit', 3.2, 4, 1)]),
  ], all);
  const s = o.series.find((x) => x.key === 'sicherheit')!;
  assert.equal(s.points.length, 3); assert.equal(s.delta, -0.7); assert.deepEqual(s.flags, ['rueckgang']);
  const m = o.series.find((x) => x.key === 'material')!;
  assert.equal(m.delta, null); assert.deepEqual(m.flags, ['niedrig']);
});
test('Texte und Beschlussvorschlag', () => {
  assert.equal(meanText(4), '4'); assert.equal(meanText(2.666), '2,67');
  assert.equal(pointText({ mean: 4.25, n: 4 }), 'Ø 4,25 (n = 4)');
  assert.equal(deltaText(null), 'erste Messung'); assert.equal(deltaText(-0.7), '−0,7 zum vorigen Wert'); assert.equal(deltaText(0), 'unverändert');
  const o = pulseOverview([round('1', '2026-03-01', 'M', 4, [res('material', 2.5, 4)])], all);
  const t = decisionDraftText(o.series[0]);
  assert.match(t, /Material und Werkzeug/); assert.match(t, /Ø 2,5 \(n = 4\)/); assert.match(t, /Bereich Abt M/);
});
test('Snapshot: nur Zeitraum, keine Verteilung', () => {
  const r = round('1', '2026-03-01', 'M', 4, [res('sicherheit', 4, 4)]) as TrendRound & { results: Record<string, unknown>[] };
  r.results[0].counts = [0, 0, 1, 1, 2]; r.results[0].hash = 'x';
  const snap = pulseSnapshot([r, round('2', '2025-12-31', 'M', 4, [res('sicherheit', 4, 4)])], { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(snap.length, 1);
  assert.deepEqual(Object.keys(snap[0].results[0]).sort(), ['mean', 'n', 'no', 'shown', 'templateKey', 'text']);
});
