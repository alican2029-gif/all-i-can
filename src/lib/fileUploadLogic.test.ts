import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDuplicateObject, uploadFile, type StorageErrorLike, type UploadDeps } from './fileUploadLogic.ts';

const blob = new Blob(['abc'], { type: 'image/jpeg' });
const SHA = 'a'.repeat(64);

function deps(over: Partial<UploadDeps> = {}) {
  const calls = { put: 0, register: 0, lookup: 0 };
  const d: UploadDeps = {
    hash: async () => SHA,
    known: new Map(),
    lookup: async () => { calls.lookup++; return undefined; },
    put: async () => { calls.put++; return { error: null }; },
    register: async () => { calls.register++; },
    ...over,
  };
  return { d, calls };
}
const dup: StorageErrorLike = { statusCode: '409', error: 'Duplicate', message: 'The resource already exists', code: 'KeyAlreadyExists', status: 400 };

test('Duplicate-Antwort von Storage (HTTP 400, statusCode 409) wird erkannt', () => {
  assert.equal(isDuplicateObject(dup), true);
  assert.equal(isDuplicateObject({ message: 'The resource already exists' }), true);
});

test('echte 400er sind keine Duplicates (zu groß, MIME, Policy, Pfad, Bucket)', () => {
  for (const e of [
    { statusCode: '413', message: 'The object exceeded the maximum allowed size' },
    { statusCode: '415', message: 'mime type text/html is not supported' },
    { statusCode: '403', message: 'new row violates row-level security policy' },
    { statusCode: '400', message: 'Invalid path specified in request URL' },
    { statusCode: '404', message: 'Bucket does not exist' },
    { message: 'Failed to fetch' },
  ]) assert.equal(isDuplicateObject(e), false, e.message);
  assert.equal(isDuplicateObject(null), false);
});

test('bereits in file_objects eingetragener Hash: kein Upload, kein Register (adopt)', async () => {
  const { d, calls } = deps({ lookup: async () => SHA });
  assert.equal(await uploadFile('defect-photo:1', blob, d, true), 'already-registered');
  assert.deepEqual(calls, { put: 0, register: 0, lookup: 0 });
  assert.equal(d.known.get('defect-photo:1'), SHA);
});

test('nach der ersten Bestätigung keine weitere Anfrage (kein erneuter Upload nach Reload-Lauf)', async () => {
  const { d, calls } = deps();
  assert.equal(await uploadFile('k', blob, d, true), 'uploaded');
  assert.equal(await uploadFile('k', blob, d, true), 'cached');
  assert.equal(await uploadFile('k', blob, d, true), 'cached');
  assert.equal(calls.put, 1); assert.equal(calls.register, 1); assert.equal(calls.lookup, 1);
});

test('Duplicate-Antwort wird sauber abgefangen und der Schlüssel trotzdem eingetragen', async () => {
  const { d, calls } = deps({ put: async () => ({ error: dup }) });
  assert.equal(await uploadFile('k', blob, d), 'duplicate-registered');
  assert.equal(calls.register, 1);
  assert.equal(d.known.get('k'), SHA);
});

test('echter 400-Fehler wird nicht verschluckt: Fehler fliegt, nichts eingetragen', async () => {
  const bad: StorageErrorLike = { statusCode: '400', error: 'InvalidKey', message: 'Invalid path specified in request URL' };
  const { d, calls } = deps({ put: async () => ({ error: bad }) });
  await assert.rejects(() => uploadFile('k', blob, d, true), (e) => e === bad);
  assert.equal(calls.register, 0);
  assert.equal(d.known.has('k'), false);
});

test('Schlüssel mit anderem Inhalt in file_objects wird gemeldet, nicht hochgeladen', async () => {
  const { d, calls } = deps({ lookup: async () => 'b'.repeat(64) });
  await assert.rejects(() => uploadFile('k', blob, d, true), /anderen Inhalt/);
  assert.equal(calls.put, 0);
});

test('Fehler von file_register (z. B. Objekt fehlt) wird weitergereicht', async () => {
  const { d } = deps({ register: async () => { throw new Error('Datei liegt nicht im Speicher'); } });
  await assert.rejects(() => uploadFile('k', blob, d), /nicht im Speicher/);
  assert.equal(d.known.has('k'), false);
});
