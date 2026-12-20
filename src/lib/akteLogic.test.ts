// Logik-Tests 360-Grad-Akte (Paket 1.2): Artikel-Akte, Lieferanten-Akte, Fehlerkosten 12 Monate, höchste AP (Regel 1/2),
// Familien-/Produkt-Einträge in der Varianten-Akte, nicht zuordenbare Altdaten, leere Akte – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { S8dEvent, S8dRequest } from './supplierRequestLogic.ts';
import { akteOfArticle, akteOfSupplier, akteOpenPoints, PRUEF_OFF_NOTE } from './akteLogic.ts';
import { apOfV1, apOfV2 } from './fmeaLogic.ts';
import { emptySupplier } from './supplierMatch.ts';
import type { Defect, Dokument, FmeaDoc, FmeaRow, Measure, MassProtokoll, PruefAuftrag, QAudit, QualityCost, Report8D, Supplier } from '../types.ts';

const TODAY = '2026-12-18';
const sup = (id: string, name: string, aliases: string[] = []): Supplier => ({ ...emptySupplier(), id, nr: '', name, aliases, active: true, source: 'manuell', createdAt: '', updatedAt: '' });
const SUP = [sup('g', 'Gusswerk Ost AG', ['GW Ost']), sup('p', 'Präzisionsdreherei Muster GmbH')];

const groups = [{ code: 'GG', name: 'Gehäuse' }, { code: 'BG', name: 'Baugruppen' }];
const products = [
  { id: 'p1', groupCode: 'GG', name: 'Gehäuse Typ A', articleNo: '', drawingNo: 'Z-100', drawingRev: 'B', active: true, source: 'manuell' },
  { id: 'p2', groupCode: 'BG', name: 'Welle Typ W', articleNo: 'W-1', drawingNo: '', drawingRev: '', active: true, source: 'manuell' },
] as never[];
const variants = [
  { id: 'v1', productId: 'p1', name: 'klein', articleNo: 'GA-01', drawingNo: '', drawingRev: '', active: true },
  { id: 'v2', productId: 'p1', name: 'groß', articleNo: 'GA-02', drawingNo: '', drawingRev: '', active: true },
] as never[];

const def = (id: string, extra: Partial<Defect> = {}): Defect => ({
  id, nr: id.toUpperCase(), createdAt: '2026-11-01T08:00:00Z', reporterRole: 'bearbeiter', reporter: '', article: '', batch: '', errorType: 'Maßabweichung', location: 'Wareneingang',
  blocked: false, qty: 2, description: '', photos: [], status: 'offen', ...extra,
} as Defect);
const rep = (id: string, defectId: string, extra: Partial<Report8D> = {}): Report8D => ({ id, nr: id.toUpperCase(), defectId, analysisId: '', createdAt: '2026-11-02T08:00:00Z', status: 'in_arbeit', title: 'Maß', ...extra } as Report8D);
const ord = (id: string, extra: Partial<PruefAuftrag> = {}): PruefAuftrag => ({ id, nr: id.toUpperCase(), createdAt: '2026-10-01T08:00:00Z', source: 'manuell', cat: 'A', orderNo: '', articleNo: '', article: '', supplier: '', qty: 10, unit: 'Stk',
  expected: '', lagerort: 'PL', requester: '', note: '', reportId: null, stage: 'umgebucht', stageAt: '', due: '', bookedPlace: '', request: null, handoverQty: '', result: 'io', resultNote: '', protocolId: null, defectId: null, finalPlace: '', ...extra } as PruefAuftrag);
