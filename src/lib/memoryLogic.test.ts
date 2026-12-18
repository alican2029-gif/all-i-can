// Logik-Tests „Das wissen wir schon“ (Paket 1.3): Mindestbasis für A, 12-Monats-Fenster, Wortstämme, nur wirksame Maßnahmen,
// keine Duplikate, leere Historie, Quellenlinks, Mandantentrennung durch Eingabe – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aFromCount, earlierCauses, fieldFrequency, provenMeasures, queryOfFmeaRow, queryOfReport, similarity, stemDe, suggestForRow, textKey, tokens, type MemoryHistory, type MemoryQuery } from './memoryLogic.ts';
import type { Analysis, Defect, FmeaDoc, FmeaRow, Measure, Report8D } from '../types.ts';

const NOW = Date.parse('2026-12-18T12:00:00Z');
const REF = { productId: 'p1' };
const defect = (id: string, o: Partial<Defect> = {}): Defect => ({ id, nr: `F-${id}`, createdAt: '2026-10-01T08:00:00Z', article: '', articleRef: REF, errorType: 'Oberflächenfehler', description: '', fehlerbild: 'Kratzer am Gehäuse', location: 'Montage', ...o } as Defect);
const report = (id: string, o: Partial<Report8D> = {}): Report8D => ({ id, nr: `8D-2026-${id}`, defectId: 'd1', analysisId: `a-${id}`, title: 'Kratzer am Gehäuse', d2Problem: '', d4RootCause: 'Späne im Spannfutter verkratzen das Teil beim Einlegen', ...o } as Report8D);
const measure = (id: string, o: Partial<Measure> = {}): Measure => ({ id, title: 'Spannfutter mit Kunststoffbacken ausrüsten', owner: 'X', due: '2026-09-01', done: true, refType: '8d', refId: 'r1', phase: 'D5', createdAt: '', verifyResult: 'wirksam', verifyAt: '2026-11-12T09:00:00Z', ...o } as Measure);
const doc = (id: string, o: Partial<FmeaDoc> = {}): FmeaDoc => ({ id, nr: `P-${id}`, nodes: [{ id: 'n1', name: 'Montage' }], scope: { productRef: REF }, ...o } as unknown as FmeaDoc);
const row = (id: string, docId: string, o: Partial<FmeaRow> = {}): FmeaRow => ({ id, nr: `K-${id}`, docId, step: 'Montage', cause: 'Späne im Spannfutter', failureMode: 'Kratzer am Gehäuse', b: 6, a: 4, e: 5, measure: '', owner: '', due: '', ...o } as FmeaRow);
const hist = (o: Partial<MemoryHistory> = {}): MemoryHistory => ({ defects: [], analyses: [], reports: [], fmea: [], fmeaDocs: [], measures: [], ...o });
const Q: MemoryQuery = { articleRef: REF, step: 'Montage', failureMode: 'Kratzer am Gehäuse', cause: '', now: NOW };

test('Wortstämme: Beugung, Vorsilbe, Umlaute und Stoppwörter', () => {
  assert.equal(stemDe('Kratzer'), stemDe('Kratzern'));
  assert.equal(stemDe('verkratzt'), stemDe('Kratzer'));
  assert.equal(stemDe('Gehäuse'), stemDe('Gehäuses'));
  assert.equal(stemDe('Beschädigung'), stemDe('beschädigt'));
  assert.deepEqual([...tokens('Der Kratzer und die Späne ohne Schutz')].sort(), [stemDe('Kratzer'), stemDe('Späne'), stemDe('Schutz')].sort());
  assert.equal(textKey('Späne im Spannfutter'), textKey('spannfutter Späne'));
  assert.equal(tokens('').size, 0);
});
test('Ähnlichkeit: ein gemeinsames Wort bei mehrwortigen Texten reicht nicht', () => {
  assert.equal(similarity(tokens('Kratzer Gehäuse'), tokens('Kratzer Welle Antrieb')), 0);
  assert.equal(similarity(tokens('Kratzer'), tokens('Kratzern am Gehäuse')), 1);
  assert.ok(similarity(tokens('Kratzer am Gehäuse'), tokens('Gehäuse verkratzt')) >= 0.6);
});

