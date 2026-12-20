import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRetryableStatus, timeoutFor, withTimeout } from './fetchTimeoutLogic.ts';

const hang = (_i: unknown, init?: RequestInit) => new Promise<Response>((_res, rej) => {
  init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
});

test('Zeitlimit: Uploads dürfen länger dauern als normale Anfragen', () => {
  assert.equal(timeoutFor('https://x.supabase.co/rest/v1/defects'), 45_000);
  assert.equal(timeoutFor('https://x.supabase.co/storage/v1/object/files/abc'), 120_000);
});

test('Zeitlimit: hängende Anfrage wird abgebrochen und als Verbindungsfehler gemeldet', async () => {
  const f = withTimeout(hang, { base: 20 });
  await assert.rejects(() => f('https://x/rest/v1/defects'), (e: Error) => e instanceof TypeError && /Failed to fetch/.test(e.message) && /Zeitüberschreitung/.test(e.message));
});

test('Zeitlimit: schnelle Antwort kommt unverändert durch', async () => {
  const f = withTimeout(async () => new Response('ok'), { base: 50 });
  assert.equal(await (await f('https://x/rest/v1/defects')).text(), 'ok');
});

test('Zeitlimit: Abbruch durch die aufrufende Stelle bleibt ein Abbruch (kein falscher Verbindungsfehler)', async () => {
  const f = withTimeout(hang, { base: 5000 });
  const ctl = new AbortController();
  const p = f('https://x/rest/v1/defects', { signal: ctl.signal });
  ctl.abort();
  await assert.rejects(p, (e: Error) => e.name === 'AbortError');
});

test('Zeitlimit: Serverfehler (Netz da, Server lehnt ab) wird nicht als Zeitüberschreitung gemeldet', async () => {
  const f = withTimeout(async () => { throw new Error('boom'); }, { base: 50 });
  await assert.rejects(() => f('https://x/rest/v1/defects'), /boom/);
});

test('Zeitlimit: Serverfunktionen (RPC) bekommen mehr Zeit', () => {
  assert.equal(timeoutFor('https://x.supabase.co/rest/v1/rpc/import_articles'), 120_000);
  assert.equal(timeoutFor('https://x.supabase.co/rest/v1/defects'), 45_000);
});

test('Statuscodes: 5xx/408/429 werden wiederholt, 4xx (Validierung, Rechte, Pflichtfelder) nicht', () => {
  for (const s of [500, 502, 503, 504, 408, 429]) assert.equal(isRetryableStatus(s), true, String(s));
  for (const s of [200, 201, 204, 400, 401, 403, 404, 409, 422]) assert.equal(isRetryableStatus(s), false, String(s));
});

test('Statuscodes: 503 wird zum Verbindungsfehler, 400 kommt als Antwort durch', async () => {
  const f503 = withTimeout(async () => new Response('x', { status: 503 }));
  await assert.rejects(() => f503('https://x/rest/v1/defects'), (e: Error) => e instanceof TypeError && /Failed to fetch/.test(e.message) && /Serverfehler 503/.test(e.message));
  const f400 = withTimeout(async () => new Response('{"message":"Pflichtfeld fehlt"}', { status: 400 }));
  assert.equal((await f400('https://x/rest/v1/defects')).status, 400);
});