const prot = (id: string, extra: Partial<MassProtokoll> = {}): MassProtokoll => ({ id, nr: id.toUpperCase(), createdAt: '2026-10-05T08:00:00Z', orderId: null, status: 'freigegeben', artBez: '', artNr: '', lieferant: '', datum: '2026-10-05', signedAt: '2026-10-06T08:00:00Z', ...extra } as MassProtokoll);
const cost = (id: string, refId: string, amount: number, date: string, extra: Partial<QualityCost> = {}): QualityCost => ({ id, kind: 'fehler', refType: 'defect', refId, costType: 'a', typeLabel: 'Nacharbeit', basis: 'betrag', qty: amount, rate: 1, amount, invest: 0, date, note: '', supplier: '', chargeable: false, claim: '', removed: false, removedReason: '', by: '', createdAt: date, ...extra });
const meas = (id: string, refType: Measure['refType'], refId: string, extra: Partial<Measure> = {}): Measure => ({ id, title: `M ${id}`, owner: 'QM', due: '2027-01-31', done: false, doneAt: null, refType, refId, phase: refType === '8d' ? 'D5' : 'FMEA', createdAt: '2026-11-03T08:00:00Z', ...extra });
const fdoc = (id: string, extra: Partial<FmeaDoc> & { ref?: { productId: string; variantId?: string }; rule?: 1 | 2 } = {}): FmeaDoc => ({
  id, nr: id.toUpperCase(), projectId: 'pr', type: 'pfmea', kind: 'standard', parentId: null, title: `FMEA ${id}`, status: 'freigegeben', rev: 1, createdAt: '2026-01-01', updatedAt: '2026-06-01',
  scope: { productRef: extra.ref, ruleVersion: extra.rule, product: '' } as never, team: [], nodes: [], functions: [], meetings: [], review: {}, questions: {}, summary: '', conclusion: '', residualAccepted: false, versions: [], pendingConfirms: [], ...extra,
} as FmeaDoc);
const frow = (id: string, docId: string, b: number, a: number, e: number, extra: Partial<FmeaRow> = {}): FmeaRow => ({ id, nr: id, step: '', effect: '', cause: '', controls: '', b, a, e, measure: '', owner: '', due: '', status: 'offen', sourceReportId: null, createdAt: '', docId, ...extra } as FmeaRow);
const card = (id: string, ref: { productId: string; variantId?: string }): Dokument => ({ id, nr: id.toUpperCase(), kind: 'pruefanweisung', title: `Karte ${id}`, mode: 'pruefkarte', withdrawnAt: null,
  revisions: [{ rev: 3, status: 'gueltig', card: { articleRef: ref, article: '' } }] } as never);
const audit = (id: string, extra: Partial<QAudit> = {}): QAudit => ({ id, nr: id.toUpperCase(), kind: 'extern', externType: 'lieferant', title: 'Audit', date: '2026-09-01', status: 'abgeschlossen', questions: [], answers: {}, findings: [], ...extra } as QAudit);

const base = () => ({ defects: [] as Defect[], reports: [] as Report8D[], orders: [] as PruefAuftrag[], protocols: [] as MassProtokoll[], audits: [] as QAudit[], measures: [] as Measure[],
  fmea: [] as FmeaRow[], fmeaDocs: [] as FmeaDoc[], productGroups: groups, products, productVariants: variants, suppliers: SUP, qualityCosts: [] as QualityCost[], fmeaProjects: [], dokumente: [] as Dokument[], risks: [] });

test('Artikel-Akte: Verweis, Fehler → 8D → Maßnahme → Wirksamkeit auf einer Zeitleiste mit echten Routen', () => {
  const s = base();
  s.defects = [def('d1', { articleRef: { productId: 'p1', variantId: 'v1' }, blocked: true }), def('d2', { articleRef: { productId: 'p1', variantId: 'v2' } }), def('d3', { articleRef: { productId: 'p1', variantId: 'v1' }, status: 'freigegeben', createdAt: '2026-05-01T08:00:00Z' })];
  s.reports = [rep('r1', 'd1'), rep('r2', 'd2')];
  s.measures = [meas('m1', '8d', 'r1', { verifyResult: 'wirksam', verifyAt: '2026-12-01T10:00:00Z' }), meas('m2', '8d', 'r2')];
  const a = akteOfArticle(s, { productId: 'p1', variantId: 'v1' }, TODAY)!;
  assert.equal(a.kind, 'artikel');
  assert.equal(a.kpis.defectsTotal, 2); assert.equal(a.kpis.openDefects, 1); assert.equal(a.kpis.blockedOpen, 1);
  assert.equal(a.kpis.openReports, 1); assert.equal(a.kpis.openMeasures, 1);
  assert.equal(a.ampel.level, 'rot');
  assert.ok(a.ampel.reasons[0].includes('gesperrt'));
  const kinds = a.timeline.map((e) => e.kind);
  assert.deepEqual([...new Set(kinds)].sort(), ['8d', 'fehler', 'massnahme', 'wirksamkeit']);
  assert.ok(a.timeline.every((e) => /^\/(fehler|8d)\/[a-z0-9]+$/.test(e.to)), 'nur echte Detail-Routen');
  assert.equal(a.timeline[0].kind, 'wirksamkeit', 'neuestes Ereignis zuerst');
  assert.equal(a.groups.find((g) => g.key === 'defects')!.rows.length, 2);
  assert.equal(a.empty, false);
});

