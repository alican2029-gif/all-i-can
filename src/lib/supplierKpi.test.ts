// Logik-Tests Reklamationscontrolling, PPM, Wiederholfehler (AP 3b) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RULES, kpiTotals, levelOf, repeatRuleError, rulesFromRow, repeatToRow, supplierKpis } from './supplierKpi.ts';
import { emptySupplier } from './supplierMatch.ts';
import type { Defect, PruefAuftrag, Report8D, Supplier } from '../types.ts';

const sup = (id: string, name: string, aliases: string[] = []): Supplier => ({ ...emptySupplier(), id, nr: '', name, aliases, active: true, source: 'manuell', createdAt: '', updatedAt: '' });
const S = [sup('g', 'Gusswerk Ost AG', ['GW Ost']), sup('p', 'Präzisionsdreherei Muster GmbH')];
const ord = (id: string, supplier: string, qty: number | null, unit = 'Stk', extra: Partial<PruefAuftrag> = {}): PruefAuftrag => ({
  id, nr: id, createdAt: '2026-03-01T08:00:00Z', source: 'manuell', cat: 'A', orderNo: '', articleNo: '', article: '', supplier, qty, unit, expected: '', lagerort: 'PL',
  requester: '', note: '', reportId: null, stage: 'umgebucht', stageAt: '', due: '', bookedPlace: '', request: null, handoverQty: '', result: 'io', resultNote: '',
  protocolId: null, defectId: null, finalPlace: '', receivedAt: '2026-03-02T08:00:00Z', ...extra,
});
const def = (id: string, supplier: string, qty: number | null, at: string, extra: Partial<Defect> = {}): Defect => ({
  id, nr: id, createdAt: at, reporterRole: 'bearbeiter', reporter: '', article: '', batch: '', errorType: 'Maßabweichung', location: 'Wareneingang',
  blocked: false, qty, description: '', photos: [], status: 'offen', supplier, ...extra,
} as Defect);

test('PPM: n.i.O.-Teile je gelieferte Teile, nur Stück-Lieferungen, Zuordnung über Alias', () => {
  const orders = [ord('o1', 'Gusswerk Ost AG', 1000), ord('o2', 'GW Ost', 1000, 'Stk', { onTime: true }), ord('o3', 'Gusswerk Ost AG', 50, 'm', { onTime: false }),
    ord('o4', 'Gusswerk Ost AG', 999, 'Stk', { stage: 'bestellt', receivedAt: undefined })];
  const defects = [def('d1', 'GW Ost', 4, '2026-03-05T10:00:00Z'), def('d2', '', 1, '2026-03-06T10:00:00Z', { supplierId: 'g', status: 'freigegeben' })];
  const [g] = supplierKpis({ suppliers: S, orders, defects, reports: [], from: '2026-01-01', to: '2026-12-31', today: '2026-12-04' });
  assert.equal(g.supplier.id, 'g');
  assert.equal(g.deliveries, 3); assert.equal(g.deliveredQty, 2000); assert.equal(g.otherUnits, 1);
  assert.equal(g.nioQty, 5); assert.equal(g.ppm, 2500); assert.equal(g.complaints, 2); assert.equal(g.openComplaints, 1);
  assert.equal(g.onTimeKnown, 2); assert.equal(g.onTimeRate, 0.5);
});

test('Zeitraum: Lieferungen nach Eingangsdatum, Reklamationen nach Meldedatum', () => {
  const orders = [ord('o1', 'Gusswerk Ost AG', 100, 'Stk', { receivedAt: '2025-12-31T23:00:00Z' })];
  const defects = [def('d1', 'Gusswerk Ost AG', 1, '2025-12-30T10:00:00Z')];
  const g = supplierKpis({ suppliers: S, orders, defects, reports: [], from: '2026-01-01', to: '2026-12-31', today: '2026-12-04' }).find((k) => k.supplier.id === 'g')!;
  assert.equal(g.deliveries, 0); assert.equal(g.complaints, 0); assert.equal(g.ppm, null);
});

test('8D zählen über eigenen Lieferanten oder die Meldung', () => {
  const defects = [def('d1', 'Gusswerk Ost AG', 1, '2026-03-05T10:00:00Z')];
  const reports = [{ id: 'r1', defectId: 'd1', supplier: '', createdAt: '2026-03-06T00:00:00Z', status: 'in_arbeit' }, { id: 'r2', defectId: 'x', supplier: 'Präzisionsdreherei Muster GmbH', createdAt: '2026-03-06T00:00:00Z', status: 'freigegeben' }] as unknown as Report8D[];
  const ks = supplierKpis({ suppliers: S, orders: [], defects, reports, from: '2026-01-01', to: '2026-12-31', today: '2026-12-04' });
  const g = ks.find((k) => k.supplier.id === 'g')!; const p = ks.find((k) => k.supplier.id === 'p')!;
  assert.equal(g.reports, 1); assert.equal(g.openReports, 1); assert.equal(p.reports, 1); assert.equal(p.openReports, 0);
});

