import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaOfSignal, createBatcher, LIVE_AREAS, liveTopic } from './liveLogic.ts';

test('Kanal je Firma', () => assert.equal(liveTopic('abc'), 'org:abc'));

test('nur bekannte Bereiche werden angenommen', () => {
  assert.equal(areaOfSignal({ area: 'shopfloor' }), 'shopfloor');
  for (const p of [null, undefined, 'shopfloor', {}, { area: 'konto ' }, { area: 7 }]) assert.equal(areaOfSignal(p), null);
});

test('viele Signale: je Bereich ein Neuladen, danach wieder neu gesammelt', () => {
  const runs: string[] = [];
  let fire: (() => void) | null = null;
  let timers = 0;
  const b = createBatcher<string>((a) => runs.push(a), 500, (fn) => { timers++; fire = fn; return () => { fire = null; }; });
  b.add('shopfloor'); b.add('shopfloor'); b.add('massnahmen');
  assert.equal(timers, 1);
  fire!();
  assert.deepEqual(runs, ['shopfloor', 'massnahmen']);
  b.add('shopfloor');
  assert.equal(timers, 2);
  b.clear();
  assert.equal(fire, null);
  assert.deepEqual(runs, ['shopfloor', 'massnahmen']);
});

test('die vier ersten Bereiche', () => assert.equal(LIVE_AREAS.length, 4));
