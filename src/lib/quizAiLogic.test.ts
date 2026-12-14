import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAFT_QUESTIONS, checkQuizDraft, guideQuizContext, ruleQuiz } from './quizAiLogic.ts';
import { quizError } from './liveQuizLogic.ts';

const step = (title: string, hint = '', level: 'info' | 'achtung' | 'gefahr' = 'info') => ({ id: title, title, hint, level, pictos: [], photo: null, photoW: 0, photoH: 0, marks: [], confirm: false });
const guide = { psa: ['brille' as const], steps: [step('Teil einlegen', 'Anschlag bis zum Ende'), step('Haube schließen', 'Finger weg von der Kante', 'gefahr'), step('Start drücken'), step('Teil entnehmen', 'Teil ist heiß', 'achtung')] };
const seq = () => { let i = 0; return () => ((i = (i * 7 + 3) % 11) / 11); };

test('an die KI geht nur Text der Anleitung', () => {
  const c = guideQuizContext('Presse bedienen', guide);
  assert.deepEqual(Object.keys(c), ['titel', 'schutzausruestung', 'schritte']);
  assert.deepEqual(c.schutzausruestung, ['Schutzbrille']);
  assert.deepEqual(Object.keys(c.schritte[0]), ['nr', 'titel', 'hinweis', 'stufe']);
});

test('richtige Antwort wird gemischt und bleibt richtig', () => {
  const raw = { questions: [{ text: 'Was ist zuerst zu tun?', right: 'Teil einlegen', wrong: ['Start drücken', 'Haube öffnen', 'Pause machen'] }] };
  const places = new Set<number>();
  for (let i = 0; i < 200; i++) {
    const q = checkQuizDraft(raw).questions[0];
    assert.equal(q.options[q.correct - 1], 'Teil einlegen');
    places.add(q.correct);
  }
  assert.deepEqual([...places].sort(), [1, 2, 3, 4]);
});

test('doppelte und unbrauchbare Fragen und Antworten werden verworfen', () => {
  const d = checkQuizDraft({ questions: [
    { text: 'Was ist zu tun?', right: 'Halten', wrong: ['halten!', 'Loslassen', 'Loslassen'] },
    { text: 'was ist zu tun', right: 'A', wrong: ['B'] },
    { text: 'Nur eine Antwort?', right: 'Ja', wrong: ['ja'] },
    { text: 'Ohne richtige Antwort?', wrong: ['B'] },
    { text: 'Zu lange Antwort?', right: 'x'.repeat(121), wrong: ['B'] },
    { text: 'Alte Schreibweise?', options: ['eins', 'zwei'], correct: 2 },
  ] });
  assert.equal(d.dropped, 4);
  assert.deepEqual(d.questions.map((q) => q.text), ['Was ist zu tun?', 'Alte Schreibweise?']);
  assert.equal(d.questions[0].options.length, 2);
  assert.equal(d.questions[1].options[d.questions[1].correct - 1], 'zwei');
  assert.equal(quizError(d.questions), '');
});

test('Unsinn ergibt einen leeren Entwurf, mehr als fünf werden gekürzt', () => {
  for (const x of [null, 'text', {}, { questions: 'x' }, { questions: [null, 5] }]) assert.equal(checkQuizDraft(x).questions.length, 0);
  const many = Array.from({ length: 9 }, (_, i) => ({ text: `Frage Nummer ${i}?`, right: 'a', wrong: ['b'] }));
  assert.equal(checkQuizDraft({ questions: many }).questions.length, DRAFT_QUESTIONS);
});

test('Regel-Fallback liefert gültige Fragen nur aus der Anleitung', () => {
  const d = ruleQuiz(guideQuizContext('Presse bedienen', guide), seq());
  assert.equal(d.questions.length, DRAFT_QUESTIONS);
  assert.equal(quizError(d.questions), '');
  assert.equal(d.questions[0].options[d.questions[0].correct - 1], 'Schutzbrille');
  assert.equal(ruleQuiz(guideQuizContext('Leer', { psa: [], steps: [step('Nur ein Schritt')] })).questions.length, 0);
});
