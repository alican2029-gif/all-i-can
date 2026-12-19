// Seitenweises Laden: vollständig, ohne Doppelte, auch bei gleichen Sortierwerten an der 1000er-Grenze.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PAGE_SIZE, fetchPages, pageAll } from './paging.ts';

type Row = { id: number; created_at: string };

/** Fake-Abfrage wie PostgREST: Sortierung nach den angegebenen Spalten; bei Gleichstand ohne `id` kommt die Reihenfolge je Abruf anders (instabil). */
function fakeTable(rows: Row[], maxRows = 1000) {
  let call = 0;
  const build = () => {
    const cols: string[] = [];
    const q = {
      order(c: string) { cols.push(c); return q; },
      async range(from: number, to: number) {
        call += 1;
        const seed = call;
        const sorted = [...rows].sort((a, b) => {
          for (const c of cols) { const d = String(a[c as keyof Row]).localeCompare(String(b[c as keyof Row]), 'en', { numeric: true }); if (d) return d; }
          if (cols.includes('id')) return 0;
          return ((a.id * 7919 + seed * 104729) % 1013) - ((b.id * 7919 + seed * 104729) % 1013); // instabile Reihenfolge bei Gleichstand
        });
        return { data: sorted.slice(from, Math.min(to + 1, from + maxRows)), error: null };
      },
    };
    return q;
  };
  return { build, calls: () => call };
}
const mk = (n: number): Row[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, created_at: `2026-12-${String(1 + (i % 3)).padStart(2, '0')}` })); // nur drei verschiedene Sortierwerte

test('pageAll: 2500 Zeilen mit massenhaft gleichen Sortierwerten – vollständig und ohne Doppelte (Zweitsortierung id)', async () => {
  const t = fakeTable(mk(2500));
  const r = await pageAll(() => t.build().order('created_at'));
  assert.equal(r.error, null);
  assert.equal(r.data!.length, 2500);
  assert.equal(new Set(r.data!.map((x: Row) => x.id)).size, 2500);
  assert.equal(t.calls(), 3);
});

test('ohne Zweitsortierung wäre dieselbe Abfrage unvollständig (Beleg für die Notwendigkeit)', async () => {
  const t = fakeTable(mk(2500));
  const out = await fetchPages((from, to) => (t.build().order('created_at') as unknown as { range: (a: number, b: number) => Promise<{ data: Row[]; error: null }> }).range(from, to));
  assert.equal(out.data!.length, 2500);
  assert.ok(new Set(out.data!.map((x) => x.id)).size < 2500, 'instabile Seiten liefern Doppelte und lassen Zeilen aus');
});

test('Grenzen: 0, 999, 1000, 1001 Zeilen', async () => {
  for (const n of [0, 999, 1000, 1001, 2000]) {
    const t = fakeTable(mk(n));
    const r = await pageAll(() => t.build().order('created_at'));
    assert.equal(r.data!.length, n, String(n));
    // genau 1000 Zeilen: eine leere Folgeseite beendet die Schleife
    assert.equal(t.calls(), Math.floor(n / PAGE_SIZE) + 1, `Abrufe bei ${n}`);
  }
});

test('Fehler einer Seite bricht ab und wird unverändert gemeldet (kein stilles Teilergebnis)', async () => {
  let n = 0;
  const r = await fetchPages<number>(async () => (++n === 2 ? { data: null, error: { message: 'boom' } } : { data: Array(PAGE_SIZE).fill(1), error: null }));
  assert.equal(r.data, null);
  assert.equal(r.error?.message, 'boom');
  assert.equal(n, 2);
});
