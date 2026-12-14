import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AI_ACTIONS, AI_ERROR, aiConfig, aiForwardBody, aiMaxBytes, aiRight, aiTimeoutMs } from './aiProxyLogic.ts';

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
