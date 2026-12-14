import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answeredQuestions, openQuestions, questionLength, questionOk, takeoverDraft, votesText, QA_ERRORS, QUESTION_MAX, REDACTED_TEXT } from './liveQaLogic.ts';
import type { QaQuestion } from '../types';

const q = (id: string, status: QaQuestion['status'], votes: number): QaQuestion => ({ id, text: id, status, votes });

test('Länge nach Bereinigen, 5 bis 350 Zeichen', () => {
  assert.equal(questionLength('  Wo \n\t ist  es? '), 'Wo ist es?'.length);
  assert.ok(!questionOk('Wie?') && questionOk('Warum') && questionOk('x'.repeat(QUESTION_MAX)) && !questionOk('x'.repeat(QUESTION_MAX + 1)));
  assert.equal(questionLength('👍👍'), 2);
});
test('Sortierung: Stimmen absteigend, Gleichstand in Server-Reihenfolge, beantwortete getrennt', () => {
  const list = [q('a', 'offen', 1), q('b', 'offen', 3), q('c', 'offen', 1), q('d', 'beantwortet', 9)];
  assert.deepEqual(openQuestions(list).map((x) => x.id), ['b', 'a', 'c']);
  assert.deepEqual(answeredQuestions(list).map((x) => x.id), ['d']);
});
test('Entwurf für die Maßnahme und Meldungen', () => {
  assert.equal(takeoverDraft('Wann kommt die neue Leiter?'), 'Q&A: Wann kommt die neue Leiter?');
  assert.equal(takeoverDraft('x'.repeat(500)).length, 400);
  assert.equal(votesText(1) + ' / ' + votesText(2), '1 Stimme / 2 Stimmen');
  assert.equal(QA_ERRORS.pause[0], 429);
  assert.ok(REDACTED_TEXT.length >= 5 && REDACTED_TEXT.length <= QUESTION_MAX);
});
