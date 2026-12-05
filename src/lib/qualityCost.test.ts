// Logik-Tests Fehlerkosten & Einsparungen (AP 3f) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLAIM_NEXT, DEFAULT_COST_TYPES, codeFor, costAmount, costTotals, costTypesError, defectCost, planCost, savings } from './qualityCost.ts';
import type { Measure, QualityCost } from '../types.ts';

const T = Object.fromEntries(DEFAULT_COST_TYPES.map((t) => [t.code, t]));
const base = { chargeable: false, supplier: '', note: '', date: '2026-03-10' };

test('Betrag = Menge × Satz, Stundensatz der Firma, Stückwert der Buchung, Betrag mit Satz 1', () => {
  const h = planCost({ ...base, type: T.nacharbeit, qty: 2.5, rate: 999 });
  assert.ok(h.ok && h.v.rate === 55 && h.v.amount === 137.5 && h.v.basis === 'stunden');
  const s = planCost({ ...base, type: T.ausschuss, qty: 40, rate: 12.35 });
  assert.ok(s.ok && s.v.amount === 494);
  const b = planCost({ ...base, type: T.pauschale, qty: 250, rate: 7 });
  assert.ok(b.ok && b.v.rate === 1 && b.v.amount === 250);
  assert.equal(costAmount(3, 0.1), 0.3); assert.equal(costAmount(1.15, 3), 3.45);
});

test('Prüfungen wie in der Datenbank', () => {
  assert.equal(planCost({ ...base, type: { ...T.stillstand, active: false }, qty: 1 }).ok, false);
  assert.equal(planCost({ ...base, type: T.nacharbeit, qty: 0 }).ok, false);
  assert.equal(planCost({ ...base, type: T.nacharbeit, qty: 1.234 }).ok, false);
  assert.equal(planCost({ ...base, type: T.ausschuss, qty: 5, rate: 0 }).ok, false);
  const ch = planCost({ ...base, type: T.nacharbeit, qty: 1, chargeable: true });
  assert.ok(!ch.ok && /Lieferant/.test(ch.msg));
  const ok = planCost({ ...base, type: T.nacharbeit, qty: 1, chargeable: true, supplier: 'Gusswerk Ost AG' });
  assert.ok(ok.ok && ok.v.claim === 'offen');
});

test('Kostenarten: Startwerte gültig, löschen/Grundlage ändern/doppelt abgelehnt, neue Codes', () => {
  assert.equal(costTypesError(DEFAULT_COST_TYPES), null);
  assert.match(costTypesError(DEFAULT_COST_TYPES.slice(1))!, /nicht gelöscht/);
  assert.match(costTypesError(DEFAULT_COST_TYPES.map((t) => (t.code === 'nacharbeit' ? { ...t, basis: 'stueck' as const } : t)))!, /fest/);
  assert.match(costTypesError(DEFAULT_COST_TYPES.map((t) => (t.code === 'pauschale' ? { ...t, rate: 5 } : t)))!, /immer 1/);
  assert.match(costTypesError(DEFAULT_COST_TYPES.map((t) => (t.code === 'sortieren' ? { ...t, label: 'nacharbeit' } : t)))!, /doppelt/);
  assert.match(costTypesError(DEFAULT_COST_TYPES.map((t) => ({ ...t, active: false })))!, /mindestens/i);
  assert.equal(costTypesError(DEFAULT_COST_TYPES.map((t) => (t.code === 'stillstand' ? { ...t, active: false, rate: 99.5 } : t))), null);
  assert.equal(codeFor('Zusatzprüfung Labor', ['ausschuss']), 'zusatzpruefung-labor');
  assert.equal(codeFor('Nacharbeit', ['nacharbeit']), 'nacharbeit-2');
});

test('Forderungsschritte wie in der Datenbank', () => {
  assert.deepEqual(CLAIM_NEXT.offen, ['belastet', 'abgelehnt']);
  assert.deepEqual(CLAIM_NEXT.erstattet, []);
  assert.ok(CLAIM_NEXT.belastet.includes('erstattet'));
});

const c = (p: Partial<QualityCost>): QualityCost => ({ id: Math.random().toString(36), kind: 'fehler', refType: 'defect', refId: 'd1', costType: 'nacharbeit', typeLabel: 'Nacharbeit', basis: 'stunden', qty: 1, rate: 55, amount: 55, invest: 0, date: '2026-03-10', note: '', supplier: '', chargeable: false, claim: '', removed: false, removedReason: '', by: 'x', createdAt: '', ...p });
test('Summen im Zeitraum: ohne Stornos, je Kostenart und Monat, Forderungen', () => {
  const xs = [
    c({ amount: 100, chargeable: true, claim: 'offen' }), c({ amount: 50.25, costType: 'ausschuss', typeLabel: 'Ausschuss', date: '2026-04-02', chargeable: true, claim: 'erstattet' }),
    c({ amount: 999, removed: true, removedReason: 'doppelt' }), c({ amount: 70, date: '2025-12-31' }), c({ kind: 'einsparung', refType: 'measure', amount: 5000 }),
  ];
  const t = costTotals(xs, '2026-01-01', '2026-12-31');
  assert.equal(t.total, 150.25); assert.equal(t.chargeable, 150.25); assert.equal(t.open, 100); assert.equal(t.recovered, 50.25); assert.equal(t.count, 2);
  assert.deepEqual(t.byType.map((x) => x.code), ['nacharbeit', 'ausschuss']);
  assert.deepEqual(t.byMonth, [{ month: '2026-03', amount: 100 }, { month: '2026-04', amount: 50.25 }]);
  assert.equal(defectCost(xs, 'd1'), 220.25);
});

test('Einsparungen: realisiert erst mit erledigter Maßnahme, Amortisation in Monaten', () => {
  const m = (id: string, done: boolean): Measure => ({ id, title: id, owner: '', due: '2026-05-01', done, doneAt: done ? '2026-05-01' : null, refType: 'lieferant', refId: 's', phase: 'Lieferant', createdAt: '' });
  const xs = [c({ kind: 'einsparung', refType: 'measure', refId: 'm1', amount: 12000, invest: 3000 }), c({ kind: 'einsparung', refType: 'measure', refId: 'm2', amount: 2400, invest: 0 }), c({ kind: 'einsparung', refType: 'measure', refId: 'm1', amount: 999, removed: true, removedReason: 'x' })];
  const r = savings(xs, [m('m1', true), m('m2', false)]);
  assert.equal(r.realized, 12000); assert.equal(r.planned, 2400); assert.equal(r.invest, 3000);
  assert.equal(r.rows[0].paybackMonths, 3); assert.equal(r.rows[1].realized, false);
});
