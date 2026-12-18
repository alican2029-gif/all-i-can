// Logik-Tests Paket 2.4b: risikobasierte Auditdichte inkl. Regel 1/2, dünne Basis, Absenkungssperre – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { densityFor, effectiveInterval, expectedInYear, overrideError, addMonths, type DensityCtx } from './auditDensityLogic.ts';
import type { AuditFinding, QAudit } from '../types.ts';

const TODAY = '2027-01-15';
const fin = (kind: AuditFinding['kind'], closed = false): AuditFinding => ({ id: Math.random().toString(), nr: 'F', qid: null, ref: '', kind, text: 't', cause: '', measure: '', owner: '', due: '', measureId: null, effective: '', closedAt: closed ? '2026-06-01' : null });
const au = (p: Partial<QAudit> & { id: string }): QAudit => ({
  nr: 'AU-1', kind: 'prozess', title: 'A', scope: '', chapters: [], processId: 'p1', date: '2026-06-01', lead: 'A. Auditor', team: '', auditee: '', createdAt: '', status: 'abgeschlossen',
  questions: [], answers: {}, findings: [], summary: '', strengths: '', releasedBy: '', releasedAt: '', hash: '', ...p,
});
const ctx = (p: Partial<DensityCtx> = {}): DensityCtx => ({ audits: [], defects: [], reports: [], fmeaRows: [], fmeaDocs: [], procs: [{ id: 'p1', name: 'Montage / Endkontrolle', teams: ['Montage'] }], today: TODAY, ...p });
const defect = (i: number, status: 'offen' | 'freigegeben' = 'offen', location = 'Montage', createdAt = '2026-10-01T10:00:00Z') => ({ id: 'd' + i, createdAt, location, productGroup: 'GG', status });
const S = { kind: 'prozess' as const, processId: 'p1' };

test('Systemaudit ohne Prozess/Produktgruppe: Standard 1× pro Jahr, ehrlich markiert', () => {
  const d = densityFor({ kind: 'system' }, ctx());
  assert.equal(d.interval, 'jaehrlich'); assert.equal(d.thin, true);
  assert.match(d.basis.text, /^Basis: .*Standardwert 1× pro Jahr/);
  assert.equal(densityFor({ kind: 'prozess', processId: null }, ctx()).interval, 'jaehrlich');
});

test('Dünne Basis: ohne Daten und ohne Audit bleibt 1× pro Jahr (nie Absenkung)', () => {
  const d = densityFor(S, ctx());
  assert.equal(d.interval, 'jaehrlich'); assert.equal(d.thin, true);
  assert.match(d.basis.text, /Datenbasis zu dünn/);
});

test('Hohes Risiko: offene Hauptabweichungen und 8D → 2× pro Jahr mit Begründung', () => {
  const c = ctx({ audits: [au({ id: 'a', findings: [fin('haupt'), fin('haupt')] })], defects: [defect(1), defect(2)], reports: [{ id: 'r1', defectId: 'd1', status: 'in_arbeit' }] });
  const d = densityFor(S, c);
  assert.equal(d.interval, 'halbjaehrlich'); assert.equal(d.thin, false);
  assert.equal(d.score, 8); // 2×3 + 1×2
  assert.match(d.basis.text, /2 offene Hauptabweichungen/); assert.match(d.basis.text, /1 offener 8D/); assert.match(d.basis.text, /2× pro Jahr/);
});

test('Mittleres Risiko: 1× pro Jahr', () => {
  const d = densityFor(S, ctx({ audits: [au({ id: 'a', findings: [fin('haupt')] })] }));
  assert.equal(d.interval, 'jaehrlich'); assert.equal(d.score, 3);
});

test('Geschlossene Feststellungen zählen nicht, Fehlermeldungen außerhalb von 12 Monaten und anderer Fehlerort auch nicht', () => {
  const c = ctx({ defects: [defect(1, 'offen', 'Montage', '2025-01-01T00:00:00Z'), defect(2, 'offen', 'Versand')], audits: [au({ id: 'a', findings: [fin('haupt', true)] })] });
  assert.equal(densityFor(S, c).score, 0);
});

test('Fehlermeldungen: ab 4 ein Punkt, ab 10 zwei Punkte', () => {
  const mk = (n: number) => ctx({ defects: Array.from({ length: n }, (_, i) => defect(i, 'freigegeben')) });
  assert.deepEqual([3, 4, 10].map((n) => densityFor(S, mk(n)).score), [0, 1, 2]);
});

test('Produktgruppe: Fehlermeldungen über productGroup', () => {
  const c = ctx({ defects: Array.from({ length: 4 }, (_, i) => defect(i)) });
  assert.equal(densityFor({ kind: 'produkt', productGroup: 'GG' }, c).score, 1);
  assert.equal(densityFor({ kind: 'produkt', productGroup: 'XX' }, c).score, 0);
});

