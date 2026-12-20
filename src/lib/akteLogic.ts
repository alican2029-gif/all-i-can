// 360-Grad-Akte (Paket 1.2): eine gemeinsame Auswahl-Logik für Artikel und Lieferanten.
// Reine Rechnung – ohne Store und React, auch unter `node --test`. Beide Akten liefern dieselbe Struktur:
//   Kennzahlen + Gesamtampel, eine gemeinsame Zeitleiste, gruppierte Einzeldatensätze und – statt still zu verstecken – einen
//   Hinweis auf Datensätze ohne feste Zuordnung (kein Verweis und im Stamm nicht auffindbar).
// Zuordnung (immer zuerst der Verweis, nur ohne Verweis der gespeicherte Text):
//   Artikel   Verweis articleRef (Produkt, Variante) bzw. Artikelnummer/Name als Text.
//             Auf der Variante gelten übergeordnete Einträge mit – klar gekennzeichnet: Produkt-FMEA, Produkt-Prüfkarte,
//             Familien-FMEA (Elternteil einer zugeordneten Varianten-FMEA), Produktaudit der Produktgruppe, Datensätze nur mit Produkt-Verweis.
//             Auf dem Produkt (ohne Variante) kommen die Einträge seiner Varianten dazu („Variante X“).
//   Lieferant Verweis supplierId, sonst Name/Alias/Nummer (matchSupplier) – wie die Kennzahlen in supplierKpi.ts.
// FMEA: höchste Aufgabenpriorität über fmeaLogic (Bewertungsregel je Dokument = Bestandsschutz, Regel 1 oder 2), nie die alte RPZ.
import { officialState } from './firstReviewLogic.ts';
import type { AppState, ArticleRef, Defect, FmeaDoc, FmeaRow, Measure, MassProtokoll, PruefAuftrag, QAudit, QualityCost, Report8D, Supplier } from '../types.ts';
import { articleHits, hitOfRef, resolveArticle, type ArticleHit } from './articleMatch.ts';
import { AP_LABEL, rowAp, rowAp2, withRule, type AP } from './fmeaLogic.ts';
import { allMeasures } from './measureSource.ts';
import { matchSupplier } from './supplierMatch.ts';
import { isSupplierAudit, auditOfSupplier } from './supplierAudit.ts';
import { eur } from './qualityCost.ts';
import { s8dKpi, type S8dEvent, type S8dKpi, type S8dRequest } from './supplierRequestLogic.ts';

export type Tone = 'red' | 'amber' | 'green' | 'slate';
/** Wie ein Eintrag zur Akte gehört: direkt oder über eine übergeordnete Ebene (Anzeige „über Produkt“ usw.) */
export type AkteScope = 'direkt' | 'variante' | 'produkt' | 'familie' | 'gruppe';
export interface AkteBadge { text: string; tone: Tone }
export interface AkteRow {
  id: string;
  /** Echte Detail-Route des Datensatzes (nie ein Ziel, das ins Leere läuft) */
  to: string;
  nr: string; title: string; date: string;
  badges: AkteBadge[]; meta: string[];
  amount?: number;
  /** „über Produkt“, „über Familie“ … – leer bei direkter Zuordnung */
  via: string;
  /** Zuordnung nur über den gespeicherten Text (kein Verweis, Altdaten) */
  byText: boolean;
}
export type GroupKey = 'defects' | 'reports' | 'measures' | 'costs' | 'audits' | 'orders' | 'protocols' | 'fmea' | 'cards' | 'risks';
export interface AkteGroup { key: GroupKey; label: string; rows: AkteRow[] }
export type TimelineKind = 'fehler' | '8d' | 'massnahme' | 'wirksamkeit' | 'wareneingang' | 'massprotokoll' | 'audit';
export const TIMELINE_LABEL: Record<TimelineKind, string> = { fehler: 'Fehler', '8d': '8D', massnahme: 'Maßnahme', wirksamkeit: 'Wirksamkeit', wareneingang: 'Wareneingang', massprotokoll: 'Maßprotokoll', audit: 'Audit' };
export interface TimelineEvent { id: string; date: string; kind: TimelineKind; title: string; sub: string; to: string; tone: Tone }
export interface TopAp { ap: AP; label: string; fmeaNr: string; rowNr: string; text: string; to: string; via: string }
export interface AkteKpis {
  defectsTotal: number; openDefects: number; blockedOpen: number; openReports: number; openMeasures: number; overdueMeasures: number;
  /** Fehlerkosten der letzten 365 Tage (ohne stornierte Buchungen) und insgesamt */
  costs12m: number; costsTotal: number;
  lastCheck: { date: string; label: string; to: string } | null;
  topAp: TopAp | null;
}
export type AmpelLevel = 'rot' | 'gelb' | 'gruen';
export interface Akte {
  kind: 'artikel' | 'lieferant';
  id: string; title: string; subtitle: string;
  ampel: { level: AmpelLevel; reasons: string[] };
  kpis: AkteKpis;
  /** Nur Lieferanten-Akte: Zählwerte der Lieferanten-8D-Anforderungen (12 Monate) – getrennt von kpis und von der Scorecard-Note; null = nicht geladen */
  s8d?: S8dKpi | null;
  timeline: TimelineEvent[];
  groups: AkteGroup[];
  /** Datensätze im Bestand, die sich keinem Eintrag des Stamms zuordnen lassen (nicht Teil dieser Akte) */
  unassigned: { count: number; text: string } | null;
  /** Keine einzige Information zu diesem Eintrag */
  empty: boolean;
}

