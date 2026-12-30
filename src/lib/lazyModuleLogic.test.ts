import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createModuleLoader, shouldPrefetch } from './lazyModuleLogic.ts';

test('lädt nur einmal, auch bei gleichzeitigen Aufrufen', async () => {
  let n = 0;
  const l = createModuleLoader(async () => { n++; return { x: 1 }; });
  assert.equal(l.cached(), null);
  const [a, b] = await Promise.all([l.get(), l.get()]);
  assert.equal(a, b);
  assert.equal(n, 1);
  assert.deepEqual(l.cached(), { x: 1 });
  await l.get();
  assert.equal(n, 1);
});

test('Fehler: kein Zwischenspeicher, nächster Versuch lädt neu', async () => {
  let n = 0;
  const l = createModuleLoader(async () => { n++; if (n === 1) throw new Error('offline'); return 'ok'; });
  await assert.rejects(l.get(), /offline/);
  assert.equal(l.cached(), null);
  assert.equal(await l.get(), 'ok');
  assert.equal(n, 2);
});

test('Vorabladen nur online und ohne Datensparmodus/2G', () => {
  assert.equal(shouldPrefetch(undefined, true), true);
  assert.equal(shouldPrefetch({}, false), false);
  assert.equal(shouldPrefetch({ saveData: true }, true), false);
  assert.equal(shouldPrefetch({ effectiveType: '2g' }, true), false);
  assert.equal(shouldPrefetch({ effectiveType: '4g' }, true), true);
});
