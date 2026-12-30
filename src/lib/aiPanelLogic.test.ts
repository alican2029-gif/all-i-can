import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiPanelVisible } from './aiPanelLogic.ts';

test('KI-Panel nur mit echter KI, nie im Simulationsmodus', () => {
  assert.equal(aiPanelVisible('sim'), false);
  assert.equal(aiPanelVisible('n8n'), true);
  assert.equal(aiPanelVisible('ollama'), true);
});
