import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BAR_MAX_W, barBox, chartWidth } from './paretoChartLogic.ts';

test('Pareto-Diagramm: ein einzelner Datenpunkt ergibt keinen vollbreiten Block', () => {
  const b = barBox(0, 1, 500, 44);
  assert.equal(b.w, BAR_MAX_W);
  assert.ok(b.w < 500 * 0.2);
  // mittig im Innenbereich
  assert.equal(b.x + b.w / 2, 44 + 250);
  assert.equal(b.cx, 44 + 250);
});

test('Pareto-Diagramm: bei vielen Balken bleibt die Breite wie bisher (72 % des Streifens)', () => {
  const b = barBox(2, 10, 500, 44);
  assert.equal(b.w, (500 / 10) * 0.72);
  assert.equal(b.x, 44 + 2 * 50 + (50 - b.w) / 2);
});

test('Pareto-Diagramm: wenige Balken brauchen keine 640 px, viele wachsen mit', () => {
  assert.equal(chartWidth(1), 420);
  assert.equal(chartWidth(3), 420);
  assert.equal(chartWidth(4), 640);
  assert.equal(chartWidth(20), 20 * 58 + 90);
});

test('Pareto-Diagramm: Anzahl 0 rechnet nicht mit Division durch null', () => {
  assert.ok(Number.isFinite(barBox(0, 0, 500, 44).x));
});
