// Logik-Tests: Aufgabenpriorität (AP) als führende Größe in Listen, Sortierung und Verweisen – Start: npm run test:logic
import test from 'node:test';
import assert from 'node:assert/strict';
import { apOf, apText, byApDesc, isApHigh, rowAp } from './fmeaLogic.ts';

const r = (b: number, a: number, e: number) => ({ b, a, e });

test('isApHigh folgt der AP, nicht der RPZ-Schwelle', () => {
  // RPZ 7·2·8 = 112 > 100, aber AP nicht hoch
  const x = r(7, 2, 8);
  assert.ok(x.b * x.a * x.e > 100);
  assert.equal(isApHigh(x), rowAp(x) === 'H');
  assert.equal(isApHigh(r(9, 9, 9)), true);
  assert.equal(isApHigh(r(1, 10, 10)), false);
});

test('byApDesc sortiert erst nach AP, dann nach Produkt als Tiebreaker', () => {
  const rows = [r(1, 10, 10), r(10, 10, 10), r(9, 5, 5), r(10, 10, 9)];
  const sorted = [...rows].sort(byApDesc);
  assert.deepEqual(sorted[0], r(10, 10, 10));
  const aps = sorted.map(rowAp);
  const rank = { H: 2, M: 1, L: 0 } as const;
  for (let i = 1; i < aps.length; i++) assert.ok(rank[aps[i - 1]] >= rank[aps[i]]);
  assert.equal(rowAp(sorted[sorted.length - 1]), apOf(1, 10, 10));
});

test('apText nennt die Priorität und die Einzelwerte, keine RPZ', () => {
  const t = apText(r(9, 5, 6));
  assert.match(t, /^AP (hoch|mittel|niedrig) \(B9 A5 E6\)$/);
  assert.doesNotMatch(t, /RPZ/);
});

// ---------- Paket 0.2: Bewertungsregel-Version (Regel 1 = Altbestand, Regel 2 = aktuell) ----------
import { H_FROM, M_FROM, RULE_CURRENT, RULE_V2_TEXT, apOfV1, apOfV2, needsAction, rowAp2, ruleOfDoc, withRule, CATALOG } from './fmeaLogic.ts';
import type { AP } from './fmeaLogic.ts';

const rank: Record<AP, number> = { L: 0, M: 1, H: 2 };
const N = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

test('Regel 2 ist über alle 1.000 B/A/E-Kombinationen monoton (kein Wert wird bei schlechterer Bewertung besser)', () => {
  let count = 0;
  for (const b of N) for (const a of N) for (const e of N) {
    count++;
    const p = rank[apOfV2(b, a, e)];
    if (b < 10) assert.ok(rank[apOfV2(b + 1, a, e)] >= p, `B ${b}→${b + 1} bei A${a} E${e}`);
    if (a < 10) assert.ok(rank[apOfV2(b, a + 1, e)] >= p, `A ${a}→${a + 1} bei B${b} E${e}`);
    if (e < 10) assert.ok(rank[apOfV2(b, a, e + 1)] >= p, `E ${e}→${e + 1} bei B${b} A${a}`);
  }
  assert.equal(count, 1000);
});

test('Regel 1 (Altbestand) ist ebenfalls monoton und unverändert eingefroren', () => {
  for (const b of N) for (const a of N) for (const e of N) {
    const p = rank[apOfV1(b, a, e)];
    if (b < 10) assert.ok(rank[apOfV1(b + 1, a, e)] >= p);
    if (a < 10) assert.ok(rank[apOfV1(b, a + 1, e)] >= p);
    if (e < 10) assert.ok(rank[apOfV1(b, a, e + 1)] >= p);
  }
  // Stichproben, die vor Paket 0.2 so berechnet wurden
  assert.equal(apOfV1(9, 6, 1), 'M');
  assert.equal(apOfV1(1, 10, 10), 'L');
  assert.equal(apOfV1(10, 1, 10), 'L');
  assert.equal(apOfV1(7, 2, 8), 'M');
  assert.equal(apOfV1(5, 4, 4), 'L');
  assert.equal(apOfV1(9, 6, 5), 'H');
  assert.equal(apOfV1(8, 8, 7), 'H');
});

test('Regel 2: Sicherheit/Gesetz zieht früh auf hoch, geringe Bedeutung nie künstlich hoch', () => {
  assert.equal(apOfV2(10, 3, 3), 'H');
  assert.equal(apOfV2(9, 4, 3), 'H');
  assert.equal(apOfV2(9, 3, 4), 'M'); // 2·3+4 = 10 < 11
  assert.equal(apOfV2(10, 10, 10), 'H');
  for (const b of [1, 2, 3, 4]) for (const a of N) for (const e of N) assert.notEqual(apOfV2(b, a, e), 'H', `B${b} A${a} E${e}`);
  for (const a of N) for (const e of N) assert.equal(apOfV2(1, a, e), 'L');
  assert.equal(apOfV2(5, 10, 10), 'H');
  assert.equal(apOfV2(5, 9, 9), 'H');
  assert.equal(apOfV2(5, 7, 7), 'M');
});

