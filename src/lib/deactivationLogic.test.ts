import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REASON_MAX, REASON_MIN, blockedText, blockedToShow, isBlocked, reasonError, showBlockedAfterLogin, switchTargets } from './deactivationLogic.ts';

const SQL = readFileSync(new URL('../../supabase/migrations/20261216120000_firma_deaktivieren.sql', import.meta.url), 'utf8');
const B = [{ id: 'b1', name: 'Test GmbH', at: '2026-12-16T16:00:00Z' }];

test('Grenzen des Grundes == Migration (10 bis 500, getrimmt)', () => {
  assert.ok(SQL.includes(`char_length(v_reason) < ${REASON_MIN} or char_length(v_reason) > ${REASON_MAX}`));
  assert.ok(SQL.includes(`>= ${REASON_MIN} and char_length(deactivated_reason) <= ${REASON_MAX}`));
  assert.ok(reasonError('kurz'));
  assert.ok(reasonError('         kurz     '));
  assert.equal(reasonError('x'.repeat(10)), null);
  assert.equal(reasonError('x'.repeat(500)), null);
  assert.ok(reasonError('x'.repeat(501)));
});

test('Funktionen der Migration: nur Betreiber, kein Zugriff für anon/authenticated außer my_blocked_orgs', () => {
  for (const f of ['org_deactivate', 'org_reactivate']) assert.ok(new RegExp(`function public\\.${f}\\(p_org uuid, p_reason text\\) returns void\\nlanguage plpgsql security definer set search_path = public, pg_temp`).test(SQL), f);
  assert.equal((SQL.match(/if not public\.is_operator\(\) then raise exception 'Nur für den Betreiber'/g) ?? []).length, 2);
  assert.ok(SQL.includes("grant execute on function public.my_blocked_orgs() to authenticated"));
});

test('Sperrhinweis: Firma erkennen, wechseln nur zu anderen aktiven Firmen', () => {
  assert.ok(isBlocked('b1', B) && !isBlocked('a1', B) && !isBlocked(null, B));
  assert.deepEqual(switchTargets([{ id: 'a1', name: 'A' }, { id: 'b1', name: 'B' }], B).map((o) => o.id), ['a1']);
  assert.deepEqual(switchTargets([{ id: 'b1', name: 'B' }], B), []);
  assert.equal(blockedToShow([{ id: 'x', name: 'X', at: '' }, ...B], 'b1')?.id, 'b1');
  assert.equal(blockedToShow(B, null)?.id, 'b1');
  assert.equal(blockedToShow([], 'b1'), null);
});

test('Nach dem Anmelden: Hinweis nur bei Stilllegung der letzten Firma oder ohne aktive Firma', () => {
  const act = [{ id: 'a1', name: 'A' }];
  assert.equal(showBlockedAfterLogin(act, [], 'a1'), false);
  assert.equal(showBlockedAfterLogin(act, B, 'a1'), false);      // andere Firma war zuletzt offen: normal weiter
  assert.equal(showBlockedAfterLogin(act, B, 'b1'), true);       // zuletzt stillgelegte Firma: Hinweis (mit „Firma wechseln“)
  assert.equal(showBlockedAfterLogin([], B, null), true);        // nichts übrig
  assert.equal(showBlockedAfterLogin([], [], null), false);      // „keine Firma“ bleibt die alte Seite
});

test('Text nennt Firma und Datum, nie den Grund', () => {
  const t = blockedText(B[0]);
  assert.ok(t.includes('„Test GmbH“') && t.includes('16.12.2026') && t.includes('Betreiber'));
  assert.ok(!/Grund/.test(t));
  assert.ok(blockedText({ id: 'x', name: 'X', at: 'kaputt' }).includes('„X“ wurde stillgelegt'));
});
