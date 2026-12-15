import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AI_ACTIONS } from './aiProxyLogic.ts';
import {
  AI_ACTIONS_EXEMPT, AI_ACTION_FEATURES, AI_FEATURES, FEATURE_CATALOG, NEVER_OFF_REASON, SWITCHABLE, aiActionFeatures, dependentsOf,
  featureOffMessage, featureOn, setFeatureError,
} from './featureLogic.ts';

const SQL = readFileSync(new URL('../../supabase/migrations/20261215120000_feature_flags.sql', import.meta.url), 'utf8');
const PERM = readFileSync(new URL('./perm.ts', import.meta.url), 'utf8');

/** feature_catalog() aus der Migration lesen: ('key', def, never_off, '{a,b}'::text[]) */
const sqlCatalog = [...SQL.matchAll(/\('([a-z0-9_]+)', (true|false), (true|false), '\{([a-z0-9_,]*)\}'::text\[\]\)/g)]
  .map((m) => ({ key: m[1], def: m[2] === 'true', neverOff: m[3] === 'true', requires: m[4] ? m[4].split(',') : [] }));

test('Katalog in TypeScript == feature_catalog() der Datenbank (Schlüssel, Standard, Nie-aus, Voraussetzungen, Reihenfolge)', () => {
  assert.equal(sqlCatalog.length, 42);
  assert.deepEqual(FEATURE_CATALOG.map((f) => ({ ...f })), sqlCatalog);
});

test('jeder Bereich der App ist im Katalog (schaltbar oder „nie aus“)', () => {
  const areaType = PERM.match(/export type Area = ([^;]+);/)![1];
  const areas = [...areaType.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
  assert.ok(areas.length >= 40);
  const keys = new Set(FEATURE_CATALOG.map((f) => f.key));
  for (const a of areas) assert.ok(keys.has(a), `Bereich ${a} fehlt im Katalog`);
  for (const f of FEATURE_CATALOG) if (!AI_FEATURES.includes(f.key)) assert.ok(areas.includes(f.key), `Katalogeintrag ${f.key} ist kein Bereich`);
});

test('Standard: alle Module an, KI-Schalter aus; Nie-aus-Bereiche haben eine Begründung', () => {
  for (const f of FEATURE_CATALOG) assert.equal(featureOn({}, f.key), !AI_FEATURES.includes(f.key), f.key);
  assert.deepEqual(FEATURE_CATALOG.filter((f) => f.neverOff).map((f) => f.key).sort(), Object.keys(NEVER_OFF_REASON).sort());
  assert.equal(SWITCHABLE.length, 42 - 5 - 2);
  assert.equal(featureOn(undefined, 'kosten'), true);
  assert.equal(featureOn(null, 'ai_asset_chat'), false);
});

test('featureOn: Wert gewinnt; „nie aus“ und unbekannte Schlüssel sind immer an', () => {
  assert.equal(featureOn({ kosten: false }, 'kosten'), false);
  assert.equal(featureOn({ ai_live_content: true }, 'ai_live_content'), true);
  assert.equal(featureOn({ verwaltung: false }, 'verwaltung'), true);
  assert.equal(featureOn({ x: false }, 'x'), true);
  assert.equal(featureOn({ kosten: 'nein' as unknown as boolean }, 'kosten'), true);
});

test('Voraussetzungen: Ausschalten mit aktiven Abhängigen und Einschalten ohne Voraussetzung werden abgelehnt', () => {
  const l = (k: string) => k;
  assert.deepEqual(dependentsOf('dokumente'), ['karten']);
  assert.match(setFeatureError({}, 'dokumente', false, l)!, /aktiv sind: karten/);
  assert.equal(setFeatureError({ karten: false }, 'dokumente', false, l), null);
  assert.match(setFeatureError({ dokumente: false }, 'karten', true, l)!, /braucht zuerst: dokumente/);
  assert.equal(setFeatureError({ dokumente: false }, 'karten', false, l), null);
  assert.match(setFeatureError({}, 'capa', false, l)!, /fehler.*kosten/);
  assert.match(setFeatureError({}, 'verwaltung', false, l)!, /nicht ausschalten/);
  assert.equal(setFeatureError({}, 'verwaltung', true, l), null);
  assert.equal(setFeatureError({}, 'gibtsnicht', true, l), 'Unbekannter Schalter');
  assert.match(setFeatureError({}, 'ai_asset_chat', true, l) ?? '', /^$/);   // Anlagen sind an → erlaubt
  assert.match(setFeatureError({ anlagen: false }, 'ai_asset_chat', true, l)!, /braucht zuerst: anlagen/);
  // keine Kreise: jede Voraussetzung ist ein Schlüssel des Katalogs
  const keys = new Set(FEATURE_CATALOG.map((f) => f.key));
  for (const f of FEATURE_CATALOG) for (const r of f.requires) { assert.ok(keys.has(r), `${f.key} → ${r}`); assert.ok(!FEATURE_CATALOG.find((x) => x.key === r)!.requires.includes(f.key), `Kreis ${f.key} ↔ ${r}`); }
});

test('jede KI-Aktion ist einem Modul zugeordnet oder ausdrücklich ausgenommen', () => {
  for (const a of AI_ACTIONS) assert.ok(a in AI_ACTION_FEATURES || AI_ACTIONS_EXEMPT.includes(a), `KI-Aktion ${a} ohne Modul-Zuordnung`);
  for (const a of Object.keys(AI_ACTION_FEATURES)) assert.ok(AI_ACTIONS.includes(a), `Zuordnung für unbekannte Aktion ${a}`);
  const keys = new Set(FEATURE_CATALOG.map((f) => f.key));
  for (const [a, ks] of Object.entries(AI_ACTION_FEATURES)) for (const k of ks) assert.ok(keys.has(k), `${a} → ${k}`);
  assert.deepEqual(aiActionFeatures('live_group'), ['live', 'ai_live_content']);
  assert.deepEqual(aiActionFeatures('ping'), []);
  assert.deepEqual(aiActionFeatures('unbekannt'), []);
});

test('Meldungen: KI-Schalter behalten ihre bisherigen Texte, Module die allgemeine', () => {
  assert.equal(featureOffMessage('kosten'), 'Dieses Modul ist für Ihre Firma nicht aktiviert.');
  assert.equal(featureOffMessage('ai_asset_chat'), 'Die Anlagen-KI ist für diese Firma nicht eingeschaltet.');
  assert.equal(featureOffMessage('ai_live_content'), 'Die Firma hat „KI darf Live-Inhalte auswerten“ nicht eingeschaltet.');
});
