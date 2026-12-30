// Logik-Tests Stufe B2b: rollenabhängige Startseite
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockedOpen, calmText, peekDraft, qmJumps, showFirstSteps, startModeOf, toCompleteCount } from './startRoleLogic.ts';

test('Modus je Rolle', () => {
  assert.equal(startModeOf('melder'), 'melder');
  assert.equal(startModeOf('bearbeiter'), 'qm');
  assert.equal(startModeOf('leitung'), 'qm');
  assert.equal(startModeOf('leser'), 'leser');
});
test('QM-Sprünge: nur Offenes, feste Reihenfolge, Ziele direkt in die gefilterte Liste', () => {
  const all = { aufgaben: true, fehler: true };
  assert.deepEqual(qmJumps({ overdue: 0, today: 0, blocked: 0, toComplete: 0 }, all), []);
  const j = qmJumps({ overdue: 2, today: 3, blocked: 1, toComplete: 4 }, all);
  assert.deepEqual(j.map((x) => x.key), ['overdue', 'blocked', 'complete', 'today']);
  assert.deepEqual(j.map((x) => x.to), ['/aufgaben', '/fehler/gesperrt', '/fehler/ergaenzen', '/aufgaben']);
  assert.equal(j[1].label, 'Sperrteil offen');
  assert.equal(j[0].label, 'überfällige Aufgaben');
  assert.equal(qmJumps({ overdue: 1, today: 0, blocked: 0, toComplete: 0 }, all)[0].label, 'überfällige Aufgabe');
  assert.deepEqual(qmJumps({ overdue: 2, today: 3, blocked: 1, toComplete: 4 }, { aufgaben: false, fehler: true }).map((x) => x.key), ['blocked', 'complete']);
  assert.deepEqual(qmJumps({ overdue: 2, today: 3, blocked: 1, toComplete: 4 }, { aufgaben: false, fehler: false }), []);
});
test('Sperrteile und Schnellmeldungen zählen nur Offenes', () => {
  const d = (o: object) => ({ blocked: false, status: 'offen' as const, article: 'A', batch: 'B', errorType: 'Kratzer', ...o });
  assert.equal(blockedOpen([d({ blocked: true }), d({ blocked: true, status: 'freigegeben' }), d({})]), 1);
  assert.equal(toCompleteCount([d({}), d({ article: '' }), d({ batch: ' ' }), d({ article: '', status: 'freigegeben' })], () => false), 2);
});
test('Leerzustand (0 Datensätze) und ruhiger Normalfall ohne Coaching', () => {
  assert.match(calmText({ empty: true, canReport: true }), /Noch keine Fehlermeldung.*Fehler melden/);
  assert.equal(calmText({ empty: true, canReport: false }), 'Noch keine Fehlermeldung erfasst.');
  assert.match(calmText({ empty: false, canReport: true }), /^Nichts Fälliges/);
  for (const t of [calmText({ empty: true, canReport: true }), calmText({ empty: false, canReport: true })]) assert.doesNotMatch(t, /stark|Tipp|super|toll/i);
});
test('Entwurf lesen: gültig, abgelaufen, fremdes Format, defekt', () => {
  const ok = JSON.stringify({ v: 1, savedAt: 1000, id: 'x', fields: { a: 1 }, photos: ['p', 'q'] });
  assert.deepEqual(peekDraft(ok, 2000, 5000, 1), { savedAt: 1000, photos: 2 });
  assert.equal(peekDraft(ok, 10_000, 5000, 1), null, 'abgelaufen');
  assert.equal(peekDraft(ok, 2000, 5000, 2), null, 'andere Version');
  assert.equal(peekDraft('{kaputt', 0, 1, 1), null);
  assert.equal(peekDraft(null, 0, 1, 1), null);
});

test('„Neu hier?“ nur für QM und Leser, nie für reine Melder', () => {
  assert.equal(showFirstSteps('melder'), false);
  assert.equal(showFirstSteps('qm'), true);
  assert.equal(showFirstSteps('leser'), true);
});
