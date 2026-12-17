import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photoDecodeError, photoFileError, PHOTO_MAX_BYTES } from './photoCheckLogic.ts';

test('Foto-Vorprüfung: leere Datei, falsches Format, zu groß mit klarem Grund', () => {
  assert.match(photoFileError({ name: 'leer.png', type: 'image/png', size: 0 }) ?? '', /leer \(0 Byte\)/);
  assert.match(photoFileError({ name: 'setup.exe', type: 'application/x-msdownload', size: 5 }) ?? '', /Format \.exe nicht erlaubt/);
  assert.match(photoFileError({ name: 'a.png', type: 'image/png', size: PHOTO_MAX_BYTES + 1 }) ?? '', /zu groß \(20,0 MB, maximal 20 MB\)/);
});
test('Foto-Vorprüfung: gültige Fotos, auch ohne Medientyp bei bekannter Endung', () => {
  assert.equal(photoFileError({ name: 'a.jpg', type: 'image/jpeg', size: 10 }), null);
  assert.equal(photoFileError({ name: 'IMG_1.HEIC', type: '', size: 10 }), null);
  assert.match(photoFileError({ name: 'x.txt', type: '', size: 10 }) ?? '', /nicht erlaubt/);
});
test('Foto-Vorprüfung: Dekodierfehler nennt die Datei', () => {
  assert.match(photoDecodeError('kaputt.jpg'), /„kaputt\.jpg“/);
});
