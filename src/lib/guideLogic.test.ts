// Logik-Tests Bildanleitung (AP 5c) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkGuideDraft, cloneGuide, emptyGuide, guideBlockers, guideError, guideHints, moveStep, newGuideStep, ruleGuideSteps } from './guideLogic.ts';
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

test('Entwurf aus Text: Aufzählung, Sätze, Piktogramme, Stufen', () => {
  const a = ruleGuideSteps('1. Schutzhandschuhe anziehen\n2. Teil in die Vorrichtung einlegen\n3. Achtung: Quetschgefahr beim Spannen, Hände weg vom Spanner\n4. Schraube mit 25 Nm anziehen\n5. Biegewinkel mit Lehre prüfen');
  assert.equal(a.length, 5);
  assert.deepEqual(a[0].pictos, ['handschuhe']);
  assert.equal(a[2].level, 'achtung');
  assert.ok(a[2].pictos.includes('quetsch'));
  assert.ok(a[3].pictos.includes('drehmoment'));
  assert.ok(a[4].pictos.includes('messen') && a[4].pictos.includes('sicht'));
  assert.equal(a[1].title, 'Teil in die Vorrichtung einlegen');
  const b = ruleGuideSteps('Maschine ausschalten. Gefahr durch heiße Werkzeuge, erst abkühlen lassen. Werkzeug wechseln.');
  assert.equal(b.length, 3);
  assert.equal(b[1].level, 'gefahr');
  assert.ok(b[1].hint.length > 0 && b[1].pictos.includes('heiss'));
  assert.deepEqual(ruleGuideSteps('  '), []);
  const c = ruleGuideSteps('Achtung: Teil nur mit Handschuhen entnehmen, scharfe Kanten\nFertig');
  assert.equal(c[0].title, 'Teil nur mit Handschuhen entnehmen, scharfe Kanten');
  assert.equal(c[0].hint, 'Vorsicht');
});

test('KI-Antwort prüfen: ungültige Felder fallen weg', () => {
  const r = checkGuideDraft({ steps: [{ title: 'Teil einlegen', level: 'gefahr', pictos: ['quetsch', 'gibtsnicht', 'quetsch'], hint: 'x' }, { title: 'x' }, 'Unsinn'] });
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].pictos, ['quetsch']);
  assert.equal(r[0].level, 'gefahr');
});