test('A: Zuordnung der Fälle, unter der Mindestbasis kein Wert', () => {
  assert.equal(aFromCount(0), null); assert.equal(aFromCount(1), null);
  const grid: [number, number][] = [[2, 4], [3, 4], [4, 5], [6, 5], [7, 6], [12, 6], [13, 7], [24, 7], [25, 8], [50, 8], [51, 9], [500, 9]];
  for (const [n, a] of grid) assert.equal(aFromCount(n), a, `${n} Fälle`);
  assert.ok(Array.from({ length: 1000 }, (_, i) => aFromCount(i)).every((a) => a !== 10));
});
test('A: ein einziger Fall ergibt keinen Vorschlag, aber ehrliche Basis und Quelle', () => {
  const f = fieldFrequency(Q, hist({ defects: [defect('1')] }));
  assert.equal(f.suggestedA, null); assert.equal(f.basis, 1); assert.equal(f.basisText, 'Basis: 1 Fall (12 Monate)');
  assert.equal(f.sources[0].to, '/fehler/1'); assert.match(f.reason, /mindestens 2/);
});
test('A: zwei und mehr gleichartige Fälle in 12 Monaten geben einen Vorschlag', () => {
  const f = fieldFrequency({ ...Q, rating: { b: 7, a: 3, e: 5, rule: 2 } }, hist({ defects: [defect('1'), defect('2'), defect('3')] }));
  assert.doesNotMatch(f.basisText, /Prozessschritt/); assert.equal(f.basis, 3); assert.equal(f.suggestedA, 4); assert.equal(f.basisText, 'Basis: 3 Fälle (12 Monate)'); assert.equal(f.scope, 'artikel');
  assert.equal(f.sources.length, 3); assert.ok(f.apBefore && f.apAfter);
});
test('A: nur das 12-Monats-Fenster zählt, Zukunft und älter fallen heraus', () => {
  const f = fieldFrequency(Q, hist({ defects: [defect('1', { createdAt: '2026-01-02T00:00:00Z' }), defect('2', { createdAt: '2025-12-17T00:00:00Z' }), defect('3', { createdAt: '2027-02-01T00:00:00Z' }), defect('4', { createdAt: 'kaputt' })] }));
  assert.equal(f.basis, 1); assert.equal(f.suggestedA, null);
});
test('A: anderer Artikel, andere Fehlerart und eigene Meldung zählen nicht; Variante grenzt ein', () => {
  const h = hist({ defects: [defect('1'), defect('2', { articleRef: { productId: 'p9' } }), defect('3', { fehlerbild: 'Maß zu kurz', errorType: 'Maßabweichung' }), defect('4', { articleRef: { productId: 'p1', variantId: 'vA' } }), defect('5', { articleRef: { productId: 'p1', variantId: 'vB' } })] });
  assert.equal(fieldFrequency({ ...Q, exclude: { defectId: '1' } }, h).basis, 2);
  assert.equal(fieldFrequency({ ...Q, articleRef: { productId: 'p1', variantId: 'vA' } }, h).basis, 2); // d1 (ohne Variante) + d4
});
test('A: ohne Artikel zählt der Prozessschritt, ohne beides kein Vorschlag', () => {
  const h = hist({ defects: [defect('1', { articleRef: undefined }), defect('2', { articleRef: undefined }), defect('3', { articleRef: undefined, location: 'Lackieren' })] });
  const p = fieldFrequency({ ...Q, articleRef: null }, h);
  assert.equal(p.scope, 'prozess'); assert.equal(p.basis, 2); assert.equal(p.suggestedA, 4); assert.match(p.basisText, /über alle Artikel dieses Prozessschritts gezählt, nicht artikelspezifisch/);
  const n = fieldFrequency({ ...Q, articleRef: null, step: '' }, h);
  assert.equal(n.suggestedA, null); assert.equal(n.scope, 'keine');
  assert.equal(fieldFrequency({ ...Q, failureMode: '' }, h).suggestedA, null);
});

