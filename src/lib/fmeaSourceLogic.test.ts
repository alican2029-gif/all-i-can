// Logik-Tests Paket 2.1: vier Fehlerarten, Altbestand, Mehrfachquellen (Revisionsstand, Soft-Unlink, Wiederverknüpfung, Einfrieren)
// und die Anbindung an das Gedächtnis (memoryLogic) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAILURE_KINDS, SOURCE_TYPES, diffSources, failureKindInfo, legacySourceOf, linkProblem, parseFailureKind, quellenForSnapshot, removedSourcesOfRow, rowSourcesForMemory, sourceCandidates, sourceFromRow, sourceInfo, sourcesOfRow, type FmeaSourceRow } from './fmeaSourceLogic.ts';
import { CATALOG } from './fmeaLogic.ts';
import { earlierCauses, fieldFrequency, provenMeasures, queryOfFmeaRow, type MemoryHistory, type MemoryQuery } from './memoryLogic.ts';
import type { Defect, FmeaDoc, FmeaRow, FmeaRowSource, Measure, Report8D } from '../types.ts';

const NOW = Date.parse('2026-12-18T12:00:00Z');
const REF = { productId: 'p1' };
const U1 = '00000000-0000-4000-8000-000000000001'; const U2 = '00000000-0000-4000-8000-000000000002';
const src = (id: string, o: Partial<FmeaRowSource> = {}): FmeaRowSource => ({ id, docId: 'dx', rowId: 'r1', type: '8d', sourceId: 's-' + id, label: '8D ' + id, note: '', revFrom: 1, removed: false, createdAt: `2026-12-0${id.length}T08:00:00Z`, ...o });

test('vier Fehlerarten mit Alltagsnamen, Altbestand bleibt leer', () => {
  assert.deepEqual(FAILURE_KINDS.map((k) => k.value), ['ausfall', 'teilfunktion', 'sporadisch', 'unbeabsichtigt']);
  assert.deepEqual(FAILURE_KINDS.map((k) => k.label), ['Komplettausfall / Funktion fehlt', 'Teilfunktion – zu schwach oder zu stark', 'Zeitweiser / sporadischer Fehler', 'Unbeabsichtigte Funktion']);
  assert.ok(FAILURE_KINDS.every((k) => k.short.length <= 10 && k.hint.length > 10), 'kompakter Chip-Text und Hilfetext');
  assert.equal(parseFailureKind(undefined), null); assert.equal(parseFailureKind(null), null); assert.equal(parseFailureKind(''), null);
  assert.equal(parseFailureKind('kaputt'), null); assert.equal(parseFailureKind('sporadisch'), 'sporadisch');
  assert.equal(failureKindInfo('ausfall')!.short, 'Fällt aus'); assert.equal(failureKindInfo(null), null);
});
test('A-Skala: Stufe 9 und 10 nennen auch chronisch häufige Fehler im laufenden Betrieb (beide FMEA-Arten)', () => {
  for (const t of ['pfmea', 'dfmea'] as const) {
    const a9 = CATALOG[t].a.find((c) => c.n === 9)!; const a10 = CATALOG[t].a.find((c) => c.n === 10)!;
    assert.match(a9.text, /chronisch häufig/); assert.match(a9.text, /laufenden Betrieb/); assert.match(a9.text, /50/);
    assert.match(a10.text, /fast jedem|ständig/);
    assert.equal(CATALOG[t].a.length, 10);
  }
});

