import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isJsonObject, parseJsonObject } from './jsonBodyLogic.ts';

const req = (text: string) => new Request('http://x.invalid/', { method: 'POST', body: text });

test('isJsonObject: nur echte Objekte', () => {
  assert.equal(isJsonObject({}), true);
  assert.equal(isJsonObject({ a: 1 }), true);
  for (const v of [null, [], ['x'], 'x', 1, true, undefined]) assert.equal(isJsonObject(v), false);
});

test('parseJsonObject: null, [], "x", 1, leer und kaputt ergeben null', async () => {
  for (const t of ['null', '[]', '"x"', '1', '', '{"a":', 'true']) assert.equal(await parseJsonObject(req(t)), null, t);
});

test('parseJsonObject: Objekt kommt unverändert an', async () => {
  assert.deepEqual(await parseJsonObject(req('{"code":"ABC","n":2}')), { code: 'ABC', n: 2 });
});
