// Logik-Tests A/B/C-Bewertung und Scorecard (AP 3c) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RATING, buildScorecardSnap, classOf, qualityScore, rate, ratingFromRow, ratingRuleError, ratingToRow, scorecardSealInput } from './supplierRating.ts';
import { supplierKpis } from './supplierKpi.ts';
import { emptySupplier } from './supplierMatch.ts';
import type { Defect, Supplier } from '../types.ts';

const R = DEFAULT_RATING;
test('Qualitätspunkte aus PPM: bis 100 PPM volle Punkte, ab 5000 null, dazwischen linear', () => {
  assert.equal(qualityScore(null, R), null);
  assert.equal(qualityScore(0, R), 100); assert.equal(qualityScore(100, R), 100);
  assert.equal(qualityScore(2550, R), 50); assert.equal(qualityScore(5000, R), 0); assert.equal(qualityScore(9000, R), 0);
});

test('Gesamt 60/25/15 mit allen Kriterien', () => {
  const r = rate({ ppm: 100, onTimeRate: 0.8 }, 70, R);
  assert.deepEqual([r.quality, r.audit, r.delivery], [100, 70, 80]);
  assert.equal(r.total, 89.5); assert.equal(r.class, 'A'); assert.deepEqual(r.missing, []);
  assert.deepEqual(r.weights, { quality: 60, audit: 25, delivery: 15 });
});

test('Fehlende Kriterien: Gewicht verteilt sich anteilig auf die vorhandenen', () => {
  const r = rate({ ppm: 2550, onTimeRate: 1 }, null, R);              // Qualität 50, Liefertreue 100, kein Audit
  assert.deepEqual(r.weights, { quality: 80, audit: 0, delivery: 20 });
  assert.equal(r.total, 60); assert.equal(r.class, 'B'); assert.deepEqual(r.missing, ['audit']);
  const nur = rate({ ppm: null, onTimeRate: 0.5 }, null, R);
  assert.equal(nur.total, 50); assert.equal(nur.class, 'C'); assert.deepEqual(nur.weights, { quality: 0, audit: 0, delivery: 100 });
  const nix = rate({ ppm: null, onTimeRate: null }, null, R);
  assert.equal(nix.total, null); assert.equal(nix.class, null);
});

test('Klassengrenzen und Regelprüfung wie in der Datenbank', () => {
  assert.deepEqual([classOf(80, R), classOf(79.9, R), classOf(60, R), classOf(59.9, R)], ['A', 'B', 'B', 'C']);
  assert.equal(ratingRuleError(R), null);
  assert.match(ratingRuleError({ ...R, wAudit: 30 }) ?? '', /Summe/);
  assert.match(ratingRuleError({ ...R, ppmBad: 50 }) ?? '', /PPM/);
  assert.match(ratingRuleError({ ...R, aMin: 60 }) ?? '', /Klassengrenzen/);
  assert.deepEqual(ratingFromRow({ rating: ratingToRow({ ...R, wQuality: 50, wAudit: 30, wDelivery: 20 }) }), { ...R, wQuality: 50, wAudit: 30, wDelivery: 20 });
  assert.deepEqual(ratingFromRow({}), R);
});

test('Scorecard-Stand enthält nur Meldungen des Lieferanten; Siegel-Eingabe stabil', () => {
  const g: Supplier = { ...emptySupplier(), id: 'g', nr: '70010', name: 'Gusswerk Ost AG', aliases: ['GW Ost'], active: true, source: 'manuell', createdAt: '', updatedAt: '' };
  const d = (id: string, supplier: string, at: string) => ({ id, nr: id, createdAt: at, errorType: 'Riss', qty: 2, status: 'offen', supplier, photos: [], description: '', location: '', batch: '', article: '', blocked: false, reporter: '', reporterRole: 'bearbeiter' } as unknown as Defect);
  const defects = [d('d1', 'GW Ost', '2026-02-01T08:00:00Z'), d('d2', 'Andere GmbH', '2026-02-02T08:00:00Z'), d('d3', 'Gusswerk Ost AG', '2025-12-01T08:00:00Z')];
  const k = supplierKpis({ suppliers: [g], orders: [], defects, reports: [], from: '2026-01-01', to: '2026-12-31', today: '2026-12-31' })[0];
  const snap = buildScorecardSnap(g, 2026, k, rate(k, null, R), R, defects, '2026-01-01', '2026-12-31');
  assert.deepEqual(snap.defects.map((x) => x.id), ['d1']);
  const inp = scorecardSealInput({ supplierId: 'g', year: 2026, version: 1, snap, by: 'A. Muster', releasedAt: '2027-01-05T08:00:00.000Z', reason: '' });
  assert.ok(inp.startsWith('{"supplier":"g","year":2026,"v":1,"snap":{"supplier":{"id":"g"'));
  assert.ok(inp.endsWith(',"by":"A. Muster","at":"2027-01-05T08:00:00.000Z","reason":""}'));
});