test('Produkt-Akte nimmt die Varianten mit auf (Kennzeichnung „Variante …“), Varianten-Akte nur die eigene', () => {
  const s = base();
  s.defects = [def('d1', { articleRef: { productId: 'p1', variantId: 'v1' } }), def('d2', { articleRef: { productId: 'p1', variantId: 'v2' } })];
  const prod = akteOfArticle(s, { productId: 'p1' }, TODAY)!;
  const rows = prod.groups.find((g) => g.key === 'defects')!.rows;
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.via).sort(), ['Variante groß', 'Variante klein']);
  assert.equal(akteOfArticle(s, { productId: 'p1', variantId: 'v2' }, TODAY)!.groups.find((g) => g.key === 'defects')!.rows.length, 1);
});

test('Varianten-Akte zeigt Produkt-Eintrag, Produkt-FMEA, Familien-FMEA und Produkt-Prüfkarte als „über Produkt/Familie“', () => {
  const s = base();
  s.defects = [def('dp', { articleRef: { productId: 'p1' } })];
  s.fmeaDocs = [
    fdoc('fam', { kind: 'familie', ref: undefined as never }),
    fdoc('var', { kind: 'variante', parentId: 'fam', ref: { productId: 'p1', variantId: 'v1' } }),
    fdoc('prod', { ref: { productId: 'p1' } }),
    fdoc('fremd', { ref: { productId: 'p2' } }),
  ];
  s.dokumente = [card('k1', { productId: 'p1' }), card('k2', { productId: 'p1', variantId: 'v1' }), card('k3', { productId: 'p2' })];
  const a = akteOfArticle(s, { productId: 'p1', variantId: 'v1' }, TODAY)!;
  const f = a.groups.find((g) => g.key === 'fmea')!.rows;
  assert.deepEqual(f.map((r) => `${r.nr}:${r.via}`).sort(), ['FAM:über Familie', 'PROD:über Produkt', 'VAR:']);
  const k = a.groups.find((g) => g.key === 'cards')!.rows;
  assert.deepEqual(k.map((r) => `${r.nr}:${r.via}`).sort(), ['K1:über Produkt', 'K2:']);
  assert.equal(a.groups.find((g) => g.key === 'defects')!.rows[0].via, 'über Produkt');
  assert.ok(f.every((r) => /^\/fmea\/[a-z]+\/s5$/.test(r.to)));
});

test('Höchste offene AP: Bewertungsregel je Dokument (Regel 1 = Bestandsschutz, Regel 2 = aktuell), keine RPZ', () => {
  // b5 a5 e5: Regel 1 = M, Regel 2 = L – dieselbe Zeile, andere Regel des Dokuments
  assert.equal(apOfV1(5, 5, 5), 'M'); assert.equal(apOfV2(5, 5, 5), 'L');
  const s = base();
  s.fmeaDocs = [fdoc('alt', { ref: { productId: 'p2' } }), fdoc('neu', { ref: { productId: 'p2' }, rule: 2 })];
  s.fmea = [frow('x1', 'alt', 5, 5, 5), frow('x2', 'neu', 5, 5, 5)];
  const only = (docId: string) => { const t = base(); t.fmeaDocs = s.fmeaDocs.filter((d) => d.id === docId); t.fmea = s.fmea.filter((r) => r.docId === docId); return akteOfArticle(t, { productId: 'p2' }, TODAY)!.kpis.topAp!; };
  assert.equal(only('alt').ap, 'M'); assert.equal(only('neu').ap, 'L');
  // gemeinsam: die höhere gewinnt, Link auf die Risikoanalyse des Dokuments
  const both = akteOfArticle(s, { productId: 'p2' }, TODAY)!.kpis.topAp!;
  assert.equal(both.ap, 'M'); assert.equal(both.to, '/fmea/alt/s5');
  // RPZ-Falle: 10·10·1 = 100, aber Regel 2 nach A = 1 immer niedrig
  const t = base(); t.fmeaDocs = [fdoc('d', { ref: { productId: 'p2' }, rule: 2 })]; t.fmea = [frow('y', 'd', 10, 1, 10)];
  assert.equal(akteOfArticle(t, { productId: 'p2' }, TODAY)!.kpis.topAp!.ap, 'L');
});