test('FMEA: AP hoch zählt nach Regel 1 und Regel 2 unterschiedlich', () => {
  // B6 A10 E1: Regel 1 → mittel, Regel 2 (2·A+E = 21 ≥ 21) → hoch
  const rows = [{ docId: 'f1', step: 'Montage', b: 6, a: 10, e: 1 }, { docId: 'f2', step: 'Montage', b: 6, a: 10, e: 1 }];
  const docs = [{ id: 'f1', scope: { ruleVersion: 2 as const } }, { id: 'f2', scope: {} }].map((d) => ({ ...d, scope: { ...d.scope } })) as DensityCtx['fmeaDocs'];
  const both = densityFor(S, ctx({ fmeaRows: rows, fmeaDocs: docs }));
  const r1 = densityFor(S, ctx({ fmeaRows: [rows[1]], fmeaDocs: [docs[1]] }));
  const r2 = densityFor(S, ctx({ fmeaRows: [rows[0]], fmeaDocs: [docs[0]] }));
  assert.equal(both.score, r1.score + r2.score);
  assert.equal(r1.score, 0); assert.equal(r2.score, 1);
});

test('FMEA: Zeilen anderer Prozessschritte zählen nicht', () => {
  const d = densityFor(S, ctx({ fmeaRows: [{ docId: 'f2', step: 'Versand', b: 10, a: 10, e: 10 }], fmeaDocs: [{ id: 'f2', scope: {} }] as DensityCtx['fmeaDocs'] }));
  assert.equal(d.score, 0);
});

test('Absenkung auf 18 Monate nur mit abgeschlossenem Audit ohne Hauptabweichung im jüngeren Zeitraum', () => {
  const ok = densityFor(S, ctx({ audits: [au({ id: 'a', date: '2026-06-01' })], defects: [defect(1, 'freigegeben')] }));
  assert.equal(ok.interval, '18_monate'); assert.equal(ok.thin, false);
  assert.equal(ok.due, '2027-12-01');
  const old = densityFor(S, ctx({ audits: [au({ id: 'a', date: '2024-06-01' })], defects: [defect(1, 'freigegeben')] }));
  assert.equal(old.interval, 'jaehrlich'); assert.match(old.basis.text, /Absenkung nicht möglich/);
  const hadMain = densityFor(S, ctx({ audits: [au({ id: 'a', date: '2026-06-01', findings: [fin('haupt', true)] })], defects: [defect(1, 'freigegeben')] }));
  assert.equal(hadMain.interval, 'jaehrlich');
});

test('Nie allein wegen „0 Fehler“ absenken: ohne Audit-Nachweis bleibt 1× pro Jahr', () => {
  const d = densityFor(S, ctx({ defects: Array.from({ length: 3 }, (_, i) => defect(i, 'freigegeben')) }));
  assert.equal(d.interval, 'jaehrlich'); assert.match(d.basis.text, /Absenkung nicht möglich/);
});

test('Absenkung auf 3 Jahre: zwei saubere Audits in 36 Monaten und keinerlei Auffälligkeit', () => {
  const two = [au({ id: 'a', date: '2026-06-01' }), au({ id: 'b', date: '2025-03-01' })];
  assert.equal(densityFor(S, ctx({ audits: two })).interval, '3_jahre');
  assert.equal(densityFor(S, ctx({ audits: [two[0]] })).interval, '18_monate');
  assert.equal(densityFor(S, ctx({ audits: two, defects: Array.from({ length: 4 }, (_, i) => defect(i, 'freigegeben')) })).interval, '18_monate');
});

test('Offene Hauptabweichung verhindert jede Absenkung', () => {
  const d = densityFor(S, ctx({ audits: [au({ id: 'a', findings: [fin('haupt')] }), au({ id: 'b', date: '2025-03-01' })] }));
  assert.equal(d.interval, 'jaehrlich');
});

test('Übersteuerung nur mit Pflichtgrund; wirksame Häufigkeit', () => {
  assert.match(overrideError('halbjaehrlich', 'kurz') ?? '', /15 Zeichen/);
  assert.equal(overrideError('halbjaehrlich', 'Kundenvorgabe: halbjährlich'), null);
  assert.equal(overrideError('', ''), null);
  assert.equal(effectiveInterval({ recommended: 'jaehrlich', override: 'halbjaehrlich' }), 'halbjaehrlich');
  assert.equal(effectiveInterval({ recommended: 'jaehrlich' }), 'jaehrlich');
});

test('Erwartete Einträge je Planjahr (2× pro Jahr = 2 Einträge je Prozess)', () => {
  assert.equal(expectedInYear('halbjaehrlich', undefined, 2027), 2);
  assert.equal(expectedInYear('jaehrlich', '2026-06-01', 2027), 1);
  assert.equal(expectedInYear('18_monate', '2026-12-01', 2027), 0);
  assert.equal(expectedInYear('18_monate', '2026-12-01', 2028), 1);
  assert.equal(addMonths('2026-06-01', 18), '2027-12-01');
});