test('Ursachen: 8D-Ursache zur gleichen Fehlerart mit Quelle, Duplikate zusammengeführt', () => {
  const h = hist({
    defects: [defect('d1')],
    reports: [report('r1'), report('r2', { defectId: 'd1', d4RootCause: 'Späne im Spannfutter verkratzen das Teil beim Einlegen.' })],
    fmeaDocs: [doc('x')], fmea: [row('f1', 'x', { cause: 'Späne im Spannfutter verkratzen das Teil beim Einlegen' })],
  });
  const c = earlierCauses(Q, h).filter((x) => x.field === 'cause');
  assert.equal(c.length, 1); assert.equal(c[0].n, 3);
  assert.deepEqual(c[0].sources.map((s) => s.to).sort(), ['/8d/r1', '/8d/r2', '/fmea/x/s4']);
});
test('Ursachen: Wortstämme treffen auch andere Schreibweise; fremde Fehlerart nicht', () => {
  const h = hist({ defects: [defect('d1'), defect('d2', { fehlerbild: 'Maß zu kurz', errorType: 'Maßabweichung', articleRef: { productId: 'p9' } })],
    reports: [report('r1', { title: 'Gehäuse verkratzt' }), report('r2', { defectId: 'd2', title: 'Maß zu kurz', d4RootCause: 'Anschlag falsch eingestellt am Zuschnitt' })] });
  const c = earlierCauses(Q, h);
  assert.equal(c.length, 1); assert.equal(c[0].sources[0].nr, '8D-2026-r1');
});
test('Ursachen: bestätigte Ishikawa-Ursachen ja, ausgeschlossene nicht; Text im Feld wird nicht erneut vorgeschlagen', () => {
  const a = { id: 'a1', nr: 'A-1', defectId: 'd1', problem: 'Kratzer am Gehäuse', rootCause: '', ishikawa: { Mensch: [{ id: 'i1', text: 'Teil wird ohne Handschuhe gegriffen', eval: 'bestaetigt' }, { id: 'i2', text: 'Beleuchtung zu dunkel', eval: 'ausgeschlossen' }], Maschine: [{ id: 'i3', text: 'Förderband mit Grat an der Kante', eval: 'wahrscheinlich' }] } } as unknown as Analysis;
  const h = hist({ defects: [defect('d1')], analyses: [a] });
  const c = earlierCauses(Q, h);
  assert.deepEqual(c.map((x) => x.text).sort(), ['Förderband mit Grat an der Kante', 'Teil wird ohne Handschuhe gegriffen']);
  assert.equal(c.find((x) => x.text.startsWith('Teil'))!.confirmed, true); assert.equal(c[0].sources[0].to, '/analyse/a1');
  assert.equal(earlierCauses({ ...Q, cause: 'Teil wird ohne Handschuhe gegriffen' }, h).length, 1);
});
test('Fehlerarten: aus früherer FMEA zum gleichen Prozessschritt, eigene FMEA ausgeschlossen', () => {
  const h = hist({ fmeaDocs: [doc('x'), doc('me')], fmea: [row('f1', 'x', { failureMode: 'Schraube locker' }), row('f2', 'me', { failureMode: 'Dichtung fehlt' })] });
  const c = earlierCauses({ ...Q, exclude: { docId: 'me' } }, h).filter((x) => x.field === 'failureMode');
  assert.deepEqual(c.map((x) => x.text), ['Schraube locker']); assert.equal(c[0].label, 'Fehlerart');
});
test('Mehrfachquellen (Paket 2.1) erscheinen als zusätzliche Quellenchips', () => {
  const h = hist({ defects: [defect('d1')], fmeaDocs: [doc('x')], fmea: [row('f1', 'x')], rowSources: { f1: [{ type: 'defect', id: 'd1' }, { type: '8d', id: 'nix' }] } });
  const c = earlierCauses(Q, h).find((x) => x.field === 'cause')!;
  assert.deepEqual(c.sources.map((s) => s.to), ['/fmea/x/s4', '/fehler/d1']);
});

