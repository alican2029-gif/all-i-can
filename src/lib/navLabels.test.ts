import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SHELL = readFileSync(new URL('../components/Shell.tsx', import.meta.url), 'utf8');
const PERM = readFileSync(new URL('./perm.ts', import.meta.url), 'utf8');

const nav = [...SHELL.matchAll(/area: '([^']+)', to: '[^']+', label: '([^']+)', short: '([^']+)'/g)].map((m) => ({ area: m[1], label: m[2], short: m[3] }));
const areaLabel = new Map([...(PERM.match(/AREA_LABEL: Record<Area, string> = \{([^}]*)\}/)?.[1] ?? '').matchAll(/'?([a-z0-9_]+)'?: '([^']+)'/g)].map((m) => [m[1], m[2]]));

test('Menü: alle Einträge gefunden', () => assert.ok(nav.length >= 38));
test('Menütext und Bereichsname (AREA_LABEL) sind identisch', () => {
  for (const n of nav) assert.equal(areaLabel.get(n.area), n.label, `${n.area}: Menü „${n.label}“ ≠ AREA_LABEL „${areaLabel.get(n.area)}“`);
});
test('Handy-Kurzname ist eindeutig', () => {
  const seen = new Map<string, string>();
  for (const n of nav) { assert.ok(!seen.has(n.short), `Kürzel „${n.short}“ doppelt: ${seen.get(n.short)} / ${n.area}`); seen.set(n.short, n.area); }
});