test('Regel 2: drei Praxisfälle', () => {
  assert.equal(apOfV2(8, 9, 1), 'H'); // hohe Häufigkeit wird trotz sicherer Entdeckung nicht durchgewunken
  assert.equal(apOfV2(5, 8, 8), 'H'); // Mittelfeld
  assert.equal(apOfV2(1, 10, 10), 'L');
  assert.equal(apOfV2(10, 1, 10), 'L');
  // chronische Fehler bei niedrigem B: Maßnahmenpflicht
  for (const b of [2, 3, 4]) for (const e of N) {
    assert.equal(needsAction({ b, a: 9, e, ruleVersion: 2 }), true);
    assert.equal(needsAction({ b, a: 10, e, ruleVersion: 2 }), true);
  }
  assert.equal(needsAction({ b: 1, a: 10, e: 10, ruleVersion: 2 }), false);
  assert.equal(needsAction({ b: 4, a: 8, e: 10, ruleVersion: 2 }), false);
});

test('Regel 2: A = 1 (ausgeschlossen) ist immer niedrig, Schwellen sind konsistent', () => {
  for (const b of N) for (const e of N) assert.equal(apOfV2(b, 1, e), 'L');
  for (let i = 0; i < 10; i++) {
    assert.ok(M_FROM[i] <= H_FROM[i], `B${i + 1}`);
    if (i > 0) { assert.ok(H_FROM[i] <= H_FROM[i - 1]); assert.ok(M_FROM[i] <= M_FROM[i - 1]); }
  }
  assert.equal(RULE_V2_TEXT.length, 3);
});

test('Bestandsschutz: ohne Vermerk gilt Regel 1, nur ein ausdrücklicher Vermerk schaltet Regel 2', () => {
  assert.equal(RULE_CURRENT, 2);
  assert.equal(ruleOfDoc(undefined), 1);
  assert.equal(ruleOfDoc({ scope: {} }), 1);
  assert.equal(ruleOfDoc({ scope: { ruleVersion: 1 } }), 1);
  assert.equal(ruleOfDoc({ scope: { ruleVersion: 2 } }), 2);
  assert.equal(ruleOfDoc({ scope: { ruleVersion: 7 } }), 1);
  // Gleiche Zahlen, unterschiedliche Regel: B9 A4 E3 → alt nicht hoch, neu hoch; Altbestand ändert sich nicht
  const base = { b: 9, a: 4, e: 3 };
  assert.equal(rowAp({ ...base, ruleVersion: 1 }), apOfV1(9, 4, 3));
  assert.equal(rowAp(base), apOfV1(9, 4, 3)); // ohne Angabe = Regel 1
  assert.equal(rowAp({ ...base, ruleVersion: 2 }), 'H');
  assert.notEqual(apOfV1(9, 4, 3), 'H');
});

test('withRule vergibt die Regel je Dokument; rowAp2 und needsAction folgen ihr', () => {
  const docs = [{ id: 'alt', scope: {} }, { id: 'neu', scope: { ruleVersion: 2 as const } }];
  const rows = [{ docId: 'alt', b: 9, a: 4, e: 3 }, { docId: 'neu', b: 9, a: 4, e: 3 }, { docId: 'fremd', b: 9, a: 4, e: 3 }];
  const [alt, neu, fremd] = withRule(rows, docs);
  assert.deepEqual([alt.ruleVersion, neu.ruleVersion, fremd.ruleVersion], [1, 2, 1]);
  assert.equal(isApHigh(alt), false);
  assert.equal(isApHigh(neu), true);
  assert.equal(rowAp2({ ...neu, b2: 9, a2: 2, e2: 2 }), apOfV2(9, 2, 2));
  assert.equal(rowAp2({ ...alt, b2: 9, a2: 2, e2: 2 }), apOfV1(9, 2, 2));
  // Regel 1: B ≥ 9 verlangt immer eine Maßnahme; Regel 2 nur bei AP hoch
  assert.equal(needsAction({ b: 9, a: 1, e: 1, ruleVersion: 1 }), true);
  assert.equal(needsAction({ b: 9, a: 1, e: 1, ruleVersion: 2 }), false);
  assert.equal(needsAction(neu), true);
});

test('byApDesc und apText arbeiten mit der Regel der Zeile', () => {
  const list = [{ b: 9, a: 4, e: 3, ruleVersion: 1 as const }, { b: 9, a: 4, e: 3, ruleVersion: 2 as const }];
  const sorted = [...list].sort(byApDesc);
  assert.equal(sorted[0].ruleVersion, 2); // nur nach Regel 2 hoch
  assert.equal(apText(list[1]), 'AP hoch (B9 A4 E3)');
  assert.doesNotMatch(apText(list[0]), /hoch/);
});

test('Skalen: je 10 Stufen, lückenlos, Bezeichnungen und Texte vorhanden', () => {
  for (const t of ['pfmea', 'dfmea'] as const) for (const k of ['b', 'a', 'e'] as const) {
    const c = CATALOG[t][k];
    assert.deepEqual(c.map((x) => x.n), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    c.forEach((x) => { assert.ok(x.label.trim().length > 0); assert.ok(x.text.trim().length > 20); });
  }
});