test('Maßnahmen: nur wirksam bestätigte, mit Beleg und Datum', () => {
  const h = hist({ defects: [defect('d1')], reports: [report('r1'), report('r2', { title: 'Kratzer am Gehäuse' })],
    measures: [measure('m1'), measure('m2', { refId: 'r2', title: 'Transportgestell mit Schaumstoff auslegen', verifyResult: 'nicht_wirksam' }),
      measure('m3', { refId: 'r2', title: 'Warnhinweis aufhängen am Arbeitsplatz', verifyResult: 'offen' }), measure('m4', { refId: 'r2', title: 'Ohne Ergebnis maßnahme text', verifyResult: null })] });
  const m = provenMeasures({ ...Q, cause: 'Späne im Spannfutter' }, h);
  assert.equal(m.length, 1); assert.equal(m[0].proof, 'hat bei 8D-2026-r1 gewirkt, Nachprüfung am 12.11.2026'); assert.equal(m[0].sources[0].to, '/8d/r1');
});
test('Maßnahmen: gleiche Maßnahme aus mehreren Quellen nur einmal, FMEA-Maßnahme mit Link auf Schritt 6', () => {
  const h = hist({ defects: [defect('d1')], reports: [report('r1')], fmeaDocs: [doc('x')], fmea: [row('f1', 'x')],
    measures: [measure('m1'), measure('m2', { refType: 'fmea', refId: 'f1', title: 'Spannfutter mit Kunststoffbacken ausrüsten.', verifyAt: null, verifyDue: '2026-08-30' })] });
  const m = provenMeasures(Q, h);
  assert.equal(m.length, 1); assert.equal(m[0].sources.length, 2);
  assert.ok(m[0].sources.some((s) => s.to === '/fmea/x/s6' && s.proof === 'hat bei P-x gewirkt, Nachprüfung am 30.08.2026'));
});
test('Maßnahmen: eigene FMEA bzw. eigener 8D und andere Fehlerart zählen nicht; Ursachengruppe genügt', () => {
  const h = hist({ defects: [defect('d1'), defect('d3', { fehlerbild: 'Funktion fällt aus', errorType: 'Funktionsfehler' })], reports: [report('r1'), report('r3', { defectId: 'd3', title: 'Funktion fällt aus', d4RootCause: 'Späne im Spannfutter' })],
    measures: [measure('m1'), measure('m3', { refId: 'r3', title: 'Absaugung am Spannfutter nachrüsten' })] });
  assert.equal(provenMeasures({ ...Q, exclude: { reportId: 'r1' } }, h).length, 0);
  assert.equal(provenMeasures({ ...Q, failureMode: 'Rost am Rahmen', cause: 'Späne im Spannfutter' }, h).length, 2); // gleiche Ursachengruppe
  assert.equal(provenMeasures({ ...Q, failureMode: 'Rost am Rahmen', cause: '' }, h).length, 0);
});

