// Logik-Tests Paket 2.2: Brücke FMEA ↔ Prüfkarte ↔ Maßprotokoll (Verknüpfung, Planstand, Lücken-Liste mit Regel 1/2 und A ≥ 9,
// n.i.O.-Feldbeleg bei Entwurf und freigegebener FMEA) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addLink, bridgeLinks, bridgeSummary, confirmLink, evidenceAction, evidenceOfRow, fieldEvidence, fmeaGaps, linksOfRow, planstand, recordStats, removeLink } from './bridgeLogic.ts';
import type { Dokument, DokRevision, FmeaDoc, FmeaRow, MassProtokoll, MassRow, PkMerkmal } from '../types.ts';

const doc = (id: string, o: Partial<FmeaDoc> = {}): FmeaDoc => ({ id, nr: 'PF-' + id, rev: 1, status: 'in_arbeit', scope: { ruleVersion: 2 }, ...o } as unknown as FmeaDoc);
const row = (id: string, b: number, a: number, e: number, o: Partial<FmeaRow> = {}): FmeaRow => ({ id, nr: 'F-' + id, docId: 'd1', step: 'Bohren', failureMode: 'zu tief', b, a, e, special: '', ...o } as unknown as FmeaRow);
const mk = (id: string, name: string, fmea?: PkMerkmal['fmea']): PkMerkmal => ({ id, art: 'mess', merkmal: name, soll: 10, plus: 0.1, minus: -0.1, einheit: 'mm', stellen: 1, kriterium: '', mittel: 'messschieber', intervall: 'jedes', n: 10, intervallText: '', ...(fmea ? { fmea } : {}) });
const rev = (n: number, status: DokRevision['status'], merkmale: PkMerkmal[]): DokRevision => ({ rev: n, status, card: { team: '', machine: '', article: '', part: 'Bauteil', merkmale } } as unknown as DokRevision);
const card = (id: string, revisions: DokRevision[], o: Partial<Dokument> = {}): Dokument => ({ id, nr: 'PA-' + id, title: 'Karte ' + id, mode: 'pruefkarte', withdrawnAt: null, revisions, ...o } as unknown as Dokument);
const L = (rowId: string, revNo = 1, docId = 'd1') => ({ docId, rowId, rev: revNo, label: `PF-${docId} / F-${rowId}` });
const mrow = (feature: string, nominal: number, ist: number): MassRow => ({ id: feature, nr: 1, feature, kind: 'linear', nominal, plus: 0.1, minus: -0.1, ist } as unknown as MassRow);
const proto = (id: string, o: Partial<MassProtokoll> = {}): MassProtokoll => ({ id, nr: 'MP-' + id, status: 'freigegeben', signedAt: '2026-12-01T10:00:00Z', cardDocId: 'k1', cardRev: 1, rows: [mrow('Länge', 10, 10.5)], ...o } as unknown as MassProtokoll);

