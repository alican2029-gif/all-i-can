import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { START_TOP, pickTop } from './startLogic.ts';

const PERM = readFileSync(new URL('./perm.ts', import.meta.url), 'utf8');
const START = readFileSync(new URL('../modules/Start.tsx', import.meta.url), 'utf8');
const access: Record<string, string[]> = {};
for (const m of PERM.matchAll(/^  (\w+): \[([^\]]*)\],?$/gm)) access[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1]);
const mods = new Set([...START.matchAll(/^  '?([a-z0-9_]+)'?: \{ title/gm)].map((m) => m[1]));

test('Top-6: jede Rolle bekommt 6 erlaubte Werkzeuge mit Karte', () => {
  for (const role of Object.keys(START_TOP) as (keyof typeof START_TOP)[]) {
    const allowed = (access[role] ?? []).filter((a) => mods.has(a));
    for (const a of START_TOP[role]) assert.ok(allowed.includes(a), `${role}: „${a}“ nicht erlaubt oder ohne Startseiten-Karte`);
    assert.equal(pickTop(role, allowed as never[]).length, 6, role);
  }
});
test('Nur lesen sieht Dokumente und Kennzahlen zuerst, Melder Fehler und Aufgaben', () => {
  assert.deepEqual(START_TOP.leser.slice(0, 2), ['dokumente', 'dashboard']);
  assert.deepEqual(START_TOP.melder.slice(0, 2), ['fehler', 'aufgaben']);
});
test('pickTop füllt auf, wenn Bereiche ausgeschaltet sind', () => {
  assert.deepEqual(pickTop('melder', ['sfm', 'struktur', 'dokumente'] as never[]), ['sfm', 'dokumente', 'struktur']);
  assert.equal(pickTop('leser', [] as never[]).length, 0);
});
