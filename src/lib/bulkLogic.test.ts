import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ACTION_LABEL, BULK_AREAS, BULK_ENTITY, BULK_MOVES, modeLabel, modesOf, parseMode, BULK_MAX, BULK_REASON_MAX, BULK_REASON_MIN, actionButton, actionVerb, actionsOf, bulkAuditEntries, canRun, previewLine, reasonError,
  refsText, selectAll, toggleSelection, visibleAreas, withoutBlocked, type BulkItem, type BulkPreview,
} from './bulkLogic.ts';
import { FEATURE_CATALOG, featureOn } from './featureLogic.ts';
import type { AuditTrailRow } from './masterDataDb.ts';

const SQL = readFileSync(new URL('../../supabase/migrations/20261216090000_massenbearbeitung.sql', import.meta.url), 'utf8');

test('Bereichskatalog stimmt mit bulk_catalog() überein', () => {
  const block = SQL.match(/create or replace function public\.bulk_catalog\(\)[\s\S]*?\) v \(area, label, module, can_activate, needs_reason\)/)?.[0] ?? '';
  const rows = [...block.matchAll(/\('([^']+)',\s+'([^']+)',\s+'([^']+)',\s+(true|false),\s+(true|false)\)/g)]
    .map((m) => ({ area: m[1], label: m[2], module: m[3], canActivate: m[4] === 'true', needsReason: m[5] === 'true' }));
  assert.deepEqual(rows, BULK_AREAS.map((a) => ({ ...a })));
});