type S = Pick<AppState, 'defects' | 'reports' | 'orders' | 'protocols' | 'audits' | 'measures' | 'fmea' | 'fmeaDocs' | 'productGroups'> & Partial<Pick<AppState, 'features'>>
  & Partial<Pick<AppState, 'cloudMeasures' | 'qualityCosts' | 'fmeaProjects' | 'dokumente' | 'products' | 'productVariants' | 'suppliers' | 'risks'>>;

const day = (iso?: string | null) => (iso ?? '').slice(0, 10);
const addDays = (isoDay: string, n: number) => { const d = new Date(`${isoDay}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const AP_RANK: Record<AP, number> = { H: 2, M: 1, L: 0 };
const apTone = (ap: AP): Tone => (ap === 'H' ? 'red' : ap === 'M' ? 'amber' : 'green');
const newest = <T extends { date: string }>(a: T, b: T) => b.date.localeCompare(a.date);
const defectOpen = (d: Pick<Defect, 'status'>) => d.status !== 'freigegeben';

const row = (r: Partial<AkteRow> & Pick<AkteRow, 'id' | 'to' | 'nr' | 'title' | 'date'>): AkteRow => ({ badges: [], meta: [], via: '', byText: false, ...r });

// ---------- gemeinsame Bausteine ----------
interface Parts {
  defects: { d: Defect; via: string; byText: boolean }[];
  reports: Report8D[];
  orders: { o: PruefAuftrag; via: string; byText: boolean }[];
  protocols: { p: MassProtokoll; via: string; byText: boolean }[];
  audits: { a: QAudit; via: string }[];
  fmeaDocs: { doc: FmeaDoc; via: string }[];
  cards: { id: string; to: string; nr: string; title: string; rev: number; via: string }[];
  extraMeasures: Measure[];
  extraCosts: QualityCost[];
  risks: { id: string; nr: string; title: string; active: boolean }[];
  /** bei Lieferanten: Datensätze des Lieferanten über 8D-Berichte direkt am Lieferanten */
  supplierReports?: Report8D[];
}

function build(kind: 'artikel' | 'lieferant', id: string, title: string, subtitle: string, s: S, p: Parts, today: string, unassigned: Akte['unassigned']): Akte {
  const defById = new Map(p.defects.map((x) => [x.d.id, x]));
  const reports = [...new Map([...p.reports, ...(p.supplierReports ?? [])].map((r) => [r.id, r])).values()];
  const repIds = new Set(reports.map((r) => r.id));
  const repNr = new Map(s.reports.map((r) => [r.id, r.nr]));
  const audIds = new Set(p.audits.map((x) => x.a.id));
  const all = allMeasures(s);

  // FMEA: Zeilen der zugeordneten Dokumente mit der Bewertungsregel des jeweiligen Dokuments
  const docVia = new Map(p.fmeaDocs.map((x) => [x.doc.id, x.via]));
  const docById = new Map(p.fmeaDocs.map((x) => [x.doc.id, x.doc]));
  const fmeaRows = withRule(s.fmea.filter((r) => docVia.has(r.docId)), s.fmeaDocs);
  const fmeaRowIds = new Set(fmeaRows.map((r) => r.id));

  // Maßnahmen: am Lieferanten selbst, über 8D, FMEA-Zeilen und Audits dieser Akte
  const meas = all.filter((m) => (m.refType === '8d' && repIds.has(m.refId)) || (m.refType === 'fmea' && fmeaRowIds.has(m.refId)) || (m.refType === 'audit' && audIds.has(m.refId)) || p.extraMeasures.some((x) => x.id === m.id));
  const fmeaRowOf = new Map(fmeaRows.map((r) => [r.id, r]));
  const measureTo = (m: Measure) => {
    if (m.refType === '8d') return `/8d/${m.refId}`;
    if (m.refType === 'audit') return `/audit/${m.refId}`;
    if (m.refType === 'lieferant') return `/lieferanten/${m.refId}`;
    const f = fmeaRowOf.get(m.refId); return f ? `/fmea/${f.docId}/s6` : '/capa';
  };
  const measureNr = (m: Measure) => (m.refType === '8d' ? repNr.get(m.refId) : m.refType === 'audit' ? p.audits.find((x) => x.a.id === m.refId)?.a.nr : m.refType === 'fmea' ? (() => { const f = fmeaRowOf.get(m.refId); return f ? docById.get(f.docId)?.nr ?? 'FMEA' : 'FMEA'; })() : m.phase) ?? m.phase;
  const overdue = (m: Measure) => !m.done && !!m.due && m.due < today;

  // Fehlerkosten über Fehlermeldungen dieser Akte (und beim Lieferanten direkt am Lieferanten)
  const costs = [...new Map([...(s.qualityCosts ?? []).filter((c) => !c.removed && c.kind === 'fehler' && c.refType === 'defect' && defById.has(c.refId)), ...p.extraCosts].map((c) => [c.id, c])).values()];
  const from12 = addDays(today, -365);
  const costs12m = costs.filter((c) => c.date >= from12 && c.date <= today).reduce((a, c) => a + c.amount, 0);
  const costsTotal = costs.reduce((a, c) => a + c.amount, 0);

  // höchste Aufgabenpriorität (aktueller Stand: nach abgeschlossener Maßnahme mit Neubewertung die Restbewertung)
  let topAp: TopAp | null = null; let topKey: [number, number] = [-1, -1];
  for (const r of fmeaRows) {
    const re = r.actionStatus === 'abgeschlossen' ? rowAp2(r) : null;
    const ap = re ?? rowAp(r);
    const b = re ? r.b2 as number : r.b; const a = re ? r.a2 as number : r.a; const e = re ? r.e2 as number : r.e;
    const key: [number, number] = [AP_RANK[ap], b * a * e];
    if (key[0] > topKey[0] || (key[0] === topKey[0] && key[1] > topKey[1])) {
      topKey = key;
      topAp = { ap, label: AP_LABEL[ap], fmeaNr: docById.get(r.docId)?.nr ?? '', rowNr: r.nr, text: `B${b} A${a} E${e}${re ? ' (nach Maßnahme)' : ''}`, to: `/fmea/${r.docId}/s5`, via: docVia.get(r.docId) ?? '' };
    }
  }

  // letzte Prüfung: Wareneingang mit Ergebnis oder freigegebenes Maßprotokoll
  const checks: { date: string; label: string; to: string }[] = [
    ...p.orders.filter(({ o }) => o.result).map(({ o }) => ({ date: day(o.receivedAt ?? o.createdAt), label: `${o.nr}: ${o.result === 'nio' ? 'n.i.O.' : o.result === 'io' ? 'i.O.' : 'Sonderfreigabe'}`, to: `/pruef/${o.id}` })),
    ...p.protocols.filter(({ p: x }) => x.status === 'freigegeben').map(({ p: x }) => ({ date: day(x.signedAt || x.datum || x.createdAt), label: `${x.nr} (Maßprotokoll)`, to: `/mass/${x.id}` })),
  ].sort(newest);

  const openDefects = p.defects.filter(({ d }) => defectOpen(d));
  const blockedOpen = openDefects.filter(({ d }) => d.blocked === true).length;
  const openReports = reports.filter((r) => r.status !== 'freigegeben').length;
  const kpis: AkteKpis = {
    defectsTotal: p.defects.length, openDefects: openDefects.length, blockedOpen, openReports,
    openMeasures: meas.filter((m) => !m.done).length, overdueMeasures: meas.filter(overdue).length,
    costs12m, costsTotal, lastCheck: checks[0] ?? null, topAp,
  };

  // Gesamtampel – jede Farbe mit Begründung (nie Farbe allein)
  const red: string[] = []; const amber: string[] = [];
  if (blockedOpen) red.push(`${blockedOpen} offene gesperrte ${blockedOpen === 1 ? 'Fehlermeldung' : 'Fehlermeldungen'}`);
  if (topAp?.ap === 'H') red.push(`FMEA: Aufgabenpriorität hoch (${topAp.fmeaNr})`);
  if (kpis.overdueMeasures) red.push(`${kpis.overdueMeasures} ${kpis.overdueMeasures === 1 ? 'Maßnahme' : 'Maßnahmen'} überfällig`);
  if (kpis.openDefects - blockedOpen > 0) amber.push(`${kpis.openDefects - blockedOpen} offene ${kpis.openDefects - blockedOpen === 1 ? 'Fehlermeldung' : 'Fehlermeldungen'}`);
  if (openReports) amber.push(`${openReports} offene 8D`);
  if (topAp?.ap === 'M') amber.push(`FMEA: Aufgabenpriorität mittel (${topAp.fmeaNr})`);
  const open2 = kpis.openMeasures - kpis.overdueMeasures; if (open2 > 0) amber.push(`${open2} ${open2 === 1 ? 'Maßnahme' : 'Maßnahmen'} offen`);
  const ampel = { level: (red.length ? 'rot' : amber.length ? 'gelb' : 'gruen') as AmpelLevel, reasons: red.length ? [...red, ...amber] : amber };

  // ---------- Gruppen ----------
  const dRows = p.defects.map(({ d, via, byText }) => row({ id: d.id, to: `/fehler/${d.id}`, nr: d.nr, title: d.errorType || '–', date: day(d.createdAt), via, byText,
    badges: [defectOpen(d) ? { text: d.blocked === true ? 'offen · gesperrt' : 'offen', tone: d.blocked === true ? 'red' : 'amber' } : { text: 'abgeschlossen', tone: 'green' }], meta: d.qty !== null ? [`${d.qty} Stk.`] : [] })).sort(newest);
  const rRows = reports.map((r) => { const open = meas.filter((m) => m.refType === '8d' && m.refId === r.id && !m.done).length;
    return row({ id: r.id, to: `/8d/${r.id}`, nr: r.nr, title: r.title || '–', date: day(r.createdAt), badges: [r.status === 'freigegeben' ? { text: 'freigegeben', tone: 'green' } : { text: 'in Arbeit', tone: 'amber' }, ...(open ? [{ text: `${open} Maßnahmen offen`, tone: 'red' as Tone }] : [])] }); }).sort(newest);
  const mRows = meas.map((m) => row({ id: m.id, to: measureTo(m), nr: measureNr(m), title: m.title, date: day(m.createdAt),
    badges: [m.done ? { text: 'erledigt', tone: 'green' } : overdue(m) ? { text: 'überfällig', tone: 'red' } : { text: 'offen', tone: 'amber' },
      ...(m.verifyResult === 'wirksam' ? [{ text: 'wirksam', tone: 'green' as Tone }] : m.verifyResult === 'nicht_wirksam' ? [{ text: 'nicht wirksam', tone: 'red' as Tone }] : [])],
    meta: [m.phase, m.owner, `Frist ${m.due}`] })).sort(newest);
  const cRows = costs.map((c) => { const d = defById.get(c.refId)?.d ?? s.defects.find((x) => x.id === c.refId);
    return row({ id: c.id, to: `/fehler/${c.refId}`, nr: d?.nr ?? '–', title: c.typeLabel, date: day(c.date), amount: c.amount, badges: [c.chargeable ? { text: c.claim ? `Forderung ${c.claim}` : 'weiterbelastbar', tone: 'slate' } : { text: 'intern', tone: 'slate' }] }); }).sort(newest);
  const aRows = p.audits.map(({ a, via }) => row({ id: a.id, to: `/audit/${a.id}`, nr: a.nr, title: a.title, date: day(a.date), via,
    badges: [a.status === 'abgeschlossen' ? { text: 'abgeschlossen', tone: 'green' } : { text: 'in Arbeit', tone: 'amber' }],
    meta: (() => { const n = a.findings.filter((f) => f.kind === 'haupt' || f.kind === 'neben'); return n.length ? [`${n.length} Abweichungen (${n.filter((f) => !f.closedAt).length} offen)`] : []; })() })).sort(newest);
  const oRows = p.orders.map(({ o, via, byText }) => row({ id: o.id, to: `/pruef/${o.id}`, nr: o.nr, title: o.article || o.articleNo || '–', date: day(o.receivedAt ?? o.createdAt), via, byText,
    badges: o.result ? [{ text: o.result === 'nio' ? 'n.i.O.' : o.result === 'io' ? 'i.O.' : 'Sonderfreigabe', tone: o.result === 'nio' ? 'red' : o.result === 'io' ? 'green' : 'amber' }] : [],
    meta: [`${o.qty ?? '–'} ${o.unit}`.trim(), ...(o.onTime === undefined ? [] : [o.onTime ? 'termingerecht' : 'verspätet'])] })).sort(newest);
  const pRows = p.protocols.map(({ p: x, via, byText }) => row({ id: x.id, to: `/mass/${x.id}`, nr: x.nr, title: x.artBez || x.artNr || '–', date: day(x.signedAt || x.datum || x.createdAt), via, byText,
    badges: [x.status === 'freigegeben' ? { text: 'unterschrieben', tone: 'green' } : { text: 'offen', tone: 'amber' }] })).sort(newest);
  const fRows = p.fmeaDocs.map(({ doc, via }) => {
    const rs = fmeaRows.filter((r) => r.docId === doc.id);
    const hi = rs.reduce<AP | null>((m, r) => { const re = r.actionStatus === 'abgeschlossen' ? rowAp2(r) : null; const ap = re ?? rowAp(r); return m === null || AP_RANK[ap] > AP_RANK[m] ? ap : m; }, null);
    return row({ id: doc.id, to: `/fmea/${doc.id}/s5`, nr: doc.nr, title: doc.title, date: day(doc.updatedAt || doc.createdAt), via,
      badges: [doc.status === 'freigegeben' ? { text: 'freigegeben', tone: 'green' } : { text: 'in Arbeit', tone: 'amber' }, ...(hi ? [{ text: `AP ${AP_LABEL[hi].toLowerCase()}`, tone: apTone(hi) }] : [])], meta: [`${rs.length} Fehlerketten`] });
  }).sort(newest);
  const kRows = p.cards.map((c) => row({ id: c.id, to: c.to, nr: c.nr, title: c.title, date: '', via: c.via, badges: [{ text: `Rev. ${c.rev}`, tone: 'slate' }] }));
  const riskRows = p.risks.map((r) => row({ id: r.id, to: `/risiken/matrix/${r.id}`, nr: r.nr, title: r.title, date: '', badges: r.active ? [] : [{ text: 'geschlossen', tone: 'slate' }] }));

  const groups: AkteGroup[] = [
    { key: 'defects', label: kind === 'lieferant' ? 'Reklamationen / Fehlermeldungen' : 'Fehlermeldungen', rows: dRows },
    { key: 'reports', label: '8D-Reports', rows: rRows },
    { key: 'measures', label: 'Maßnahmen', rows: mRows },
    { key: 'costs', label: 'Fehlerkosten', rows: cRows },
    { key: 'fmea', label: 'FMEA', rows: fRows },
    { key: 'cards', label: 'Prüfkarten', rows: kRows },
    { key: 'orders', label: 'Wareneingang (Prüfaufträge)', rows: oRows },
    { key: 'protocols', label: 'Maßprotokolle', rows: pRows },
    { key: 'audits', label: kind === 'lieferant' ? 'Lieferantenaudits' : 'Produktaudits', rows: aRows },
    { key: 'risks', label: 'Risiken', rows: riskRows },
  ];

  // ---------- Zeitleiste: alles auf einer Linie, jeder Eintrag springt zum echten Datensatz ----------
  const tl: TimelineEvent[] = [];
  for (const r of dRows) tl.push({ id: `f-${r.id}`, date: r.date, kind: 'fehler', title: `${r.nr} · ${r.title}`, sub: r.badges[0]?.text ?? '', to: r.to, tone: r.badges[0]?.tone ?? 'slate' });
  for (const r of rRows) tl.push({ id: `8-${r.id}`, date: r.date, kind: '8d', title: `${r.nr} · ${r.title}`, sub: r.badges[0]?.text ?? '', to: r.to, tone: r.badges[0]?.tone ?? 'slate' });
  for (const m of meas) {
    tl.push({ id: `m-${m.id}`, date: day(m.createdAt), kind: 'massnahme', title: m.title, sub: `${measureNr(m)} · ${m.done ? 'erledigt' : overdue(m) ? 'überfällig' : 'offen'}`, to: measureTo(m), tone: m.done ? 'green' : overdue(m) ? 'red' : 'amber' });
    if (m.verifyAt && (m.verifyResult === 'wirksam' || m.verifyResult === 'nicht_wirksam')) tl.push({ id: `w-${m.id}`, date: day(m.verifyAt), kind: 'wirksamkeit', title: `Wirksamkeitsprüfung: ${m.title}`, sub: m.verifyResult === 'wirksam' ? 'wirksam' : 'nicht wirksam', to: measureTo(m), tone: m.verifyResult === 'wirksam' ? 'green' : 'red' });
  }
  for (const r of oRows) if (p.orders.find((x) => x.o.id === r.id)?.o.stage !== 'bestellt') tl.push({ id: `o-${r.id}`, date: r.date, kind: 'wareneingang', title: `${r.nr} · ${r.title}`, sub: r.badges[0]?.text ?? 'Eingang', to: r.to, tone: r.badges[0]?.tone ?? 'slate' });
  for (const r of pRows) tl.push({ id: `p-${r.id}`, date: r.date, kind: 'massprotokoll', title: `${r.nr} · ${r.title}`, sub: r.badges[0]?.text ?? '', to: r.to, tone: r.badges[0]?.tone ?? 'slate' });
  for (const r of aRows) tl.push({ id: `a-${r.id}`, date: r.date, kind: 'audit', title: `${r.nr} · ${r.title}`, sub: r.badges[0]?.text ?? '', to: r.to, tone: r.badges[0]?.tone ?? 'slate' });
  const timeline = tl.filter((e) => e.date).sort(newest);

  const empty = groups.every((g) => g.rows.length === 0);
  return { kind, id, title, subtitle, ampel, kpis, timeline, groups, unassigned, empty };
}

// ---------- Artikel ----------
/** Beziehung eines Datensatz-Verweises zum Ziel: direkt, Variante (Ziel = Produkt) oder übergeordnetes Produkt (Ziel = Variante) */
function relation(target: ArticleRef, ref: ArticleRef | undefined | null, hits: ArticleHit[]): { scope: AkteScope; via: string } | null {
  if (!ref || ref.productId !== target.productId) return null;
  if ((ref.variantId ?? '') === (target.variantId ?? '')) return { scope: 'direkt', via: '' };
  if (target.variantId && !ref.variantId) return { scope: 'produkt', via: 'über Produkt' };
  if (!target.variantId && ref.variantId) return { scope: 'variante', via: `Variante ${hits.find((h) => h.ref.variantId === ref.variantId)?.variantName ?? ''}`.trim() };
  return null;
}

/** Artikel eines Datensatzes: Verweis, sonst die gespeicherten Texte (Altdaten) – liefert Beziehung und ob nur der Text entschied */
function articleMatch(s: S, target: ArticleRef, hits: ArticleHit[], ref: ArticleRef | undefined, ...texts: (string | undefined)[]): { scope: AkteScope; via: string; byText: boolean } | null {
  if (ref) { const r = relation(target, ref, hits); return r && { ...r, byText: false }; }
  for (const t of texts) {
    const h = t?.trim() ? resolveArticle(t, undefined, s) : undefined;
    if (h) { const r = relation(target, h.ref, hits); return r && { ...r, byText: true }; }
  }
  return null;
}
/** Kein Verweis und über den Text nicht auffindbar */
const unresolved = (s: S, ref: ArticleRef | undefined, ...texts: (string | undefined)[]) => !ref && !texts.some((t) => t?.trim() && resolveArticle(t, undefined, s));

/** 360-Grad-Akte eines Artikels (Produkt ohne oder mit Variante); `today` als ISO-Tag (YYYY-MM-DD) */
function akteOfArticleRaw(s: S, ref: ArticleRef, today: string): Akte | null {
  const stamm = { productGroups: s.productGroups, products: s.products, productVariants: s.productVariants };
  const hit = hitOfRef(ref, stamm);
  if (!hit) return null;
  const hits = articleHits(stamm, { includeProducts: true });

  const defects: Parts['defects'] = [];
  for (const d of s.defects) { const m = articleMatch(s, ref, hits, d.articleRef, d.article); if (m) defects.push({ d, via: m.via, byText: m.byText }); }
  const defIds = new Set(defects.map((x) => x.d.id));
  const orders: Parts['orders'] = [];
  for (const o of s.orders) { const m = articleMatch(s, ref, hits, o.articleRef, o.articleNo, o.article); if (m) orders.push({ o, via: m.via, byText: m.byText }); }
  const protocols: Parts['protocols'] = [];
  for (const p of s.protocols) { const m = articleMatch(s, ref, hits, p.articleRef, p.artNr, p.artBez); if (m) protocols.push({ p, via: m.via, byText: m.byText }); }

  // FMEA: eigene und übergeordnete Dokumente; zusätzlich der Familien-Elternteil zugeordneter Varianten-FMEAs
  const proj = new Map((s.fmeaProjects ?? []).map((x) => [x.id, x]));
  const fm = new Map<string, { doc: FmeaDoc; via: string }>();
  for (const doc of s.fmeaDocs) {
    const p = proj.get(doc.projectId);
    const dref = doc.scope.productRef ?? p?.productRef;
    const m = articleMatch(s, ref, hits, dref, doc.scope.product, p?.product);
    if (m) fm.set(doc.id, { doc, via: m.via });
  }
  for (const { doc } of [...fm.values()]) {
    let up = doc.parentId ? s.fmeaDocs.find((x) => x.id === doc.parentId) : undefined;
    for (let i = 0; up && i < 5; i++) { if (!fm.has(up.id)) fm.set(up.id, { doc: up, via: 'über Familie' }); up = up.parentId ? s.fmeaDocs.find((x) => x.id === up!.parentId) : undefined; }
  }

  // Prüfkarten: gültige Revision einer Karte mit Bezug zum Artikel
  const cards: Parts['cards'] = [];
  for (const d of s.dokumente ?? []) {
    if (d.mode !== 'pruefkarte' || d.withdrawnAt) continue;
    const v = d.revisions.find((r) => r.status === 'gueltig'); if (!v?.card) continue;
    const m = articleMatch(s, ref, hits, v.card.articleRef, v.card.article);
    if (m) cards.push({ id: d.id, to: `/dokumente/${d.id}`, nr: d.nr, title: d.title, rev: v.rev, via: m.via });
  }

  // Audits: Produktaudits tragen nur die Produktgruppe (kein Artikelbezug) – deshalb als „über Produktgruppe“ gekennzeichnet
  const audits: Parts['audits'] = [];
  for (const a of s.audits) {
    if (a.kind !== 'produkt') continue;
    const m = a.article?.trim() ? articleMatch(s, ref, hits, undefined, a.article) : null;
    if (m) audits.push({ a, via: m.via });
    else if (a.productGroup && a.productGroup === hit.groupCode && !a.article?.trim()) audits.push({ a, via: 'über Produktgruppe' });
  }

  const noRef = s.defects.filter((d) => unresolved(s, d.articleRef, d.article)).length
    + s.orders.filter((o) => unresolved(s, o.articleRef, o.articleNo, o.article)).length
    + s.protocols.filter((x) => unresolved(s, x.articleRef, x.artNr, x.artBez)).length;
  const unassigned = noRef ? { count: noRef, text: `${noRef} ${noRef === 1 ? 'Datensatz' : 'Datensätze'} im Bestand ohne feste Zuordnung zu einem Artikel (Fehler, Wareneingang, Maßprotokolle) – nicht in dieser Akte enthalten.` } : null;

  return build('artikel', hit.key, hit.name, [hit.articleNo && `Art.-Nr. ${hit.articleNo}`, hit.groupName, hit.drawingNo && `Zeichnung ${hit.drawingNo}${hit.drawingRev ? ` Index ${hit.drawingRev}` : ''}`].filter(Boolean).join(' · '),
    s, { defects, reports: s.reports.filter((r) => defIds.has(r.defectId)), orders, protocols, audits, fmeaDocs: [...fm.values()], cards, extraMeasures: [], extraCosts: [], risks: [] }, today, unassigned);
}

// ---------- Lieferant ----------
/** 360-Grad-Akte eines Lieferanten – dieselbe Struktur wie die Artikel-Akte */
function akteOfSupplierRaw(s: S, supplierId: string, today: string): Akte | null {
  const list: Supplier[] = s.suppliers ?? [];
  const x = list.find((y) => y.id === supplierId);
  if (!x) return null;
  const byId = new Map(list.map((y) => [y.id, y]));
  const who = (text?: string, id?: string) => (id && byId.get(id)) || matchSupplier(text, list);
  const mine = (text?: string, id?: string) => who(text, id)?.id === x.id;
  const viaOf = (id?: string) => !id;

  const defects: Parts['defects'] = s.defects.filter((d) => mine(d.supplier, d.supplierId)).map((d) => ({ d, via: '', byText: viaOf(d.supplierId) }));
  const defIds = new Set(defects.map((y) => y.d.id));
  const orders: Parts['orders'] = s.orders.filter((o) => mine(o.supplier, o.supplierId)).map((o) => ({ o, via: '', byText: viaOf(o.supplierId) }));
  const protocols: Parts['protocols'] = s.protocols.filter((p) => mine(p.lieferant, p.supplierId)).map((p) => ({ p, via: '', byText: viaOf(p.supplierId) }));
  const audits: Parts['audits'] = s.audits.filter((a) => isSupplierAudit(a) && auditOfSupplier(a, x, list)).map((a) => ({ a, via: '' }));
  const supplierReports = s.reports.filter((r) => mine(r.supplier, r.supplierId) || defIds.has(r.defectId));
  const extraMeasures = allMeasures(s).filter((m) => m.refType === 'lieferant' && m.refId === x.id);
  const extraCosts = (s.qualityCosts ?? []).filter((c) => !c.removed && c.kind === 'fehler' && c.supplierId === x.id);
  const risks = (s.risks ?? []).filter((r) => mine(r.supplier, r.supplierId)).map((r) => ({ id: r.id, nr: r.nr, title: r.title, active: r.active }));

  const noMatch = (text?: string, id?: string) => !id && !!text?.trim() && !matchSupplier(text, list);
  const n = s.defects.filter((d) => noMatch(d.supplier, d.supplierId)).length + s.orders.filter((o) => noMatch(o.supplier, o.supplierId)).length + s.protocols.filter((p) => noMatch(p.lieferant, p.supplierId)).length;
  const unassigned = n ? { count: n, text: `${n} ${n === 1 ? 'Datensatz' : 'Datensätze'} im Bestand mit einem Lieferantennamen ohne Treffer im Lieferantenstamm (Fehler, Wareneingang, Maßprotokolle) – nicht in dieser Akte enthalten; Zuordnung unter „Zuordnungshilfe“.` } : null;

  // FMEA/Prüfkarten gehören zu Artikeln, nicht zum Lieferanten – daher keine FMEA-Gruppe und keine AP in dieser Akte
  return build('lieferant', x.id, x.name, [x.nr && `Nr. ${x.nr}`, [x.zip, x.city].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
    s, { defects, reports: [], supplierReports, orders, protocols, audits, fmeaDocs: [], cards: [], extraMeasures, extraCosts, risks }, today, unassigned);
}

/** Wichtigste offene Punkte für Kopf und Druckansicht: gesperrte/offene Fehler, 8D in Arbeit, überfällige und offene Maßnahmen, höchste AP */
export interface OpenPoint { id: string; label: string; nr: string; title: string; to: string; tone: Tone }
export function akteOpenPoints(a: Akte, limit = 8): OpenPoint[] {
  const out: OpenPoint[] = [];
  if (a.kpis.topAp && a.kpis.topAp.ap !== 'L') out.push({ id: 'ap', label: `AP ${a.kpis.topAp.label.toLowerCase()}`, nr: a.kpis.topAp.fmeaNr, title: `FMEA-Zeile ${a.kpis.topAp.rowNr} (${a.kpis.topAp.text})`, to: a.kpis.topAp.to, tone: apTone(a.kpis.topAp.ap) });
  const take = (key: GroupKey, label: string, isOpen: (r: AkteRow) => boolean) => {
    for (const r of a.groups.find((g) => g.key === key)?.rows ?? []) if (isOpen(r)) out.push({ id: `${key}-${r.id}`, label, nr: r.nr, title: r.title, to: r.to, tone: r.badges[0]?.tone ?? 'amber' });
  };
  take('defects', 'Fehler offen', (r) => r.badges[0]?.text.startsWith('offen') === true);
  take('reports', '8D in Arbeit', (r) => r.badges[0]?.text === 'in Arbeit');
  take('measures', 'Maßnahme offen', (r) => r.badges[0]?.text === 'offen' || r.badges[0]?.text === 'überfällig');
  const rank: Record<Tone, number> = { red: 0, amber: 1, slate: 2, green: 3 };
  return out.sort((x, y) => rank[x.tone] - rank[y.tone]).slice(0, limit);
}

export { eur as akteEur };

// ---------- Prüf-Routing ausgeschaltet (Flag „pruef“) ----------
export const PRUEF_OFF_NOTE = 'Prüf-Routing deaktiviert';
export interface AkteOpts { /** Prüf-Routing (Flag „pruef“) an? Standard: an */ pruefOn?: boolean; /** Lieferanten-8D-Anforderungen (supplierRequestStore); ohne Angabe keine Kennzahl */ s8d?: { requests: S8dRequest[]; events: S8dEvent[] } }
/** Bei ausgeschaltetem Prüf-Routing führen Prüfauftrag-Einträge nirgends hin (to = ''), tragen den Hinweis und bleiben sichtbar (nie löschen, nie verstecken) */
export function withPruefOff(a: Akte): Akte {
  const isPruef = (to: string) => to.startsWith('/pruef/');
  const badge: AkteBadge = { text: PRUEF_OFF_NOTE, tone: 'slate' };
  return {
    ...a,
    kpis: { ...a.kpis, lastCheck: a.kpis.lastCheck && isPruef(a.kpis.lastCheck.to) ? { ...a.kpis.lastCheck, to: '', label: `${a.kpis.lastCheck.label} (${PRUEF_OFF_NOTE})` } : a.kpis.lastCheck },
    timeline: a.timeline.map((e) => (isPruef(e.to) ? { ...e, to: '', sub: e.sub ? `${e.sub} · ${PRUEF_OFF_NOTE}` : PRUEF_OFF_NOTE, tone: 'slate' as Tone } : e)),
    groups: a.groups.map((g) => (g.key === 'orders' ? { ...g, rows: g.rows.map((r) => (isPruef(r.to) ? { ...r, to: '', badges: [...r.badges, badge] } : r)) } : g)),
  };
}
export function akteOfArticle(s: S, ref: ArticleRef, today: string, o: AkteOpts = {}): Akte | null {
  const a = akteOfArticleRaw(officialState(s), ref, today); return a && o.pruefOn === false ? withPruefOff(a) : a;
}
const uniqueById = (rs: S8dRequest[]) => { const seen = new Set<string>(); return rs.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true))); };
export function akteOfSupplier(s: S, supplierId: string, today: string, o: AkteOpts = {}): Akte | null {
  const raw = akteOfSupplierRaw(officialState(s), supplierId, today);
  const a = raw && o.s8d ? { ...raw, s8d: s8dKpi(uniqueById(o.s8d.requests), o.s8d.events, today, supplierId) } : raw;
  return a && o.pruefOn === false ? withPruefOff(a) : a;
}
