// Logik-Tests Paket 3.2: Zeugnisprüfung Stufe 1 (Zahlen lesen, Einheiten, Urteil, Gesamturteil, Vorgabe, Kennzahl) – Start: npm run test:logic
// Die Vektoren stehen gleich im PG16-Test Y1 (cert_parse_value / cert_unit_exp / cert_row_eval): beide Seiten müssen dasselbe ergeben.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CERT_KIND_SUGGEST, KPI_MIN_CERTS, UNIT_TABLE, canonNumber, certKpi, decCmp, decParse, evalRow, overallVerdict, parseCertValue, parseNumberText, reasonOk, sealBody, showNum, specItemsError, unassignedRequired, unitKey, unitShift, type SpecItem } from './certLogic.ts';

const R = (id: string, min: string, max: string, unit = 'MPa'): SpecItem => ({ id, name: 'Zugfestigkeit', unit, kind: 'range', min, max });

test('Zahlen: Dezimalkomma und -punkt, Tausendertrennung, Exponent, Minus', () => {
  const v: [string, string | null][] = [
    ['12,5', '12.5'], ['12.5', '12.5'], ['0,104', '0.104'], ['1.234,5', '1234.5'], ['1,234.5', '1234.5'], ['1.234.567', '1234567'], ['1,234,567', '1234567'],
    ['1.234', '1.234'], ['1 234,5', '1234.5'], ['1,2E-3', '1.2e-3'], ['2e3', '2e3'], ['-0,5', '-0.5'], ['−0,5', '-0.5'], ['+7', '7'],
    ['1.23.4', null], ['1,2,3,4', null], ['12a', null], ['', null], ['1.234,56,7', null], ['1,23.456.7', null], ['12 3', null], ['abc', null],
  ];
  for (const [t, want] of v) assert.equal(parseNumberText(t), want, t);
});

test('Zeugniswerte: Vergleichszeichen, Spannen, „<“-Werte', () => {
  const ok = (t: string) => { const p = parseCertValue(t); assert.ok(p.ok, t); return p.ok ? [p.cmp, p.lo, p.hi] : []; };
  assert.deepEqual(ok('540'), ['=', '540', null]);
  assert.deepEqual(ok('< 0,05'), ['<', '0.05', null]);
  assert.deepEqual(ok('<0,05'), ['<', '0.05', null]);
  assert.deepEqual(ok('≤ 12'), ['<=', '12', null]);
  assert.deepEqual(ok('>= 520'), ['>=', '520', null]);
  assert.deepEqual(ok('520–540'), ['=', '520', '540']);
  assert.deepEqual(ok('520 bis 540'), ['=', '520', '540']);
  assert.deepEqual(ok('520 - 540'), ['=', '520', '540']);
  assert.deepEqual(ok('0,2 – 0,3'), ['=', '0.2', '0.3']);
  for (const bad of ['', 'n.n.', 'ca. 5', '520-540', '540 bis 520', '< 5–10', '1 2 3', '5 – – 7']) assert.equal(parseCertValue(bad).ok, false, bad);
});

test('Einheiten: nur echte Umrechnung, N/mm² = MPa, GPa, ppm/%, nie quer über Familien', () => {
  assert.equal(unitShift('N/mm²', 'MPa'), 0);
  assert.equal(unitShift('n/mm2', 'MPa'), 0);
  assert.equal(unitShift('GPa', 'MPa'), 3);
  assert.equal(unitShift('MPa', 'GPa'), -3);
  assert.equal(unitShift('kPa', 'MPa'), -3);
  assert.equal(unitShift('µm', 'mm'), -3);
  assert.equal(unitShift('μm', 'mm'), -3);
  assert.equal(unitShift('ppm', '%'), -4);
  assert.equal(unitShift('kg', 'g'), 3);
  assert.equal(unitShift('MPa', 'mm'), null);
  assert.equal(unitShift('HB', 'HV'), null);
  assert.equal(unitShift('HB', 'hb'), 0);
  assert.equal(unitShift('', 'MPa'), null);
  assert.equal(unitShift('', ''), 0);
  assert.equal(unitShift('Stk', 'Stk'), 0);
  assert.equal(unitShift('Stk', 'pcs'), null);
  assert.equal(unitKey(' N / mm² '), 'n/mm²');
});