test('Jeder Bereich hat eine Definition (bulk_def) und ein bekanntes Modul', () => {
  const def = SQL.match(/create or replace function public\.bulk_def[\s\S]*?\) v \(area, tbl,/)?.[0] ?? '';
  const defAreas = [...def.matchAll(/^\s+\('([a-z_]+)',\s+'([a-z_]+)'/gm)].map((m) => m[1]);
  assert.deepEqual(defAreas, BULK_AREAS.map((a) => a.area));
  const keys = new Set(FEATURE_CATALOG.map((f) => f.key));
  for (const a of BULK_AREAS) assert.ok(keys.has(a.module), `Modul ${a.module} fehlt im Funktionskatalog`);
});

test('Grenzen stimmen mit der Datenbank überein', () => {
  assert.match(SQL, new RegExp(`cardinality\\(v_ids\\) > ${BULK_MAX} then raise exception 'Höchstens ${BULK_MAX} Datensätze je Lauf'`));
  assert.match(SQL, new RegExp(`'max', ${BULK_MAX}`));
  assert.match(SQL, new RegExp(`char_length\\(btrim\\(coalesce\\(p_reason, ''\\)\\)\\) < ${BULK_REASON_MIN}`));
  assert.match(SQL, new RegExp(`char_length\\(coalesce\\(p_reason, ''\\)\\) > ${BULK_REASON_MAX}`));
  assert.match(SQL, /p_action not in \('deactivate', 'activate'\)/);
  assert.deepEqual(Object.keys(ACTION_LABEL), ['deactivate', 'activate']);
  assert.match(SQL, /entity_type|'massenbearbeitung'/);
});

test('Anlagen und Prüfmittel: nur Ausscheiden, Grund Pflicht', () => {
  assert.deepEqual(actionsOf('anlagen'), ['deactivate']);
  assert.deepEqual(actionsOf('pruefmittel'), ['deactivate']);
  assert.deepEqual(actionsOf('lieferanten'), ['deactivate', 'activate']);
  assert.equal(actionButton('anlagen', 'deactivate'), 'Ausscheiden');
  assert.equal(actionVerb('pruefmittel', 'deactivate'), 'ausgeschieden');
  assert.equal(actionVerb('lieferanten', 'deactivate'), 'deaktiviert');
  assert.ok(reasonError('anlagen', 'kurz'));
  assert.equal(reasonError('anlagen', 'Außer Betrieb genommen'), null);
  assert.equal(reasonError('lieferanten', ''), null);
  assert.ok(reasonError('lieferanten', 'x'.repeat(BULK_REASON_MAX + 1)));
});

test('Auswahl: Obergrenze wird nie überschritten', () => {
  const full = Array.from({ length: BULK_MAX }, (_, i) => `id${i}`);
  const t = toggleSelection(full, 'neu');
  assert.equal(t.sel.length, BULK_MAX);
  assert.ok(t.notice);
  assert.equal(toggleSelection(full, 'id0').sel.length, BULK_MAX - 1);
  const all = selectAll(['a'], Array.from({ length: 300 }, (_, i) => `x${i}`));
  assert.equal(all.sel.length, BULK_MAX);
  assert.equal(all.sel[0], 'a');
  assert.ok(all.notice);
  assert.equal(selectAll([], ['a', 'b']).notice, null);
});

test('Sichtbare Bereiche folgen den Modul-Schaltern', () => {
  assert.equal(visibleAreas((k) => featureOn({}, k)).length, BULK_AREAS.length);
  const v = visibleAreas((k) => featureOn({ lieferanten: false, artikel: false }, k)).map((a) => a.area);
  assert.ok(!v.includes('lieferanten') && !v.includes('artikel') && !v.includes('varianten'));
  assert.ok(v.includes('auswahllisten'));
});

const item = (id: string, verdict: BulkItem['verdict'], refs: Record<string, number> = {}): BulkItem => ({ id, label: id, detail: '', active: true, verdict, reason: '', refs });
const prev = (items: BulkItem[], area: BulkPreview['area'] = 'lieferanten'): BulkPreview => ({
  area, action: 'deactivate', check: 'abc', total: items.length, items,
  ok: items.filter((i) => i.verdict === 'ok').length, warn: items.filter((i) => i.verdict === 'warn').length,
  blocked: items.filter((i) => i.verdict === 'blocked').length, unchanged: items.filter((i) => i.verdict === 'unchanged').length,
});

test('Ausführen nur ohne Blockierte, mit bestätigten Warnungen und Grund', () => {
  assert.equal(canRun(null, false, '').ok, false);
  assert.equal(canRun(prev([item('a', 'ok')]), false, '').ok, true);
  assert.equal(canRun(prev([item('a', 'ok'), item('b', 'blocked')]), false, '').ok, false);
  assert.equal(canRun(prev([item('a', 'warn')]), false, '').ok, false);
  assert.equal(canRun(prev([item('a', 'warn')]), true, '').ok, true);
  assert.equal(canRun(prev([item('a', 'unchanged')]), true, '').ok, false);
  assert.equal(canRun(prev([item('a', 'ok')], 'anlagen'), false, 'kurz').ok, false);
  assert.equal(canRun(prev([item('a', 'ok')], 'anlagen'), false, 'Ausgemustert nach Prüfung').ok, true);
});

test('Blockierte abwählen, Zusammenfassung, Verweise', () => {
  const p = prev([item('a', 'ok'), item('b', 'blocked'), item('c', 'warn'), item('d', 'unchanged')]);
  assert.deepEqual(withoutBlocked(['a', 'b', 'c', 'd'], p), ['a', 'c', 'd']);
  assert.equal(previewLine(p), '4 gewählt: 2 werden geändert, davon 1 mit Warnung, 1 unverändert, 1 blockiert');
  assert.equal(refsText({ 'offene Prüfaufträge': 2, 'laufende Audits': 1 }), '2 offene Prüfaufträge, 1 laufende Audits');
});

const ROLE = () => 'leitung' as const;
const row = (over: Omit<Partial<AuditTrailRow>, 'changes'> & { changes: unknown }): AuditTrailRow => ({
  source: 'audit', id: 7, org_id: 'o', at: '2026-12-16T09:00:00Z', by_user: 'u', by_name: 'A. Kahya', by_level: 'host', entity_type: 'massenbearbeitung', entity_id: 'run-1', action: 'status',
  text: 'Massenbearbeitung Anlagen: 2 ausgeschieden', hash: 'h1', ...over,
} as unknown as AuditTrailRow);

test('Sammel-Eintrag erscheint in der Historie jedes betroffenen Datensatzes', () => {
  const changes = { area: 'anlagen', action: 'deactivate', count: 2, reason: 'Außer Betrieb', items: [{ id: 'a1', label: 'AN-1 · Presse', old: 'aktiv', new: 'inaktiv' }, { id: 'a2', label: 'AN-2 · Fräse', old: 'aktiv', new: 'inaktiv' }] };
  const out = bulkAuditEntries([row({ changes }), row({ id: 8, changes: { ...changes, area: 'lieferanten' } })], ['anlagen', 'pruefmittel'], ROLE);
  assert.equal(out.length, 3);                                   // Lauf + 2 Datensätze (Lieferanten-Lauf gehört nicht dazu)
  assert.equal(out[0].entityType, 'system');
  assert.equal(out[0].entityId, 'massenbearbeitung');
  assert.deepEqual(out.slice(1).map((e) => [e.entityType, e.entityId]), [['asset', 'a1'], ['asset', 'a2']]);
  assert.match(out[1].text, /ausgeschieden \(aktiv → inaktiv\) · Grund: Außer Betrieb/);
  assert.equal(out[1].hash, 'h1');
  assert.equal(new Set(out.map((e) => e.id)).size, 3);
});

test('Bereiche ohne Einzel-Historie bekommen nur den Lauf-Eintrag; fremde Einträge werden ignoriert', () => {
  const ch = { area: 'artikel', action: 'activate', count: 1, items: [{ id: 'p1', label: 'X', old: 'inaktiv', new: 'aktiv' }] };
  assert.equal(bulkAuditEntries([row({ changes: ch })], ['artikel', 'varianten'], ROLE).length, 1);
  assert.equal(bulkAuditEntries([row({ changes: ch, entity_type: 'lieferant' })], ['artikel'], ROLE).length, 0);
  assert.equal(bulkAuditEntries([row({ changes: null })], ['artikel'], ROLE).length, 0);
  assert.deepEqual(Object.keys(BULK_ENTITY).sort(), ['anlagen', 'lieferanten', 'pruefmittel', 'qualifikationen']);
});

test('Umhängen: Felder stimmen mit bulk_move_catalog() überein', () => {
  const M = readFileSync(new URL('../../supabase/migrations/20261216100000_massenbearbeitung_umhaengen.sql', import.meta.url), 'utf8');
  const block = M.match(/create or replace function public\.bulk_move_catalog\(\)[\s\S]*?\) v \(field, area, label, module, tbl, col\)/)?.[0] ?? '';
  const rows = [...block.matchAll(/\('([^']+)',\s+'([^']+)',\s+'([^']+)',\s+'([^']+)',\s+'([^']+)',\s+'([^']+)'\)/g)].map((m) => ({ field: m[1], area: m[2], label: m[3], module: m[4] }));
  assert.deepEqual(rows, BULK_MOVES.map((m) => ({ ...m })));
  const keys = new Set(FEATURE_CATALOG.map((f) => f.key));
  for (const m of BULK_MOVES) {
    assert.ok(keys.has(m.module));
    assert.equal(BULK_AREAS.find((a) => a.area === m.area)?.module, m.module, 'Modul des Felds = Modul des Bereichs');
  }
  assert.match(M, /cardinality\(v_ids\) > 200 then raise exception 'Höchstens 200 Datensätze je Lauf'/);
});

