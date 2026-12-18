// Logik-Tests Lessons Learned (Paket 2.3): Risikosenkung nach Regel 1/2, wirksame Standards, Fehlerarten/Quellen, Restrisiken mit Lücken-Kennzahl,
// leere und kleine FMEA, Bestandsschutz beim Einfrieren – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanNotes, deriveLessons, frozenLessonsOf, frozenLessonsOfDocs, lessonsForSnapshot, lessonsOfState, lessonsStale, MAX_NOTES, NOTE_MAX_LEN, type LessonsInput } from './lessonsLogic.ts';
import { apOf, needsAction } from './fmeaLogic.ts';
import type { FieldEvidence } from './bridgeLogic.ts';
import type { FmeaDoc, FmeaRow, FmeaRowSource, FmeaVersion, Measure } from '../types.ts';

const doc = (o: Partial<FmeaDoc> & { rule?: 1 | 2 } = {}): LessonsInput['doc'] => ({ nodes: [{ id: 'n1', parentId: null, name: 'Montage', kind: 'Prozessschritt' }, { id: 'n2', parentId: null, name: 'Prüfung', kind: 'Prozessschritt' }],
  scope: { ...(o.rule === 2 ? { ruleVersion: 2 as const } : {}) } as FmeaDoc['scope'] });
const row = (nr: string, o: Partial<FmeaRow> = {}): FmeaRow => ({ id: `r-${nr}`, nr, docId: 'd1', nodeId: 'n1', step: 'Montage', failureMode: `Fehler ${nr}`, cause: `Ursache ${nr}`, effect: '', controls: '', b: 5, a: 4, e: 4, measure: '', owner: '', due: '', status: 'in_arbeit',
  sourceReportId: null, createdAt: '', actionStatus: 'offen', ...o } as FmeaRow);
const measure = (rowId: string, o: Partial<Measure> = {}): Measure => ({ id: `m-${rowId}`, title: 'Anschlag mit Lehre absichern', owner: 'X', due: '2026-09-01', done: true, doneAt: null, refType: 'fmea', refId: rowId, phase: 'FMEA', createdAt: '', verifyResult: 'wirksam', verifyAt: '2026-11-12', ...o } as Measure);
const src = (rowId: string, o: Partial<FmeaRowSource> = {}): FmeaRowSource => ({ id: `s-${rowId}-${o.sourceId ?? 'x'}`, docId: 'd1', rowId, type: '8d', sourceId: 'x', label: '8D-2026-001 · Kratzer', note: '', revFrom: 1, removed: false, createdAt: '2026-10-01', ...o } as FmeaRowSource);
const input = (rows: FmeaRow[], o: Partial<LessonsInput> = {}): LessonsInput => ({ doc: doc(), rows, ...o });
const texts = (r: ReturnType<typeof deriveLessons>, group?: string) => r.items.filter((i) => !group || i.group === group).map((i) => i.text);

// Gute Beispielwerte, deren AP-Wirkung die Tests selbst gegenprüfen (keine stillen Annahmen über die Tabelle)
const HIGH = { b: 9, a: 7, e: 7 };       // Regel 1: AP hoch
const LOW = { b2: 9, a2: 2, e2: 2 };      // nach Maßnahme: nicht mehr hoch
test('Voraussetzung der Beispielwerte (Regel 1 und 2)', () => {
  assert.equal(apOf(HIGH.b, HIGH.a, HIGH.e, 1), 'H');
  assert.notEqual(apOf(LOW.b2, LOW.a2, LOW.e2, 1), 'H');
  assert.equal(apOf(HIGH.b, HIGH.a, HIGH.e, 2), 'H');
  assert.notEqual(apOf(LOW.b2, LOW.a2, LOW.e2, 2), 'H');
});

