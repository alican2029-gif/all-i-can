import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stableId } from './util.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('stableId: gleicher Text → gleiche ID (Erneut senden schreibt dieselbe ID)', () => {
  assert.equal(stableId('a|b|0'), stableId('a|b|0'));
});
test('stableId: UUID-Form (uuid-Spalte nimmt sie an) und verschiedene Texte → verschiedene IDs', () => {
  const ids = new Set<string>();
  for (let i = 0; i < 2000; i++) { const id = stableId(`vorgang-1|meldung-9|${i}`); assert.match(id, UUID); ids.add(id); }
  assert.equal(ids.size, 2000);
  assert.notEqual(stableId('x|a|0'), stableId('y|a|0'));
});