test('Urteil: Runden nie vor dem Vergleich (0,104 gegen Max 0,10 ist n.i.O.)', () => {
  const it: SpecItem = { id: 'c', name: 'Kohlenstoff', unit: '%', kind: 'max', max: '0.10' };
  assert.equal(evalRow(it, { raw: '0,104', unit: '%' }).verdict, 'nio');
  assert.equal(evalRow(it, { raw: '0,10', unit: '%' }).verdict, 'io');
  assert.equal(evalRow(it, { raw: '0,1000001', unit: '%' }).verdict, 'nio');
  assert.equal(evalRow(it, { raw: '0,0999', unit: '%' }).verdict, 'io');
});

test('Urteil: Bereich, Grenzen inklusive, Einheitenumrechnung exakt', () => {
  const it = R('z', '520', '540');
  assert.equal(evalRow(it, { raw: '520', unit: 'MPa' }).verdict, 'io');
  assert.equal(evalRow(it, { raw: '540', unit: 'N/mm²' }).verdict, 'io');
  assert.equal(evalRow(it, { raw: '540,0001', unit: 'MPa' }).verdict, 'nio');
  assert.equal(evalRow(it, { raw: '519,99', unit: 'MPa' }).verdict, 'nio');
  const g = evalRow(it, { raw: '0,53', unit: 'GPa' });
  assert.equal(g.verdict, 'io'); assert.equal(g.shift, 3); assert.equal(g.loNorm, '530');
  assert.equal(evalRow(it, { raw: '0,5', unit: 'GPa' }).verdict, 'nio');
  const u = evalRow(it, { raw: '530', unit: 'HB' });
  assert.equal(u.verdict, 'unklar'); assert.match(u.note, /nicht in/);
  assert.equal(evalRow(it, { raw: '530', unit: '' }).verdict, 'unklar');
  assert.equal(evalRow(it, { raw: 'n.n.', unit: 'MPa' }).verdict, 'unklar');
  assert.equal(evalRow(it, { raw: '', unit: 'MPa' }).verdict, 'unklar');
});

test('Urteil: Spanne = Messspanne, beide Enden müssen innerhalb liegen', () => {
  const it = R('z', '520', '540');
  assert.equal(evalRow(it, { raw: '525–535', unit: 'MPa' }).verdict, 'io');
  assert.equal(evalRow(it, { raw: '515–535', unit: 'MPa' }).verdict, 'nio');
  assert.equal(evalRow(it, { raw: '525–545', unit: 'MPa' }).verdict, 'nio');
  assert.equal(evalRow(it, { raw: '0,52 bis 0,53', unit: 'GPa' }).verdict, 'io');
  const mx: SpecItem = { id: 'x', name: 'x', unit: 'MPa', kind: 'max', max: '600' };
  assert.equal(evalRow(mx, { raw: '100 bis 590', unit: 'MPa' }).verdict, 'io');
  assert.equal(evalRow(mx, { raw: '100 bis 610', unit: 'MPa' }).verdict, 'nio');
});

test('Urteil: „<“- und „>“-Werte beweisen nur, was sie wirklich beweisen', () => {
  const mx: SpecItem = { id: 's', name: 'Schwefel', unit: '%', kind: 'max', max: '0.05' };
  assert.equal(evalRow(mx, { raw: '< 0,05', unit: '%' }).verdict, 'io');       // alles unter 0,05 ist höchstens 0,05
  assert.equal(evalRow(mx, { raw: '< 0,03', unit: '%' }).verdict, 'io');
  assert.equal(evalRow(mx, { raw: '< 0,10', unit: '%' }).verdict, 'unklar');   // könnte 0,09 sein
  assert.equal(evalRow(mx, { raw: '<= 0,05', unit: '%' }).verdict, 'io');
  assert.equal(evalRow(mx, { raw: '> 0,05', unit: '%' }).verdict, 'nio');
  assert.equal(evalRow(mx, { raw: '>= 0,05', unit: '%' }).verdict, 'unklar'); // genau 0,05 wäre i.O.
  assert.equal(evalRow(mx, { raw: '>= 0,06', unit: '%' }).verdict, 'nio');
  assert.equal(evalRow(mx, { raw: '> 0,01', unit: '%' }).verdict, 'unklar');
  const mn: SpecItem = { id: 'm', name: 'Zug', unit: 'MPa', kind: 'min', min: '500' };
  assert.equal(evalRow(mn, { raw: '> 500', unit: 'MPa' }).verdict, 'io');
  assert.equal(evalRow(mn, { raw: '>= 500', unit: 'MPa' }).verdict, 'io');
  assert.equal(evalRow(mn, { raw: '>= 499', unit: 'MPa' }).verdict, 'unklar');
  assert.equal(evalRow(mn, { raw: '< 500', unit: 'MPa' }).verdict, 'nio');
  assert.equal(evalRow(mn, { raw: '<= 499', unit: 'MPa' }).verdict, 'nio');
  assert.equal(evalRow(mn, { raw: '<= 500', unit: 'MPa' }).verdict, 'unklar');
  const rg = R('r', '10', '20', 'mm');
  assert.equal(evalRow(rg, { raw: '< 25', unit: 'mm' }).verdict, 'unklar');    // oben unklar, unten unbelegt
  assert.equal(evalRow(rg, { raw: '< 5', unit: 'mm' }).verdict, 'nio');
});

