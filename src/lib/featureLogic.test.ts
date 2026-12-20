import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AI_ACTIONS } from './aiProxyLogic.ts';
import {
  AI_ACTIONS_EXEMPT, AI_ACTION_FEATURES, AI_FEATURES, FEATURE_CATALOG, NEVER_OFF_REASON, QMS_KERN_FLAGS, QMS_KERN_OFF, SWITCHABLE, aiActionFeatures, dependentsOf,
  featureDef, featureOffMessage, featureOn, flagsFromRpc, isQmsKern, setFeatureError, skipLiveLoad,
} from './featureLogic.ts';

// Der Katalog wird in der letzten Migration neu definiert, die feature_catalog() anlegt
const SQL = readFileSync(new URL('../../supabase/migrations/20261220100000_abteilungs_erstpruefung.sql', import.meta.url), 'utf8');
const PERM = readFileSync(new URL('./perm.ts', import.meta.url), 'utf8');

/** feature_catalog() aus der Migration lesen: ('key', def, never_off, '{a,b}'::text[]) */
const sqlCatalog = [...SQL.matchAll(/\('([a-z0-9_]+)', (true|false), (true|false), '\{([a-z0-9_,]*)\}'::text\[\]\)/g)]
  .map((m) => ({ key: m[1], def: m[2] === 'true', neverOff: m[3] === 'true', requires: m[4] ? m[4].split(',') : [] }));

test('Katalog in TypeScript == feature_catalog() der Datenbank (Schlüssel, Standard, Nie-aus, Voraussetzungen, Reihenfolge)', () => {
  assert.equal(sqlCatalog.length, 45);
  assert.deepEqual(FEATURE_CATALOG.map((f) => ({ ...f })), sqlCatalog);
});

