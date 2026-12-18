import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIMPLE_MAX_ITEMS, isGroupOpen, isSimpleNav, navGroupsKey, parseGroupState, serializeGroupState, withActiveOpen } from './navGroupsLogic.ts';

const G = ['Überblick', 'Tagesgeschäft', 'System'];

test('Altbestand: „alle“ öffnet alles, „einfach“ und Unsinn ergeben den Standard', () => {
  assert.deepEqual(parseGroupState('alle', G), { Überblick: true, Tagesgeschäft: true, System: true });
  assert.deepEqual(parseGroupState('einfach', G), {});
  for (const bad of [null, undefined, '', '{kaputt', '[1]', '"x"', '5']) assert.deepEqual(parseGroupState(bad as string, G), {});
});

test('JSON: nur Boolean-Werte zählen, Speichern und Lesen sind rund', () => {
  assert.deepEqual(parseGroupState('{"System":false,"Überblick":"ja","Tagesgeschäft":true}', G), { System: false, Tagesgeschäft: true });
  const s = { System: true, Überblick: false };
  assert.deepEqual(parseGroupState(serializeGroupState(s), G), s);
});

test('Standard: offen, wenn aktive Seite oder Kernwerkzeug darin; gespeicherte Wahl hat Vorrang', () => {
  assert.equal(isGroupOpen({}, 'System', { hasActive: false, hasCore: false }), false);
  assert.equal(isGroupOpen({}, 'System', { hasActive: true, hasCore: false }), true);
  assert.equal(isGroupOpen({}, 'Überblick', { hasActive: false, hasCore: true }), true);
  assert.equal(isGroupOpen({ Überblick: false }, 'Überblick', { hasActive: false, hasCore: true }), false);
  assert.equal(isGroupOpen({ System: true }, 'System', { hasActive: false, hasCore: false }), true);
});

test('Gruppe der aktuellen Seite wird aufgeklappt, sonst bleibt der Zustand derselbe', () => {
  const s = { System: false, Überblick: true };
  assert.deepEqual(withActiveOpen(s, 'System'), { System: true, Überblick: true });
  assert.equal(withActiveOpen(s, 'Überblick'), s);
  assert.equal(withActiveOpen(s, 'Unbekannt'), s);
  assert.equal(withActiveOpen(s, undefined), s);
});

test('Schlüssel bleibt allican.nav.<Nutzer-ID> (je Nutzer getrennt)', () => {
  assert.equal(navGroupsKey('u1'), 'allican.nav.u1');
  assert.notEqual(navGroupsKey('u1'), navGroupsKey('u2'));
});

test('Einfache Rolle (höchstens 6 Menüpunkte): alle Gruppen standardmäßig offen, gespeicherte Wahl gilt trotzdem', () => {
  assert.equal(SIMPLE_MAX_ITEMS, 6);
  assert.equal(isSimpleNav(0), true);
  assert.equal(isSimpleNav(6), true);
  assert.equal(isSimpleNav(7), false);
  assert.equal(isGroupOpen({}, 'System', { hasActive: false, hasCore: false, simple: true }), true);
  assert.equal(isGroupOpen({}, 'System', { hasActive: false, hasCore: false, simple: false }), false);
  assert.equal(isGroupOpen({ System: false }, 'System', { hasActive: false, hasCore: false, simple: true }), false);
});
