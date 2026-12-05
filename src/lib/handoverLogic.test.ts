// Logik-Tests Schichtübergabe (AP 5e) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carriedItems, closeError, currentOf, itemError, shiftOfNow, submitError, suggestTraffic, takeError, waitingForTake } from './handoverLogic.ts';
import type { HandoverItem, Shift, ShiftHandover } from '../types.ts';

const SH: Shift[] = [
  { code: 'frueh', name: 'Früh', start: 360, end: 840, order: 0, active: true },
  { code: 'spaet', name: 'Spät', start: 840, end: 1320, order: 1, active: true },
  { code: 'nacht', name: 'Nacht', start: 1320, end: 360, order: 2, active: true },
];
const h = (id: string, p: Partial<ShiftHandover> = {}): ShiftHandover => ({ id, scope: 'arbeitsplatz', refId: 'w1', scopeName: 'Biegestation 1', day: '2026-03-10', shift: 'frueh', shiftName: 'Früh',
  status: 'offen', traffic: 'gruen', summary: '', handedBy: '', takenBy: '', takeNote: '', alone: false, aloneReason: '', createdAt: '2026-03-10T06:00:00Z', createdBy: 'A', ...p });
const it = (id: string, handoverId: string, p: Partial<HandoverItem> = {}): HandoverItem => ({ id, handoverId, kind: 'info', text: 'Text', open: false, removed: false, by: 'A', createdAt: '2026-03-10T07:00:00Z', ...p });

test('Schicht: Nacht nach Mitternacht zählt zum Vortag, Zeitzone der Firma', () => {
  const n = shiftOfNow('2026-03-10T01:30:00Z', SH, 'Europe/Vienna');       // 02:30 Wien
  assert.equal(n.shift.code, 'nacht'); assert.equal(n.day, '2026-03-09');
  const f = shiftOfNow('2026-03-10T09:00:00Z', SH, 'Europe/Vienna');
  assert.equal(f.shift.code, 'frueh'); assert.equal(f.day, '2026-03-10');
  assert.equal(shiftOfNow('2026-03-10T21:30:00Z', SH, 'Europe/Vienna').shift.code, 'nacht'); // 22:30 → Nacht, gleicher Tag
});

test('aktuelle Übergabe und weitergegebene offene Punkte', () => {
  const list = [h('a', { day: '2026-03-09', shift: 'nacht', status: 'uebernommen' }), h('b'), h('c', { refId: 'w2' })];
  assert.equal(currentOf(list, 'arbeitsplatz', 'w1', '2026-03-10', 'frueh')?.id, 'b');
  assert.equal(currentOf(list, 'bereich', 'w1', '2026-03-10', 'frueh'), undefined);
  const items = [it('1', 'a', { open: true }), it('2', 'a'), it('3', 'a', { open: true, closedAt: 'x' }), it('4', 'c', { open: true }), it('5', 'a', { open: true, removed: true })];
  assert.deepEqual(carriedItems(list, items, list[1]).map((x) => x.id), ['1']);
});

test('Ampel-Vorschlag und Prüfregeln', () => {
  assert.equal(suggestTraffic([it('1', 'b', { kind: 'sicherheit', open: true })]), 'rot');
  assert.equal(suggestTraffic([it('1', 'b', { kind: 'stoerung', open: true })]), 'gelb');
  assert.equal(suggestTraffic([it('1', 'b', { kind: 'stoerung', open: true, closedAt: 'x' })]), 'gruen');
  assert.match(itemError({ kind: 'x', text: 'abc' }), /Art/);
  assert.match(itemError({ kind: 'info', text: ' ' }), /beschreiben/);
  assert.equal(itemError({ kind: 'info', text: '120 Teile' }), '');
  assert.match(submitError(h('b'), 'gelb', ''), /zusammenfassen/);
  assert.equal(submitError(h('b'), 'gruen', ''), '');
  assert.match(submitError(h('b', { status: 'uebergeben' }), 'gruen', ''), /schon/);
});

test('Übernahme durch andere Person, Ausnahme allein mit Begründung', () => {
  const x = h('b', { status: 'uebergeben', handedBy: 'Anna Muster', handedByUserId: 'u1', handedAt: '2026-03-10T13:50:00Z' });
  assert.match(takeError(h('b'), { id: 'u2', name: 'B' }, false, ''), /erst nach/);
  assert.equal(takeError(x, { id: 'u2', name: 'Bernd Beispiel' }, false, ''), '');
  assert.match(takeError(x, { id: 'u1', name: 'Anna Muster' }, false, ''), /andere Person/);
  assert.match(takeError(x, { id: 'u1', name: 'Anna Muster' }, true, 'kurz'), /Begründung/);
  assert.equal(takeError(x, { id: 'u1', name: 'Anna Muster' }, true, 'Spätschicht allein besetzt'), '');
  assert.match(takeError({ ...x, handedByUserId: undefined }, { name: 'Anna Muster' }, false, ''), /andere Person/);  // lokal: Name
  assert.match(takeError({ ...x, status: 'uebernommen' }, { id: 'u2', name: 'B' }, false, ''), /schon übernommen/);
  // AP 5i: zwei Werker am selben Tablet (gleiches Konto) sind verschiedene Personen, derselbe Werker bleibt dieselbe
  const tab = { ...x, handedByUserId: 'tab', handedByEmployeeId: 'e1' };
  assert.equal(takeError(tab, { id: 'tab', name: 'B. Zwei (Montage)', employeeId: 'e2' }, false, ''), '');
  assert.match(takeError(tab, { id: 'tab', name: 'A. Eins (Montage)', employeeId: 'e1' }, false, ''), /andere Person/);
  assert.match(takeError(tab, { id: 'u9', name: 'A. Eins (Montage)', employeeId: 'e1' }, false, ''), /andere Person/, 'eigenes Konto mit verknüpftem Profil');
  assert.equal(takeError(tab, { id: 'u9', name: 'Bernd Beispiel' }, false, ''), '', 'Konto ohne Profil ist eine andere Person');
  assert.deepEqual(waitingForTake([x, h('c'), { ...x, id: 'd', handedAt: '2026-03-10T05:50:00Z' }]).map((y) => y.id), ['d', 'b']);
});

test('offene Punkte schließen nur mit Notiz', () => {
  assert.match(closeError(it('1', 'a'), 'erledigt'), /offene/);
  assert.match(closeError(it('1', 'a', { open: true }), 'x'), /notieren/);
  assert.equal(closeError(it('1', 'a', { open: true }), 'Spanner getauscht'), '');
  assert.match(closeError(it('1', 'a', { open: true, closedAt: 'x' }), 'nochmal'), /schon/);
});
