import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { areaOfSignal, catchUpAreas, createBatcher, FIRST_AREAS, LIVE_AREAS, liveTopic, STALE_HIDDEN_MS } from './liveLogic.ts';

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

test('Nachladen: erst das Zeitkritische, nach Abbruch oder langem Standby alles', () => {
  assert.deepEqual(catchUpAreas('first'), FIRST_AREAS);
  assert.equal(catchUpAreas('reconnect').length, LIVE_AREAS.length);
  assert.deepEqual(catchUpAreas('visible', STALE_HIDDEN_MS - 1), []);
  assert.equal(catchUpAreas('visible', STALE_HIDDEN_MS).length, LIVE_AREAS.length);
});

test('App und Datenbank kennen dieselben Bereiche', () => {
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const inDb = new Set<string>();
  for (const f of readdirSync(dir)) {
    const sql = readFileSync(new URL(f, dir), 'utf8');
    // neue Migrationen: live_watch('public.tabelle', 'bereich', …)
    for (const m of sql.matchAll(/live_watch\('public\.\w+', ('\w+'(?:, '\w+')*)\)/g)) for (const a of m[1].matchAll(/\w+/g)) inDb.add(a[0]);
    // Sammel-Migration 4a-2: ('tabelle', 'bereich,bereich')
    if (f.endsWith('_live_alle_bereiche.sql')) for (const m of sql.matchAll(/\('\w+', '([\w,]+)'\)/g)) m[1].split(',').forEach((a) => inDb.add(a));
  }
  assert.deepEqual([...inDb].sort(), [...LIVE_AREAS].sort());
});

test('jeder Bereich der App ist angeschlossen (außer Dateien ohne eigenen Speicher)', () => {
  const src = readFileSync(new URL('./db/backends.ts', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('export const DATA_AREAS'), src.indexOf('} as const;'));
  const areas = [...block.matchAll(/^  (\w+): \{/gm)].map((m) => m[1]).filter((a) => a !== 'dateien');
  assert.deepEqual(areas.sort(), [...LIVE_AREAS].sort());
});
