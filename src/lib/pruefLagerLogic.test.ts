// Teil-Flag pruef_lager: Wareneingangsprüfung ohne Lagerplatz-Teil (Labels, Schritte) gegenüber dem vollen Prüf-Routing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEED_RULES, nextStep, placeFor, ruleOf } from './pruefLogic.ts';
import { featureOn, lagerAreaLabel, QMS_KERN_FLAGS } from './featureLogic.ts';
import type { PruefAuftrag, StorageLocation } from '../types.ts';

const loc: StorageLocation = { code: 'LA', name: 'Hauptlager', kind: 'lager', testPrefix: 'PRUEF-', releasePlace: 'FREI-LA', blockPlace: 'SPERR-LA', dept: 'LO', active: true };
const order = (stage: PruefAuftrag['stage'], cat: PruefAuftrag['cat'] = 'E'): PruefAuftrag => ({ id: 'o1', nr: 'PA-1', cat, stage, orderNo: 'B1', articleNo: 'A1', article: 'Teil', supplier: 'L', qty: 1, unit: 'Stk', expected: '', lagerort: 'LA', requester: 'x', note: '', finalPlace: 'FREI-LA (Hauptlager)', bookedPlace: '' } as unknown as PruefAuftrag);

test('mit Lagerteil bleibt der volle Ablauf: Prüfplatz buchen, Scan, Umbuchung', () => {
  const r = ruleOf(SEED_RULES, 'E');
  assert.match(nextStep(order('bestellt'), r, loc).label, /Prüfplatz PRUEF-SP buchen \(scannen\)/);
  assert.match(nextStep(order('bestellt'), r, loc, true).label, /scannen/);
  const u = nextStep(order('abgeschlossen'), r, loc, true);
  assert.equal(u.action, 'umbuchen'); assert.match(u.label, /Ware umbuchen auf FREI-LA/); assert.equal(u.dept, 'LO');
  assert.equal(placeFor(r, loc), 'PRUEF-SP');
});

test('ohne Lagerteil: kein Lagerplatz, kein Scan, keine Umbuchung in den Schrittbeschreibungen', () => {
  const r = ruleOf(SEED_RULES, 'E');
  for (const st of ['bestellt', 'eingegangen', 'angefordert', 'an_pruefstelle', 'in_pruefung', 'abgeschlossen'] as const) {
    const s = nextStep(order(st), r, loc, false);
    assert.ok(s.action, st);
    assert.doesNotMatch(s.label, /Prüfplatz PRUEF|scannen|umbuchen auf|Prüflager|Lagerplatz/i, `${st}: ${s.label}`);
  }
  assert.equal(nextStep(order('bestellt'), r, loc, false).label, 'Wareneingang bestätigen (Ware ist angeliefert)');
  assert.equal(nextStep(order('abgeschlossen'), r, loc, false).label, 'Prüfauftrag abschließen (ohne Lagerbuchung)');
  assert.notEqual(nextStep(order('abgeschlossen'), r, loc, false).dept, 'LO');   // nicht mehr die Lager-Abteilung
  const l = ruleOf(SEED_RULES, 'L');   // QS bestellt: ohne Lager keine Aussage über das „Prüflager“
  assert.doesNotMatch(nextStep(order('eingegangen', 'L'), l, loc, false).label, /Prüflager/);
});

test('Namen: „Wareneingangsprüfung“ immer, „Prüfregeln“ ohne Lagerteil, sonst die bisherigen Namen', () => {
  assert.equal(lagerAreaLabel('pruef', false, 'Prüf-Routing (WE)'), 'Wareneingangsprüfung');
  assert.equal(lagerAreaLabel('pruefregeln', false, 'Prüfregeln & Lagerplätze'), 'Prüfregeln');
  assert.equal(lagerAreaLabel('pruef', true, 'Prüf-Routing (WE)'), 'Wareneingangsprüfung');
  assert.equal(lagerAreaLabel('pruefregeln', true, 'Prüfregeln & Lagerplätze'), 'Prüfregeln & Lagerplätze');
  assert.equal(lagerAreaLabel('mass', false, 'Maßprotokoll'), 'Maßprotokoll');
});

test('Profil „QMS-Kern“ lässt die Wareneingangsprüfung samt Regeln und Maßprotokoll an, nur der Lagerteil ist aus', () => {
  assert.equal(featureOn(QMS_KERN_FLAGS, 'pruef'), true);
  assert.equal(featureOn(QMS_KERN_FLAGS, 'pruefregeln'), true);
  assert.equal(featureOn(QMS_KERN_FLAGS, 'mass'), true);
  assert.equal(featureOn(QMS_KERN_FLAGS, 'pruef_lager'), false);
});