test('jeder Bereich der App ist im Katalog (schaltbar oder „nie aus“)', () => {
  const areaType = PERM.match(/export type Area = ([^;]+);/)![1];
  const areas = [...areaType.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
  assert.ok(areas.length >= 40);
  const keys = new Set(FEATURE_CATALOG.map((f) => f.key));
  for (const a of areas) assert.ok(keys.has(a), `Bereich ${a} fehlt im Katalog`);
  for (const f of FEATURE_CATALOG) if (!AI_FEATURES.includes(f.key) && f.key !== 'erstpruefung') assert.ok(areas.includes(f.key), `Katalogeintrag ${f.key} ist kein Bereich`);
});

test('Standard: alle Module an, KI-Schalter aus; Nie-aus-Bereiche haben eine Begründung', () => {
  for (const f of FEATURE_CATALOG) assert.equal(featureOn({}, f.key), !AI_FEATURES.includes(f.key) && f.key !== 'erstpruefung', f.key);   // Abteilungs-Erstprüfung (Paket 5.3a): Standard AUS für alle Firmen   // Katalogstandard = bisheriges Verhalten (auch pruef_lager)
  assert.deepEqual(FEATURE_CATALOG.filter((f) => f.neverOff).map((f) => f.key).sort(), Object.keys(NEVER_OFF_REASON).sort());
  assert.equal(SWITCHABLE.length, 45 - 5 - 2);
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

test('Startprofil „QMS-Kern“: genau 6 Bereiche geparkt, KI aus, alles andere an', () => {
  assert.deepEqual([...QMS_KERN_OFF].sort(), ['anlagen', 'lehrlinge', 'live', 'pruef_lager', 'team', 'uebergabe']);
  const keys = new Set(FEATURE_CATALOG.map((f) => f.key));
  for (const k of QMS_KERN_OFF) assert.ok(keys.has(k), k);
  for (const f of FEATURE_CATALOG) {
    if (f.neverOff) continue;
    if (f.key === 'erstpruefung') { assert.equal(featureOn(QMS_KERN_FLAGS, f.key), false, 'Erstprüfung bleibt im Profil aus'); continue; }
    const want = AI_FEATURES.includes(f.key) ? false : !QMS_KERN_OFF.includes(f.key);
    assert.equal(featureOn(QMS_KERN_FLAGS, f.key), AI_FEATURES.includes(f.key) ? false : want, f.key);
  }
  // Kern-Module bleiben an, auch die Wareneingangsprüfung samt Regeln und Maßprotokoll
  for (const k of ['pruef', 'pruefregeln', 'mass', 'projekte', 'fmea', 'kosten', 'sfm', 'fsk', 'lpa', 'karten', 'audit', 'managementbewertung']) assert.equal(featureOn(QMS_KERN_FLAGS, k), true, k);
  assert.equal(isQmsKern(QMS_KERN_FLAGS), true);
  assert.equal(isQmsKern({}), false);
  assert.equal(isQmsKern({ ...QMS_KERN_FLAGS, live: true }), false);
});

test('Profil lässt sich Schritt für Schritt anwenden und zurücknehmen, ohne Abhängigkeiten zu verletzen', () => {
  const l = (k: string) => k;
  let f: Record<string, boolean> = {};
  for (const k of QMS_KERN_OFF) { assert.equal(setFeatureError(f, k, false, l), null, `aus ${k}`); f = { ...f, [k]: false }; }
  assert.equal(isQmsKern(f), true);
  for (const k of [...QMS_KERN_OFF].reverse()) { assert.equal(setFeatureError(f, k, true, l), null, `an ${k}`); f = { ...f, [k]: true }; }
  assert.equal(isQmsKern(f), false);
});

test('pruef_lager: braucht das Prüf-Routing; ohne Wareneingangsprüfung nicht einschaltbar, mit ausgeschaltetem Lager bleibt die Prüfung an', () => {
  assert.deepEqual(featureDef('pruef_lager')!.requires, ['pruef']);
  assert.deepEqual(dependentsOf('pruef'), ['pruef_lager', 'zeugnis']);
  assert.match(setFeatureError({ pruef: false, pruef_lager: false }, 'pruef_lager', true, (k) => k)!, /braucht zuerst: pruef/);
  assert.match(setFeatureError({}, 'pruef', false, (k) => k)!, /pruef_lager/);
  assert.match(setFeatureError({}, 'lieferanten', false, (k) => k)!, /zeugnis/);
  assert.deepEqual(featureDef('zeugnis')!.requires, ['pruef', 'lieferanten']);
  assert.equal(featureOn(QMS_KERN_FLAGS, 'zeugnis'), true);
  assert.equal(setFeatureError({ pruef_lager: false, zeugnis: false }, 'pruef', false, (k) => k), null);
  assert.equal(featureOn(QMS_KERN_FLAGS, 'pruef'), true);
  assert.equal(featureOn(QMS_KERN_FLAGS, 'pruef_lager'), false);
});

test('403 beim Start: Live-Sitzungen werden bei ausgeschaltetem Modul „live“ nicht abgefragt', () => {
  assert.equal(skipLiveLoad({ live: false }), true);
  assert.equal(skipLiveLoad(QMS_KERN_FLAGS), true, 'Startprofil QMS-Kern parkt Live');
  assert.equal(skipLiveLoad({ live: true }), false);
  assert.equal(skipLiveLoad({ team: false }), false, 'Standard: Live an');
  assert.equal(skipLiveLoad({}), false);
  assert.equal(skipLiveLoad(undefined), false, 'Schalter nicht lesbar: normal laden, nicht stillschweigend leeren');
});
test('feature_flags_get: nur echte Schalter, alles andere fällt auf den Standard', () => {
  assert.deepEqual(flagsFromRpc({ live: false, team: true, x: 'ja', y: 1, z: null }), { live: false, team: true });
  assert.equal(flagsFromRpc(null), undefined);
  assert.equal(flagsFromRpc([true]), undefined);
  assert.equal(flagsFromRpc('x'), undefined);
});
test('Geparkte Module des Profils QMS-Kern: nur Live hat Moderations-Ansichten, die beim Start gesperrt antworten', () => {
  // lehrlinge, team, anlagen, uebergabe, pruef_lager: Tabellen bleiben lesbar (200, leer) – im Netzwerk-Tab des Starts tauchten nur live_* mit 403 auf
  assert.deepEqual([...QMS_KERN_OFF].sort(), ['anlagen', 'lehrlinge', 'live', 'pruef_lager', 'team', 'uebergabe']);
});