test('Text-Merkmale gehen nie still als i.O. durch', () => {
  const t: SpecItem = { id: 't', name: 'Wärmebehandlung', unit: '', kind: 'text', expect: 'vergütet' };
  assert.equal(evalRow(t, { raw: '', unit: '', textValue: 'vergütet' }).verdict, 'unklar');
  assert.equal(evalRow(t, { raw: '', unit: '', textValue: 'vergütet', textOk: null }).verdict, 'unklar');
  assert.equal(evalRow(t, { raw: '', unit: '', textValue: '', textOk: true }).verdict, 'unklar');
  assert.equal(evalRow(t, { raw: '', unit: '', textValue: 'vergütet', textOk: true }).verdict, 'io');
  assert.equal(evalRow(t, { raw: '', unit: '', textValue: 'normalisiert', textOk: false }).verdict, 'nio');
});

test('Gesamturteil: fehlende Zeilen sind unklar, n.i.O. schlägt unklar, leere Vorgabe ist unklar', () => {
  const items = [R('a', '1', '2'), R('b', '1', '2')];
  assert.equal(overallVerdict(items, [{ itemId: 'a', verdict: 'io' }, { itemId: 'b', verdict: 'io' }]), 'io');
  assert.equal(overallVerdict(items, [{ itemId: 'a', verdict: 'io' }]), 'unklar');
  assert.equal(overallVerdict(items, [{ itemId: 'a', verdict: 'nio' }]), 'nio');
  assert.equal(overallVerdict(items, [{ itemId: 'a', verdict: 'unklar' }, { itemId: 'b', verdict: 'nio' }]), 'nio');
  assert.equal(overallVerdict([], []), 'unklar');
});

test('Vorgabe prüfen und Anzeige', () => {
  assert.equal(specItemsError([R('a', '1', '2')]), null);
  assert.match(specItemsError([])!, /Mindestens/);
  assert.match(specItemsError([R('a', '3', '2')])!, /größer/);
  assert.match(specItemsError([{ id: 'a', name: 'x', unit: '', kind: 'min' }])!, /Mindestwert fehlt/);
  assert.match(specItemsError([{ id: 'a', name: 'x', unit: '', kind: 'max', min: '1', max: '2' }])!, /nur ein Höchstwert/);
  assert.match(specItemsError([R('a', '1', '2'), R('a', '1', '2')])!, /eindeutige/);
  assert.equal(canonNumber('0,5'), '0.5'); assert.equal(canonNumber(''), ''); assert.equal(canonNumber('x'), null);
  assert.equal(showNum('0.104'), '0,104'); assert.equal(showNum('1234.5678901', 3), '1234,568'); assert.equal(showNum(null), '–');
  assert.ok(reasonOk('x'.repeat(15)) && !reasonOk('x'.repeat(14)));
  assert.ok(!CERT_KIND_SUGGEST.some((k) => /\d{3,}|EN|ISO|DIN/.test(k)), 'keine Normnummern in den Vorschlägen');
  assert.equal(decCmp(decParse('0.10')!, decParse('0.1')!), 0);
});

