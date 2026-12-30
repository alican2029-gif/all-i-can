import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOutbox, isDuplicateOn, heldText, isTransientMessage, type SendOutcome } from './outboxLogic.ts';

test('Ausgang: nur Verbindungsprobleme gelten als vorübergehend', () => {
  assert.equal(isTransientMessage('Keine Verbindung zum Server – bitte Internetverbindung prüfen.'), true);
  assert.equal(isTransientMessage('Zeitüberschreitung beim Speichern'), true);
  assert.equal(isTransientMessage('Keine Berechtigung für diese Änderung.'), false);
  assert.equal(isTransientMessage('Pflichtfeld fehlt: Fehlerort'), false);
});

test('Ausgang: Erneut senden führt in Reihenfolge aus und leert den Ausgang', async () => {
  const o = createOutbox();
  const log: string[] = [];
  o.hold('fehler', 'A', async () => { log.push('A'); });
  o.hold('fehler', 'B', async () => { log.push('B'); });
  o.hold('risiken', 'X', async () => { log.push('X'); });
  assert.equal(o.count(), 3);
  assert.equal(o.has('fehler'), true);
  const rep = await o.resend('fehler', async (j) => { await j.run(); return 'ok'; });
  assert.deepEqual(log, ['A', 'B']);
  assert.deepEqual(rep, { busy: false, sent: 2, dropped: 0, left: 0 });
  assert.equal(o.has('fehler'), false);
  assert.equal(o.has('risiken'), true);
});

test('Ausgang: Verbindung weiter gestört → anhalten, Rest bleibt liegen, nichts doppelt', async () => {
  const o = createOutbox();
  const log: string[] = [];
  o.hold('fehler', 'A', async () => { log.push('A'); });
  o.hold('fehler', 'B', async () => { log.push('B'); });
  let netDown = true;
  const runner = async (j: { run: () => Promise<unknown> }): Promise<SendOutcome> => { if (netDown) return 'transient'; await j.run(); return 'ok'; };
  let rep = await o.resend('fehler', runner);
  assert.deepEqual(rep, { busy: false, sent: 0, dropped: 0, left: 2 });
  assert.deepEqual(log, []);
  netDown = false;
  rep = await o.resend('fehler', runner);
  assert.deepEqual(rep, { busy: false, sent: 2, dropped: 0, left: 0 });
  assert.deepEqual(log, ['A', 'B']);
});

test('Ausgang: Server lehnt ab → dieser Vorgang und die davon abhängigen werden verworfen', async () => {
  const o = createOutbox();
  o.hold('fehler', 'A', async () => undefined);
  o.hold('fehler', 'B', async () => undefined);
  o.hold('fehler', 'C', async () => undefined);
  let n = 0;
  const rep = await o.resend('fehler', async () => (++n === 2 ? 'rejected' : 'ok'));
  assert.deepEqual(rep, { busy: false, sent: 1, dropped: 2, left: 0 });
  assert.equal(o.count(), 0);
});

test('Ausgang: Doppelklick auf „Erneut senden“ startet keinen zweiten Lauf (keine Doppeleinträge)', async () => {
  const o = createOutbox();
  let runs = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => { release = r; });
  o.hold('fehler', 'A', async () => { runs++; await gate; });
  const first = o.resend('fehler', async (j) => { await j.run(); return 'ok'; });
  assert.equal(o.isResending('fehler'), true);
  const second = await o.resend('fehler', async (j) => { await j.run(); return 'ok'; });
  assert.equal(second.busy, true);
  release();
  const rep = await first;
  assert.equal(rep.sent, 1);
  assert.equal(runs, 1);
  assert.equal(o.isResending('fehler'), false);
});

test('Ausgang: Verwerfen leert gezielt einen Bereich; Snapshot bleibt stabil, solange nichts passiert', () => {
  const o = createOutbox();
  const s0 = o.snapshot();
  assert.equal(o.snapshot(), s0);
  o.hold('fehler', 'A', async () => undefined);
  o.hold('risiken', 'X', async () => undefined);
  assert.notEqual(o.snapshot(), s0);
  const s1 = o.snapshot();
  assert.equal(o.snapshot(), s1);
  assert.equal(o.discard('fehler'), 1);
  assert.deepEqual(o.areas(), ['risiken']);
  assert.equal(o.discard(), 1);
  assert.equal(o.count(), 0);
});

test('Ausgang: Abonnenten werden bei Änderungen benachrichtigt', () => {
  const o = createOutbox();
  let n = 0;
  const off = o.subscribe(() => n++);
  o.hold('fehler', 'A', async () => undefined);
  o.discard();
  assert.equal(n, 2);
  off();
  o.hold('fehler', 'B', async () => undefined);
  assert.equal(n, 2);
});

test('Ausgang: Text der Leiste nennt die Anzahl', () => {
  assert.match(heldText(1), /1 Änderung wartet/);
  assert.match(heldText(3), /3 Änderungen warten/);
});

test('Duplikat zählt nur bei Konflikt auf dem Primärschlüssel dieser Tabelle als Erfolg', () => {
  const pk = { code: '23505', message: 'duplicate key value violates unique constraint "defects_pkey"' };
  assert.equal(isDuplicateOn(pk, 'defects_pkey'), true);
  assert.equal(isDuplicateOn({ code: '23505', message: 'duplicate key value violates unique constraint "defects_org_id_nr_key"' }, 'defects_pkey'), false);
  assert.equal(isDuplicateOn({ code: '23505', message: 'duplicate key value violates unique constraint "defect_photos_pkey"' }, 'defects_pkey'), false);
  assert.equal(isDuplicateOn({ code: '23514', message: 'Pflichtfeld fehlt: Artikel' }, 'defects_pkey'), false);
  assert.equal(isDuplicateOn(null, 'defects_pkey'), false);
});

test('Verworfene Nachfolger werden benannt (ein einzelner abgelehnter Vorgang braucht keinen Zusatz)', async () => {
  const { droppedText } = await import('./outboxLogic.ts');
  assert.equal(droppedText(0), null);
  assert.equal(droppedText(1), null);
  assert.match(droppedText(3)!, /3 wartende Änderungen.*2 davon abhängige/);
});