test('Wiederholfehler: 3× in 90 Tagen, kritisch schon 2×, Eskalationsstufen', () => {
  assert.deepEqual([levelOf(2, 3), levelOf(3, 3), levelOf(4, 3), levelOf(5, 3), levelOf(6, 3)], [0, 1, 2, 2, 3]);
  const at = (d: string) => `2026-${d}T08:00:00Z`;
  const defects = [
    def('a1', 'Gusswerk Ost AG', 1, at('10-01')), def('a2', 'Gusswerk Ost AG', 1, at('11-01')), def('a3', 'GW Ost', 1, at('12-01')),
    def('alt', 'Gusswerk Ost AG', 1, at('08-01')),                                                   // außerhalb 90 Tage
    def('b1', 'Präzisionsdreherei Muster GmbH', 1, at('11-10'), { errorType: 'Riss', blocked: true }), def('b2', 'Präzisionsdreherei Muster GmbH', 1, at('11-20'), { errorType: 'riss' }),
    def('c1', 'Präzisionsdreherei Muster GmbH', 1, at('11-11'), { errorType: 'Kratzer' }), def('c2', 'Präzisionsdreherei Muster GmbH', 1, at('11-12'), { errorType: 'Kratzer' }),
  ];
  const ks = supplierKpis({ suppliers: S, orders: [], defects, reports: [], from: '2026-01-01', to: '2026-12-31', today: '2026-12-04' });
  const g = ks.find((k) => k.supplier.id === 'g')!; const p = ks.find((k) => k.supplier.id === 'p')!;
  assert.equal(g.level, 1); assert.equal(g.repeats[0].n, 3); assert.equal(g.repeats[0].critical, false);
  assert.equal(p.repeats.length, 1, 'Kratzer 2× ohne kritisch: noch kein Wiederholfehler');
  assert.equal(p.repeats[0].errorType, 'Riss'); assert.equal(p.repeats[0].critical, true, 'Sofort-Sperre gilt als kritisch'); assert.equal(p.level, 1);
  const strict = supplierKpis({ suppliers: S, orders: [], defects, reports: [], from: '2026-01-01', to: '2026-12-31', today: '2026-12-04',
    rules: { repeat: { ...DEFAULT_RULES.repeat, blockedCritical: false, criticalTypes: ['kratzer'] } } }).find((k) => k.supplier.id === 'p')!;
  assert.deepEqual(strict.repeats.map((r) => r.errorType), ['Kratzer'], 'kritische Fehlerart aus der Liste, Sperre zählt nicht mehr');
  assert.equal(ks[0].level >= ks[1].level, true);
});

test('Regeln: Prüfung wie in der Datenbank, Umwandlung Zeile ⇄ App', () => {
  assert.equal(repeatRuleError(DEFAULT_RULES.repeat), null);
  assert.match(repeatRuleError({ ...DEFAULT_RULES.repeat, days: 3 }) ?? '', /Zeitraum/);
  assert.match(repeatRuleError({ ...DEFAULT_RULES.repeat, criticalCount: 4 }) ?? '', /kritischen/);
  assert.match(repeatRuleError({ ...DEFAULT_RULES.repeat, criticalTypes: [' '] }) ?? '', /Fehlerart/);
  const r = { days: 60, count: 4, criticalCount: 2, criticalTypes: ['Riss'], blockedCritical: false };
  assert.deepEqual(rulesFromRow({ repeat: repeatToRow(r) }).repeat, r);
  assert.deepEqual(rulesFromRow({}), DEFAULT_RULES);
});

test('Summen über alle Lieferanten', () => {
  const orders = [ord('o1', 'Gusswerk Ost AG', 1000, 'Stk', { onTime: true }), ord('o2', 'Präzisionsdreherei Muster GmbH', 1000, 'Stk', { onTime: false })];
  const defects = [def('d1', 'Gusswerk Ost AG', 2, '2026-03-05T10:00:00Z')];
  const t = kpiTotals(supplierKpis({ suppliers: S, orders, defects, reports: [], from: '2026-01-01', to: '2026-12-31', today: '2026-12-04' }));
  assert.equal(t.ppm, 1000); assert.equal(t.onTimeRate, 0.5); assert.equal(t.complaints, 1);
});
