import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GENERIC_ERROR, publicMessage } from './errorLogic.ts';

test('eigene deutsche Meldungen gehen durch', () => {
  const p = publicMessage({ message: 'Nur der Server darf das KI-Protokoll aufräumen', code: '42501' });
  assert.deepEqual(p, { message: 'Nur der Server darf das KI-Protokoll aufräumen', userFacing: true });
  assert.equal(publicMessage('Frist mindestens 30 Tage').message, 'Frist mindestens 30 Tage');
});
test('technische Texte von PostgreSQL und Supabase gehen nie nach außen', () => {
  for (const m of [
    'duplicate key value violates unique constraint "memberships_org_id_user_id_key"',
    'new row for relation "defects" violates check constraint "defects_status_check"',
    'permission denied for table asset_ai_log',
    'column "x" of relation "org_settings" does not exist',
    'insert or update on table "memberships" violates foreign key constraint',
    'JWT expired', 'FetchError: fetch failed ECONNREFUSED 127.0.0.1:5432',
    'syntax error at or near "select"', 'Supabase notify_run: 500',
    'Error at Object.handler (/app/.next/server/x.ts:12)',
  ]) {
    const p = publicMessage({ message: m });
    assert.ok(!/memberships|defects|asset_ai_log|org_settings|JWT|ECONN|syntax|Supabase|constraint|\.ts/.test(p.message), `${m} → ${p.message}`);
  }
});
test('bekannte Fehlercodes bekommen eine verständliche Meldung', () => {
  assert.equal(publicMessage({ message: 'duplicate key value violates unique constraint "x"', code: '23505' }).message, 'Dieser Eintrag existiert bereits.');
  assert.equal(publicMessage({ message: 'permission denied for table t', code: '42501' }).message, 'Dafür fehlt die Berechtigung.');
});
test('Unbekanntes und Leeres ergibt die neutrale Meldung, nicht „undefined“', () => {
  for (const e of [undefined, null, {}, 42, { message: '' }, { message: 'x'.repeat(400) }]) assert.equal(publicMessage(e).message, GENERIC_ERROR);
  assert.equal(publicMessage(new Error('boom stack at a.b (x.ts:1)')).userFacing, false);
});
