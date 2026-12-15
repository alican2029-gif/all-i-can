import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AI_ACTIONS, AI_ERROR, SCAN_MAX_CHARS, SCAN_MAX_PAGES, aiConfig, aiForwardBody, aiMaxBytes, aiRight, aiTimeoutMs, importTooLong, ollamaMaxBytes, scanInvalid } from './aiProxyLogic.ts';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('jede Aktion der App ist in der Server-Liste', () => {
  const union = src('./ai.ts').split('export type AiAction =')[1].split(';')[0].match(/'(\w+)'/g)!.map((x) => x.slice(1, -1));
  const tasks = src('./aiPromptLogic.ts').split('const TASK')[1].split('\n};')[0].match(/^ {2}(\w+):/gm)!.map((x) => x.trim().slice(0, -1));
  for (const a of [...union, ...tasks, 'drawing_dimensions', 'ping']) assert.ok(AI_ACTIONS.includes(a), a);
});

test('Rechte je Aktion', () => {
  assert.equal(aiRight('defect_text'), 'can_report');
  assert.equal(aiRight('lpa_actions'), 'can_report');
  assert.equal(aiRight('guide_build'), 'can_edit');
  assert.equal(aiRight('drawing_dimensions'), 'can_edit');
  assert.equal(aiRight('ping'), 'can_admin');
  assert.equal(aiRight('irgendwas'), null);
  assert.equal(aiRight('__proto__'), null);
});

test('Ziel und Geheimnis nur vollständig', () => {
  const secret = 'x'.repeat(24);
  assert.deepEqual(aiConfig({ N8N_AI_WEBHOOK_URL: 'http://localhost:5678/webhook/a', N8N_AI_WEBHOOK_SECRET: secret }), { url: 'http://localhost:5678/webhook/a', secret });
  assert.equal(aiConfig({ N8N_AI_WEBHOOK_URL: 'http://localhost:5678/webhook/a' }), null);
  assert.equal(aiConfig({ N8N_AI_WEBHOOK_URL: 'http://localhost:5678/webhook/a', N8N_AI_WEBHOOK_SECRET: 'kurz' }), null);
  assert.equal(aiConfig({ N8N_AI_WEBHOOK_URL: 'file:///etc/passwd', N8N_AI_WEBHOOK_SECRET: secret }), null);
  assert.equal(aiConfig({}), null);
});

test('weitergegeben wird nur, was zur Aktion gehört', () => {
  const body = { action: 'proc_text', orgId: 'o', url: 'http://boese', webhookUrl: 'http://boese', ping: true, context: { a: 1 }, file: { base64: 'x' } };
  assert.deepEqual(aiForwardBody('proc_text', body), { action: 'proc_text', context: { a: 1 } });
  assert.deepEqual(aiForwardBody('drawing_dimensions', body).file, { base64: 'x' });
  assert.deepEqual(aiForwardBody('ping', body), { app: 'ALL I CAN', ping: true });
});

test('Größe, Wartezeit und neutrale Meldungen', () => {
  assert.equal(aiTimeoutMs('defect_text'), 45_000);
  assert.ok(aiTimeoutMs('drawing_dimensions') > 45_000);
  assert.ok(aiMaxBytes('drawing_dimensions') > aiMaxBytes('defect_text'));
  for (const m of Object.values(AI_ERROR)) assert.ok(!/https?:|webhook|secret|token/i.test(m), m);
});

test('Foto/Scan (D7b): Bilder nur bei import_scan weitergeben, Grenzen, Recht', () => {
  const images = ['/9j/QUJD'];
  assert.deepEqual(aiForwardBody('import_scan', { images, file: { base64: 'x' }, orgId: 'o' }), { action: 'import_scan', images });
  assert.equal(aiForwardBody('import_checklist', { images, context: {} }).images, undefined);
  assert.equal(aiRight('import_scan'), 'can_edit');
  assert.ok(aiMaxBytes('import_scan') >= 6_000_000 && aiMaxBytes('import_scan') <= 8_000_000);
  assert.ok(aiTimeoutMs('import_scan') > 45_000);
  assert.equal(ollamaMaxBytes('import_scan'), aiMaxBytes('import_scan'));
  assert.equal(ollamaMaxBytes('proc_text'), 100_000);
  assert.equal(importTooLong('import_scan', {}), false);
  assert.equal(scanInvalid('proc_text', {}), false);
  assert.equal(scanInvalid('import_scan', { images }), false);
  for (const bad of [undefined, [], Array(SCAN_MAX_PAGES + 1).fill('/9j/QUJD'), ['QUJD'], ['/9j/QUJD<script>'], [1]]) assert.equal(scanInvalid('import_scan', { images: bad }), true);
  assert.equal(scanInvalid('import_scan', { images: ['/9j/' + 'A'.repeat(SCAN_MAX_CHARS)] }), true);
});

test('Anlagen-KI (D8b): Recht „Melden“, lange Wartezeit, nur Sprache und Kontext werden weitergegeben', () => {
  assert.equal(aiRight('asset_chat'), 'can_report');
  assert.ok(AI_ACTIONS.includes('asset_chat'));
  assert.equal(aiTimeoutMs('asset_chat'), 90_000);
  assert.equal(aiMaxBytes('asset_chat'), 100_000);
  const body = { assetId: 'a', question: 'q', language: 'tr', orgId: 'o', userId: 'u', employeeId: 'e', context: { excerpt: 'E', question: 'q', truncated: false, qual: 'darf' } };
  assert.deepEqual(aiForwardBody('asset_chat', body), { action: 'asset_chat', language: 'tr', context: body.context });
});
