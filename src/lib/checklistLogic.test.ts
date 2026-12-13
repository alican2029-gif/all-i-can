import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanItems, hasChanges, headError, itemsError, itemsForLayer, newItem, releaseBlockers, stateOf } from './checklistLogic.ts';
import type { Checklist, ChecklistItem, ChecklistVersion } from '../types';

const item = (id: string, p: Partial<ChecklistItem> = {}): ChecklistItem => ({ ...newItem(id, 'lpa'), text: `Frage ${id} in Ordnung?`, ...p });
const cl = (p: Partial<Checklist> = {}): Checklist => ({
  id: 'c1', nr: 'CL-001', kind: 'lpa', title: 'LPA Montage', description: '', processId: null, workplaceId: null, estMinutes: 5,
  draft: [item('a')], currentVersionId: null, currentVersion: 0, active: true, createdAt: '', createdBy: '', updatedAt: '', updatedBy: '', ...p,
});
const ver = (c: Checklist): ChecklistVersion => ({ id: 'v1', checklistId: c.id, version: 1, title: c.title, kind: c.kind, description: c.description, estMinutes: c.estMinutes, items: c.draft, note: '', releasedBy: '', releasedAt: '', hash: '' });

test('Prüfregeln der Punkte wie in der Datenbank', () => {
  assert.equal(itemsError([], 'lpa'), null);
  assert.equal(itemsError([item('a'), item('b')], 'lpa'), null);
  assert.match(itemsError([item('a'), item('a', { text: 'Andere Frage?' })], 'lpa')!, /Kennung/);
  assert.match(itemsError([item('a', { text: 'x' })], 'lpa')!, /3 bis 300/);
  assert.match(itemsError([item('a'), item('b', { text: 'FRAGE A IN ORDNUNG?' })], 'lpa')!, /doppelt/);
  assert.match(itemsError([item('a', { layers: [] })], 'lpa')!, /Layer/);
  assert.equal(itemsError([item('a', { layers: [] })], 'allgemein'), null);
  assert.match(itemsError([item('a', { min: 1 })], 'lpa')!, /nur bei Messwerten/);
  assert.match(itemsError([item('a', { type: 'zahl', min: 5, max: 1 })], 'lpa')!, /Untergrenze/);
});

test('cleanItems räumt Felder passend zum Typ auf', () => {
  const [a] = cleanItems([item('a', { text: '  Öl sauber?  ', min: 2, unit: 'mm', layers: [3, 1] })]);
  assert.deepEqual([a.text, a.min, a.unit, a.layers], ['Öl sauber?', null, '', [1, 3]]);
});

test('Kopfdaten', () => {
  assert.equal(headError(cl()), null);
  assert.match(headError(cl({ title: 'ab' }))!, /Titel/);
  assert.match(headError(cl({ estMinutes: 0 }))!, /Dauer/);
});

test('Freigabe: Sperren und Zustand', () => {
  const c = cl();
  assert.deepEqual(releaseBlockers(c, [], ''), []);
  assert.equal(stateOf(c, []), 'entwurf');
  assert.match(releaseBlockers(cl({ draft: [] }), [], '')[0], /Prüfpunkt/);
  const released = cl({ currentVersionId: 'v1', currentVersion: 1 });
  const versions = [ver(released)];
  assert.equal(hasChanges(released, versions), false);
  assert.equal(stateOf(released, versions), 'freigegeben');
  assert.match(releaseBlockers(released, versions, 'neu')[0], /Keine Änderung/);
  const changed = { ...released, draft: [...released.draft, item('b')] };
  assert.equal(stateOf(changed, versions), 'geaendert');
  assert.match(releaseBlockers(changed, versions, '')[0], /was sich geändert/);
  assert.deepEqual(releaseBlockers(changed, versions, 'Punkt ergänzt'), []);
  assert.equal(stateOf({ ...released, active: false }, versions), 'deaktiviert');
});

test('Fragen je Layer', () => {
  assert.deepEqual(itemsForLayer([item('a', { layers: [1] }), item('b', { layers: [1, 2] })], 2).map((i) => i.id), ['b']);
});
