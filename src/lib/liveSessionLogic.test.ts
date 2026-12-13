import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanNickname, createFailureGate, formatCode, isToken, joinUrl, normalizeCode, remainingText, sessionState } from './liveSessionLogic.ts';

test('Code: groß, ohne Strich, nur gültige Zeichen', () => {
  assert.equal(normalizeCode('abcd-2345'), 'ABCD2345');
  assert.equal(normalizeCode(' ab cd 23 45 '), 'ABCD2345');
  for (const bad of ['', 'ABCD234', 'ABCD23456', 'ABCD-234O', 'ABCD-2341']) assert.equal(normalizeCode(bad), null);
  assert.equal(formatCode('abcd2345'), 'ABCD-2345');
});

test('Beitrittslink: Code steht hinter #', () => {
  const u = new URL(joinUrl('http://10.0.0.5:3001/', 'ABCD2345'));
  assert.equal(u.pathname, '/');
  assert.equal(u.hash, '#/mitmachen/ABCD-2345');
});

test('Spitzname und Token', () => {
  assert.equal(cleanNickname('  Alex\n\t M.  '), 'Alex M.');
  assert.equal(cleanNickname('x'.repeat(50)).length, 30);
  assert.ok(isToken('A'.repeat(43)));
  for (const bad of ['', 'A'.repeat(42), 'A'.repeat(44), `${'A'.repeat(42)} `]) assert.ok(!isToken(bad));
});

test('Stand und Restzeit', () => {
  const now = Date.parse('2026-12-14T10:00:00Z');
  assert.equal(sessionState({ status: 'offen', expiresAt: '2026-12-14T11:00:00Z' }, now), 'offen');
  assert.equal(sessionState({ status: 'offen', expiresAt: '2026-12-14T10:00:00Z' }, now), 'abgelaufen');
  assert.equal(sessionState({ status: 'beendet', expiresAt: '2026-12-14T11:00:00Z' }, now), 'beendet');
  assert.equal(remainingText('2026-12-14T10:12:00Z', now), 'noch 12 min');
  assert.equal(remainingText('2026-12-14T12:05:00Z', now), 'noch 2 h 05 min');
  assert.equal(remainingText('2026-12-14T09:00:00Z', now), 'abgelaufen');
});

test('Bremse: erst nach 10 Fehlversuchen, je Adresse, danach wieder frei', () => {
  const g = createFailureGate();
  for (let i = 0; i < 9; i++) g.fail('a', 1000 + i);
  assert.ok(!g.blocked('a', 2000));
  g.fail('a', 2000);
  assert.ok(g.blocked('a', 2001));
  assert.ok(!g.blocked('b', 2001));
  assert.ok(!g.blocked('a', 2000 + 5 * 60_000 + 1));
});
