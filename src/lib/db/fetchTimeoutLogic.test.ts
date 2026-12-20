import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeoutFor, withTimeout } from './fetchTimeoutLogic.ts';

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
