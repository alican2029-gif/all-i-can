// Logik-Tests: Aufgabenpriorität (AP) als führende Größe in Listen, Sortierung und Verweisen – Start: npm run test:logic
import test from 'node:test';
import assert from 'node:assert/strict';
import { apOf, apText, byApDesc, isApHigh, rowAp } from './fmeaLogic.ts';

const r = (b: number, a: number, e: number) => ({ b, a, e });

test('isApHigh folgt der AP, nicht der RPZ-Schwelle', () => {
  // RPZ 7·2·8 = 112 > 100, aber AP nicht hoch
  const x = r(7, 2, 8);
  assert.ok(x.b * x.a * x.e > 100);
  assert.equal(isApHigh(x), rowAp(x) === 'H');
  assert.equal(isApHigh(r(9, 9, 9)), true);
  assert.equal(isApHigh(r(1, 10, 10)), false);
});

test('byApDesc sortiert erst nach AP, dann nach Produkt als Tiebreaker', () => {
  const rows = [r(1, 10, 10), r(10, 10, 10), r(9, 5, 5), r(10, 10, 9)];
  const sorted = [...rows].sort(byApDesc);
  assert.deepEqual(sorted[0], r(10, 10, 10));
  const aps = sorted.map(rowAp);
  const rank = { H: 2, M: 1, L: 0 } as const;
  for (let i = 1; i < aps.length; i++) assert.ok(rank[aps[i - 1]] >= rank[aps[i]]);
  assert.equal(rowAp(sorted[sorted.length - 1]), apOf(1, 10, 10));
});

test('apText nennt die Priorität und die Einzelwerte, keine RPZ', () => {
  const t = apText(r(9, 5, 6));
  assert.match(t, /^AP (hoch|mittel|niedrig) \(B9 A5 E6\)$/);
  assert.doesNotMatch(t, /RPZ/);
});
