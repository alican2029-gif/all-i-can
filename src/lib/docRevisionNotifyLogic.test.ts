// QMS-Ausbau Paket 1.1: Benachrichtigung bei neuer Dokument-Revision (gleiche Regeln wie notify_due_doc_revisions)
import assert from 'node:assert/strict';
import test from 'node:test';
import { docRevDedupe, docRevisionReminders, docRevMailStatus, docRevNoteOpen, type DocRevFact } from './docRevisionNotifyLogic.ts';

const T = '2026-12-18';
const fact = (p: Partial<DocRevFact> = {}): DocRevFact => ({ docId: 'd1', nr: 'AA-007', title: 'Maschine rüsten', rev: 3, validFrom: '2026-12-18', pendingUserIds: ['u1', 'u2'], ...p });

test('neue Fassung: Glocke (Art info, Bezug dokument, Link auf das Dokument) für alle, die noch bestätigen müssen', () => {
  const [r] = docRevisionReminders([fact()], T);
  assert.equal(r.kind, 'info'); assert.equal(r.refType, 'dokument'); assert.equal(r.refId, 'd1'); assert.equal(r.link, '/dokumente/d1');
  assert.equal(r.phase, 'neu'); assert.deepEqual(r.userIds, ['u1', 'u2']);
  assert.equal(r.dedupeKey, docRevDedupe('neu', 'd1', 3)); assert.equal(r.dedupeKey, 'dokrev:d1:3');
  assert.equal(r.title, 'Neue Fassung: AA-007 Maschine rüsten');
  assert.equal(r.body, 'Rev. 3 gilt seit 18.12.2026. Bitte lesen und bestätigen (Frist 01.01.2027).');
});

test('nur betroffene Lesepflichtige: wer bestätigt hat oder nicht lesen muss, ist nicht in der Liste; ohne Offene keine Meldung', () => {
  assert.equal(docRevisionReminders([fact({ pendingUserIds: [] })], T).length, 0);
  assert.deepEqual(docRevisionReminders([fact({ pendingUserIds: ['u2'] })], T)[0].userIds, ['u2']);
});

test('Glocke zur neuen Fassung löst nie eine Mail aus, die überfällige Lesebestätigung nur bei eingeschalteter Mail', () => {
  assert.equal(docRevMailStatus('neu', true), 'aus');
  assert.equal(docRevMailStatus('neu', false), 'aus');
  assert.equal(docRevMailStatus('frist', true), 'offen');
  assert.equal(docRevMailStatus('frist', false), 'aus');
});

test('Frist: 14 Tage nach „gültig ab“; am Fristtag noch Glocke, danach die Erinnerung (14 Tage lang)', () => {
  assert.equal(docRevisionReminders([fact({ validFrom: '2026-12-04' })], T)[0].phase, 'neu', 'Fristtag heute');
  const [late] = docRevisionReminders([fact({ validFrom: '2026-12-03' })], T);
  assert.equal(late.phase, 'frist'); assert.equal(late.dedupeKey, 'dokfrist:d1:3'); assert.match(late.title, /^Lesebestätigung überfällig: AA-007/);
  assert.match(late.body, /die Frist 17\.12\.2026 ist abgelaufen/);
  assert.equal(docRevisionReminders([fact({ validFrom: '2026-11-20' })], T)[0].phase, 'frist', 'Frist seit 14 Tagen abgelaufen: noch Erinnerung');
  assert.equal(docRevisionReminders([fact({ validFrom: '2026-11-19' })], T).length, 0, 'Frist seit mehr als 14 Tagen abgelaufen: keine Flut alter Fälle');
  assert.equal(docRevisionReminders([fact({ validFrom: null })], T).length, 0);
});

test('Anlass erledigt, wenn die Person bestätigt hat oder die Fassung nicht mehr gültig ist', () => {
  const facts = [fact({ pendingUserIds: ['u2'] })];
  assert.equal(docRevNoteOpen(facts, 'dokrev:d1:3', 'u2'), true);
  assert.equal(docRevNoteOpen(facts, 'dokfrist:d1:3', 'u2'), true);
  assert.equal(docRevNoteOpen(facts, 'dokrev:d1:3', 'u1'), false, 'u1 hat bestätigt');
  assert.equal(docRevNoteOpen(facts, 'dokrev:d1:2', 'u2'), false, 'alte Fassung ersetzt');
  assert.equal(docRevNoteOpen([], 'dokrev:d1:3', 'u2'), false);
});

test('Titel höchstens 120, Text höchstens 500 Zeichen; Monatswechsel rechnet richtig', () => {
  const [r] = docRevisionReminders([fact({ title: 'x'.repeat(300), validFrom: '2026-12-30' })], '2027-01-02');
  assert.ok(r.title.length <= 120 && r.body.length <= 500);
  assert.match(r.body, /Frist 13\.01\.2027/);
});
