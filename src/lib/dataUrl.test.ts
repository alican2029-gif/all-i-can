import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dataUrlError, dataUrlToBlob, dataUrlToBytes } from './dataUrl.ts';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('data-URL: Medientyp und Bytes korrekt', () => {
  const r = dataUrlToBytes(PNG);
  assert.equal(r.mime, 'image/png');
  assert.deepEqual([...r.bytes], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
});
test('data-URL: Blob hat Typ und Größe', () => {
  const b = dataUrlToBlob(PNG);
  assert.equal(b.type, 'image/png');
  assert.equal(b.size, 8);
});
test('data-URL: leere Nutzlast ergibt 0 Byte, kein Fehler', () => {
  assert.equal(dataUrlToBytes('data:image/jpeg;base64,').bytes.length, 0);
});
test('data-URL: ungültige Eingaben werden mit deutschem Text abgelehnt', () => {
  assert.match(dataUrlError('https://x.test/a.png') ?? '', /data-URL/);
  assert.match(dataUrlError('data:image/png') ?? '', /unvollständig/);
  assert.match(dataUrlError('data:text/plain,hallo') ?? '', /base64/);
  assert.throws(() => dataUrlToBytes('data:image/png;base64,***'), /beschädigt/);
  assert.equal(dataUrlError(PNG), null);
});
