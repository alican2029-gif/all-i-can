import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SHELL = readFileSync(new URL('../components/Shell.tsx', import.meta.url), 'utf8');
// Menütabelle und Handy-Tabs liegen seit Paket 0.3 in der gemeinsamen Quelle für beide Navigationen
const NAVSRC = readFileSync(new URL('../components/navShared.tsx', import.meta.url), 'utf8');
const PERM = readFileSync(new URL('./perm.ts', import.meta.url), 'utf8');

const nav = [...NAVSRC.matchAll(/area: '([^']+)', to: '[^']+', label: '([^']+)'/g)].map((m) => ({ area: m[1], label: m[2] }));
const areaLabel = new Map([...(PERM.match(/AREA_LABEL: Record<Area, string> = \{([^}]*)\}/)?.[1] ?? '').matchAll(/'?([a-z0-9_]+)'?: '([^']+)'/g)].map((m) => [m[1], m[2]]));

test('Menü: alle Einträge gefunden', () => assert.ok(nav.length >= 38));
test('Menütext und Bereichsname (AREA_LABEL) sind identisch', () => {
  for (const n of nav) assert.equal(areaLabel.get(n.area), n.label, `${n.area}: Menü „${n.label}“ ≠ AREA_LABEL „${areaLabel.get(n.area)}“`);
});
test('Handy-Leiste: vier feste Tabs zeigen echte Bereiche mit ausgeschriebenem Namen, der Rest steckt hinter „Mehr“', () => {
  const tabs = [...(NAVSRC.match(/MOBILE_TABS[^=]*= \[([\s\S]*?)\n\];/)?.[1] ?? '').matchAll(/area: '([^']+)', label: '([^']+)'/g)].map((m) => ({ area: m[1], label: m[2] }));
  assert.ok(tabs.length >= 4);
  const areas = new Set(nav.map((n) => n.area));
  for (const t of tabs) { assert.ok(areas.has(t.area), `Tab ${t.area} fehlt im Menü`); assert.ok(t.label.length > 4 || t.label === 'Start', `Tab „${t.label}“ zu kryptisch`); }
  assert.ok(SHELL.includes('Alle Werkzeuge'));
});