test('Risikosenkung: nur abgeschlossene Maßnahme mit Neubewertung und echtem AP-Abfall zählt', () => {
  const rows = [
    row('P-01', { ...HIGH, ...LOW, measure: 'Anschlag mit Lehre absichern', actionStatus: 'abgeschlossen' }),
    row('P-02', { ...HIGH, ...LOW, measure: 'Noch offen', actionStatus: 'in_umsetzung' }),             // nicht abgeschlossen
    row('P-03', { ...HIGH, measure: 'Ohne Neubewertung', actionStatus: 'abgeschlossen' }),             // keine Neubewertung
    row('P-04', { b: 3, a: 3, e: 3, b2: 3, a2: 3, e2: 3, measure: 'Ohne Wirkung', actionStatus: 'abgeschlossen' }),  // AP gleich
  ];
  const r = deriveLessons(input(rows));
  const s = texts(r, 'senkung');
  assert.equal(s.length, 1);
  assert.match(s[0], /P-01/); assert.match(s[0], /hoch → /); assert.match(s[0], /Anschlag mit Lehre absichern/);
  assert.equal(r.stats.reduced, 1);
});
test('Risikosenkung: Sortierung nach Größe des Abfalls, höchstens drei Einzelpunkte, Rest als Sammelzeile', () => {
  const rows = ['P-01', 'P-02', 'P-03', 'P-04', 'P-05'].map((n, i) => row(n, { ...HIGH, ...LOW, measure: `Maßnahme ${n}`, actionStatus: 'abgeschlossen', e: 7 + (i % 2) }));
  const r = deriveLessons(input(rows));
  const s = r.items.filter((i) => i.group === 'senkung');
  assert.equal(s.length, 4);
  assert.match(s[3].text, /Weitere 2 Zeilen/);
  assert.equal(r.stats.reduced, 5);
});
test('Regel 2: entfallende Maßnahmenpflicht (Auftreten ≥ 9) ist eine Senkung, unter Regel 1 gilt die eigene Tabelle', () => {
  const base = { b: 5, a: 9, e: 3, a2: 4, b2: 5, e2: 3, measure: 'Zuführung umbauen', actionStatus: 'abgeschlossen' as const };
  assert.equal(needsAction({ b: 5, a: 9, e: 3, ruleVersion: 2 }), true);
  assert.equal(needsAction({ b: 5, a: 4, e: 3, ruleVersion: 2 }), false);
  const r2 = deriveLessons({ doc: doc({ rule: 2 }), rows: [row('P-01', base)] });
  assert.equal(texts(r2, 'senkung').length, 1);
  // Regel 1 mit identischen Zahlen: AP-Abfall nur, wenn die V1-Tabelle ihn hergibt
  const apB = apOf(5, 9, 3, 1); const apA = apOf(5, 4, 3, 1);
  const r1 = deriveLessons({ doc: doc({ rule: 1 }), rows: [row('P-01', base)] });
  assert.equal(texts(r1, 'senkung').length, apB !== apA || needsAction({ b: 5, a: 9, e: 3, ruleVersion: 1 }) && !needsAction({ b: 5, a: 4, e: 3, ruleVersion: 1 }) ? 1 : 0);
});

test('wirksame Maßnahmen: bestätigte Wirksamkeit oder dokumentierter Nachweis; sonst „nicht als Standard“', () => {
  const rows = [
    row('P-01', { ...HIGH, ...LOW, measure: 'Anschlag mit Lehre absichern', actionStatus: 'abgeschlossen' }),
    row('P-02', { ...HIGH, ...LOW, measure: 'Greifer tauschen', actionStatus: 'abgeschlossen', evidence: 'Cpk 1,67 über 3 Chargen' }),
    row('P-03', { ...HIGH, ...LOW, measure: 'Sensor nachrüsten', actionStatus: 'abgeschlossen' }),   // weder Prüfung noch Nachweis
  ];
  const r = deriveLessons(input(rows, { measures: [measure('r-P-01'), measure('r-P-03', { verifyResult: 'unwirksam' as Measure['verifyResult'] })] }));
  const std = texts(r, 'standard');
  assert.equal(std.length, 2);
  assert.match(std[0], /Wirksamkeit am 12\.11\.2026 bestätigt/);
  assert.match(std[1], /Nachweis: „Cpk 1,67/);
  assert.ok(texts(r, 'rest').some((t) => /ohne bestätigte Wirksamkeit \(P-03\)/.test(t)));
  assert.equal(r.stats.proven, 2);
});
test('wirksame Maßnahmen: Maßnahmen anderer FMEA und Doppelte zählen nicht', () => {
  const rows = [row('P-01', { ...HIGH, ...LOW, measure: 'A', actionStatus: 'abgeschlossen' }), row('P-02', { ...HIGH, ...LOW, measure: 'B', actionStatus: 'abgeschlossen' })];
  const r = deriveLessons(input(rows, { measures: [measure('fremd'), measure('r-P-01'), measure('r-P-02')] }));
  assert.equal(texts(r, 'standard').length, 1);   // gleicher Titel nur einmal, Fremdzeile ignoriert
});