test('Quellentypen: fünf feste Typen', () => { assert.deepEqual(SOURCE_TYPES.map((t) => t.value), ['8d', 'defect', 'audit', 'protocol', 'document']); });
test('Mehrfachquellen: aktive Liste, Stand je Revision, Historie entfernter', () => {
  const all = [src('a', { revFrom: 1 }), src('bb', { revFrom: 1, removed: true, removedInRev: 2 }), src('ccc', { revFrom: 2 }), src('dddd', { revFrom: 2, removed: true, removedInRev: 2 }), src('e', { rowId: 'r2' })];
  assert.deepEqual(sourcesOfRow(all, 'r1').map((s) => s.id), ['a', 'ccc']);
  assert.deepEqual(sourcesOfRow(all, 'r1', 1).map((s) => s.id), ['a', 'bb'], 'Revision 1: noch mit der später entfernten Quelle');
  assert.deepEqual(sourcesOfRow(all, 'r1', 2).map((s) => s.id), ['a', 'ccc'], 'Revision 2: entfernte weg, in Rev. 2 verknüpfte da; in derselben Revision wieder entfernte nie sichtbar');
  assert.deepEqual(removedSourcesOfRow(all, 'r1').map((s) => s.id).sort(), ['bb', 'dddd']);
  assert.deepEqual(sourcesOfRow(undefined, 'r1'), []);
});
test('Verknüpfen: Duplikate nur bei aktiven, Wiederverknüpfung nach Entfernen erlaubt', () => {
  const act = [src('a', { type: 'defect', sourceId: 'd1' })];
  assert.match(linkProblem(act, 'r1', 'defect', 'd1')!, /schon verknüpft/);
  assert.equal(linkProblem(act, 'r1', 'defect', 'd2'), null);
  assert.equal(linkProblem([{ ...act[0], removed: true, removedInRev: 1 }], 'r1', 'defect', 'd1'), null, 'entfernte Quelle lässt sich erneut verknüpfen');
  assert.equal(linkProblem(act, 'r2', 'defect', 'd1'), null, 'dieselbe Quelle an anderer Zeile');
  assert.match(linkProblem([], 'r1', 'audit', '  ')!, /wählen/);
  assert.match(linkProblem([], 'r1', 'sonst' as never, 'x')!, /Unbekannt/);
  assert.match(linkProblem([], 'r1', '8d', 'rep', { sourceReportId: 'rep' })!, /ursprüngliche/);
});
test('Altbestand: Einzel-Verknüpfung (sourceReportId) bleibt sichtbar, ohne Doppelung', () => {
  const l = legacySourceOf({ id: 'r1', sourceReportId: 'rep' }, []);
  assert.deepEqual(l && { type: l.type, sourceId: l.sourceId, legacy: l.legacy }, { type: '8d', sourceId: 'rep', legacy: true });
  assert.equal(legacySourceOf({ id: 'r1', sourceReportId: null }, []), null);
  assert.equal(legacySourceOf({ id: 'r1', sourceReportId: 'rep' }, [src('a', { sourceId: 'rep' })]), null, 'schon als Mehrfachquelle geführt');
});
test('Datenbank-Abbildung: Verknüpfung ⇄ Zeile, Anlegen und Entfernen als Update (nie Löschen)', () => {
  const row: FmeaSourceRow = { id: U1, org_id: 'o', doc_id: U2, row_id: U2, source_type: 'audit', source_id: 'aud', source_label: 'A-1', note: 'n', rev_from: 2, removed: true, removed_at: '2026-12-18T10:00:00Z', removed_by: 'X', removed_in_rev: 3, frozen_rev: 2, frozen_state: { state: 'abgeschlossen' }, created_at: 't', created_by: 'Y' };
  const s = sourceFromRow(row);
  assert.deepEqual([s.type, s.revFrom, s.removed, s.removedInRev, s.frozenRev, s.frozenState], ['audit', 2, true, 3, 2, { state: 'abgeschlossen' }]);
    const fresh: FmeaRowSource = { id: U1, docId: U2, rowId: U2, type: 'defect', sourceId: 'd1', label: 'F-1', note: '', revFrom: 1, removed: false, createdAt: 't' };
  const ins = diffSources([], [fresh], 'o');
  assert.equal(ins.length, 1); assert.equal(ins[0].table, 'fmea_row_sources');
  assert.deepEqual(diffSources([fresh], [{ ...fresh, note: 'neu' }], 'o').map((o) => o.kind === 'update' && o.patch), [{ note: 'neu' }]);
  assert.deepEqual(diffSources([fresh], [fresh], 'o'), []);
  assert.deepEqual(ins[0].kind === 'insert' && ins[0].rows[0], { id: U1, org_id: 'o', doc_id: U2, row_id: U2, source_type: 'defect', source_id: 'd1', source_label: 'F-1', note: '', removed: false });
  const del = diffSources([fresh], [{ ...fresh, removed: true, removedInRev: 1 }], 'o');
  assert.deepEqual(del.map((o) => [o.kind, o.kind === 'update' && o.patch]), [['update', { removed: true }]]);
  assert.deepEqual(diffSources([fresh], [], 'o'), [], 'Verschwinden im Bestand wird nie als Löschen geschrieben');
  assert.deepEqual(diffSources([], [{ ...fresh, id: 'lokal-1' }], 'o'), [], 'Nicht-UUID-Zeilen (lokale Demo) werden nicht geschrieben');
});
test('Freigabe friert den Stand der Quellen ein (nur aktive, Zustand zum Zeitpunkt)', () => {
  const all = [src('a', { type: 'defect', sourceId: 'd1' }), src('bb', { removed: true, removedInRev: 1 }), src('ccc', { docId: 'fremd' })];
  const q = quellenForSnapshot(all, 'dx', (t, id) => (t === 'defect' && id === 'd1' ? { sourceId: id, label: 'F-1', state: 'freigegeben', to: '' } : null), '2026-12-18T10:00:00.000Z');
  assert.equal(q.length, 1); assert.deepEqual([q[0].id, q[0].type, q[0].state, q[0].ts], ['a', 'defect', 'freigegeben', '2026-12-18T10:00:00.000Z']);
  const gone = quellenForSnapshot([src('a')], 'dx', () => null, 'x');
  assert.equal(gone[0].state, 'nicht mehr auffindbar');
  assert.equal(JSON.stringify(quellenForSnapshot([], 'dx', () => null, 'x')), '[]');
});
test('Quellenauswahl: je Typ aus den vorhandenen Datensätzen', () => {
  const pool = { reports: [{ id: 'r', nr: '8D-1', title: 'Kratzer', status: 'freigegeben' }], defects: [{ id: 'd', nr: 'F-1', errorType: 'Kratzer', article: '', status: 'offen' }],
    audits: [{ id: 'a', nr: 'A-1', title: 'Prozessaudit', status: 'abgeschlossen' }], protocols: [{ id: 'p', nr: 'MP-1', artBez: 'Halter', artNr: '', status: 'freigegeben' }],
    orders: [{ id: 'o', nr: 'WE-1', article: 'Schraube', articleNo: '', result: 'nio' }], dokumente: [{ id: 'k', nr: 'AA-1', title: 'Anweisung', withdrawnAt: null, revisions: [{ rev: 3, status: 'gueltig' }] }] } as never;
  assert.deepEqual(sourceCandidates(pool, '8d').map((c) => [c.label, c.to]), [['8D-1 · Kratzer', '/8d/r']]);
  assert.equal(sourceCandidates(pool, 'protocol').length, 2); assert.equal(sourceInfo(pool, 'protocol', 'o')!.state, 'n.i.O.');
  assert.equal(sourceInfo(pool, 'document', 'k')!.state, 'gültig, Rev. 3'); assert.equal(sourceInfo(pool, 'audit', 'x'), null);
  assert.equal(sourceCandidates({ reports: [], defects: [] }, 'audit').length, 0);
});