test('Höchste AP: abgeschlossene Maßnahme mit Neubewertung zählt mit der Restbewertung; hohe AP macht die Ampel rot', () => {
  const s = base();
  s.fmeaDocs = [fdoc('d', { ref: { productId: 'p2' }, rule: 2 })];
  s.fmea = [frow('r1', 'd', 9, 9, 9)];
  const hoch = akteOfArticle(s, { productId: 'p2' }, TODAY)!;
  assert.equal(hoch.kpis.topAp!.ap, 'H'); assert.equal(hoch.ampel.level, 'rot');
  s.fmea = [frow('r1', 'd', 9, 9, 9, { actionStatus: 'abgeschlossen', b2: 9, a2: 2, e2: 2 })];
  const nach = akteOfArticle(s, { productId: 'p2' }, TODAY)!;
  assert.equal(nach.kpis.topAp!.ap, 'L'); assert.match(nach.kpis.topAp!.text, /nach Maßnahme/);
  assert.equal(nach.ampel.level, 'gruen');
});

test('Fehlerkosten der letzten 12 Monate: Grenze 365 Tage, Stornos zählen nicht', () => {
  const s = base();
  s.defects = [def('d1', { articleRef: { productId: 'p2' } })];
  s.qualityCosts = [cost('c1', 'd1', 100, '2026-12-01'), cost('c2', 'd1', 50, '2025-12-18'), cost('c3', 'd1', 25, '2025-12-17'), cost('c4', 'd1', 999, '2026-11-01', { removed: true }), cost('c5', 'fremd', 7, '2026-12-01')];
  const a = akteOfArticle(s, { productId: 'p2' }, TODAY)!;
  assert.equal(a.kpis.costs12m, 150); assert.equal(a.kpis.costsTotal, 175);
  assert.equal(a.groups.find((g) => g.key === 'costs')!.rows.length, 3);
});

test('Nicht zuordenbare Altdaten werden gezählt statt versteckt; Zuordnung über Text wird gekennzeichnet', () => {
  const s = base();
  s.defects = [def('d1', { article: 'GA-01' }), def('d2', { article: 'Unbekanntes Sonderteil' }), def('d3', { article: '' })];
  s.orders = [ord('o1', { articleNo: 'ga-02' }), ord('o2', { articleNo: 'ZZZ' })];
  s.protocols = [prot('pm1', { artNr: 'XYZ' })];
  const a = akteOfArticle(s, { productId: 'p1', variantId: 'v1' }, TODAY)!;
  const d = a.groups.find((g) => g.key === 'defects')!.rows;
  assert.equal(d.length, 1); assert.equal(d[0].byText, true, 'über Text zugeordnet');
  assert.equal(a.unassigned!.count, 4); // d2, d3, o2, pm1
  assert.match(a.unassigned!.text, /ohne feste Zuordnung/);
  assert.equal(akteOfArticle({ ...s, defects: [], orders: [], protocols: [] }, { productId: 'p1' }, TODAY)!.unassigned, null);
});

test('Lieferanten-Akte: Verweis und Alias, 8D über Meldung, Lieferantenmaßnahme, Audit, Fehlerkosten am Lieferanten', () => {
  const s = base();
  s.defects = [def('d1', { supplierId: 'g', supplier: 'Gusswerk Ost AG' }), def('d2', { supplier: 'GW Ost' }), def('d3', { supplier: 'Präzisionsdreherei Muster GmbH' })];
  s.reports = [rep('r1', 'd1'), rep('r3', 'd3')];
  s.orders = [ord('o1', { supplier: 'GW Ost', receivedAt: '2026-12-10T08:00:00Z', result: 'nio' })];
  s.audits = [audit('a1', { supplierId: 'g' }), audit('a2', { supplierId: 'p' })];
  s.measures = [meas('m1', 'lieferant', 'g', { phase: 'Lieferant' }), meas('m2', '8d', 'r1'), meas('m3', 'audit', 'a1'), meas('m4', '8d', 'r3')];
  s.qualityCosts = [cost('c1', 'd1', 40, '2026-12-02'), cost('c2', 'unbekannt', 60, '2026-12-03', { supplierId: 'g', chargeable: true, claim: 'offen' }), cost('c3', 'd3', 5, '2026-12-02')];
  const a = akteOfSupplier(s, 'g', TODAY)!;
  assert.equal(a.kind, 'lieferant');
  assert.equal(a.groups.find((g) => g.key === 'defects')!.rows.length, 2);
  assert.equal(a.groups.find((g) => g.key === 'defects')!.rows.find((r) => r.id === 'd2')!.byText, true);
  assert.deepEqual(a.groups.find((g) => g.key === 'reports')!.rows.map((r) => r.id), ['r1']);
  assert.equal(a.groups.find((g) => g.key === 'measures')!.rows.length, 3);
  assert.equal(a.groups.find((g) => g.key === 'audits')!.rows.length, 1);
  assert.equal(a.kpis.costs12m, 100);
  assert.deepEqual(a.kpis.lastCheck && { to: a.kpis.lastCheck.to }, { to: '/pruef/o1' });
  assert.equal(a.kpis.topAp, null, 'FMEA gehört zum Artikel, nicht zum Lieferanten');
  assert.ok(a.timeline.every((e) => e.to.startsWith('/')));
  assert.ok(a.timeline.some((e) => e.kind === 'audit' && e.to === '/audit/a1'));
});

