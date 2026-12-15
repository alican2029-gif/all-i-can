import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURE_CATALOG } from './featureLogic.ts';
import { NUMBER_CATALOG, defaultRows, effectiveFormat, formatError, formatNumber, formatPattern, normalizeFormat, numberFormatsError, visibleRows } from './numberLogic.ts';

const SQL = readFileSync(new URL('../../supabase/migrations/20261215150000_nummernkreise.sql', import.meta.url), 'utf8');
const sqlCatalog = [...SQL.matchAll(/\('([a-z0-9_]+)',\s+'([a-z0-9_]+)',\s+(?:null(?:::text)?|'[a-z]+'),\s+'([a-z0-9_]+)',\s+'([^']+)',\s+'([A-Z0-9]+)',\s+(true|false),\s+(\d),\s+(true|false)\)/g)]
  .map((m) => ({ key: m[1], module: m[3], label: m[4], prefix: m[5], year: m[6] === 'true', digits: Number(m[7]), reset: m[8] === 'true' }));

test('Katalog in TypeScript == number_catalog() der Datenbank (Schlüssel, Modul, Bezeichnung, Standardformat, Reihenfolge)', () => {
  assert.equal(sqlCatalog.length, 15);
  assert.deepEqual(NUMBER_CATALOG.map((k) => ({ ...k })), sqlCatalog);
});

test('jedes Modul des Katalogs steht in featureLogic und ist schaltbar; Standardpräfixe eindeutig', () => {
  for (const k of NUMBER_CATALOG) assert.ok(FEATURE_CATALOG.some((f) => f.key === k.module && !f.neverOff), k.module);
  assert.equal(new Set(NUMBER_CATALOG.map((k) => k.prefix)).size, NUMBER_CATALOG.length);
});

test('Standard = heutiges Format', () => {
  assert.equal(formatNumber(effectiveFormat({}, 'defect')!, 2026, 7), 'F-2026-007');
  assert.equal(formatNumber(effectiveFormat({}, 'report')!, 2026, 12), '8D-2026-012');
  assert.equal(formatNumber(effectiveFormat({}, 'asset_maschine')!, 2026, 5), 'AN-005');
  assert.equal(formatNumber(effectiveFormat({}, 'risk_chance')!, 2026, 1), 'C-001');
  assert.equal(effectiveFormat({}, 'gibtsnicht'), undefined);
});

test('Stellen werden nie abgeschnitten, Muster für Anzeige', () => {
  const f = { prefix: 'F', year: true, digits: 3, reset: true };
  assert.equal(formatNumber(f, 2026, 1234), 'F-2026-1234');
  assert.equal(formatNumber({ prefix: 'FM', year: false, digits: 5, reset: true }, 2026, 42), 'FM-00042');
  assert.equal(formatPattern(f), 'F-JJJJ-001');
  assert.equal(formatPattern({ prefix: 'AN', year: false, digits: 4, reset: true }), 'AN-0001');
});

test('Prüfung wie number_formats_error', () => {
  const ok = { prefix: 'FM', year: true, digits: 4, reset: false };
  assert.equal(numberFormatsError({}), null);
  assert.equal(numberFormatsError({ defect: ok }), null);
  assert.match(numberFormatsError({ defect: { ...ok, prefix: 'f' } })!, /Präfix/);
  assert.match(numberFormatsError({ defect: { ...ok, prefix: 'ABCDEFG' } })!, /Präfix/);
  assert.match(numberFormatsError({ defect: { ...ok, digits: 2 } })!, /3 bis 6/);
  assert.match(numberFormatsError({ defect: { ...ok, digits: 7 } })!, /3 bis 6/);
  assert.match(numberFormatsError({ defect: { ...ok, year: false, reset: false } })!, /Ohne Jahr/);
  assert.match(numberFormatsError({ defect: { ...ok, prefix: 'A' } })!, /doppelt/);
  assert.match(numberFormatsError({ gibtsnicht: ok })!, /Unbekannte/);
  assert.match(numberFormatsError([] as never)!, /Objekt/);
});

test('normalizeFormat und formatError (Eingabemaske)', () => {
  assert.deepEqual(normalizeFormat({ prefix: ' fm ', year: false, digits: 4, reset: false }), { prefix: 'FM', year: false, digits: 4, reset: true });
  const rows = defaultRows(2026);
  assert.equal(formatError(rows, 'defect', { prefix: 'fm', year: true, digits: 3, reset: true }), null);
  assert.match(formatError(rows, 'defect', { prefix: 'a', year: true, digits: 3, reset: true })!, /doppelt/);
});

test('Module aus blenden Zeilen aus', () => {
  const rows = defaultRows(2026);
  assert.equal(visibleRows(rows, {}).length, 15);
  const v = visibleRows(rows, { fmea: false, anlagen: false });
  assert.equal(v.length, 12);
  assert.ok(!v.some((r) => r.module === 'fmea' || r.module === 'anlagen'));
});