test('Aktionsauswahl: Status plus Umhängen-Felder, nur bei Anlagen und Artikeln', () => {
  assert.deepEqual(modesOf('anlagen'), ['deactivate', 'move:owner', 'move:workplace']);
  assert.deepEqual(modesOf('artikel'), ['deactivate', 'activate', 'move:group']);
  assert.deepEqual(modesOf('lieferanten'), ['deactivate', 'activate']);
  assert.deepEqual(modesOf('pruefmittel'), ['deactivate']);
  assert.deepEqual(parseMode('move:group'), { kind: 'move', field: 'group' });
  assert.deepEqual(parseMode('activate'), { kind: 'status', action: 'activate' });
  assert.equal(modeLabel('anlagen', 'move:owner'), 'Verantwortlicher ändern');
});

test('Umhängen: kein Grund nötig, Zusammenfassung, Historie je Anlage', () => {
  const mv = (items: BulkItem[]): BulkPreview => ({ ...prev(items, 'anlagen'), action: 'move', field: 'owner', target: 'A. Kahya', targetLabel: 'A. Kahya' });
  assert.equal(canRun(mv([item('a', 'ok')]), false, '').ok, true);          // Anlagen verlangen den Grund nur beim Ausscheiden
  assert.equal(canRun(mv([item('a', 'ok'), item('b', 'blocked')]), false, '').ok, false);
  assert.equal(canRun(mv([item('a', 'unchanged')]), false, '').ok, false);
  assert.equal(previewLine(mv([item('a', 'ok'), item('b', 'unchanged'), item('c', 'blocked')])), '3 gewählt: 1 werden umgehängt auf „A. Kahya“, 1 stehen schon so, 1 blockiert');
  const ch = { area: 'anlagen', action: 'move', field: 'owner', count: 1, items: [{ id: 'a1', label: 'AN-1 · Presse', old: 'M. Muster', new: 'A. Kahya' }] };
  const out = bulkAuditEntries([row({ changes: ch, action: 'update' })], ['anlagen'], ROLE);
  assert.equal(out.length, 2);
  assert.match(out[1].text, /Verantwortlicher geändert \(M\. Muster → A\. Kahya\)/);
  assert.equal(out[1].entityType, 'asset');
});
