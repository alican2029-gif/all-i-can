import test from 'node:test';
import assert from 'node:assert/strict';
import { UNASSIGNED, countByGroup, defectGroup, isAggregateGroup } from './paretoGroupLogic.ts';

const known = new Set(['GG', 'QL']);
const d = (productGroup?: string | null) => ({ productGroup });

test('leer, fehlend, null und nur Leerraum sind nicht zugeordnet', () => {
  for (const v of [undefined, null, '', ' ', '\t', '\n  ', ' '.trim()]) assert.equal(defectGroup(d(v), known), UNASSIGNED);
  assert.equal(defectGroup({}, known), UNASSIGNED);
  assert.equal(defectGroup(d(''), undefined), UNASSIGNED);
});

test('bestehende Gruppen bleiben unverändert (auch mit Leerraum drumherum)', () => {
  assert.equal(defectGroup(d('GG'), known), 'GG');
  assert.equal(defectGroup(d('  QL '), known), 'QL');
  assert.equal(defectGroup(d('GG')), 'GG');
});

test('unbekanntes Kürzel zählt mit Gruppenliste als nicht zugeordnet, ohne Liste nicht', () => {
  assert.equal(defectGroup(d('XX'), known), UNASSIGNED);
  assert.equal(defectGroup(d('XX')), 'XX');
  assert.equal(defectGroup(d('gg'), known), UNASSIGNED); // Kürzel sind groß geschrieben, keine stille Umdeutung
  assert.equal(defectGroup(d('GG'), new Set()), UNASSIGNED); // Firma ohne Produktgruppen
});

test('keine Doppelzählung: Summe aller Gruppen inkl. „Nicht zugeordnet“ = alle', () => {
  const list = [d('GG'), d('GG'), d('QL'), d(''), d(' '), d(undefined), d('XX'), d(null), d(' GG ')];
  const c = countByGroup(list, known);
  assert.deepEqual(c, { GG: 3, QL: 1, [UNASSIGNED]: 5 });
  assert.equal(Object.values(c).reduce((a, b) => a + b, 0), list.length);
  // jede Meldung passt zu genau einer Auswahl
  for (const x of list) assert.equal(['GG', 'QL', UNASSIGNED].filter((g) => defectGroup(x, known) === g).length, 1);
});

test('leere Liste und Firma ganz ohne Gruppen', () => {
  assert.deepEqual(countByGroup([], known), {});
  assert.deepEqual(countByGroup([d(''), d('GG')], new Set()), { [UNASSIGNED]: 2 });
});

test('Aggregat-Auswahlen haben kein Gruppenblatt', () => {
  assert.ok(isAggregateGroup('alle'));
  assert.ok(isAggregateGroup(UNASSIGNED));
  assert.ok(!isAggregateGroup('GG'));
  assert.ok(!isAggregateGroup(''));
});
