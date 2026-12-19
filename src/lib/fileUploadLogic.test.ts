import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchAllPages, isDuplicateObject, uploadFile, type StorageErrorLike, type UploadDeps } from './fileUploadLogic.ts';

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

test('fetchAllPages: holt mehr als 1000 Zeilen in Seiten und stoppt an der letzten', async () => {
  const all = Array.from({ length: 2500 }, (_, i) => i);
  const calls: [number, number][] = [];
  const out = await fetchAllPages(async (f, t) => { calls.push([f, t]); return all.slice(f, t + 1); });
  assert.equal(out.length, 2500);
  assert.deepEqual(calls, [[0, 999], [1000, 1999], [2000, 2999]]);
});

test('fetchAllPages: genau 1000 Zeilen braucht eine leere Folgeseite, 0 Zeilen eine Abfrage', async () => {
  const all = Array.from({ length: 1000 }, (_, i) => i);
  let n = 0;
  assert.equal((await fetchAllPages(async (f, t) => { n++; return all.slice(f, t + 1); })).length, 1000);
  assert.equal(n, 2);
  n = 0;
  assert.equal((await fetchAllPages(async () => { n++; return []; })).length, 0);
  assert.equal(n, 1);
});

test('fetchAllPages: Fehler einer Seite wird weitergereicht', async () => {
  await assert.rejects(() => fetchAllPages(async (f) => { if (f > 0) throw new Error('boom'); return new Array(1000).fill(1); }), /boom/);
});
