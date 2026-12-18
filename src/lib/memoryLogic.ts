// „Das wissen wir schon“ (Paket 1.3): deterministisches FMEA- und 8D-Gedächtnis – rein, ohne Store, React und KI.
// Alles rechnet nur über die übergebenen Daten der eigenen Firma (der Store hält je Mandant ohnehin nur diese).
// Drei getrennte Töpfe, jeder Treffer mit echtem Quellenlink:
//   a) Häufigkeit aus dem Feld (Vorschlag für Auftreten A, nur ab Mindestbasis, 12 Monate)
//   b) frühere Ursachen und Fehlerarten (8D, Analysen, andere FMEA)
//   c) nachweislich wirksame Maßnahmen (verify_result = 'wirksam') mit Beleg
// Paket 2.1 (live): die gewählte Fehlerart (`failureKind`, einer von vier festen Werten) filtert FMEA-Treffer und Quellen mit anderer Fehlerart
// weg und hebt gleiche Fehlerart an; die Mehrfachquellen je FMEA-Zeile (`rowSources`) erscheinen als zusätzliche Quellenchips und
// liefern – über die Fehlerart ihrer Zeilen – auch Fehlern und 8Ds eine Fehlerart.
import type { Analysis, ArticleRef, Defect, FmeaDoc, FmeaRow, Measure, Report8D } from '../types.ts';
import { apOf, needsAction, ruleOfDoc, type AP, type RuleVersion } from './fmeaLogic.ts';
import type { FrozenLessons } from './lessonsLogic.ts';

// ---- Normalisierung: Umlaute, Stoppwörter, einfache Wortstämme --------------------------------
const fold = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set([
  'und', 'oder', 'mit', 'ohne', 'der', 'die', 'das', 'dem', 'den', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'eines', 'an', 'am', 'im', 'in', 'auf', 'aus', 'zu', 'zum', 'zur', 'bei', 'beim', 'von', 'vom',
  'nicht', 'kein', 'keine', 'keiner', 'ist', 'sind', 'wird', 'werden', 'wurde', 'wurden', 'war', 'sein', 'hat', 'haben', 'es', 'sich', 'als', 'auch', 'nur', 'noch', 'dass', 'durch', 'fuer', 'nach', 'vor', 'ueber', 'unter',
  'wegen', 'wenn', 'weil', 'dabei', 'dann', 'aber', 'sehr', 'mm', 'stk', 'bzw', 'ca', 'etc', 'sowie', 'beim', 'wie', 'was', 'so',
]);
const PREFIXES = ['ver', 'zer', 'ent', 'be', 'ge'];
const SUFFIXES = ['ungen', 'ung', 'keiten', 'keit', 'heiten', 'heit', 'lich', 'ern', 'ers', 'en', 'er', 'es', 'em', 'st', 'te', 'et', 'e', 'n', 's', 't'];

/** Einfacher deutscher Wortstamm: Vorsilbe und Endung entfernen („Kratzer“, „Kratzern“, „verkratzt“ → „kratz“) */
export function stemDe(word: string): string {
  let w = fold(word).replace(/ /g, '');
  for (const p of PREFIXES) if (w.startsWith(p) && w.length - p.length >= 5) { w = w.slice(p.length); break; }
  for (const s of SUFFIXES) if (w.endsWith(s) && w.length - s.length >= 4) { w = w.slice(0, -s.length); break; }
  return w;
}
/** Menge der Wortstämme eines Textes (ohne Stoppwörter und Kurzwörter) */
export function tokens(text: string | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const w of fold(text ?? '').split(' ')) { if (w.length > 2 && !STOP.has(w)) { const s = stemDe(w); if (s.length > 1) out.add(s); } }
  return out;
}
/** Überdeckung zweier Texte: gemeinsame Stämme ÷ kleinere Menge. Bei zwei oder mehr Stämmen sind mindestens zwei gemeinsam nötig. */
export function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0; a.forEach((x) => { if (b.has(x)) shared++; });
  const small = Math.min(a.size, b.size);
  if (shared < Math.min(2, small)) return 0;
  return shared / small;
}
/** Schlüssel zur Duplikat-Erkennung: sortierte Stämme */
export const textKey = (text: string): string => [...tokens(text)].sort().join(' ');

