// Logik-Tests Benachrichtigungen (AP 5j) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bellList, handoverRecipients, newHandoverNotes, notifyError, notifyOf, overdueHandovers, resolveNotes, unreadCount, type Recipient } from './notifyLogic.ts';
import type { AppNotification, ShiftHandover } from '../types.ts';

const h = (id: string, p: Partial<ShiftHandover> = {}): ShiftHandover => ({ id, scope: 'arbeitsplatz', refId: 'w1', scopeName: 'Stanzpresse P3', day: '2026-03-10', shift: 'spaet', shiftName: 'Spät',
  status: 'uebergeben', traffic: 'gelb', summary: 'Vorrichtung wackelt', handedBy: 'A. Muster', handedAt: '2026-03-10T21:00:00.000Z', takenBy: '', takeNote: '', alone: false, aloneReason: '',
  createdAt: '2026-03-10T14:00:00.000Z', createdBy: 'A. Muster', ...p });
const U1 = '00000000-0000-0000-0000-0000000000a1';
const U4 = '00000000-0000-0000-0000-0000000000a4';

test('Einstellungen prüfen wie die Datenbank', () => {
  assert.equal(notifyError({ handoverRemindMin: 120, mail: true, handoverTo: [] }), null);
  assert.match(notifyError({ handoverRemindMin: 10, mail: true, handoverTo: [] })!, /15–720/);
  assert.match(notifyError({ handoverRemindMin: 60.5, mail: true, handoverTo: [] })!, /ganze Zahl/);
  assert.match(notifyError({ handoverRemindMin: 60, mail: 'ja', handoverTo: [] })!, /Mail/);
  assert.match(notifyError({ handoverRemindMin: 60, mail: true, handoverTo: ['x'] })!, /Konten-IDs/);
  assert.match(notifyError({ handoverRemindMin: 60, mail: true, handoverTo: [], sms: true })!, /Unbekannt/);
  assert.deepEqual(notifyOf(null), { handoverRemindMin: 120, mail: true, handoverTo: [] });
});

test('fällig erst nach der Frist, höchstens 7 Tage zurück, nur „übergeben“', () => {
  const now = '2026-03-10T23:00:00.000Z';   // 2 h nach der Übergabe
  const list = [h('a'), h('b', { handedAt: '2026-03-10T21:30:00.000Z' }), h('c', { status: 'uebernommen' }), h('d', { handedAt: '2026-03-02T21:00:00.000Z' })];
  assert.deepEqual(overdueHandovers(list, now, 120).map((x) => x.id), ['a']);
  assert.deepEqual(overdueHandovers(list, now, 60).map((x) => x.id), ['a', 'b']);
});

test('Empfänger: eingestellt oder ab Freigabe; nie Tablets, Deaktivierte oder ohne Bereich', () => {
  const users: Recipient[] = [
    { id: U1, level: 'host', active: true }, { id: 'u2', level: 'admin', active: false }, { id: 'u3', level: 'freigabe', active: true, areas: ['fehler'] },
    { id: U4, level: 'bearbeiten', active: true }, { id: 'd1', level: 'begrenzt', active: true, kind: 'device', areas: ['uebergabe'] },
  ];
  assert.deepEqual(handoverRecipients(users, notifyOf({})), [U1]);
  assert.deepEqual(handoverRecipients(users, notifyOf({ handoverTo: [U4, 'd1'] })), [U4]);
});

test('je Anlass nur einmal, Übernahme erledigt, Glocke zählt nur Offenes', () => {
  let n = 0; const id = () => `n${++n}`;
  const due = [h('a')];
  const first = newHandoverNotes([], due, U1, '2026-03-10T23:00:00.000Z', () => '10.03. 22:00', true, id);
  assert.equal(first.length, 1);
  assert.equal(first[0].link, '/uebergabe/a/w1');
  assert.match(first[0].body, /Spät 10\.03\.2026 · übergeben 10\.03\. 22:00 von A\. Muster · Ampel gelb – Vorrichtung wackelt/);
  assert.equal(first[0].mailStatus, 'offen');
  assert.equal(newHandoverNotes(first, due, U1, '2026-03-10T23:10:00.000Z', () => '', true, id).length, 0);
  assert.equal(newHandoverNotes(first, due, U4, '2026-03-10T23:10:00.000Z', () => '', false, id)[0].mailStatus, 'aus');
  const other: AppNotification = { ...first[0], id: 'x', userId: U4 };
  assert.equal(unreadCount([...first, other], U1), 1);
  const resolved = resolveNotes(first, [h('a', { status: 'uebernommen' })], '2026-03-11T00:00:00.000Z');
  assert.equal(resolved[0].mailStatus, 'entfallen');
  assert.equal(unreadCount(resolved, U1), 0);
  const read: AppNotification = { ...first[0], id: 'y', readAt: '2026-03-11T00:00:00.000Z', createdAt: '2026-03-12T00:00:00.000Z' };
  assert.deepEqual(bellList([read, first[0]], U1).map((x) => x.id), [first[0].id, 'y']);
});
