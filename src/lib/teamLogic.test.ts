import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TeamPost } from '../types';
import { freshCount, namesPerson, sortPosts, teamPostError, type TeamDraft } from './teamLogic.ts';

const people = [{ firstName: 'Berta', lastName: 'Beispiel' }];
const d: TeamDraft = { kind: 'erfolg', title: 'Rüstzeit halbiert', body: '', team: 'Montage', date: '2026-12-13' };
const err = (p: Partial<TeamDraft>) => teamPostError({ ...d, ...p }, ['Montage'], people, '2026-12-13');

test('nur Teams, keine Personennamen', () => {
  assert.equal(err({}), null);
  assert.match(err({ team: 'Berta Beispiel' })!, /nur Teams/);
  assert.match(err({ title: 'Danke, Berta Beispiel!' })!, /Personennamen/);
  assert.match(err({ body: 'Super (B. Beispiel).' })!, /Personennamen/);
  assert.equal(namesPerson('Ein gutes Beispiel für alle', people), false);
});

test('Titel, Datum', () => {
  assert.match(err({ title: 'ab' })!, /Titel/);
  assert.match(err({ date: '2026-12-14' })!, /Zukunft/);
});

test('Sortierung, Ausgeblendetes, neue Beiträge', () => {
  const p = (x: Partial<TeamPost>): TeamPost => ({ id: 'a', kind: 'erfolg', title: 't', body: '', team: 'Montage', date: '2026-12-01', hidden: false, hiddenReason: '', createdAt: '', createdBy: '', ...x });
  const list = [p({ id: 'alt', date: '2026-10-01' }), p({ id: 'neu' }), p({ id: 'weg', hidden: true })];
  assert.deepEqual(sortPosts(list).map((x) => x.id), ['neu', 'alt']);
  assert.equal(sortPosts(list, true).length, 3);
  assert.equal(freshCount(list, '2026-12-13'), 1);
});
