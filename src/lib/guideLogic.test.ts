// Logik-Tests Bildanleitung (AP 5c) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cloneGuide, emptyGuide, guideBlockers, guideError, guideHints, moveStep, newGuideStep } from './guideLogic.ts';
import type { Bildanleitung } from '../types.ts';

const photo = { id: 'p1', name: 'a.jpg', type: 'image/jpeg', size: 10, sha256: 'a'.repeat(64) };
const g = (): Bildanleitung => ({ ...emptyGuide('Biegestation 1', 'w1'), psa: ['handschuhe'], steps: [
  { ...newGuideStep('s1', 'Teil einlegen'), photo, photoW: 800, photoH: 600, marks: [{ id: 'm', typ: 'pfeil', farbe: 'gelb', x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5 }] },
  { ...newGuideStep('s2', 'Spannen'), level: 'gefahr', hint: 'Quetschgefahr an der Spannbacke' },
  { ...newGuideStep('s3', 'Biegewinkel prüfen'), pictos: ['messen'] },
] });

test('Formale Prüfung wie in der Datenbank', () => {
  assert.equal(guideError(g()), null);
  const x = g(); x.steps[0].title = 'x'.repeat(61); assert.match(guideError(x)!, /Titel höchstens 60/);
  const y = g(); y.steps[1].pictos = ['achtung', 'strom', 'heiss', 'quetsch']; assert.match(guideError(y)!, /höchstens 3/);
  const z = g(); z.steps[2].id = 's1'; assert.match(guideError(z)!, /doppelt/);
  const m = g(); m.steps[0].marks[0].x2 = 1.2; assert.match(guideError(m)!, /außerhalb/);
  const p = g(); p.steps[0].photo = { ...photo, sha256: 'xyz' }; assert.match(guideError(p)!, /Prüfsumme/);
  const t = g(); t.steps = Array.from({ length: 41 }, (_, i) => newGuideStep('s' + i, 'Schritt')); assert.match(guideError(t)!, /40/);
});

test('Freigabe-Sperren: mindestens ein Schritt, Titel, Gefahr mit Hinweis', () => {
  assert.deepEqual(guideBlockers(g()), []);
  assert.ok(guideBlockers(emptyGuide()).includes('Die Anleitung hat noch keinen Schritt'));
  const x = g(); x.steps[1].hint = ''; x.steps[2].title = ' ';
  const b = guideBlockers(x);
  assert.ok(b.some((s) => s.includes('ohne Titel')) && b.some((s) => s.includes('Gefahr')));
  assert.deepEqual(guideBlockers(null), ['Die Bildanleitung fehlt']);
});

test('Hinweise gegen Textwüsten', () => {
  const h = guideHints(g());
  assert.ok(h.some((x) => x.step === 2 && x.text.startsWith('Kein Foto')));
  const x = g(); x.steps[0].title = 'Teil aus der Kiste nehmen und dann in die Vorrichtung einlegen';
  assert.ok(guideHints(x).some((y) => y.step === 1 && /Wörter|Handlungen/.test(y.text)));
  const n = g(); n.steps.forEach((s) => { s.pictos = []; }); assert.ok(guideHints(n).some((y) => y.text.startsWith('Kein Prüfschritt')));
});

test('Verschieben und Kopie für neue Revision', () => {
  const x = g();
  assert.deepEqual(moveStep(x.steps, 's2', -1).map((s) => s.id), ['s2', 's1', 's3']);
  assert.equal(moveStep(x.steps, 's1', -1), x.steps);
  const c = cloneGuide(x); c.steps[0].title = 'geändert';
  assert.equal(x.steps[0].title, 'Teil einlegen');
  assert.deepEqual(c.steps.map((s) => s.id), ['s1', 's2', 's3']);
});