export const MATCH_MIN = 0.6;
export const SAME_TEXT = 0.85;

// ---- Eingabe und Ergebnis --------------------------------------------------------------------
export interface MemoryHistory {
  defects: Defect[];
  analyses: Analysis[];
  reports: Report8D[];
  fmea: FmeaRow[];
  fmeaDocs: FmeaDoc[];
  measures: Measure[];
  /** Paket 2.1 (Mehrfachquellen je FMEA-Zeile, nur aktive): weitere feste Verweise als Quellenchips; nur Fehler und 8D werden ausgewertet */
  rowSources?: Record<string, { type: string; id: string }[]>;
  /** Paket 2.3: eingefrorene Lessons Learned freigegebener FMEA (letzte Revision je Dokument) */
  lessons?: FrozenLessons[];
  /** Artikel einer Meldung (Verweis, bei Altdaten über den Text aufgelöst); ohne Angabe zählt nur der gespeicherte Verweis */
  articleOf?: (d: Defect) => ArticleRef | null | undefined;
}
export interface MemoryQuery {
  articleRef?: ArticleRef | null;
  /** Prozessschritt bzw. Strukturelement */
  step?: string;
  failureMode?: string;
  cause?: string;
  /** Paket 2.1: gewählte Fehlerart (einer von vier festen Werten) – gleiche Fehlerart zählt als zusätzliche Übereinstimmung */
  failureKind?: string | null;
  /** Paket 2.3: Familie der fragenden FMEA (Familien-Dokument oder dessen Varianten haben denselben Schlüssel) */
  family?: string | null;
  /** aktuelle Bewertung (nur FMEA): zeigt, was der A-Vorschlag für die Aufgabenpriorität bedeutet */
  rating?: { b: number; a: number; e: number; rule?: RuleVersion };
  exclude?: { docId?: string; reportId?: string; analysisId?: string; defectId?: string };
  now?: number;
}
export interface MemorySource { type: 'defect' | '8d' | 'fmea' | 'analyse'; id: string; nr: string; to: string }
export type MemorySourceProof = MemorySource & { proof: string };

export const MIN_BASIS = 2;
export const WINDOW_MONTHS = 12;
export interface FrequencyResult {
  basis: number;
  windowMonths: number;
  /** null, solange die Basis unter der Mindestzahl liegt */
  suggestedA: number | null;
  scope: 'artikel' | 'variante' | 'prozess' | 'keine';
  scopeLabel: string;
  basisText: string;
  /** Warum es keinen Vorschlag gibt (nur wenn suggestedA null) */
  reason: string;
  sources: MemorySource[];
  apBefore: AP | null;
  apAfter: AP | null;
  needsActionAfter: boolean;
}
export interface CauseHit { key: string; field: 'cause' | 'failureMode'; label: 'Ursache' | 'Fehlerart'; text: string; n: number; confirmed: boolean; sources: MemorySource[] }
export interface MeasureHit { key: string; text: string; proof: string; sources: MemorySourceProof[] }
export interface LessonHit { key: string; label: string; text: string; why: 'gleicher Artikel' | 'gleiche Familie' | 'gleicher Prozessschritt'; sources: MemorySource[] }
export interface MemoryResult { frequency: FrequencyResult; causes: CauseHit[]; measures: MeasureHit[]; lessons: LessonHit[]; empty: boolean }

/** Zahl gleichartiger Fälle in 12 Monaten → Auftreten A (eigene Zuordnung, ohne Stückzahlen: im Team bestätigen) */
export function aFromCount(n: number): number | null {
  if (n < MIN_BASIS) return null;
  if (n <= 3) return 4;   // „Selten“: nur vereinzelt bekannt
  if (n <= 6) return 5;   // „Kommt vor“
  if (n <= 12) return 6;  // „Ab und zu“
  if (n <= 24) return 7;  // „Immer wieder“
  if (n <= 50) return 8;  // „Regelmäßig“
  return 9;               // ohne Stückzahlbezug nie A = 10
}

