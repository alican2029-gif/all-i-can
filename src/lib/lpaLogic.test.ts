import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChecklistItem, LpaAnswer } from '../types';
import { countResults, finishBlockers, fulfilment, judge, limitText } from './lpaLogic.ts';

const item = (p: Partial<ChecklistItem>): ChecklistItem => ({ id: 'a', text: 'Frage', hint: '', type: 'ok_nok', unit: '', min: null, max: null, layers: [1], picto: '', critical: false, photoOnNok: false, ...p });
const answer = (p: Partial<LpaAnswer>): LpaAnswer => ({ id: 'x', runId: 'r', itemId: 'a', result: 'ok', value: '', note: '', photoKey: null, fixedNow: false, measureId: null, answeredBy: 'M. Muster', answeredAt: '', ...p });
const torque = item({ type: 'zahl', unit: 'Nm', min: 10, max: 12 });

test('Messwert mit Grenzen entscheidet über das Ergebnis', () => {
  assert.equal(judge(torque, 'ok', '12,5').result, 'nok');
  assert.equal(judge(torque, 'nok', '11').result, 'ok');
  assert.equal(judge(torque, 'ok', 'zwölf').error, 'Bitte den Messwert als Zahl eingeben.');
  assert.deepEqual(judge(torque, 'na', '99'), { result: 'na', value: '', error: null });
});
test('Ja/Nein verwirft den Wert, Freitext braucht Text', () => {
  assert.equal(judge(item({}), 'ok', 'egal').value, '');
  assert.ok(judge(item({ type: 'text' }), 'ok', ' ').error);
});
test('Abschluss braucht alle Antworten, Notiz und verlangtes Foto', () => {
  const items = [item({}), item({ id: 'b', photoOnNok: true })];
  assert.deepEqual(finishBlockers(items, [answer({})]), ['Noch 1 Prüfpunkt(e) offen.']);
  assert.equal(finishBlockers(items, [answer({}), answer({ itemId: 'b', result: 'nok' })]).length, 2);
  assert.deepEqual(finishBlockers(items, [answer({}), answer({ itemId: 'b', result: 'nok', note: 'Haube fehlt', photoKey: 'k' })]), []);
});
test('Zählung, Erfüllungsgrad und Grenzen-Text', () => {
  assert.deepEqual(countResults([answer({}), answer({ result: 'nok' }), answer({ result: 'na' })]), { ok: 1, nok: 1, na: 1 });
  assert.equal(fulfilment({ okCount: 2, nokCount: 1 }), 67);
  assert.equal(fulfilment({ okCount: 0, nokCount: 0 }), null);
  assert.equal(limitText(torque), '10 … 12 Nm');
});