// ---- Anbindung an das Gedächtnis ----
const defect = (id: string): Defect => ({ id, nr: `F-${id}`, createdAt: '2026-10-01T08:00:00Z', article: '', articleRef: REF, errorType: 'Oberflächenfehler', description: '', fehlerbild: 'Kratzer am Gehäuse', location: 'Montage' } as unknown as Defect);
const doc = (id: string): FmeaDoc => ({ id, nr: `FM-${id}`, nodes: [{ id: 'n1', name: 'Montage' }], scope: { productRef: REF } } as unknown as FmeaDoc);
const row = (id: string, docId: string, o: Partial<FmeaRow> = {}): FmeaRow => ({ id, nr: `K-${id}`, docId, step: 'Montage', cause: 'Späne im Spannfutter', failureMode: 'Kratzer am Gehäuse', b: 6, a: 4, e: 5, measure: '', owner: '', due: '', ...o } as FmeaRow);
const hist = (o: Partial<MemoryHistory> = {}): MemoryHistory => ({ defects: [], analyses: [], reports: [], fmea: [], fmeaDocs: [], measures: [], ...o });
const Q: MemoryQuery = { articleRef: REF, step: 'Montage', failureMode: 'Kratzer am Gehäuse', cause: '', now: NOW };

test('Gedächtnis: gewählte Fehlerart filtert FMEA-Zeilen mit anderer Fehlerart, gleiche steigt nach oben, leere bleibt', () => {
  const h = hist({ fmeaDocs: [doc('x'), doc('y'), doc('z')], fmea: [
    row('f1', 'x', { cause: 'Späne im Spannfutter', failureKind: 'teilfunktion' }),
    row('f2', 'y', { cause: 'Grat an der Auflage', failureKind: 'ausfall' }),
    row('f3', 'z', { cause: 'Verschmutzte Auflage', failureKind: null })] });
  assert.deepEqual(earlierCauses({ ...Q, failureKind: null }, h).filter((c) => c.field === 'cause').map((c) => c.text).sort(), ['Grat an der Auflage', 'Späne im Spannfutter', 'Verschmutzte Auflage']);
  const t = earlierCauses({ ...Q, failureKind: 'teilfunktion' }, h).filter((c) => c.field === 'cause');
  assert.deepEqual(t.map((c) => c.text), ['Späne im Spannfutter', 'Verschmutzte Auflage'], 'andere Fehlerart („ausfall“) weg, Altbestand ohne Fehlerart bleibt, gleiche zuerst');
});
test('Gedächtnis: Mehrfachquellen erscheinen als Quellenchips (auch Fehler und 8D von weiteren Quellen)', () => {
  const h = hist({ defects: [defect('d1')], reports: [{ id: 'r9', nr: '8D-9' } as Report8D], fmeaDocs: [doc('x')], fmea: [row('f1', 'x')],
    rowSources: rowSourcesForMemory([src('a', { rowId: 'f1', type: 'defect', sourceId: 'd1' }), src('bb', { rowId: 'f1', type: '8d', sourceId: 'r9' }), src('ccc', { rowId: 'f1', type: 'audit', sourceId: 'au' }), src('dddd', { rowId: 'f1', type: 'defect', sourceId: 'dx', removed: true, removedInRev: 1 })]) });
  const c = earlierCauses(Q, h).find((x) => x.field === 'cause')!;
  assert.deepEqual(c.sources.map((s) => s.to), ['/fmea/x/s4', '/fehler/d1', '/8d/r9']);
});
test('Gedächtnis: Fehler, die nur mit einer anderen Fehlerart verknüpft sind, zählen nicht in die Häufigkeit', () => {
  const defs = ['1', '2', '3', '4'].map(defect);
  const h = hist({ defects: defs, fmeaDocs: [doc('x'), doc('y')], fmea: [row('fa', 'x', { failureKind: 'sporadisch' }), row('fb', 'y', { failureKind: 'ausfall' })],
    rowSources: { fa: [{ type: 'defect', id: '1' }], fb: [{ type: 'defect', id: '2' }, { type: 'defect', id: '3' }] } });
  assert.equal(fieldFrequency(Q, h).basis, 4, 'ohne gewählte Fehlerart zählen alle');
  const f = fieldFrequency({ ...Q, failureKind: 'sporadisch' }, h);
  assert.equal(f.basis, 2, 'Fehler 2 und 3 gehören zu „ausfall“ und fallen weg; 1 (passend) und 4 (ohne Verknüpfung) bleiben');
  assert.deepEqual(f.sources.map((s) => s.id).sort(), ['1', '4']);
});
test('Gedächtnis: wirksame Maßnahmen aus FMEA-Zeilen anderer Fehlerart werden nicht vorgeschlagen', () => {
  const m = (id: string, refId: string): Measure => ({ id, title: id === '1' ? 'Spannfutter mit Kunststoffbacken ausrüsten' : 'Absaugung an der Auflage nachrüsten', owner: 'X', due: '2026-09-01', done: true, refType: 'fmea', refId, phase: 'FMEA', createdAt: '', verifyResult: 'wirksam', verifyAt: '2026-11-12T00:00:00Z' } as unknown as Measure);
  const h = hist({ fmeaDocs: [doc('x'), doc('y')], fmea: [row('fa', 'x', { failureKind: 'sporadisch' }), row('fb', 'y', { failureKind: 'ausfall' })], measures: [m('1', 'fa'), m('2', 'fb')] });
  assert.equal(provenMeasures({ ...Q, cause: 'Späne im Spannfutter' }, h).length, 2);
  assert.deepEqual(provenMeasures({ ...Q, cause: 'Späne im Spannfutter', failureKind: 'sporadisch' }, h).map((x) => x.sources[0].id), ['x']);
});
test('Anfrage aus FMEA-Zeile trägt die Fehlerart mit', () => {
  const q = queryOfFmeaRow(row('f1', 'x', { failureKind: 'unbeabsichtigt' }), doc('x'), NOW);
  assert.equal(q.failureKind, 'unbeabsichtigt'); assert.equal(queryOfFmeaRow(row('f2', 'x'), doc('x'), NOW).failureKind, null);
});
