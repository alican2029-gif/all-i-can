import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LpaDone, LpaPlan } from '../types';
import { isoWeek, overallLight, periodOf, planHistory, planState, previousPeriod, summarize, topFindings } from './lpaPlanLogic.ts';

const plan = (p: Partial<LpaPlan>): LpaPlan => ({ id: 'p', checklistId: 'c', workplaceId: null, layer: 1, rhythm: 'woche', target: 2, owner: '', validFrom: '2026-01-01', active: true, ...p });
const run = (day: string, p: Partial<LpaDone> = {}): LpaDone => ({ checklistId: 'c', workplaceId: 'w1', layer: 1, day, ok: 4, nok: 1, ...p });

test('Zeiträume und Kalenderwochen', () => {
  assert.deepEqual(periodOf('woche', '2026-12-13'), { start: '2026-12-07', end: '2026-12-13', label: 'KW 50' });
  assert.equal(isoWeek('2027-01-01'), 53);
  assert.equal(periodOf('quartal', '2026-11-15').start, '2026-10-01');
  assert.equal(periodOf('monat', '2026-02-10').end, '2026-02-28');
  assert.equal(previousPeriod('tag', periodOf('tag', '2026-12-14')).start, '2026-12-11');
});

test('Ampel: erfüllt, offen, letzter Zeitraum verfehlt', () => {
  const t = '2026-12-09';
  assert.equal(planState(plan({}), [run('2026-12-07'), run('2026-12-08')], t).light, 'gruen');
  assert.equal(planState(plan({}), [run('2026-12-01'), run('2026-12-02'), run('2026-12-08')], t).light, 'gelb');
  assert.equal(planState(plan({}), [run('2026-12-01'), run('2026-12-08')], t).light, 'rot');
  assert.equal(planState(plan({ validFrom: '2026-12-02' }), [], t).light, 'gelb', 'angebrochene erste Woche zählt nicht');
  assert.equal(planState(plan({ validFrom: '2026-12-20' }), [], t).light, 'aus');
  assert.equal(planState(plan({ active: false }), [], t).light, 'aus');
});

test('Wochenende hat beim Tages-Rhythmus kein Soll, Freitag zählt weiter', () => {
  const p = plan({ rhythm: 'tag', target: 1 });
  assert.equal(planState(p, [run('2026-12-11')], '2026-12-13').light, 'gruen');
  assert.equal(planState(p, [], '2026-12-13').light, 'rot');
});

test('Arbeitsplatz und Layer begrenzen die Zählung', () => {
  const runs = [run('2026-12-08'), run('2026-12-08', { workplaceId: 'w2' }), run('2026-12-08', { layer: 2 }), run('2026-12-08', { checklistId: 'x' })];
  assert.equal(planState(plan({}), runs, '2026-12-09').current.done, 2);
  assert.equal(planState(plan({ workplaceId: 'w2' }), runs, '2026-12-09').current.done, 1);
});

test('Verlauf beginnt bei „gültig ab“, Gesamtampel nimmt die schlechteste', () => {
  const h = planHistory(plan({ validFrom: '2026-11-30' }), [run('2026-12-01')], '2026-12-09');
  assert.deepEqual(h.map((x) => [x.label, x.done]), [['KW 49', 1], ['KW 50', 0]]);
  assert.equal(overallLight([planState(plan({}), [], '2026-12-09'), planState(plan({ active: false }), [], '2026-12-09')]), 'rot');
  assert.equal(overallLight([]), 'aus');
});

test('Erfüllungsgrad und häufigste Abweichungen', () => {
  assert.deepEqual(summarize([run('2026-12-01'), run('2026-12-02', { layer: 2, ok: 5, nok: 0 }), run('2025-01-01')], '2026-01-01'), { audits: 2, ok: 9, nok: 1, rate: 90 });
  assert.equal(summarize([], '2026-01-01').rate, null);
  const f = (itemId: string, day: string, text: string) => ({ checklistId: 'c', itemId, layer: 1 as const, day, text });
  const top = topFindings([f('a', '2026-12-01', 'alt'), f('a', '2026-12-05', 'neu'), f('b', '2026-12-02', 'B')], '2026-12-01');
  assert.deepEqual(top.map((x) => [x.text, x.count]), [['neu', 2], ['B', 1]]);
});
