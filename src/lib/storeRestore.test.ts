// Gespeicherter Stand einer Firma mit Datenbank (leere Listen) muss sich wieder laden lassen – sonst gehen die
// Geräte-Einstellungen bei jedem Neuladen verloren.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Die App importiert ohne Dateiendung (Next) – für Node „.ts“ ergänzen
registerHooks({ resolve(spec, ctx, next) { try { return next(spec, ctx); } catch (e) { if (spec.startsWith('.')) return next(`${spec}.ts`, ctx); throw e; } } });
const memory = new Map<string, string>();
(globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) };

test('Stand mit leeren Listen: Laden ohne Abbruch, Geräte-Einstellungen bleiben', async () => {
  const store = await import('./store' + '.ts') as typeof import('./store');
  const seed = store.getState() as unknown as Record<string, unknown>;
  const saved: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(seed)) saved[k] = Array.isArray(v) ? [] : v;
  saved.settings = { erpName: '', ollamaUrl: 'http://localhost:11434', labelBaseUrl: 'https://qm.example.test/' };
  memory.set('allican.qm.v1.firma', JSON.stringify(saved));
  store.switchOrgStorage('firma');
  assert.deepEqual(store.getState().settings, { erpName: '', ollamaUrl: 'http://localhost:11434', labelBaseUrl: 'https://qm.example.test/' });
  assert.deepEqual(store.getState().fmea, []);
  assert.deepEqual(store.getState().fmeaDocs, []);
});