test('Siegelinhalt zeigt Umrechnung und umgerechnete Werte', () => {
  const it = R('z', '520', '540');
  const ev = evalRow(it, { raw: '0,53', unit: 'GPa' });
  const body = sealBody({ nr: 'ZP-2026-001', supplierId: 's1', supplierName: 'Muster Stahl', batch: 'C1', certNo: 'Z1', certKind: 'Werkszeugnis', certDate: '2026-12-01', fileSha: 'a'.repeat(64), specKey: 'k', specRev: 1, specHash: 'h', verdict: 'io', reason: '', by: 'Q', at: '2026-12-19T10:00:00.000Z', replaces: '' },
    [{ itemId: 'z', name: it.name, kind: it.kind, unit: it.unit, min: it.min!, max: it.max!, raw: '0,53', unitCert: 'GPa', textValue: '', textOk: null, ev }]);
  const j = JSON.parse(body);
  assert.equal(j.rows[0].shift, 3); assert.equal(j.rows[0].loNorm, '530'); assert.equal(j.rows[0].raw, '0,53'); assert.equal(j.rows[0].unitCert, 'GPa');
});

test('Kennzahl: ab 5 Zeugnissen eine Quote, darunter nur Zählwerte mit „Basis“', () => {
  const C = (v: string, d = '2026-10-01', st: 'freigegeben' | 'ersetzt' | 'ungueltig' = 'freigegeben', sup = 's1') => ({ supplierId: sup, status: st, verdict: v, releasedAt: d + 'T10:00:00Z' });
  const none = () => false;
  const few = certKpi('s1', [C('io'), C('io'), C('nio')], [], new Set(), '2026-12-19', none);
  assert.equal(few.n, 3); assert.equal(few.rate, null);
  assert.equal(few.basis, 'Basis: 3 Zeugnisse (2 i.O., 1 n.i.O.) – zu wenige für eine belastbare Quote');
  const many = certKpi('s1', [C('io'), C('io'), C('io'), C('nio'), C('sonder')], [], new Set(), '2026-12-19', none);
  assert.equal(KPI_MIN_CERTS, 5); assert.equal(many.rate, 3 / 5);
  assert.match(many.basis, /Basis: 5 Zeugnisse \(3 i\.O\., 1 n\.i\.O\., 1 Sonderfreigabe\)$/);
  // ersetzte, ungültige, fremde und zu alte Zeugnisse zählen nicht
  const k = certKpi('s1', [C('io'), C('io', '2026-10-01', 'ersetzt'), C('io', '2026-10-01', 'ungueltig'), C('io', '2026-10-01', 'freigegeben', 's2'), C('io', '2025-11-30')], [], new Set(), '2026-12-19', none);
  assert.equal(k.n, 1);
  assert.equal(certKpi('s1', [], [], new Set(), '2026-12-19', none).basis, 'Basis: keine freigegebenen Zeugnisse in den letzten 12 Monaten');
});

test('Kennzahl: Pflichtzeugnisse mit Verweis, über Namen und nicht zuordenbar', () => {
  const O = (id: string, o: Partial<{ supplierId: string; supplierText: string; certRequired: boolean; certException: string; createdAt: string }> = {}) =>
    ({ id, supplierId: undefined, supplierText: '', certRequired: true, certException: '', stage: 'abgeschlossen', createdAt: '2026-11-01T08:00:00Z', ...o });
  const match = (t: string) => t === 'Muster Stahl';
  const orders = [O('a', { supplierId: 's1' }), O('b', { supplierId: 's1' }), O('c', { supplierId: 's1', certException: 'Lieferant liefert nachträglich per Post' }), O('d', { supplierText: 'Muster Stahl' }), O('e', { supplierText: 'Unbekannt GmbH' }),
    O('f', { supplierId: 's1', certRequired: false }), O('g', { supplierId: 's1', createdAt: '2025-01-01T00:00:00Z' }), O('h', { supplierId: 's2' })];
  const k = certKpi('s1', [], orders, new Set(['a', 'd']), '2026-12-19', match);
  assert.equal(k.required, 4); assert.equal(k.withCert, 2); assert.equal(k.exceptions, 1); assert.equal(k.viaName, 1);
  assert.equal(unassignedRequired(orders, match, '2026-12-19'), 1);
});

test('Parität mit der Datenbank: Einheitentabelle steht in der Migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261219140000_zeugnispruefung.sql', import.meta.url), 'utf8');
  for (const [k, [fam, e]] of Object.entries(UNIT_TABLE)) assert.ok(sql.includes(`('${k}', '${fam}', ${e})`), `Einheit ${k} fehlt oder weicht in der Migration ab`);
  const n = (sql.match(/^\s+\('[^']+', '[a-z_]+', -?\d+\),?$/gm) ?? []).length;
  assert.equal(n, Object.keys(UNIT_TABLE).length, 'gleiche Anzahl Einheiten');
});
