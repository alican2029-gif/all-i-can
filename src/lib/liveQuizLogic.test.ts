import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evidenceHints, evidenceRequired, finishedAttempts, reasonOk, cleanQuestions, emptyQuestion, optionLetter, percent, quizError, resultLine, thresholdOk } from './liveQuizLogic.ts';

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

const att = (phase: 'ergebnis' | 'abgebrochen') => ({ sessionId: phase, nr: 'L', attempt: 1, phase, threshold: 80, participants: 3, result: phase === 'ergebnis' ? ({} as never) : null, resultHash: null, intact: true });

test('Nachweis: abgebrochen zählt nie, Pflicht erst ab 3 Anwesenden', () => {
  assert.equal(finishedAttempts([att('abgebrochen'), att('ergebnis')]).length, 1);
  assert.ok(evidenceRequired([att('ergebnis')], 3));
  assert.ok(!evidenceRequired([att('ergebnis')], 2));
  assert.ok(!evidenceRequired([att('abgebrochen')], 9));
  assert.ok(reasonOk('Praktische Vorführung') && !reasonOk('   kurz    ') && !reasonOk('x'.repeat(501)));
});
test('Hinweise: einzelne unter Ziel, geringe Beteiligung, mehr Teilnahmen, neuerer Versuch', () => {
  const r = { passed: true, personsPassed: 4, participants: 5, threshold: 80 };
  assert.deepEqual(evidenceHints(r, 5), ['Zielquote erreicht, aber 1 von 5 Teilnehmenden liegt einzeln unter 80 %.']);
  assert.match(evidenceHints({ ...r, personsPassed: 3, participants: 3 }, 5)[0], /nur 3 von 5/);
  assert.equal(evidenceHints({ ...r, personsPassed: 7, participants: 7 }, 10).length, 0);   // genau 70 % ist in Ordnung
  assert.match(evidenceHints({ ...r, personsPassed: 5 }, 4)[0], /Mehr Quiz-Teilnahmen/);
  assert.match(evidenceHints({ ...r, passed: false, personsPassed: 5 }, 5, true)[0], /neueren/);
});