const deDate = (iso: string | null | undefined) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? ''); return m ? `${m[3]}.${m[2]}.${m[1]}` : ''; };
const windowStart = (now: number) => { const d = new Date(now); d.setUTCMonth(d.getUTCMonth() - WINDOW_MONTHS); return d.getTime(); };
const defectText = (d: Defect) => `${d.fehlerbild ?? ''} ${d.errorType} ${d.description}`;
const kindOf = (x: unknown): string | null => { const k = (x as { failureKind?: string | null } | null | undefined)?.failureKind; return k ? String(k) : null; };
/** Fehlerarten, die FMEA-Zeilen einem Fehler/8D über feste Verknüpfungen zuweisen (Schlüssel „defect:id“ / „8d:id“) */
function kindsByRef(h: MemoryHistory): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  for (const row of h.fmea) {
    const k = kindOf(row); if (!k) continue;
    for (const x of h.rowSources?.[row.id] ?? []) if (x.type === 'defect' || x.type === '8d') { const key = `${x.type}:${x.id}`; (m.get(key) ?? m.set(key, new Set()).get(key)!).add(k); }
  }
  return m;
}
/** Widerspruch: gewählte Fehlerart gesetzt, die Quelle ist aber nur mit anderen Fehlerarten verknüpft */
const kindConflict = (q: MemoryQuery, refs: Map<string, Set<string>>, type: 'defect' | '8d', id: string): boolean => {
  const want = q.failureKind; if (!want) return false;
  const have = refs.get(`${type}:${id}`);
  return !!have && have.size > 0 && !have.has(want);
};

const artOf = (h: MemoryHistory, d: Defect | undefined) => (d ? (h.articleOf ? h.articleOf(d) : d.articleRef) : undefined);
const srcDefect = (d: Defect): MemorySource => ({ type: 'defect', id: d.id, nr: d.nr, to: `/fehler/${d.id}` });
const srcReport = (r: Report8D): MemorySource => ({ type: '8d', id: r.id, nr: r.nr, to: `/8d/${r.id}` });
const srcAnalysis = (a: Analysis): MemorySource => ({ type: 'analyse', id: a.id, nr: a.nr, to: `/analyse/${a.id}` });
const srcFmea = (doc: FmeaDoc, step: 's4' | 's6' | 's7' = 's4'): MemorySource => ({ type: 'fmea', id: doc.id, nr: doc.nr, to: `/fmea/${doc.id}/${step}` });
const addSource = <T extends MemorySource>(list: T[], s: T) => { if (!list.some((x) => x.type === s.type && x.id === s.id)) list.push(s); };

/** gleicher Artikel: gleiches Produkt; sind beide Seiten auf eine Variante festgelegt, muss auch diese gleich sein */
function sameArticle(q: ArticleRef | null | undefined, x: ArticleRef | null | undefined): boolean {
  if (!q || !x || q.productId !== x.productId) return false;
  return !q.variantId || !x.variantId || q.variantId === x.variantId;
}