test('Altdaten ohne Verweis: Auflösung über articleOf zählt mit, ohne Auflösung nicht', () => {
  const h = hist({ defects: [defect('1', { articleRef: undefined }), defect('2', { articleRef: undefined })] });
  assert.equal(fieldFrequency(Q, h).basis, 0);
  assert.equal(fieldFrequency(Q, { ...h, articleOf: () => REF }).basis, 2);
});
test('Leere Historie und leere Anfrage: leeres Ergebnis ohne Fehler', () => {
  const r = suggestForRow(Q, hist());
  assert.equal(r.empty, true); assert.equal(r.frequency.basis, 0); assert.equal(r.frequency.suggestedA, null); assert.deepEqual(r.causes, []); assert.deepEqual(r.measures, []);
  assert.equal(suggestForRow({ now: NOW }, hist({ defects: [defect('1')] })).empty, true);
});
test('Anfrage aus FMEA-Zeile (Regel aus dem Dokument) und aus 8D', () => {
  const d = doc('x', { scope: { productRef: REF, ruleVersion: 2 } } as never);
  const q = queryOfFmeaRow(row('f1', 'x'), d, NOW);
  assert.equal(q.rating!.rule, 2); assert.equal(q.step, 'Montage'); assert.equal(q.exclude!.docId, 'x'); assert.deepEqual(q.articleRef, REF);
  const q8 = queryOfReport(report('r1'), defect('d1'), NOW);
  assert.equal(q8.exclude!.reportId, 'r1'); assert.match(q8.failureMode!, /Kratzer/); assert.equal(q8.step, 'Montage');
});
test('Ganzes Ergebnis: alle drei Töpfe getrennt, jeder Treffer mit Quelle', () => {
  const h = hist({ defects: [defect('d1'), defect('d2')], reports: [report('r1')], measures: [measure('m1')] });
  const r = suggestForRow({ ...Q, exclude: { reportId: 'zzz' } }, h);
  assert.equal(r.empty, false); assert.equal(r.frequency.suggestedA, 4);
  assert.ok(r.causes.every((c) => c.sources.length > 0 && c.sources.every((s) => s.to.startsWith('/')))); assert.ok(r.measures.every((m) => m.sources.every((s) => s.proof && s.to)));
});

// ---- Paket 2.3: Rückfluss eingefrorener Lessons Learned ------------------------------------------
import { earlierLessons, LESSON_LIMIT, LESSON_PER_DOC } from './memoryLogic.ts';
import type { FrozenLessons } from './lessonsLogic.ts';
const lesson = (id: string, group: 'senkung' | 'fehlerart' | 'quelle' | 'standard' | 'rest', text: string, steps: string[] = []) => ({ id, group, text, steps, rows: [] });
const frozen = (docId: string, o: Partial<FrozenLessons> = {}): FrozenLessons => ({ docId, docNr: `P-${docId}`, rev: 1, ts: '2026-11-01T10:00:00Z', items: [], notes: [], gaps: 0, ...o });

