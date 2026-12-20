// Logik-Tests Paket 5.1b: Lieferanten-8D (Aktionen je Status, Eingabeprüfungen, Kennzahlen als Zählwerte, Überfälligkeit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notifiesStore, s8dTasks, actionsFor, cancelError, createError, daysLate, isOverdue, receiveError, reworkError, s8dKpi, s8dKpiText, waiting, type S8dEvent, type S8dRequest } from './supplierRequestLogic.ts';

const req = (o: Partial<S8dRequest> = {}): S8dRequest => ({ id: 'r1', defectId: 'd1', defectNr: 'F-2026-001', reportId: null, supplierId: 's1', round: 1, status: 'angefordert', requestedAt: '2026-12-01T08:00:00Z',
  responseDue: '2026-12-15', receivedAt: null, acceptedBy: '', acceptedAt: null, selfReleased: false, cancelReason: '', note: '', requestedBy: 'A', createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z', ...o });
const ev = (o: Partial<S8dEvent>): S8dEvent => ({ id: Math.random().toString(), requestId: 'r1', round: 1, kind: 'antwort', channel: 'lieferant_erfasst', body: 'x', eventDate: null, fileKey: '', fileSha256: '', fileName: '', byName: 'A', createdAt: '2026-12-05T08:00:00Z', ...o });

test('Überfälligkeit nur solange auf die Antwort gewartet wird', () => {
  assert.equal(isOverdue(req(), '2026-12-16'), true);
  assert.equal(daysLate(req(), '2026-12-18'), 3);
  assert.equal(isOverdue(req(), '2026-12-15'), false, 'am Termin noch nicht überfällig');
  assert.equal(isOverdue(req({ status: 'eingegangen' }), '2027-01-30'), false);
  assert.equal(isOverdue(req({ status: 'nachbesserung', responseDue: '2026-12-10' }), '2026-12-16'), true);
  assert.equal(isOverdue(req({ status: 'akzeptiert' }), '2027-01-30'), false);
  assert.equal(waiting(req({ status: 'storniert' })), false);
});
test('Eine Hauptaktion je Stand, Akzeptieren nur mit Freigabe-Recht, abgeschlossen = keine Aktion', () => {
  assert.deepEqual(actionsFor(req(), { edit: true, approve: false }).main, 'receive');
  assert.deepEqual(actionsFor(req({ status: 'eingegangen' }), { edit: true, approve: true }).main, 'accept');
  assert.deepEqual(actionsFor(req({ status: 'eingegangen' }), { edit: true, approve: false }), { main: 'rework', more: ['note', 'cancel'] });
  assert.ok(actionsFor(req({ status: 'eingegangen' }), { edit: true, approve: true }).more.includes('rework'));
  assert.deepEqual(actionsFor(req({ status: 'akzeptiert' }), { edit: true, approve: true }), { main: null, more: [] });
  assert.deepEqual(actionsFor(req({ status: 'storniert' }), { edit: true, approve: true }), { main: null, more: [] });
  assert.deepEqual(actionsFor(req(), { edit: false, approve: false }), { main: null, more: [] });
});
test('Eingabeprüfungen wie am Server', () => {
  assert.match(createError({ due: '2026-12-20', today: '2026-12-19' }) ?? '', /Verursacher/);
  assert.match(createError({ supplierId: 's', due: '2026-12-18', today: '2026-12-19' }) ?? '', /termin/);
  assert.equal(createError({ supplierId: 's', due: '2026-12-19', today: '2026-12-19' }), null);
  assert.match(receiveError({ text: '', today: '2026-12-19' }) ?? '', /Originaltext/);
  assert.equal(receiveError({ text: '', fileKey: 'sup8d:x', today: '2026-12-19' }), null, 'Datei allein genügt');
  assert.match(receiveError({ text: 'Antwort lang genug', received: '2026-12-25', today: '2026-12-19' }) ?? '', /Zukunft/);
  assert.match(reworkError({ text: 'kurz', due: '2026-12-25', today: '2026-12-19' }) ?? '', /10 Zeichen/);
  assert.equal(reworkError({ text: 'Bitte Ursache belegen', due: '2026-12-25', today: '2026-12-19' }), null);
  assert.match(cancelError('zu kurz') ?? '', /15 Zeichen/);
  assert.equal(cancelError('falscher Lieferant zugeordnet'), null);
});
test('Kennzahlen: erst ab 5 Anforderungen in 12 Monaten, nur Zählwerte', () => {
  const rs = Array.from({ length: 4 }, (_, i) => req({ id: `r${i}` }));
  const k4 = s8dKpi(rs, [], '2026-12-19');
  assert.equal(k4.cases, 4); assert.equal(k4.enough, false); assert.equal(k4.avgResponseDays, null);
  const rs5 = Array.from({ length: 5 }, (_, i) => req({ id: `r${i}`, status: 'akzeptiert' }));
  const evs = [ev({ requestId: 'r0', eventDate: '2026-12-04' }), ev({ requestId: 'r1', eventDate: '2026-12-06' }), ev({ requestId: 'r1', kind: 'nachbesserung', channel: 'intern' })];
  const k = s8dKpi(rs5, evs, '2026-12-19');
  assert.equal(k.enough, true); assert.equal(k.withAnswer, 2); assert.equal(k.avgResponseDays, 4); assert.equal(k.reworkCases, 1); assert.equal(k.accepted, 5);
});
test('Kennzahlen: Storno, Fremdlieferant und ältere als 12 Monate zählen nicht', () => {
  const rs = [req({ id: 'a' }), req({ id: 'b', status: 'storniert' }), req({ id: 'c', supplierId: 's2' }), req({ id: 'd', requestedAt: '2025-11-30T00:00:00Z' }), req({ id: 'e' })];
  assert.equal(s8dKpi(rs, [], '2026-12-19', 's1').cases, 2);
  assert.equal(s8dKpi(rs, [], '2026-12-19').cases, 3);
});
test('Überfällige zählen in den Zählwerten mit', () => {
  const rs = [req({ id: 'a', responseDue: '2026-12-01' }), req({ id: 'b', responseDue: '2027-01-01' })];
  assert.equal(s8dKpi(rs, [], '2026-12-19').overdue, 1);
});

test('Aufgaben (5.2): nur eigene, Quelle „8D“, überfällig im Untertitel, Eingegangenes ohne Termin, Storno/Akzeptiert nicht offen', () => {
  const mine = (n?: string | null) => (n ?? '').startsWith('A.');
  const o = { suppliers: [{ id: 's1', name: 'Muster Guss' }], mine, withDone: false, today: '2026-12-19' };
  const rs = [req({ id: 'a', requestedBy: 'A. Muster (QS)', responseDue: '2026-12-10', reportId: 'rp1' }), req({ id: 'b', requestedBy: 'A. Muster (QS)', status: 'eingegangen' }),
    req({ id: 'c', requestedBy: 'X. Fremd' }), req({ id: 'd', requestedBy: 'A. Muster', status: 'storniert' }), req({ id: 'e', requestedBy: 'A. Muster', status: 'akzeptiert' })];
  const t = s8dTasks(rs, o);
  assert.equal(t.length, 2);
  assert.ok(t.every((x) => x.source === '8D' && x.ref?.startsWith('s8d:')));
  const a = t.find((x) => x.id === 'qa')!;
  assert.equal(a.sub, 'Lieferantenantwort überfällig (9 Tage)'); assert.equal(a.to, '/8d/rp1'); assert.equal(a.due, '2026-12-10');
  assert.equal(t.find((x) => x.id === 'qb')!.due, '');
  assert.equal(s8dTasks(rs, { ...o, withDone: true }).length, 3);
  assert.equal(s8dTasks(rs, { ...o, mine: () => false }).length, 0);
});

test('Lieferantennote (Scorecard/supplierKpi) kennt die Lieferanten-8D-Kennzahlen nicht', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['src/lib/supplierKpi.ts', 'src/lib/suppliers.ts']) assert.equal(/s8d|supplierRequest/i.test(readFileSync(f, 'utf8')), false, `${f} bleibt unberührt`);
});

