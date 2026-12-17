import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionRecovered, type Conn } from './connLogic.ts';

const c = (state: Conn['state']): Conn => ({ state, text: 'x', pending: 2 });

test('Verbindungshinweis: „error“ verschwindet nach erfolgreicher Antwort, Zähler bleibt', () => {
  assert.deepEqual(connectionRecovered(c('error')), { state: 'ok', text: '', pending: 2 });
});
test('Verbindungshinweis: offline, abgelaufene Sitzung und ok bleiben unverändert', () => {
  assert.equal(connectionRecovered(c('offline')), null);
  assert.equal(connectionRecovered(c('expired')), null);
  assert.equal(connectionRecovered(c('ok')), null);
});
