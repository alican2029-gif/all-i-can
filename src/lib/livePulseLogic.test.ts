import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answersOk, cleanPulseQuestions, editQuestion, fromTemplate, pulseError, resultText, toAnswers, trendValues, unanswered, PULSE_ERRORS, PULSE_TEMPLATES, PULSE_TEXT_MAX } from './livePulseLogic.ts';
import type { PulseResult, PulseRound } from '../types';

const q = (text: string) => ({ text, low: 'nein', high: 'ja', templateKey: '' });

test('1 bis 5 Fragen, Text bis 120 Zeichen, Endbeschriftungen, keine Doppel', () => {
  assert.equal(pulseError([q('Alles gut?')]), '');
  assert.ok(pulseError([]));
  assert.ok(pulseError(Array.from({ length: 6 }, (_, i) => q(`Frage Nummer ${i}`))));
  assert.equal(pulseError([q('x'.repeat(PULSE_TEXT_MAX))]), '');
  assert.ok(pulseError([q('x'.repeat(PULSE_TEXT_MAX + 1))]) && pulseError([q('Wie?')]));
  assert.ok(pulseError([{ ...q('Alles gut?'), low: ' ' }]));
  assert.ok(pulseError([q('Alles gut?'), q(' alles  GUT? ')]));
});
test('Vorlage behält den Schlüssel nur ohne Änderung', () => {
  const t = fromTemplate('sicherheit');
  assert.equal(cleanPulseQuestions([t])[0].templateKey, 'sicherheit');
  assert.equal(editQuestion(t, { text: 'Anders gefragt' }).templateKey, '');
  assert.equal(editQuestion(t, { high: 'immer' }).templateKey, '');
});
test('Vorlagen stimmen mit der Datenbank überein', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261214180000_live_puls.sql', import.meta.url), 'utf8');
  for (const t of PULSE_TEMPLATES) assert.ok(sql.includes(`when '${t.key}' then '${t.text}'`), t.key);
  assert.equal((sql.match(/^ {4}when '[a-z]+' then '/gm) ?? []).length, PULSE_TEMPLATES.length);
});
test('Antworten: jede Frage gewählt, „Keine Angabe“ = null', () => {
  assert.equal(unanswered(['a', 'b', 'c'], { a: 3, b: null }), 1);
  assert.deepEqual(toAnswers(['a', 'b', 'c'], { a: 3, b: null, c: 5 }), [3, null, 5]);
  assert.ok(answersOk([1, null, 5]) && !answersOk([]) && !answersOk([0]) && !answersOk([6]) && !answersOk([2.5]) && !answersOk(['3']) && !answersOk([1, 2, 3, 4, 5, 1]));
});
test('Anzeige und Trend: nur ab 3, kleine Runden bleiben draußen', () => {
  const r = (shown: boolean, mean: number | null): PulseResult => ({ no: 1, text: 't', low: 'a', high: 'b', templateKey: 'material', n: shown ? 4 : null, shown, counts: shown ? [0, 0, 1, 2, 1] : null, mean, hash: 'h', intact: true });
  assert.equal(resultText(r(true, 4)), 'Ø 4,00 (n = 4)');
  assert.equal(resultText(r(false, null)), 'zu wenig Beteiligung');
  const round = (id: string, comparable: boolean, res: PulseResult) => ({ sessionId: id, closedAt: 'x', comparable, results: [res] }) as PulseRound;
  assert.deepEqual(trendValues([round('1', true, r(true, 4)), round('2', false, r(true, 1)), round('3', true, r(false, null))], 'material').map((x) => x.sessionId), ['1']);
  assert.equal(PULSE_ERRORS.schon[0], 409);
});
