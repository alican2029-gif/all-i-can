// KI-Einstellung je Firma (D5b): Vorrang vor dem Gerät, erlaubte Modellnamen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_MODEL_RE, effectiveAiSettings } from './aiProxyLogic.ts';

test('Firma geht vor Gerät, die Ollama-Adresse bleibt je Gerät', () => {
  const device = { aiProvider: 'sim', ollamaModel: 'alt', ollamaUrl: '/api/ollama' };
  assert.deepEqual(effectiveAiSettings(device, { provider: 'ollama', model: 'qwen2.5:7b' }), { aiProvider: 'ollama', ollamaModel: 'qwen2.5:7b', ollamaUrl: '/api/ollama' });
  assert.equal(effectiveAiSettings(device, undefined), device);
});

test('Modellname: keine Adressen, Leerzeichen oder Überlängen', () => {
  for (const ok of ['qwen2.5:7b', 'llama3.2-vision:11b', 'mistral_small']) assert.ok(AI_MODEL_RE.test(ok), ok);
  for (const bad of ['', 'a b', 'http://x/y', 'a;b', 'x'.repeat(81)]) assert.ok(!AI_MODEL_RE.test(bad), bad);
});