// ---- a) Häufigkeit aus dem Feld ---------------------------------------------------------------
export function fieldFrequency(q: MemoryQuery, h: MemoryHistory): FrequencyResult {
  const now = q.now ?? Date.now();
  const from = windowStart(now);
  const qTok = tokens(q.failureMode);
  const stepTok = tokens(q.step);
  const scope: FrequencyResult['scope'] = q.articleRef ? (q.articleRef.variantId ? 'variante' : 'artikel') : stepTok.size ? 'prozess' : 'keine';
  const scopeLabel = scope === 'variante' ? 'gleiche Variante' : scope === 'artikel' ? 'gleicher Artikel' : scope === 'prozess' ? 'gleicher Prozessschritt' : 'ohne Eingrenzung';
  const base = { windowMonths: WINDOW_MONTHS, scope, scopeLabel, apBefore: null as AP | null, apAfter: null as AP | null, needsActionAfter: false };
  const none = (reason: string, basis = 0, sources: MemorySource[] = []): FrequencyResult => ({ ...base, basis, suggestedA: null, reason, sources, basisText: `Basis: ${basis} ${basis === 1 ? 'Fall' : 'Fälle'} (${WINDOW_MONTHS} Monate)${scope === 'prozess' ? ' – über alle Artikel dieses Prozessschritts gezählt, nicht artikelspezifisch' : ''}` });
  if (!qTok.size) return none('Die Fehlerart ist noch nicht beschrieben.');
  if (scope === 'keine') return none('Weder Artikel noch Prozessschritt sind bekannt – ohne Eingrenzung zählt das Gedächtnis nicht.');

  const refs = kindsByRef(h);
  const hits = h.defects.filter((d) => {
    if (d.id === q.exclude?.defectId || kindConflict(q, refs, 'defect', d.id)) return false;
    const t = Date.parse(d.createdAt); if (!Number.isFinite(t) || t < from || t > now) return false;
    const where = q.articleRef ? sameArticle(q.articleRef, artOf(h, d)) : similarity(stepTok, tokens(d.location)) >= MATCH_MIN;
    return where && similarity(qTok, tokens(defectText(d))) >= MATCH_MIN;
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const sources = hits.map(srcDefect);
  const basis = hits.length;
  const suggestedA = aFromCount(basis);
  const basisText = `Basis: ${basis} ${basis === 1 ? 'Fall' : 'Fälle'} (${WINDOW_MONTHS} Monate)${scope === 'prozess' ? ' – über alle Artikel dieses Prozessschritts gezählt, nicht artikelspezifisch' : ''}`;
  if (suggestedA == null) return { ...base, basis, suggestedA: null, sources, basisText, reason: `Zu wenig gleichartige Fälle für einen Vorschlag (mindestens ${MIN_BASIS} nötig).` };
  let apBefore: AP | null = null; let apAfter: AP | null = null; let needsActionAfter = false;
  if (q.rating) {
    const rule = q.rating.rule ?? 1;
    apBefore = apOf(q.rating.b, q.rating.a, q.rating.e, rule);
    apAfter = apOf(q.rating.b, suggestedA, q.rating.e, rule);
    needsActionAfter = needsAction({ b: q.rating.b, a: suggestedA, e: q.rating.e, ruleVersion: rule });
  }
  return { ...base, basis, suggestedA, sources, basisText, reason: '', apBefore, apAfter, needsActionAfter };
}

// ---- b) frühere Ursachen und Fehlerarten ------------------------------------------------------
interface Cand { field: 'cause' | 'failureMode'; text: string; rel: number; same: boolean; confirmed: boolean; src: MemorySource; extra?: MemorySource[]; kindMatch?: boolean }

export function earlierCauses(q: MemoryQuery, h: MemoryHistory): CauseHit[] {
  const qFm = tokens(q.failureMode);
  const qStep = tokens(q.step);
  // Bezugstext der Anfrage: Fehlerart, sonst die bisher genannte Ursache
  const qRef = qFm.size ? qFm : tokens(q.cause);
  if (!qRef.size && !qStep.size) return [];
  const haveCause = tokens(q.cause);
  const haveFm = qFm;
  const defById = new Map(h.defects.map((d) => [d.id, d]));
  const refs = kindsByRef(h);
  const out: Cand[] = [];
  const relevance = (ctx: string, art: ArticleRef | null | undefined) => {
    const same = sameArticle(q.articleRef, art);
    const s = qRef.size ? similarity(qRef, tokens(ctx)) : 0;
    return { rel: s, ok: s >= MATCH_MIN || (same && s >= 0.34 && s > 0), same };
  };
  const push = (c: Cand) => {
    const t = c.text.trim();
    if (t.length < 3) return;
    const own = c.field === 'cause' ? haveCause : haveFm;
    if (own.size && similarity(own, tokens(t)) >= SAME_TEXT) return; // steht schon im Feld
    out.push({ ...c, text: t });
  };

  // 8D-Berichte: technische Ursache (D4)
  for (const r of h.reports) {
    if (r.id === q.exclude?.reportId || r.analysisId === q.exclude?.analysisId || r.d4RootCause.trim().length < 10 || kindConflict(q, refs, '8d', r.id)) continue;
    const d = defById.get(r.defectId);
    const m = relevance(`${r.title} ${r.d2Problem} ${d ? defectText(d) : ''}`, artOf(h, d));
    if (m.ok) push({ field: 'cause', text: r.d4RootCause, rel: m.rel, same: m.same, confirmed: true, src: srcReport(r) });
  }
  // Analysen (Ishikawa): bestätigte und wahrscheinliche Ursachen
  for (const a of h.analyses) {
    if (a.id === q.exclude?.analysisId || a.defectId === q.exclude?.defectId) continue;
    const d = defById.get(a.defectId);
    const m = relevance(`${a.problem} ${d ? defectText(d) : ''}`, artOf(h, d));
    if (!m.ok) continue;
    for (const list of Object.values(a.ishikawa ?? {})) for (const x of list) {
      if (!(x.eval === 'bestaetigt' || x.eval === 'wahrscheinlich' || x.likely)) continue;
      push({ field: 'cause', text: x.text, rel: m.rel, same: m.same, confirmed: x.eval === 'bestaetigt', src: srcAnalysis(a) });
    }
  }
  // frühere FMEA (andere Dokumente): Ursachen zur gleichen Fehlerart, Fehlerarten zum gleichen Prozessschritt
  const docById = new Map(h.fmeaDocs.map((d) => [d.id, d]));
  const reportById = new Map(h.reports.map((r) => [r.id, r]));
  for (const row of h.fmea) {
    if (row.docId === q.exclude?.docId) continue;
    const doc = docById.get(row.docId); if (!doc) continue;
    const rk = kindOf(row);
    if (q.failureKind && rk && rk !== q.failureKind) continue;   // andere Fehlerart: passt nicht zu dieser Zeile
    const kindMatch = !!q.failureKind && rk === q.failureKind;
    const same = sameArticle(q.articleRef, doc.scope?.productRef);
    const extra = (h.rowSources?.[row.id] ?? []).flatMap((x): MemorySource[] => {
      const d = x.type === 'defect' ? defById.get(x.id) : undefined; const r = x.type === '8d' ? reportById.get(x.id) : undefined;
      return d ? [srcDefect(d)] : r ? [srcReport(r)] : [];
    });
    const s = qRef.size ? similarity(qRef, tokens(row.failureMode || row.cause)) : 0;
    if (row.cause.trim() && qFm.size && (s >= MATCH_MIN || (same && s >= 0.34 && s > 0))) push({ field: 'cause', text: row.cause, rel: s, same, confirmed: false, src: srcFmea(doc), extra, kindMatch });
    const sStep = qStep.size ? similarity(qStep, tokens(row.step)) : 0;
    if ((row.failureMode ?? '').trim() && sStep >= MATCH_MIN && (same || !q.articleRef)) push({ field: 'failureMode', text: row.failureMode!, rel: sStep, same, confirmed: false, src: srcFmea(doc), extra, kindMatch });
  }
  // Fehlerbilder früherer Meldungen am gleichen Artikel als mögliche Fehlerart
  if (q.articleRef) for (const d of h.defects) {
    if (d.id === q.exclude?.defectId || !d.fehlerbild?.trim() || !sameArticle(q.articleRef, artOf(h, d))) continue;
    push({ field: 'failureMode', text: d.fehlerbild, rel: 0.5, same: true, confirmed: false, src: srcDefect(d) });
  }

  const groups = new Map<string, { c: Cand; sources: MemorySource[]; confirmed: boolean; rel: number; same: boolean; kind: boolean }>();
  for (const c of out) {
    const k = `${c.field}|${textKey(c.text) || fold(c.text)}`;
    const g = groups.get(k);
    if (g) { addSource(g.sources, c.src); c.extra?.forEach((e) => addSource(g.sources, e)); g.confirmed ||= c.confirmed; g.rel = Math.max(g.rel, c.rel); g.same ||= c.same; g.kind ||= !!c.kindMatch; }
    else groups.set(k, { c, sources: [c.src, ...(c.extra ?? [])], confirmed: c.confirmed, rel: c.rel, same: c.same, kind: !!c.kindMatch });
  }
  return [...groups.entries()].map(([key, g]) => ({
    key, field: g.c.field, label: g.c.field === 'cause' ? 'Ursache' as const : 'Fehlerart' as const, text: g.c.text, n: g.sources.length, confirmed: g.confirmed, sources: g.sources,
    _s: g.sources.length * 10 + (g.confirmed ? 3 : 0) + (g.same ? 2 : 0) + (g.kind ? 1.5 : 0) + g.rel,
  })).sort((a, b) => b._s - a._s || a.text.localeCompare(b.text)).slice(0, 12).map(({ _s, ...x }) => x);
}

// ---- c) nachweislich wirksame Maßnahmen -------------------------------------------------------
export function provenMeasures(q: MemoryQuery, h: MemoryHistory): MeasureHit[] {
  const qFm = tokens(q.failureMode);
  const qCause = tokens(q.cause);
  if (!qFm.size && !qCause.size) return [];
  const defById = new Map(h.defects.map((d) => [d.id, d]));
  const repById = new Map(h.reports.map((r) => [r.id, r]));
  const rowById = new Map(h.fmea.map((r) => [r.id, r]));
  const docById = new Map(h.fmeaDocs.map((d) => [d.id, d]));
  const refs = kindsByRef(h);
  const groups = new Map<string, { text: string; sources: MemorySourceProof[]; same: boolean; kind: boolean; at: string }>();
  for (const m of h.measures) {
    if (m.verifyResult !== 'wirksam' || m.title.trim().length < 5) continue;
    let nr = ''; let failure = ''; let cause = ''; let art: ArticleRef | null | undefined; let src: MemorySource | null = null; let kindMatch = false;
    if (m.refType === '8d') {
      const r = repById.get(m.refId); if (!r || r.id === q.exclude?.reportId || kindConflict(q, refs, '8d', r.id)) continue;
      const d = defById.get(r.defectId);
      nr = r.nr; failure = `${r.title} ${r.d2Problem} ${d ? defectText(d) : ''}`; cause = r.d4RootCause; art = artOf(h, d); src = srcReport(r);
    } else if (m.refType === 'fmea') {
      const row = rowById.get(m.refId); const doc = row ? docById.get(row.docId) : undefined;
      if (!row || !doc || doc.id === q.exclude?.docId) continue;
      const rk = kindOf(row);
      if (q.failureKind && rk && rk !== q.failureKind) continue;
      kindMatch = !!q.failureKind && rk === q.failureKind;
      nr = doc.nr; failure = row.failureMode ?? ''; cause = row.cause; art = doc.scope?.productRef; src = srcFmea(doc, 's6');
    } else continue;
    const fmOk = qFm.size > 0 && similarity(qFm, tokens(failure)) >= MATCH_MIN;
    const causeOk = qCause.size > 0 && similarity(qCause, tokens(cause)) >= MATCH_MIN;
    if (!fmOk && !causeOk) continue;
    const when = deDate(m.verifyAt) || deDate(m.verifyDue);
    const proof = `hat bei ${nr} gewirkt, Nachprüfung ${when ? `am ${when}` : 'ohne Datum'}`;
    const k = textKey(m.title) || fold(m.title);
    const g = groups.get(k) ?? { text: m.title.trim(), sources: [], same: false, kind: false, at: '' };
    addSource(g.sources, { ...src, proof });
    g.same ||= sameArticle(q.articleRef, art);
    g.kind ||= kindMatch;
    g.at = (m.verifyAt ?? m.verifyDue ?? '') > g.at ? (m.verifyAt ?? m.verifyDue ?? '') : g.at;
    groups.set(k, g);
  }
  return [...groups.entries()].map(([key, g]) => ({ key, text: g.text, proof: g.sources[0].proof, sources: g.sources, _s: g.sources.length * 10 + (g.same ? 3 : 0) + (g.kind ? 1.5 : 0), _at: g.at }))
    .sort((a, b) => b._s - a._s || b._at.localeCompare(a._at) || a.text.localeCompare(b.text)).slice(0, 12).map(({ _s, _at, ...x }) => x);
}

// ---- d) Lessons Learned früherer, freigegebener FMEA (Paket 2.3) --------------------------------
const LESSON_LABEL: Record<string, string> = { standard: 'Bewährte Maßnahme', senkung: 'Risikosenkung', fehlerart: 'Fehlerart / Ursache', quelle: 'Beleg aus dem Feld' };
const LESSON_RANK: Record<string, number> = { praxis: 0, standard: 1, senkung: 2, fehlerart: 3, quelle: 4 };
const WHY_RANK = { 'gleicher Artikel': 0, 'gleiche Familie': 1, 'gleicher Prozessschritt': 2 } as const;
export const LESSON_LIMIT = 5;
export const LESSON_PER_DOC = 3;
/** Nur Fachaussagen früherer FMEA, nie Restrisiken (die gehören zur jeweiligen Freigabe) – Zuordnung über Artikel, Familie oder Prozessschritt */
export function earlierLessons(q: MemoryQuery, h: MemoryHistory): LessonHit[] {
  if (!h.lessons?.length) return [];
  const qStep = tokens(q.step);
  const docById = new Map(h.fmeaDocs.map((d) => [d.id, d]));
  type Cand = LessonHit & { _ord: number; _ts: string; _step: boolean };
  const out: Cand[] = [];
  for (const fl of h.lessons) {
    if (fl.docId === q.exclude?.docId) continue;
    const doc = docById.get(fl.docId); if (!doc) continue;
    const art = sameArticle(q.articleRef, doc.scope?.productRef);
    const fam = !!q.family && (doc.parentId ?? doc.id) === q.family;
    const cands: { cat: string; text: string; stepHit: boolean }[] = [
      ...fl.notes.map((t) => ({ cat: 'praxis', text: t, stepHit: false })),
      ...fl.items.filter((i) => i.group !== 'rest').map((i) => ({ cat: i.group as string, text: i.text, stepHit: qStep.size > 0 && i.steps.some((s) => similarity(qStep, tokens(s)) >= MATCH_MIN) })),
    ];
    let n = 0;
    for (const c of cands.sort((a, b) => Number(b.stepHit) - Number(a.stepHit) || LESSON_RANK[a.cat] - LESSON_RANK[b.cat])) {
      const why: LessonHit['why'] | null = art ? 'gleicher Artikel' : fam ? 'gleiche Familie' : c.stepHit ? 'gleicher Prozessschritt' : null;
      if (!why || n >= LESSON_PER_DOC) continue;
      n++;
      out.push({ key: `${fl.docId}|${c.cat}|${textKey(c.text) || fold(c.text)}`, label: c.cat === 'praxis' ? 'Praxishinweis' : LESSON_LABEL[c.cat], text: c.text, why, sources: [{ ...srcFmea(doc, 's7') }], _ord: LESSON_RANK[c.cat], _ts: fl.ts, _step: c.stepHit });
    }
  }
  const groups = new Map<string, Cand>();
  for (const c of out) { const k = `${c.label}|${textKey(c.text) || fold(c.text)}`; const g = groups.get(k); if (g) { c.sources.forEach((s) => addSource(g.sources, s)); if (WHY_RANK[c.why] < WHY_RANK[g.why]) g.why = c.why; } else groups.set(k, { ...c, sources: [...c.sources] }); }
  return [...groups.values()].sort((a, b) => WHY_RANK[a.why] - WHY_RANK[b.why] || Number(b._step) - Number(a._step) || b.sources.length - a.sources.length || a._ord - b._ord || b._ts.localeCompare(a._ts) || a.text.localeCompare(b.text))
    .slice(0, LESSON_LIMIT).map(({ _ord, _ts, _step, ...x }) => x);
}

export function suggestForRow(q: MemoryQuery, h: MemoryHistory): MemoryResult {
  const frequency = fieldFrequency(q, h);
  const causes = earlierCauses(q, h);
  const measures = provenMeasures(q, h);
  const lessons = earlierLessons(q, h);
  return { frequency, causes, measures, lessons, empty: frequency.suggestedA == null && !causes.length && !measures.length && !lessons.length };
}

// ---- Anfragen aus FMEA-Zeile und 8D -----------------------------------------------------------
export function queryOfFmeaRow(row: FmeaRow, doc: FmeaDoc, now?: number): MemoryQuery {
  const node = doc.nodes.find((n) => n.id === row.nodeId);
  return {
    articleRef: doc.scope?.productRef ?? null, family: doc.parentId ?? doc.id, step: node?.name || row.step, failureMode: row.failureMode, cause: row.cause, failureKind: kindOf(row),
    rating: { b: row.b, a: row.a, e: row.e, rule: ruleOfDoc(doc) }, exclude: { docId: doc.id }, now,
  };
}
export function queryOfReport(r: Report8D, d: Defect | undefined, now?: number): MemoryQuery {
  return {
    articleRef: d?.articleRef ?? null, step: d?.location,
    failureMode: [d?.fehlerbild || d?.errorType, r.title].filter(Boolean).join(' '),
    cause: r.d4RootCause, exclude: { reportId: r.id, analysisId: r.analysisId, defectId: r.defectId }, now,
  };
}
