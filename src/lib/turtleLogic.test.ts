import assert from 'node:assert/strict';
import { test } from 'node:test';
import { capLines, splitList, turtleBoxes, turtleGaps, type TurtleData } from './turtleLogic.ts';

const empty: TurtleData = {
  input: '', output: '', kpi: '', owner: null, docs: [], assets: [], employees: { count: 0, teams: [], skillGaps: 0 },
  defects30: 0, openDefects: 0, openMeasures: 0, overdueMeasures: 0, lastAudit: null, risks: [],
};
const box = (d: TurtleData, key: string) => turtleBoxes(d).find((b) => b.key === key)!;

test('Freitext wird in Zeilen geteilt, Dezimalkommas bleiben', () => {
  assert.deepEqual(splitList('Auftrag, Zeichnung; Blech 1,5 mm\n').map((l) => l.text), ['Auftrag', 'Zeichnung', 'Blech 1,5 mm']);
  assert.deepEqual(splitList('  '), []);
});

test('leerer Prozess zeigt alle Lücken', () => {
  assert.equal(turtleGaps(turtleBoxes(empty)).length, 7);
});

test('vollständiger Prozess hat keine Lücken', () => {
  const full: TurtleData = {
    ...empty, input: 'Auftrag', output: 'Teil', kpi: 'Ausschuss ≤ 2 %', owner: { role: 'Fertigungsleitung', holder: 'M. Muster', deputy: '' },
    docs: [{ text: 'AA-001' }], assets: [{ text: 'AN-001' }], employees: { count: 1, teams: ['Montage'], skillGaps: 0 },
    risks: [{ text: 'klein', score: 2 }, { text: 'groß', score: 20 }],
  };
  assert.deepEqual(turtleGaps(turtleBoxes(full)), []);
  assert.deepEqual(box(full, 'risiken').lines.map((l) => l.text), ['groß', 'klein']);
  assert.equal(box(full, 'mitWem').lines.length, 3);
});

test('ohne Risiko-Recht keine Lücke, Überfälliges wird markiert', () => {
  assert.equal(box({ ...empty, risks: null }, 'risiken').gap, null);
  const k = box({ ...empty, openMeasures: 2, overdueMeasures: 1 }, 'kennzahlen').lines;
  assert.ok(k.some((l) => l.warn && l.text.includes('1 überfällig')));
});

test('lange Listen werden gekürzt', () => {
  const r = capLines(Array.from({ length: 9 }, (_, i) => ({ text: String(i) })));
  assert.equal(r.shown.length, 6);
  assert.equal(r.more, 3);
});
