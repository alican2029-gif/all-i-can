// Die Startwerte in category_guard (SQL) müssen zu den Startwerten der App passen
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('category_guard kennt genau die Startwerte aus picklistDefs', () => {
  const defs = read('./picklistDefs.ts');
  const sql = read('../../supabase/migrations/20261213170000_startwert_kategorien.sql');
  for (const key of ['qualiKategorien', 'risikoKategorien']) {
    const block = defs.slice(defs.indexOf(`key: '${key}'`));
    const rows = block.slice(block.indexOf('defaults: (['), block.indexOf('] as [string, string, string?][]'));
    const app = [...rows.matchAll(/\['([a-z]+)', '/g)].map((m) => `${key}:${m[1]}`).sort();
    const db = [...new Set([...sql.matchAll(new RegExp(`'(${key}:[a-z]+)'`, 'g'))].map((m) => m[1]))].sort();
    assert.ok(app.length > 0);
    assert.deepEqual(db, app);
  }
});
