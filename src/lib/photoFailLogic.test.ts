import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failedPhotos, photoFailText } from './photoFailLogic.ts';

test('Foto-Fehlerspeicher: merken, nicht doppelt, entfernen, stabile Liste', () => {
  failedPhotos.clear();
  const empty = failedPhotos.list('d1');
  assert.equal(failedPhotos.list('d1'), empty);
  let n = 0;
  const off = failedPhotos.subscribe(() => n++);
  failedPhotos.add('d1', 'data:a', 'Netz weg');
  failedPhotos.add('d1', 'data:a', 'Zeitüberschreitung');
  failedPhotos.add('d1', 'data:b', 'x');
  assert.equal(failedPhotos.list('d1').length, 2);
  assert.equal(failedPhotos.list('d1')[0].reason, 'Zeitüberschreitung');
  assert.equal(failedPhotos.list('d2').length, 0);
  const snap = failedPhotos.list('d1');
  assert.equal(failedPhotos.list('d1'), snap);
  failedPhotos.remove('d1', 'data:a');
  assert.deepEqual(failedPhotos.list('d1').map((p) => p.url), ['data:b']);
  failedPhotos.remove('d1', 'data:b');
  assert.equal(failedPhotos.list('d1').length, 0);
  failedPhotos.remove('d1', 'data:zzz');
  off();
  assert.equal(n, 5);
});
test('Foto-Fehlertext: Einzahl und Mehrzahl', () => {
  assert.match(photoFailText(1), /ein Foto nicht/);
  assert.match(photoFailText(3), /3 Fotos nicht/);
});
