import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_NAV_PREFS, PIN_MIN_WIDTH, SIDEBAR_ALPHA, pinActive, navPrefsKey, parseNavPrefs, serializeNavPrefs } from './navPrefsLogic.ts';

test('Standard: eingeklappt, nicht angepinnt', () => {
  assert.deepEqual(DEFAULT_NAV_PREFS, { collapsed: true, pinned: false });
  assert.deepEqual(parseNavPrefs(null), DEFAULT_NAV_PREFS);
  assert.deepEqual(parseNavPrefs(''), DEFAULT_NAV_PREFS);
});

test('kaputte oder fremde Werte fallen je Feld auf den Standard', () => {
  assert.deepEqual(parseNavPrefs('{kaputt'), DEFAULT_NAV_PREFS);
  assert.deepEqual(parseNavPrefs('[1,2]'), DEFAULT_NAV_PREFS);
  assert.deepEqual(parseNavPrefs('{"collapsed":"ja","pinned":1}'), DEFAULT_NAV_PREFS);
});

test('Alte Werte (Stil klassisch, Deckkraft) werden ignoriert, nur Einklappen und Anpinnen zählen', () => {
  assert.deepEqual(parseNavPrefs('{"style":"classic","opacity":30,"collapsed":false}'), { collapsed: false, pinned: false });
  assert.equal(serializeNavPrefs({ collapsed: false, pinned: true }), '{"collapsed":false,"pinned":true}');
});

test('Speichern und Lesen sind rund', () => {
  const p = { collapsed: false, pinned: true };
  assert.deepEqual(parseNavPrefs(serializeNavPrefs(p)), p);
});

test('Schlüssel ist je Nutzer getrennt', () => {
  assert.notEqual(navPrefsKey('u1'), navPrefsKey('u2'));
  assert.equal(navPrefsKey('u1'), 'allican.navprefs.u1');
  assert.equal(navPrefsKey(undefined), 'allican.navprefs.');
});

test('Die Seitenleiste ist fast deckend (Lesbarkeit)', () => {
  assert.ok(SIDEBAR_ALPHA >= 0.95 && SIDEBAR_ALPHA <= 1);
});

test('Anpinnen greift erst ab Breite xl; darunter bleibt die Wahl, wirkt aber nicht', () => {
  const pinned = { ...DEFAULT_NAV_PREFS, pinned: true };
  assert.equal(PIN_MIN_WIDTH, 1280);
  assert.equal(pinActive(pinned, 1280), true);
  assert.equal(pinActive(pinned, 1279), false);
  assert.equal(pinActive(DEFAULT_NAV_PREFS, 1600), false);
  assert.equal(pinned.pinned, true);
});
