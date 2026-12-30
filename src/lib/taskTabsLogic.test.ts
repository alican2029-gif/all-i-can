import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAB_BUCKETS, activeFilters, defaultTab, tabCounts, tabOfBucket } from './taskTabsLogic.ts';
import type { Bucket } from './tasks.ts';

const ALL: Bucket[] = ['ueberfaellig', 'heute', 'woche', 'spaeter', 'ohne', 'erledigt'];

test('jede Gruppe gehört zu genau einem Reiter, keine Aufgabe geht verloren', () => {
  for (const b of ALL) {
    const tabs = Object.entries(TAB_BUCKETS).filter(([, bs]) => bs.includes(b)).map(([t]) => t);
    assert.equal(tabs.length, 1, b);
    assert.equal(tabs[0], tabOfBucket(b));
  }
});

test('Zählung: überfällig und heute zusammen, ohne Frist bei später', () => {
  const c = tabCounts(['ueberfaellig', 'ueberfaellig', 'heute', 'woche', 'ohne', 'spaeter', 'erledigt']);
  assert.deepEqual(c, { jetzt: 3, woche: 1, spaeter: 2, erledigt: 1 });
  assert.equal(Object.values(c).reduce((a, b) => a + b, 0), 7);
});

test('Start-Reiter: der erste mit Inhalt, sonst „jetzt“', () => {
  assert.equal(defaultTab({ jetzt: 2, woche: 1, spaeter: 0, erledigt: 0 }), 'jetzt');
  assert.equal(defaultTab({ jetzt: 0, woche: 4, spaeter: 1, erledigt: 0 }), 'woche');
  assert.equal(defaultTab({ jetzt: 0, woche: 0, spaeter: 3, erledigt: 0 }), 'spaeter');
  assert.equal(defaultTab({ jetzt: 0, woche: 0, spaeter: 0, erledigt: 5 }), 'jetzt');
});

test('Filterzähler', () => {
  assert.equal(activeFilters({ src: '', showDone: false, otherPerson: false }), 0);
  assert.equal(activeFilters({ src: 'Audit', showDone: true, otherPerson: true }), 3);
});