test('Lieferanten-Akte: Lieferantenname ohne Treffer im Stamm wird als „ohne feste Zuordnung“ gemeldet', () => {
  const s = base();
  s.defects = [def('d1', { supplier: 'Schmiede Nord' }), def('d2', { supplier: '' })];
  s.orders = [ord('o1', { supplier: 'GW Ost' })];
  const a = akteOfSupplier(s, 'p', TODAY)!;
  assert.equal(a.unassigned!.count, 1);
  assert.equal(akteOfSupplier(s, 'g', TODAY)!.groups.find((g) => g.key === 'orders')!.rows.length, 1);
});

test('Maßnahmen: überfällig → rot; FMEA-Maßnahme springt auf Schritt 6 des Dokuments', () => {
  const s = base();
  s.fmeaDocs = [fdoc('d', { ref: { productId: 'p2' } })];
  s.fmea = [frow('r1', 'd', 2, 2, 2)];
  s.measures = [meas('m1', 'fmea', 'r1', { due: '2026-12-01' })];
  const a = akteOfArticle(s, { productId: 'p2' }, TODAY)!;
  assert.equal(a.kpis.overdueMeasures, 1); assert.equal(a.ampel.level, 'rot');
  assert.equal(a.groups.find((g) => g.key === 'measures')!.rows[0].to, '/fmea/d/s6');
});

test('Leere Akte: keine Datensätze, Ampel grün, nichts Erfundenes; unbekannter Artikel/Lieferant → null', () => {
  const s = base();
  const a = akteOfArticle(s, { productId: 'p2' }, TODAY)!;
  assert.equal(a.empty, true); assert.equal(a.ampel.level, 'gruen'); assert.deepEqual(a.ampel.reasons, []);
  assert.equal(a.timeline.length, 0); assert.equal(a.kpis.topAp, null); assert.equal(a.kpis.lastCheck, null); assert.equal(a.kpis.costs12m, 0);
  assert.ok(a.groups.every((g) => g.rows.length === 0));
  assert.equal(akteOfArticle(s, { productId: 'nix' }, TODAY), null);
  assert.equal(akteOfSupplier(s, 'nix', TODAY), null);
  assert.equal(akteOfSupplier(s, 'p', TODAY)!.empty, true);
});

test('Produktaudit ist nur über die Produktgruppe verknüpft und entsprechend gekennzeichnet', () => {
  const s = base();
  s.audits = [audit('pa', { kind: 'produkt', externType: undefined, productGroup: 'GG', title: 'Produktaudit Gehäuse' }), audit('pb', { kind: 'produkt', externType: undefined, productGroup: 'BG' })];
  const a = akteOfArticle(s, { productId: 'p1', variantId: 'v1' }, TODAY)!;
  const rows = a.groups.find((g) => g.key === 'audits')!.rows;
  assert.deepEqual(rows.map((r) => `${r.id}:${r.via}`), ['pa:über Produktgruppe']);
});

