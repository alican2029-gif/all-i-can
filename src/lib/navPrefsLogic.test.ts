import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_NAV_PREFS, PIN_MIN_WIDTH, pinActive, OPACITY_MAX, OPACITY_MIN, clampOpacity, glassBlur, navPrefsKey, parseNavPrefs, serializeNavPrefs } from './navPrefsLogic.ts';

test('Standard: Glas-Sidebar, 82 %, eingeklappt', () => {
  assert.deepEqual(DEFAULT_NAV_PREFS, { style: 'glass', opacity: 82, collapsed: true, pinned: false });
  assert.deepEqual(parseNavPrefs(null), DEFAULT_NAV_PREFS);
  assert.deepEqual(parseNavPrefs(''), DEFAULT_NAV_PREFS);
});

test('Deckkraft wird auf 65–100 begrenzt', () => {
  assert.equal(clampOpacity(10), OPACITY_MIN);
  assert.equal(clampOpacity(64), OPACITY_MIN);
  assert.equal(clampOpacity(65), 65);
  assert.equal(clampOpacity(100), 100);
  assert.equal(clampOpacity(250), OPACITY_MAX);
  assert.equal(clampOpacity(77.6), 78);
  assert.equal(clampOpacity('90'), 90);
  for (const bad of [NaN, Infinity, 'abc', '', null, undefined, {}, []]) assert.equal(clampOpacity(bad), 82);
});

test('kaputte oder fremde Werte fallen je Feld auf den Standard', () => {
  assert.deepEqual(parseNavPrefs('{kaputt'), DEFAULT_NAV_PREFS);
  assert.deepEqual(parseNavPrefs('[1,2]'), DEFAULT_NAV_PREFS);
  assert.deepEqual(parseNavPrefs('{"style":"dunkel","opacity":"x","collapsed":"ja"}'), DEFAULT_NAV_PREFS);
  assert.deepEqual(parseNavPrefs('{"style":"classic","opacity":30,"collapsed":false}'), { style: 'classic', opacity: 65, collapsed: false, pinned: false });
});

test('Speichern und Lesen sind rund; Speichern begrenzt ebenfalls', () => {
  const p = { style: 'classic' as const, opacity: 90, collapsed: false, pinned: true };
  assert.deepEqual(parseNavPrefs(serializeNavPrefs(p)), p);
  assert.equal(JSON.parse(serializeNavPrefs({ ...p, opacity: 5 })).opacity, 65);
});

test('Schlüssel ist je Nutzer getrennt', () => {
  assert.notEqual(navPrefsKey('u1'), navPrefsKey('u2'));
  assert.equal(navPrefsKey('u1'), 'allican.navprefs.u1');
  assert.equal(navPrefsKey(undefined), 'allican.navprefs.');
});

test('Blur: stärker bei mehr Glas, bei 100 % aus, immer begrenzt', () => {
  assert.equal(glassBlur(100), 0);
  assert.ok(glassBlur(65) > glassBlur(82));
  assert.ok(glassBlur(82) > glassBlur(99));
  assert.equal(glassBlur(0), glassBlur(65));
  assert.ok(glassBlur(65) <= 24 && glassBlur(99) >= 10);
});

test('Anpinnen: Standard aus, kaputte Werte fallen zurück, Wahl bleibt gespeichert', () => {
  assert.equal(DEFAULT_NAV_PREFS.pinned, false);
  assert.equal(parseNavPrefs('{"pinned":"ja"}').pinned, false);
  assert.equal(parseNavPrefs('{"pinned":true}').pinned, true);
  assert.equal(JSON.parse(serializeNavPrefs({ ...DEFAULT_NAV_PREFS, pinned: true })).pinned, true);
});

test('Anpinnen greift nur im Glas-Stil und ab Breite xl; darunter bleibt die Wahl, wirkt aber nicht', () => {
  const pinned = { ...DEFAULT_NAV_PREFS, pinned: true };
  assert.equal(PIN_MIN_WIDTH, 1280);
  assert.equal(pinActive(pinned, 1280), true);
  assert.equal(pinActive(pinned, 1279), false);
  assert.equal(pinActive(pinned, 800), false);
  assert.equal(pinActive({ ...pinned, style: 'classic' }, 1600), false);
  assert.equal(pinActive(DEFAULT_NAV_PREFS, 1600), false);
  assert.equal(pinned.pinned, true);
});