test('Verknüpfen: Verweis mit FMEA-Revision, kein Doppel, mehrere Zeilen je Merkmal, Lösen im Entwurf', () => {
  const m = mk('m1', 'Länge');
  const a = addLink(m, { id: 'r1', docId: 'd1', nr: 'F-r1' }, { rev: 3, nr: 'PF-d1' })!;
  assert.deepEqual(a.fmea, [{ docId: 'd1', rowId: 'r1', rev: 3, label: 'PF-d1 / F-r1' }]);
  assert.equal(addLink(a, { id: 'r1', docId: 'd1', nr: 'F-r1' }, { rev: 3, nr: 'PF-d1' }), null, 'doppelt abgelehnt');
  const b = addLink(a, { id: 'r2', docId: 'd1', nr: 'F-r2' }, { rev: 3, nr: 'PF-d1' })!;
  assert.equal(b.fmea!.length, 2);
  const c = removeLink(b, 'r1'); assert.deepEqual(c.fmea!.map((x) => x.rowId), ['r2']);
  assert.equal('fmea' in removeLink(c, 'r2'), false, 'ohne Verweis kein leeres Feld');
  assert.equal(m.fmea, undefined, 'Original unverändert');
});
test('bridgeLinks: gültige und offene Revision, nicht zurückgezogene Karten, Entwurf nicht doppelt', () => {
  const k = card('k1', [rev(2, 'entwurf', [mk('m1', 'Länge', [L('r1')]), mk('m2', 'Winkel', [L('r2')])]), rev(1, 'gueltig', [mk('m1', 'Länge', [L('r1')])]), rev(0, 'ersetzt', [mk('m1', 'Länge', [L('r9')])])]);
  const gone = card('k2', [rev(1, 'gueltig', [mk('m1', 'Länge', [L('r1')])])], { withdrawnAt: '2026-01-01' });
  const text = { id: 't', nr: 'D', title: 't', mode: 'text', withdrawnAt: null, revisions: [] } as unknown as Dokument;
  const all = bridgeLinks([k, gone, text]);
  assert.equal(all.length, 3);
  assert.deepEqual(linksOfRow(all, 'r1').map((x) => x.state), ['gueltig'], 'derselbe Verweis in Entwurf und gültig zählt einmal');
  assert.deepEqual(linksOfRow(all, 'r2').map((x) => [x.state, x.merkmalNr]), [['entwurf', 2]]);
  assert.deepEqual(linksOfRow(all, 'r9'), [], 'ersetzte Revision zählt nicht');
});
test('Planstand: gleiche Revision aktuell, neuere FMEA-Revision veraltet, Zeile weg', () => {
  const docs = [doc('d1', { rev: 3 })]; const rows = [row('r1', 5, 5, 5)];
  assert.equal(planstand(L('r1', 3), docs, rows).state, 'aktuell');
  const old = planstand(L('r1', 2), docs, rows);
  assert.equal(old.state, 'veraltet'); assert.match(old.text, /FMEA aktualisiert/); assert.match(old.text, /Prüfkarte prüfen/); assert.equal(old.currentRev, 3);
  assert.equal(planstand(L('rX', 3), docs, rows).state, 'zeile_fehlt');
  assert.equal(planstand(L('r1', 3, 'dX'), docs, rows).state, 'zeile_fehlt');
  assert.equal(planstand(confirmLink(mk('m', 'x', [L('r1', 2)]), 'r1', 3).fmea![0], docs, rows).state, 'aktuell', 'bestätigter Stand zieht nach');
});
test('Lücken-Liste Regel 2: AP hoch und A ≥ 9 ohne gültige Prüfkarte, Rest nicht', () => {
  const docs = [doc('d1')];
  const rows = [row('hoch', 9, 6, 6), row('a9', 3, 9, 1), row('b9', 9, 1, 1), row('niedrig', 2, 2, 2), row('b1a9', 1, 9, 9)];
  const gaps = fmeaGaps(docs, rows, []);
  assert.deepEqual(gaps.map((g) => g.rowId).sort(), ['a9', 'hoch']);
  const a9 = gaps.find((g) => g.rowId === 'a9')!; assert.ok(a9.reasons.some((r) => /Pflichtregel/.test(r)));
  assert.equal(a9.to, '/fmea/d1/s5');
  assert.equal(gaps[0].ap, 'H', 'hohe AP zuerst');
});
test('Lücken-Liste Regel 1: B ≥ 9 oder A ≥ 9 zählt, Besondere Merkmale immer', () => {
  const docs = [doc('d1', { scope: {} as FmeaDoc['scope'] })];
  const rows = [row('b9', 9, 1, 1), row('sp', 2, 2, 2, { special: 'sicherheit' }), row('ok', 2, 2, 2)];
  const gaps = fmeaGaps(docs, rows, []);
  assert.deepEqual(gaps.map((g) => g.rowId).sort(), ['b9', 'sp']);
  assert.ok(gaps.find((g) => g.rowId === 'sp')!.reasons.includes('Besonderes Merkmal: Sicherheit'));
});
test('Lücken-Liste: gültiger Verweis schließt die Lücke, nur Entwurf nicht (aber vermerkt), andere FMEA unberührt, Filter je FMEA', () => {
  const docs = [doc('d1'), doc('d2', { nr: 'PF-d2' })];
  const rows = [row('r1', 9, 6, 6), row('r2', 9, 6, 6), row('r3', 9, 6, 6), row('x', 9, 6, 6, { docId: 'd2' })];
  const links = bridgeLinks([card('k1', [rev(2, 'entwurf', [mk('m', 'a', [L('r2')])]), rev(1, 'gueltig', [mk('m', 'a', [L('r1')])])])]);
  const gaps = fmeaGaps(docs, rows, links);
  assert.deepEqual(gaps.map((g) => g.rowId).sort(), ['r2', 'r3', 'x']);
  assert.equal(gaps.find((g) => g.rowId === 'r2')!.draftOnly, true); assert.equal(gaps.find((g) => g.rowId === 'r3')!.draftOnly, false);
  assert.deepEqual(fmeaGaps(docs, rows, links, 'd2').map((g) => g.rowId), ['x']);
  const sum = bridgeSummary({ dokumente: [card('k1', [rev(1, 'gueltig', [mk('m', 'a', [L('r1', 1)])])])], fmeaDocs: [doc('d1', { rev: 2 })], fmea: [row('r1', 9, 6, 6)] }, 'd1');
  assert.equal(sum.gaps.length, 0); assert.equal(sum.stale.length, 1, 'Karte hängt auf älterem FMEA-Stand');
});
test('Prüfungen an der Maschine je Zeile: nur über gültige Verweise', () => {
  const links = bridgeLinks([card('k1', [rev(1, 'gueltig', [mk('m1', 'Länge', [L('r1')]), mk('m2', 'Winkel')])])]);
  const recs = [{ dokId: 'k1', merkmalId: 'm1', ok: true }, { dokId: 'k1', merkmalId: 'm1', ok: false }, { dokId: 'k1', merkmalId: 'm2', ok: false }, { dokId: 'k9', merkmalId: 'm1', ok: false }];
  assert.deepEqual(recordStats(links, recs, 'r1'), { total: 2, nok: 1 });
  assert.deepEqual(recordStats(links, undefined, 'r1'), { total: 0, nok: 0 });
});
test('n.i.O.-Feldbeleg: nur abgeschlossene Protokolle mit Kartenbezug und n.i.O.; Zuordnung über Merkmalsnamen, sonst über die Karte', () => {
  const k = card('k1', [rev(1, 'gueltig', [mk('m1', 'Länge', [L('r1')]), mk('m2', 'Winkel', [L('r2')])])]);
  const ev = fieldEvidence([proto('p1')], [k]);
  assert.deepEqual(ev.map((e) => [e.rowId, e.match, e.nok]), [['r1', 'merkmal', 1]], 'Länge n.i.O. → nur die Zeile des Merkmals Länge');
  assert.equal(ev[0].protocolNr, 'MP-p1'); assert.equal(ev[0].cardNr, 'PA-k1');
  const wide = fieldEvidence([proto('p2', { rows: [mrow('Gewinde', 10, 11)] })], [k]);
  assert.deepEqual(wide.map((e) => [e.rowId, e.match]).sort(), [['r1', 'karte'], ['r2', 'karte']]);
  assert.deepEqual(fieldEvidence([proto('p3', { rows: [mrow('Länge', 10, 10.05)] })], [k]), [], 'i.O. → kein Beleg');
  assert.deepEqual(fieldEvidence([proto('p4', { status: 'in_arbeit' })], [k]), [], 'noch nicht abgeschlossen');
  assert.deepEqual(fieldEvidence([proto('p5', { cardDocId: undefined })], [k]), [], 'ohne Kartenbezug');
  assert.deepEqual(fieldEvidence([proto('p6', { cardRev: 7 })], [k]), [], 'Revision nicht vorhanden');
  assert.equal(evidenceOfRow(fieldEvidence([proto('p1'), proto('p7', { signedAt: '2026-12-10T10:00:00Z' })], [k]), 'r1')[0].protocolNr, 'MP-p7', 'neuester zuerst');
});
test('n.i.O.-Feldbeleg: Entwurf per Klick übernehmbar, freigegebene FMEA nur Hinweis, schon verknüpft erkannt', () => {
  const e = { rowId: 'r1', protocolId: 'p1' };
  assert.equal(evidenceAction(e, { status: 'in_arbeit' }, []).kind, 'verknuepfbar');
  assert.equal(evidenceAction(e, { status: 'in_pruefung' }, undefined).kind, 'verknuepfbar');
  const f = evidenceAction(e, { status: 'freigegeben' }, []);
  assert.equal(f.kind, 'hinweis'); assert.equal((f as { text: string }).text, 'n.i.O.-Feldbeleg vorhanden – bei nächster Revision berücksichtigen');
  const s = { id: 's', rowId: 'r1', type: 'protocol', sourceId: 'p1', removed: false } as never;
  assert.equal(evidenceAction(e, { status: 'freigegeben' }, [s]).kind, 'verknuepft');
  assert.equal(evidenceAction(e, { status: 'in_arbeit' }, [{ ...(s as object), removed: true } as never]).kind, 'verknuepfbar', 'entfernte Quelle zählt nicht');
});
