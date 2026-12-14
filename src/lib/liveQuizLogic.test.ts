import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanQuestions, emptyQuestion, optionLetter, percent, quizError, resultLine, thresholdOk } from './liveQuizLogic.ts';

const q = (over: object = {}) => ({ text: 'Wo ist der Sammelplatz?', options: ['Hof', 'Lager'], correct: 1, ...over });

test('gültiger Entwurf, leere Zeilen zählen nicht', () => {
  assert.equal(quizError([q(), emptyQuestion()]), '');
  assert.equal(cleanQuestions([q({ text: '  Wo   ist\nes? ' }), emptyQuestion()])[0].text, 'Wo ist es?');
});
test('Fehlerfälle wie in der Datenbank', () => {
  assert.match(quizError([emptyQuestion()]), /Mindestens eine/);
  assert.match(quizError(Array.from({ length: 21 }, () => q())), /Höchstens 20/);
  assert.match(quizError([q({ text: 'Wie?' })]), /5 bis 300/);
  assert.match(quizError([q({ options: ['Hof'] })]), /2 bis 4/);
  assert.match(quizError([q({ options: ['Hof', ' '] })]), /2 bis 4/);
  assert.match(quizError([q({ options: ['Hof', 'hof'] })]), /doppelt/);
  assert.match(quizError([q({ correct: 0 })]), /richtige Antwort/);
  assert.match(quizError([q({ correct: 3 })]), /richtige Antwort/);
});
test('Zielquote und Anzeige', () => {
  assert.ok(thresholdOk(50) && thresholdOk(100) && !thresholdOk(49) && !thresholdOk(101) && !thresholdOk(80.5));
  assert.equal(percent(66.6), '66,6 %');
  assert.equal(optionLetter(0) + optionLetter(3), 'AD');
  assert.equal(resultLine({ rate: 66.6, threshold: 80, passed: false, personsPassed: 1, participants: 3 }), '66,6 % – Ziel 80 % verfehlt, 1 von 3 einzeln ≥ 80 %');
});