test('Lessons-Rückfluss: gleicher Artikel liefert die wichtigsten Punkte, Praxishinweise zuerst, Restrisiken nie', () => {
  const d1 = doc('a1');
  const h = hist({ fmeaDocs: [d1], lessons: [frozen('a1', { notes: ['Lehre vor Serienstart abstimmen'], items: [lesson('s', 'standard', 'Anschlag mit Lehre absichern an K-1 – Wirksamkeit bestätigt.'), lesson('r', 'rest', '2 Zeilen bleiben mit AP hoch (K-1, K-2).')] })] });
  const r = earlierLessons({ ...Q, exclude: { docId: 'neu' } }, h);
  assert.equal(r.length, 2);
  assert.equal(r[0].label, 'Praxishinweis');
  assert.equal(r[1].label, 'Bewährte Maßnahme');
  assert.ok(r.every((x) => x.why === 'gleicher Artikel'));
  assert.ok(!r.some((x) => /AP hoch/.test(x.text)));
  assert.deepEqual(r[0].sources.map((s) => [s.type, s.to]), [['fmea', '/fmea/a1/s7']]);
});
test('Lessons-Rückfluss: anderer Artikel ohne Familie und ohne Schritt-Treffer liefert nichts; die eigene FMEA wird ausgeschlossen', () => {
  const h = hist({ fmeaDocs: [doc('x1', { scope: { productRef: { productId: 'p9' } } } as Partial<FmeaDoc>), doc('a1')], lessons: [frozen('x1', { notes: ['nur anderer Artikel'] }), frozen('a1', { notes: ['eigene FMEA'] })] });
  assert.deepEqual(earlierLessons({ ...Q, exclude: { docId: 'a1' } }, h), []);
  assert.deepEqual(earlierLessons({ ...Q, articleRef: undefined, step: 'Lackieren', exclude: { docId: 'neu' } }, h), []);
});
test('Lessons-Rückfluss: gleiche Familie (Familien-FMEA und ihre Varianten) trifft ohne Artikelgleichheit', () => {
  const fam = doc('f1', { kind: 'familie', parentId: null, scope: { productRef: { productId: 'p9' } } } as Partial<FmeaDoc>);
  const var1 = doc('v1', { kind: 'variante', parentId: 'f1', scope: { productRef: { productId: 'p8' } } } as Partial<FmeaDoc>);
  const h = hist({ fmeaDocs: [fam, var1], lessons: [frozen('v1', { notes: ['Variante: Dichtung zuerst prüfen'] })] });
  const q: MemoryQuery = { articleRef: { productId: 'p7' }, family: 'f1', step: 'Montage', exclude: { docId: 'neu' }, now: NOW };
  const r = earlierLessons(q, h);
  assert.equal(r.length, 1);
  assert.equal(r[0].why, 'gleiche Familie');
  assert.deepEqual(earlierLessons({ ...q, family: 'andere' }, h), []);
});
test('Lessons-Rückfluss: gleicher Prozessschritt nimmt nur Punkte mit passendem Schritt, keine Praxishinweise', () => {
  const d = doc('x1', { scope: { productRef: { productId: 'p9' } } } as Partial<FmeaDoc>);
  const h = hist({ fmeaDocs: [d], lessons: [frozen('x1', { notes: ['allgemein'], items: [lesson('a', 'standard', 'Maßnahme am Schritt Montage', ['Montage']), lesson('b', 'standard', 'Maßnahme am Schritt Prüfung', ['Prüfung'])] })] });
  const r = earlierLessons({ articleRef: { productId: 'p1' }, step: 'Montage', exclude: { docId: 'neu' }, now: NOW }, h);
  assert.deepEqual(r.map((x) => x.text), ['Maßnahme am Schritt Montage']);
  assert.equal(r[0].why, 'gleicher Prozessschritt');
});
test('Lessons-Rückfluss: Begrenzung je Dokument und gesamt, Doppelte werden zusammengeführt', () => {
  const d1 = doc('a1'); const d2 = doc('a2');
  const many = Array.from({ length: 6 }, (_, i) => `Hinweis Nummer ${i} zur Dichtung`);
  const h = hist({ fmeaDocs: [d1, d2], lessons: [frozen('a1', { notes: many }), frozen('a2', { notes: ['Hinweis Nummer 0 zur Dichtung', ...many.slice(1)] })] });
  const r = earlierLessons({ ...Q, exclude: { docId: 'neu' } }, h);
  assert.ok(r.length <= LESSON_LIMIT);
  assert.ok(LESSON_PER_DOC <= 3);
  const dup = r.find((x) => x.text === 'Hinweis Nummer 0 zur Dichtung');
  if (dup) assert.equal(dup.sources.length, 2);
});
test('Lessons-Rückfluss: ohne eingefrorene Lessons (Altbestand) bleibt das Gedächtnis unverändert; suggestForRow führt Treffer in „empty“', () => {
  assert.deepEqual(earlierLessons(Q, hist({ fmeaDocs: [doc('a1')] })), []);
  assert.equal(suggestForRow(Q, hist({ fmeaDocs: [doc('a1')] })).empty, true);
  const r = suggestForRow({ ...Q, exclude: { docId: 'neu' } }, hist({ fmeaDocs: [doc('a1')], lessons: [frozen('a1', { notes: ['Lehre abstimmen'] })] }));
  assert.equal(r.empty, false);
  assert.equal(r.lessons.length, 1);
});