test('Fehlerarten, Ursachenelement und Quellen aus echten Daten', () => {
  const rows = [
    row('P-01', { failureKind: 'teilfunktion', causeElement: 'Methode' }), row('P-02', { failureKind: 'teilfunktion', causeElement: 'Methode' }),
    row('P-03', { failureKind: 'sporadisch', causeElement: 'Methode' }), row('P-04', { failureKind: 'ausfall', causeElement: 'Maschine' }), row('P-05', {}),
  ];
  const r = deriveLessons(input(rows, { sources: [src('r-P-01'), src('r-P-02', { type: 'defect', sourceId: 'f1', label: 'F-2026-014 · Riss' }), src('r-P-02', { sourceId: 'gone', removed: true }), src('fremd')] }));
  const fa = texts(r, 'fehlerart');
  assert.match(fa[0], /Häufigste Fehlerart: „Teilfunktion – zu schwach oder zu stark“ \(2 von 4 Zeilen/);
  assert.match(fa[0], /„Zeitweise“ \(1\)/);
  assert.match(fa[1], /überwiegend bei „Methode“ \(3 von 4/);
  const q = texts(r, 'quelle');
  assert.equal(q.length, 1);
  assert.match(q[0], /2 verknüpfte Quellen aus dem Feld: 1 × 8D, 1 × Fehler/);
  assert.match(q[0], /8D-2026-001/); assert.match(q[0], /F-2026-014/);
  assert.equal(r.stats.sources, 2);
});
test('Fehlerarten: ein einzelner Wert oder gleichmäßig verteilte Ursachenelemente ergeben keinen Punkt', () => {
  const rows = [row('P-01', { failureKind: 'ausfall', causeElement: 'Mensch' }), row('P-02', { causeElement: 'Maschine' }), row('P-03', { causeElement: 'Material' })];
  assert.equal(deriveLessons(input(rows)).items.filter((i) => i.group === 'fehlerart').length, 0);
});
test('n.i.O.-Beleg aus dem Maßprotokoll erscheint als Beleg mit Zeilenbezug', () => {
  const ev = (rowId: string, o: Partial<FieldEvidence> = {}): FieldEvidence => ({ rowId, docId: 'd1', protocolId: 'p1', protocolNr: 'MP-2026-004', cardDocId: 'k1', cardNr: 'PK-01', cardRev: 1, nok: 2, features: ['Maß A'], signedAt: '2026-11-01', match: 'merkmal', ...o });
  const r = deriveLessons(input([row('P-01'), row('P-02')], { evidence: [ev('r-P-01'), ev('r-P-02'), ev('fremd')] }));
  const t = texts(r, 'quelle');
  assert.equal(t.length, 1);
  assert.match(t[0], /MP-2026-004 \(2 Zeilen n\.i\.O\.; betrifft P-01, P-02\)/);
});

test('Restrisiken: verbleibende hohe AP nach Neubewertung, Pflichtfälle, offene Maßnahmen; Lücken nur als Kennzahl', () => {
  const rows = [
    row('P-01', { ...HIGH, measure: 'Plan A', actionStatus: 'in_umsetzung' }),                                 // bleibt hoch, offen
    row('P-02', { ...HIGH, ...LOW, measure: 'Plan B', actionStatus: 'abgeschlossen' }),                        // gesenkt → nicht im Rest
    row('P-03', { b: 5, a: 9, e: 3, measure: '', actionStatus: 'offen' }),                                     // Pflichtfall (Regel 2)
  ];
  const r = deriveLessons({ doc: doc({ rule: 2 }), rows, gapCount: 3 });
  const rest = texts(r, 'rest');
  assert.ok(rest.some((t) => /1 Zeile bleibt mit AP hoch \(P-01\)/.test(t)));
  assert.ok(rest.some((t) => /1 weitere Zeile unterliegt der Maßnahmenpflicht \(Auftreten ≥ 9\): P-03/.test(t)));
  assert.ok(rest.some((t) => /1 Maßnahme ist noch nicht abgeschlossen \(P-01\)/.test(t)));
  const gap = r.items.find((i) => i.id === 'rest:luecken')!;
  assert.equal(gap.text, '3 Risiken ohne Prüfabsicherung – siehe Lücken-Liste.');
  assert.deepEqual(gap.rows, []);                 // keine Zeilenliste: die steht bereits in der Lücken-Liste
  assert.equal(r.gaps, 3);
  assert.equal(deriveLessons({ doc: doc({ rule: 2 }), rows, gapCount: 0 }).items.some((i) => i.id === 'rest:luecken'), false);
});

test('leere FMEA: ehrlich und kurz, ohne erfundene Aussagen', () => {
  const r = deriveLessons(input([]));
  assert.deepEqual(r.items, []);
  assert.equal(r.thin, true);
  assert.match(r.thinText, /keine Fehlerketten/);
});
test('kleine FMEA ohne abgeschlossene Maßnahmen und Belege: nur Restrisiken, Hinweis „noch keine“', () => {
  const r = deriveLessons(input([row('P-01', { ...HIGH, measure: 'Plan', actionStatus: 'offen' }), row('P-02')]));
  assert.equal(r.thin, true);
  assert.match(r.thinText, /Noch keine abgeschlossene Maßnahme und keine verknüpfte Quelle/);
  assert.deepEqual([...new Set(r.items.map((i) => i.group))], ['rest']);
  assert.ok(r.items.length <= 3);
});
test('Belege ohne Maßnahmen: Hinweis nennt nur die fehlenden Maßnahmen', () => {
  const r = deriveLessons(input([row('P-01')], { sources: [src('r-P-01')] }));
  assert.equal(r.thin, false);
  assert.match(r.thinText, /Noch keine abgeschlossene Maßnahme –/);
});

test('deterministisch und ohne Veränderung der Eingabe', () => {
  const rows = [row('P-02', { ...HIGH, ...LOW, measure: 'B', actionStatus: 'abgeschlossen' }), row('P-01', { ...HIGH, ...LOW, measure: 'A', actionStatus: 'abgeschlossen' })];
  const copy = JSON.stringify(rows);
  const a = deriveLessons(input(rows)); const b = deriveLessons(input([...rows].reverse()));
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(rows), copy);
});

test('Praxishinweise: getrimmt, ohne Doppelte und Leere, begrenzt', () => {
  assert.deepEqual(cleanNotes(['  Lehre  prüfen ', 'lehre prüfen', '', '   ']), ['Lehre prüfen']);
  assert.equal(cleanNotes(Array.from({ length: 12 }, (_, i) => `Hinweis ${i}`)).length, MAX_NOTES);
  assert.equal(cleanNotes(['x'.repeat(500)])[0].length, NOTE_MAX_LEN);
  assert.deepEqual(cleanNotes(undefined), []);
});
test('Entwurfsstand veraltet, sobald sich die Daten ändern', () => {
  const a = deriveLessons(input([row('P-01', { ...HIGH, ...LOW, measure: 'A', actionStatus: 'abgeschlossen' })]));
  assert.equal(lessonsStale(a.items, a.items), false);
  assert.equal(lessonsStale(a.items, deriveLessons(input([])).items), true);
  assert.equal(lessonsStale(undefined, []), false);
});

// ---- Bestandsschutz --------------------------------------------------------------------------
const version = (snapshot: object | string, rev = 1) => ({ id: `v${rev}`, label: `V${rev}.0`, rev, ts: '2026-12-01T10:00:00Z', role: 'qm' as FmeaVersion['role'], by: 'QM', note: '', hash: 'h', confirms: [], snapshot: typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot) });
test('Bestandsschutz: Freigaben ohne eingefrorene Lessons bleiben ohne – es wird nichts nachträglich ergänzt', () => {
  const d = { id: 'd1', nr: 'P-1', versions: [version({ fmea: {}, fehlerketten: [] })] };
  assert.equal(frozenLessonsOf(d), null);
  assert.equal(frozenLessonsOf({ ...d, versions: [] }), null);
  assert.equal(frozenLessonsOf({ ...d, versions: [version('kein json')] }), null);
  assert.deepEqual(frozenLessonsOfDocs([d]), []);
});
test('Bestandsschutz: eingefroren wird der Stand der letzten Freigabe; spätere Daten ändern ihn nicht', () => {
  const live = deriveLessons(input([row('P-01', { ...HIGH, ...LOW, measure: 'A', actionStatus: 'abgeschlossen' })]));
  const d: FmeaDoc = { ...(doc() as FmeaDoc), id: 'd1', nr: 'P-1', rev: 1, scope: { lessonsLearned: { derivedAt: 't', items: [], notes: [' Lehre zuerst ', 'Lehre zuerst'] } } as unknown as FmeaDoc['scope'], versions: [] } as FmeaDoc;
  const snap = lessonsForSnapshot(d, live, '2026-12-01T10:00:00Z');
  assert.deepEqual(snap.notes, ['Lehre zuerst']);
  const frozen = frozenLessonsOf({ id: 'd1', nr: 'P-1', versions: [version({ lessons: snap }, 1)] })!;
  assert.deepEqual(frozen.items, live.items);
  assert.equal(frozen.rev, 1);
  // neuere Revision ohne Lessons-Schlüssel (alter Code) → nichts; ältere Revision bleibt unangetastet, weil nur die letzte gelesen wird
  assert.equal(frozenLessonsOf({ id: 'd1', nr: 'P-1', versions: [version({ lessons: snap }, 1), version({ fmea: {} }, 2)] }), null);
  const leer = deriveLessons(input([]));
  assert.deepEqual(frozen.items, live.items);        // die Ableitung später ändert den eingefrorenen Stand nicht
  assert.notDeepEqual(leer.items, frozen.items);
});

test('Ableitung aus dem Gesamtzustand: eigene FMEA, Lücken als Kennzahl', () => {
  const d = { ...(doc() as FmeaDoc), id: 'd1', nr: 'P-1', projectId: 'p', type: 'pfmea', kind: 'standard', rev: 1, status: 'in_arbeit', versions: [], pendingConfirms: [] } as FmeaDoc;
  const rows = [row('P-01', { ...HIGH, ...LOW, measure: 'A', actionStatus: 'abgeschlossen' }), row('P-09', { ...HIGH, docId: 'andere' })];
  const r = lessonsOfState({ fmeaDocs: [d], fmea: rows, measures: [], dokumente: [], protocols: [], fmeaSources: [] }, 'd1')!;
  assert.equal(r.stats.rows, 1);
  assert.equal(r.gaps, 1);                 // P-01 hatte AP hoch und keine gültige Prüfkarte → eine Lücke, nur als Zahl
  assert.equal(lessonsOfState({ fmeaDocs: [], fmea: [], measures: [], dokumente: [], protocols: [] }, 'x'), null);
});