test('notifiesStore: Nachladen und Änderungen melden den Store, reine Statusflags nicht', () => {
  assert.equal(notifiesStore({ requests: [], events: [], loaded: true }), true);
  assert.equal(notifiesStore({ requests: [] }), true);
  assert.equal(notifiesStore({ events: [] }), true);
  assert.equal(notifiesStore({ loading: true }), false);
  assert.equal(notifiesStore({ error: 'x' }), false);
});

test('Kennzahl-Text: unter 5 Fällen nur Zählwerte, ab 5 Antwortzeit und Nachbesserungsquote', () => {
  const k4 = s8dKpiText(s8dKpi(Array.from({ length: 4 }, (_, i) => req({ id: `r${i}` })), [], '2026-12-19'));
  assert.equal(k4.value, '4'); assert.match(k4.sub, /ab 5 Fällen/); assert.doesNotMatch(k4.sub, /Quote|Ø/);
  const rs5 = Array.from({ length: 5 }, (_, i) => req({ id: `r${i}`, status: 'akzeptiert' }));
  const evs = [ev({ requestId: 'r0', eventDate: '2026-12-04' }), ev({ requestId: 'r1', eventDate: '2026-12-06' }), ev({ requestId: 'r1', kind: 'nachbesserung', channel: 'intern' })];
  const k5 = s8dKpiText(s8dKpi(rs5, evs, '2026-12-19'));
  assert.equal(k5.value, '5'); assert.match(k5.sub, /Ø Antwortzeit 4 Tage/); assert.match(k5.sub, /Nachbesserungsquote 20 %/);
  assert.equal(s8dKpiText(s8dKpi([], [], '2026-12-19')).value, '–');
});
