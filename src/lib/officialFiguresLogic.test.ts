// Logik-Tests Stufe B2b: bei aktiver Erstprüfung sehen QM und Abteilungen in jeder Auswertung dieselben offiziellen Zahlen
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Defect, Supplier } from '../types.ts';
import { defectEvidence, producerDefectCount, recentArticleDefects, reklamationDefects, scorecardSnapOf, supplierDefectsWithoutCost } from './officialFiguresLogic.ts';
import { emptySupplier } from './supplierMatch.ts';
import { officialDefects, officialState } from './firstReviewLogic.ts';

const sup: Supplier = { ...emptySupplier(), id: 'g', nr: '', name: 'Gusswerk Ost AG', aliases: [], active: true, source: 'manuell', createdAt: '', updatedAt: '' };
let n = 0;
const def = (p: Partial<Defect> = {}): Defect => ({
  id: 'd' + ++n, nr: 'F-' + n, createdAt: '2027-03-01T08:00:00Z', reporterRole: 'melder', reporter: 'M', article: 'Gehäuse', batch: '', errorType: 'Kratzer', location: 'Montage',
  blocked: false, qty: 1, description: '', photos: [], status: 'offen', direction: 'intern', supplierId: 'g', ...p,
} as Defect);
const mixed = (): Defect[] => [def({ id: 'ok1' }), def({ id: 'ok2', origin: 'reklamation', blocked: true }), def({ id: 'er1', reviewState: 'erstpruefung', reviewDept: 'MO', origin: 'reklamation', blocked: true }), def({ id: 'er2', reviewState: 'erstpruefung', reviewDept: 'FE' })];
const on = { erstpruefung: true };
const base = (features: Record<string, boolean>) => ({ suppliers: [sup], orders: [], defects: mixed(), reports: [], audits: [], features });

test('Scorecard-Stand friert nur offizielle Meldungen ein (Erstprüfung an)', () => {
  const a = scorecardSnapOf(base(on) as never, sup, 2027, '2027-06-01');
  assert.deepEqual(a.defects.map((d) => d.id).sort(), ['ok1', 'ok2'], 'Erstprüfungen stehen nicht in der Scorecard');
  const off = scorecardSnapOf(base({}) as never, sup, 2027, '2027-06-01');
  assert.equal(off.defects.length, 4, 'Schalter aus: wie vorher');
  const b = scorecardSnapOf({ ...base(on), defects: mixed().reverse() } as never, sup, 2027, '2027-06-01');
  assert.equal(b.defects.length, a.defects.length, 'unabhängig von Reihenfolge und Betrachter');
});
test('Audit-Nachweise: Sperren, offene Meldungen, Reklamationen und Produktions-Meldungen ohne Erstprüfung', () => {
  const s = { defects: mixed(), features: on };
  assert.deepEqual(defectEvidence('8.7', s, '2027-01-01'), ['1 Meldungen mit Sofort-Sperre, 2 noch ohne Analyse']);
  assert.match(defectEvidence('9.1.2', s, '2027-01-01')[0], /^1 Kundenreklamationen erfasst \(1 im laufenden Jahr\)$/);
  assert.equal(producerDefectCount(s), 2);
  assert.deepEqual(defectEvidence('8.7', { ...s, features: {} }, '2027-01-01'), ['2 Meldungen mit Sofort-Sperre, 4 noch ohne Analyse'], 'Schalter aus');
  assert.deepEqual(defectEvidence('4.4', s, '2027-01-01'), []);
});
test('Audit-Programm/-Vorbereitung: Reklamationen ohne Erstprüfung', () => {
  assert.deepEqual(reklamationDefects({ defects: mixed(), features: on }).map((d) => d.id), ['ok2']);
  assert.equal(reklamationDefects({ defects: mixed(), features: {} }).length, 2);
});
test('Prüfkarten-Hinweis: Meldungen zum Artikel ohne Erstprüfung', () => {
  assert.equal(recentArticleDefects({ defects: mixed(), features: on }, 'gehäuse', '2027-03-10').length, 2);
  assert.equal(recentArticleDefects({ defects: mixed(), features: {} }, 'gehäuse', '2027-03-10').length, 4);
  assert.equal(recentArticleDefects({ defects: mixed(), features: on }, '', '2027-03-10').length, 0);
  assert.equal(recentArticleDefects({ defects: mixed(), features: on }, 'gehäuse', '2027-09-10').length, 0, 'älter als 90 Tage');
});
test('Kosten-Hinweis: Lieferantenmeldungen ohne Kosten zählen keine Erstprüfung', () => {
  const costs = [{ refId: 'ok1', removed: false }];
  assert.equal(supplierDefectsWithoutCost({ defects: mixed(), features: on }, '2027', costs), 1);
  assert.equal(supplierDefectsWithoutCost({ defects: mixed(), features: {} }, '2027', costs), 3);
});
test('Gleiche Zahlen für alle: Filter hängt nicht von Rolle oder Abteilung ab (FMEA, Shopfloor, OPL-Review)', () => {
  const d = mixed();
  assert.deepEqual(officialDefects(d, true).map((x) => x.id), ['ok1', 'ok2']);
  assert.equal(officialState({ defects: d, features: on }).defects.length, 2);
  assert.equal(officialDefects(d, false), d);
});
test('Verdrahtung: Stellen mit Kennzahlen/Zählern nutzen die offizielle Sicht, Erstprüfer-Listen bleiben ungefiltert', () => {
  const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  for (const p of ['modules/Shopfloor.tsx', 'modules/OplReview.tsx', 'modules/fmea/StepsA.tsx', 'modules/fmea/StepsB.tsx', 'components/MemoryCard.tsx', 'modules/Fehlersammelkarte.tsx']) assert.match(src(p), /useOfficialDefects\(\)/, p);
  assert.match(src('modules/Shopfloor.tsx'), /escalationReasons\(p, points, measures, officialDefs\)/);
  assert.match(src('lib/suppliers.ts'), /scorecardSnapOf\(/);
  assert.match(src('lib/auditLogic.ts'), /defectEvidence\(/);
  assert.match(src('lib/pkLogic.ts'), /recentArticleDefects\(/);
  assert.match(src('modules/Audit.tsx'), /reklamationDefects\(s\)/);
  assert.match(src('modules/Kosten.tsx'), /supplierDefectsWithoutCost\(/);
  // bewusst ungefiltert (Erstprüfer, Löschschutz, Verknüpfung)
  for (const p of ['lib/searchSources.ts', 'lib/picklistUsage.ts', 'modules/Uebergabe.tsx']) assert.doesNotMatch(src(p), /officialState|officialDefects|useOfficialDefects/, p);
  assert.match(src('modules/Shopfloor.tsx'), /const candidates = defects\.filter/);
});
