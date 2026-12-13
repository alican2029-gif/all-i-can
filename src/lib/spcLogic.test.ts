// B6: Regelkarten (x-mR) und Streudiagramme
import assert from 'node:assert/strict';
import test from 'node:test';
import type { PkRecord } from '../types.ts';
import { chartState, controlChart, correlation, merkmale, pairs, seriesOf, strength } from './spcLogic.ts';

const rec = (i: number, value: number, merkmalId = 'm1', p: Partial<PkRecord> = {}): PkRecord => ({
  id: `${merkmalId}-${i}`, at: `2026-12-01T08:${String(i).padStart(2, '0')}:00Z`, by: 'T', dokId: 'd1', nr: 'PK-1', rev: 0, team: '', machine: 'B1', article: '', batch: '',
  merkmalId, merkmalNr: 1, merkmal: 'Länge', art: 'mess', value, usg: 9, osg: 11, einheit: 'mm', ok: true, note: '', defectId: null, ...p,
});
const chart = (v: number[]) => controlChart(v.map((x, i) => rec(i, x)))!;

test('Grenzen aus der mittleren gleitenden Spannweite', () => {
  const c = chart([10, 10.2, 10, 10.2, 10]);
  assert.equal(c.mean.toFixed(3), '10.080');
  assert.equal(c.mrBar.toFixed(3), '0.200');
  assert.equal((c.ucl - c.mean).toFixed(3), '0.532');
  assert.equal(c.mrUcl.toFixed(4), '0.6534');
  assert.equal(chartState(c), 'gruen');
  assert.equal(c.cp, null);
  assert.equal(c.provisional, true);
});

test('Regeln: Toleranz, Eingriffsgrenze mit Sprung, Lauf und Trend', () => {
  const out = chart([10, 10.1, 10, 10.1, 10, 10.1, 10, 10.1, 12]);
  assert.deepEqual(out.flags[8], ['toleranz', 'grenze', 'sprung']);
  assert.equal(chartState(out), 'rot');
  const run = chart([9.8, 10, 9.8, 10.2, 10.4, 10.2, 10.4, 10.2, 10.4, 10.2]);
  assert.ok(run.flags[9].includes('lauf') && !run.flags[8].includes('lauf'));
  assert.equal(chartState(run), 'gelb');
  const trend = chart([9.7, 9.8, 9.9, 10, 10.1, 10.2, 10.3]);
  assert.ok(trend.flags[6].includes('trend') && !trend.flags[5].includes('trend'));
});

test('Cp/Cpk erst ab 25 Werten und bei gleicher Toleranz', () => {
  const v = Array.from({ length: 25 }, (_, i) => (i % 2 ? 10.1 : 9.9));
  const c = chart(v);
  assert.equal(c.cp!.toFixed(2), '1.88');
  assert.ok(c.cpk! > 1.8 && c.cpk! <= c.cp!);
  const changed = controlChart(v.map((x, i) => rec(i, x, 'm1', i === 0 ? { osg: 12 } : {})))!;
  assert.equal(changed.tolChanged, true);
  assert.equal(changed.cp, null);
  assert.equal(controlChart([rec(0, 10)]), null);
});

test('Merkmale, Filter und Wertepaare aus derselben Prüfung', () => {
  const all = [rec(0, 1), rec(1, 2), rec(2, 3), rec(3, 4, 'm1', { machine: 'B2' }),
    rec(0, 2, 'm2', { merkmalNr: 2 }), rec(1, 4, 'm2', { merkmalNr: 2 }), rec(2, 6, 'm2', { merkmalNr: 2 }), rec(9, 9, 'm2', { merkmalNr: 2 })];
  assert.deepEqual(merkmale(all).map((m) => [m.key, m.n]), [['d1|m1', 4], ['d1|m2', 4]]);
  assert.equal(seriesOf(all, 'd1|m1', 'B2').length, 1);
  const p = pairs(all, 'd1|m1', 'd1|m2');
  assert.equal(p.length, 3);
  const c = correlation(p)!;
  assert.equal(c.r.toFixed(3), '1.000');
  assert.equal(c.slope.toFixed(3), '2.000');
  assert.equal(correlation(p.slice(0, 2)), null);
  assert.equal(strength(-0.85), 'starker gegenläufiger Zusammenhang');
});