test('Wichtigste offene Punkte: rot vor gelb, erledigte und abgeschlossene fehlen, höchstens `limit`', () => {
  const s = base();
  s.defects = [def('d1', { articleRef: { productId: 'p2' }, blocked: true }), def('d2', { articleRef: { productId: 'p2' } }), def('d3', { articleRef: { productId: 'p2' }, status: 'freigegeben' })];
  s.reports = [rep('r1', 'd1', { status: 'freigegeben' }), rep('r2', 'd2')];
  s.measures = [meas('m1', '8d', 'r2', { done: true, doneAt: '2026-12-01' }), meas('m2', '8d', 'r2', { due: '2026-12-01' })];
  const pts = akteOpenPoints(akteOfArticle(s, { productId: 'p2' }, TODAY)!);
  assert.deepEqual(pts.map((p) => p.label), ['Fehler offen', 'Maßnahme offen', 'Fehler offen', '8D in Arbeit']);
  assert.deepEqual(pts.map((p) => p.tone), ['red', 'red', 'amber', 'amber']);
  assert.equal(pts[0].tone, 'red');
  assert.equal(akteOpenPoints(akteOfArticle(s, { productId: 'p2' }, TODAY)!, 2).length, 2);
});

test('Prüf-Routing aus: Prüfauftrag-Einträge ohne Ziel mit Hinweis, Daten bleiben sichtbar, Maßprotokolle unberührt', () => {
  const s = base();
  s.orders = [ord('o1', { supplier: 'GW Ost', receivedAt: '2026-12-10T08:00:00Z', result: 'nio' })];
  const an = akteOfSupplier(s, 'g', TODAY, { pruefOn: true })!;
  const aus = akteOfSupplier(s, 'g', TODAY, { pruefOn: false })!;
  assert.equal(an.groups.find((g) => g.key === 'orders')!.rows[0].to, '/pruef/o1');
  const rows = aus.groups.find((g) => g.key === 'orders')!.rows;
  assert.equal(rows.length, 1); assert.equal(rows[0].to, ''); assert.ok(rows[0].badges.some((b) => b.text === PRUEF_OFF_NOTE));
  assert.ok(aus.timeline.filter((e) => e.kind === 'wareneingang').every((e) => e.to === '' && e.sub.includes(PRUEF_OFF_NOTE)));
  assert.ok(aus.kpis.lastCheck && aus.kpis.lastCheck.to === '' && aus.kpis.lastCheck.label.includes(PRUEF_OFF_NOTE));
  assert.ok(aus.timeline.every((e) => !e.to.startsWith('/pruef/')));
});

test('Lieferanten-Akte: 8D-Anforderungen als eigene Zählwerte, nichts doppelt, Kennzahlen und Ampel unverändert', () => {
  const s = base(); s.suppliers = SUP;
  s.defects = [def('d1', { supplier: 'Gusswerk Ost AG', supplierId: 'g' })];
  const r = (id: string, supplierId: string, extra: Partial<S8dRequest> = {}): S8dRequest => ({ id, defectId: 'd1', defectNr: 'F-1', reportId: null, supplierId, round: 1, status: 'angefordert', requestedAt: '2026-12-01T08:00:00Z',
    responseDue: '2026-12-20', receivedAt: null, acceptedBy: '', acceptedAt: null, selfReleased: false, cancelReason: '', note: '', requestedBy: 'A', createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z', ...extra });
  const ev: S8dEvent = { id: 'e1', requestId: 'a', round: 1, kind: 'antwort', channel: 'lieferant_erfasst', body: 'x', eventDate: '2026-12-04', fileKey: '', fileSha256: '', fileName: '', byName: 'A', createdAt: '2026-12-04T08:00:00Z' };
  const requests = [r('a', 'g'), r('a', 'g'), r('b', 'g', { status: 'storniert' }), r('c', 'p')];
  const without = akteOfSupplier(s, 'g', TODAY)!;
  const a = akteOfSupplier(s, 'g', TODAY, { s8d: { requests, events: [ev] } })!;
  assert.equal(without.s8d, undefined);
  assert.equal(a.s8d!.cases, 1); assert.equal(a.s8d!.withAnswer, 1); assert.equal(a.s8d!.enough, false); assert.equal(a.s8d!.avgResponseDays, null);
  assert.deepEqual(a.kpis, without.kpis); assert.deepEqual(a.ampel, without.ampel);
  assert.equal(akteOfSupplier(s, 'p', TODAY, { s8d: { requests, events: [] } })!.s8d!.cases, 1);
  assert.equal(akteOfArticle(s, { productId: 'p1' }, TODAY)?.s8d, undefined);
});
