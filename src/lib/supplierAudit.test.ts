// Logik-Tests Lieferantenaudits (AP 3e) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CHECKLIST, answersPct, auditOfSupplier, checklistError, checklistFromRow, checklistToRow, cleanChecklist, supplierAuditQuestions, supplierAuditResult } from './supplierAudit.ts';
import { rate, DEFAULT_RATING } from './supplierRating.ts';
import { emptySupplier } from './supplierMatch.ts';
import type { QAudit, Supplier } from '../types.ts';

const sup = (id: string, name: string, extra: Partial<Supplier> = {}): Supplier => ({ ...emptySupplier(), id, name, active: true, source: 'manuell', createdAt: '', updatedAt: '', ...extra } as Supplier);
const S1 = sup('s1', 'Gusswerk Ost AG', { aliases: ['GW Ost'] });
const audit = (p: Partial<QAudit>): QAudit => ({
  id: 'a', nr: 'AU-2026-001', kind: 'extern', externType: 'lieferant', supplierId: 's1', body: 'Gusswerk Ost AG', title: 'LA', scope: '', chapters: [], date: '2026-03-01',
  lead: 'M. Muster', team: '', auditee: '', createdAt: '', status: 'abgeschlossen', questions: supplierAuditQuestions(DEFAULT_CHECKLIST.slice(0, 5)), answers: {}, findings: [],
  summary: '', strengths: '', releasedBy: 'QM', releasedAt: '2026-03-02T10:00:00.000Z', hash: 'x', ...p,
});
const ans = (...r: string[]) => Object.fromEntries(r.map((x, i) => [`l-${DEFAULT_CHECKLIST[i].code}`, { rating: x as never, evidence: '', note: '' }]));

test('Startwerte der Checkliste sind gültig, Fragen bekommen Bezug je Gruppe', () => {
  assert.equal(checklistError(DEFAULT_CHECKLIST), null);
  const q = supplierAuditQuestions(DEFAULT_CHECKLIST);
  assert.equal(q.length, DEFAULT_CHECKLIST.length);
  assert.deepEqual(q.slice(0, 4).map((x) => x.ref), ['L1.1', 'L1.2', 'L1.3', 'L2.1']);
  assert.equal(q[0].id, 'l-qm1'); assert.equal(q[3].chapter, 'Entwicklung & Änderungen');
});

test('Prüfregeln der Checkliste wie in der Datenbank', () => {
  const two = DEFAULT_CHECKLIST.slice(0, 2);
  assert.match(checklistError([])!, /1 bis 80/);
  assert.match(checklistError([{ ...two[0], code: 'QM 1' }, two[1]])!, /Code/);
  assert.match(checklistError([two[0], { ...two[1], code: two[0].code }])!, /doppelt/);
  assert.match(checklistError([two[0], { ...two[1], text: two[0].text.toUpperCase() }])!, /Frage doppelt/);
  assert.match(checklistError(two.map((x) => ({ ...x, active: false })))!, /mindestens eine/);
  assert.match(checklistError([{ ...two[0], text: 'kurz' }, two[1]])!, /5 bis 500/);
  assert.match(checklistError([two[0]], two)!, /nicht gelöscht/);
  assert.equal(checklistError([two[0], { ...two[1], active: false }], two), null);
  const deact = supplierAuditQuestions([two[0], { ...two[1], active: false }]);
  assert.equal(deact.length, 1);
});

test('Neue Fragen bekommen einen freien Code, Zeile hin und zurück', () => {
  const c = cleanChecklist([...DEFAULT_CHECKLIST, { code: '', group: 'QM-System', text: '  Neue Frage zum Zertifikat?  ', hint: '', evidence: '', active: true }]);
  const last = c[c.length - 1];
  assert.equal(last.code, 'qm4'); assert.equal(last.text, 'Neue Frage zum Zertifikat?');
  assert.deepEqual(checklistFromRow({ checklist: checklistToRow(c) }), c);
  assert.equal(checklistFromRow({}), undefined);
});

test('Erfüllungsgrad wie supplier_audit_results: 10/8/4/0, n.a. und offen zählen nicht', () => {
  const a = audit({ answers: ans('ok', 'vp', 'neben', 'haupt', 'na') });
  assert.equal(answersPct(a.questions, a.answers), 55);
  assert.equal(answersPct(a.questions, {}), null);
  assert.equal(answersPct(a.questions, ans('ok', 'ok', 'vp')), 93);        // 28 × 10 / 3 = 93,3
  assert.equal(answersPct(a.questions, ans('ok', 'neben')), 70);
  assert.equal(answersPct(a.questions, ans('vp', 'vp', 'haupt', 'neben')), 50); // 20 × 10 / 4 = 50
});

test('Ergebnis: letztes freigegebenes Audit bis Zeitraumende, höchstens 3 Jahre alt', () => {
  const all = [S1];
  const old = audit({ id: 'o', nr: 'AU-2024-001', date: '2024-06-01', answers: ans('ok', 'ok') });
  const a1 = audit({ id: 'a1', nr: 'AU-2026-001', date: '2026-03-01', answers: ans('ok', 'vp', 'neben', 'haupt', 'na') });
  const open = audit({ id: 'a2', nr: 'AU-2026-005', date: '2026-05-01', status: 'bericht', answers: ans('ok') });
  const next = audit({ id: 'a3', nr: 'AU-2027-001', date: '2027-02-01', answers: ans('ok') });
  assert.deepEqual(supplierAuditResult([old, a1, open, next], S1, all, '2026-12-31'), { id: 'a1', nr: 'AU-2026-001', date: '2026-03-01', pct: 55 });
  assert.equal(supplierAuditResult([old], S1, all, '2026-12-31')?.pct, 100);       // 2024-06 liegt noch in 3 Jahren
  assert.equal(supplierAuditResult([old], S1, all, '2027-12-31'), null);           // älter als 3 Jahre
  assert.equal(supplierAuditResult([open], S1, all, '2026-12-31'), null);          // nicht freigegeben
  assert.equal(supplierAuditResult([audit({ externType: 'kunde', answers: ans('ok') })], S1, all, '2026-12-31'), null);
});

test('Zuordnung über Verweis, Freitext-Alias und zusammengeführten Lieferanten', () => {
  const old = sup('s0', 'Giesserei Ost', { active: false });
  const into = sup('s1', 'Gusswerk Ost AG', { aliases: ['GW Ost', 'Giesserei Ost'] });
  const other = sup('s2', 'Spritzguss Nord');
  const all = [old, into, other];
  assert.equal(auditOfSupplier({ supplierId: 's1', body: '' }, into, all), true);
  assert.equal(auditOfSupplier({ supplierId: undefined, body: 'GW-Ost' }, into, all), true);
  assert.equal(auditOfSupplier({ supplierId: 's0', body: 'Giesserei Ost' }, into, all), true);
  assert.equal(auditOfSupplier({ supplierId: 's0', body: '' }, other, all), false);
  assert.equal(auditOfSupplier({ supplierId: 's2', body: 'Gusswerk Ost AG' }, into, all), false);
});

test('Audit-Ergebnis fließt mit 25 % in die Bewertung', () => {
  const r = rate({ ppm: 100, onTimeRate: 0.8 }, 55, DEFAULT_RATING);
  assert.equal(r.audit, 55); assert.equal(r.total, 85.8); assert.equal(r.class, 'A');   // (100·60 + 55·25 + 80·15) / 100
});
