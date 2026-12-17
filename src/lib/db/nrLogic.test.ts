import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nrPending, resolveNr } from './nrLogic.ts';

test('Nummer lokal: sofort die vorläufige, ohne zu warten', async () => {
  const never = new Promise<void>(() => undefined);
  assert.equal(await resolveNr({ cloud: false, wait: never, find: () => 'F-2026-099', provisional: 'F-2026-018' }), 'F-2026-018');
});
test('Nummer mit Server: erst nach dem Schreiben, dann die gespeicherte Nummer', async () => {
  let stored: string | undefined;
  const wait = new Promise<void>((r) => setTimeout(() => { stored = 'F-2026-008'; r(); }, 5));
  assert.equal(await resolveNr({ cloud: true, wait, find: () => stored, provisional: 'F-2026-018' }), 'F-2026-008');
});
test('Nummer mit Server: fehlender Datensatz fällt auf die vorläufige zurück, Fehler werden weitergereicht', async () => {
  assert.equal(await resolveNr({ cloud: true, wait: Promise.resolve(), find: () => undefined, provisional: 'A-1' }), 'A-1');
  await assert.rejects(resolveNr({ cloud: true, wait: Promise.reject(new Error('Nicht gespeichert')), find: () => 'x', provisional: 'A-1' }), /Nicht gespeichert/);
});
test('Vorläufige Nummer: markiert bis zum Ende des Speicherns, auch bei Fehler', async () => {
  let n = 0;
  const off = nrPending.subscribe(() => n++);
  let ok!: () => void;
  nrPending.track('a', new Promise<void>((r) => { ok = r; }));
  assert.equal(nrPending.has('a'), true);
  ok(); await Promise.resolve(); await Promise.resolve();
  assert.equal(nrPending.has('a'), false);
  nrPending.track('b', Promise.reject(new Error('x')));
  await new Promise((r) => setTimeout(r, 1));
  assert.equal(nrPending.has('b'), false);
  off();
  assert.equal(n, 4);
});
