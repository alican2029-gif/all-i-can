// Produkt-Pareto & Quartalsauswertung nach FB-PA-01.
// Regeln: Statistik nach LIEFERDATUM (nicht Reklamationsdatum); Kulanz und
// verrechnete Reklamationen werden separat ausgewiesen und nicht bewertet; Vorrausschau = (100 − J) × C / 100.
import type { Defect, Delivery, FaultEntry, Improvement, Measure, ParetoSheet, ProductGroup } from '../types';
import { resolve } from './faultCatalog';
import { defectGroup } from './paretoGroupLogic';
export { UNASSIGNED, UNASSIGNED_LABEL, defectGroup, isAggregateGroup } from './paretoGroupLogic';
import { defectTypeLabel, isRestType, restTypeLabel } from './picklists';

export const IMPROVEMENTS: { v: Improvement; label: string; tone: 'green' | 'amber' | 'red' }[] = [
  { v: 100, label: 'Fehlerrisiko eliminiert – keine weitere Bewertung fürs Folgejahr', tone: 'green' },
  { v: 75, label: 'Vorrichtung, Hilfsmittel, Werkzeug', tone: 'amber' },
  { v: 50, label: 'Zusätzlicher Prüfschritt', tone: 'amber' },
  { v: 25, label: 'MAB-Schulung', tone: 'amber' },
  { v: 0, label: 'Keine Verbesserung – 100 % der Fehlerrate bleibt', tone: 'red' },
];
export const impLabel = (v: Improvement | null) => IMPROVEMENTS.find((x) => x.v === v)?.label ?? '';

export type Period = 'J' | 'Q1' | 'Q2' | 'Q3' | 'Q4';
export const PERIOD_LABEL: Record<Period, string> = { J: 'Gesamtjahr', Q1: 'Q1 (Jan–Mär)', Q2: 'Q2 (Apr–Jun)', Q3: 'Q3 (Jul–Sep)', Q4: 'Q4 (Okt–Dez)' };
export type Basis = 'reklamation' | 'alle';
export type CountMode = 'stk' | 'anzahl';

export const statDate = (d: Defect) => (d.deliveryDate || d.createdAt).slice(0, 10);
export const quarterOf = (iso: string): 1 | 2 | 3 | 4 => (Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4;
/** Pareto-Schlüssel: Fehlerbild, sonst der heutige Name der Fehlerart (umbenannte Arten zählen zusammen) */
export const errorKey = (d: Defect) => (d.fehlerbild?.trim() || defectTypeLabel(d) || restTypeLabel());
const isRest = (d: Defect) => !d.fehlerbild?.trim() && isRestType(d);
export const sheetId = (year: number, group: string) => `${year}-${group}`;

export interface ParetoRow { key: string; n: number; cases: number; cum: number; pct: number; cumPct: number; top: boolean; defects: Defect[]; uncat?: boolean }
export interface QuarterStat { q: 1 | 2 | 3 | 4; kom: number; stk: number; delKom: number; delStk: number; quoteKom: number | null; quoteStk: number | null }
export interface ParetoResult {
  rows: ParetoRow[]; rest: ParetoRow | null; kGoodwill: ParetoRow | null; kCharged: ParetoRow | null;
  total: number; totalAll: number; quarters: QuarterStat[]; year: QuarterStat; usedCreatedAt: number; defects: Defect[];
}

export function filterDefects(defects: Defect[], f: { year: number; period: Period; group: string; basis: Basis; known?: ReadonlySet<string> }) {
  return defects.filter((d) => {
    if (f.basis === 'reklamation' && d.origin !== 'reklamation') return false;
    if (f.group !== 'alle' && defectGroup(d, f.known) !== f.group) return false;
    const dt = statDate(d);
    if (Number(dt.slice(0, 4)) !== f.year) return false;
    if (f.period !== 'J' && `Q${quarterOf(dt)}` !== f.period) return false;
    return true;
  });
}

const weight = (d: Defect, mode: CountMode) => (mode === 'stk' ? Math.max(1, d.qty ?? 1) : 1);
const kommission = (d: Defect) => (d.batch || d.nr).trim().toLowerCase();

function group(list: Defect[], mode: CountMode, key: (d: Defect) => string) {
  const m = new Map<string, Defect[]>();
  list.forEach((d) => { const k = key(d); m.set(k, [...(m.get(k) ?? []), d]); });
  return [...m.entries()].map(([k, ds]) => ({ key: k, n: ds.reduce((a, d) => a + weight(d, mode), 0), cases: ds.length, defects: ds }));
}

/** Pareto-Schlüssel: Katalogname (auch über Alias), sonst der erfasste Text / die Fehlerart */
export const keyOf = (cat: FaultEntry[]) => (d: Defect) => resolve(cat, d.fehlerbild, d.productGroup)?.name ?? errorKey(d);

export function computePareto(defects: Defect[], deliveries: Delivery[], f: { year: number; period: Period; group: string; basis: Basis; mode: CountMode; known?: ReadonlySet<string> }, cat: FaultEntry[] = []): ParetoResult {
  const list = filterDefects(defects, f);
  const valued = list.filter((d) => !d.settlement);
  const kf = keyOf(cat);
  const ranked = group(valued.filter((d) => !isRest(d)), f.mode, kf).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key))
    .map((r) => ({ ...r, uncat: cat.length > 0 && r.defects.some((d) => !!d.fehlerbild?.trim() && !resolve(cat, d.fehlerbild, d.productGroup)) }));
  const restDs = valued.filter(isRest);
  const total = valued.reduce((a, d) => a + weight(d, f.mode), 0);
  let cum = 0;
  const rows: ParetoRow[] = ranked.map((r, i) => { cum += r.n; return { ...r, cum, pct: total ? (r.n * 100) / total : 0, cumPct: total ? (cum * 100) / total : 0, top: i < 5 }; });
  const mk = (key: string, ds: Defect[]): ParetoRow | null => (ds.length ? { key, n: ds.reduce((a, d) => a + weight(d, f.mode), 0), cases: ds.length, cum: 0, pct: 0, cumPct: 0, top: false, defects: ds } : null);
  const rest = mk('Sonstiges / keine Info / Einzelfehler', restDs);
  if (rest) { cum += rest.n; rest.cum = cum; rest.pct = total ? (rest.n * 100) / total : 0; rest.cumPct = total ? (cum * 100) / total : 0; }

  // Quartalsblock (immer ganzes Jahr, wie Zeilen 46–52 der Vorlage)
  const yearList = filterDefects(defects, { ...f, period: 'J' }).filter((d) => !d.settlement);
  const del = deliveries.filter((x) => x.year === f.year && (f.group === 'alle' || x.group === f.group));
  const qs = ([1, 2, 3, 4] as const).map((q): QuarterStat => {
    const ds = yearList.filter((d) => quarterOf(statDate(d)) === q);
    const dq = del.filter((x) => x.q === q);
    const kom = new Set(ds.map(kommission)).size;
    const stk = ds.reduce((a, d) => a + Math.max(1, d.qty ?? 1), 0);
    const delKom = dq.length; const delStk = dq.reduce((a, x) => a + x.qty, 0);
    return { q, kom, stk, delKom, delStk, quoteKom: delKom ? (kom * 100) / delKom : null, quoteStk: delStk ? (stk * 100) / delStk : null };
  });
  const sum = (k: keyof QuarterStat) => qs.reduce((a, x) => a + (x[k] as number), 0);
  const y = { kom: sum('kom'), stk: sum('stk'), delKom: sum('delKom'), delStk: sum('delStk') };
  return {
    rows, rest, kGoodwill: mk('Kulanz', list.filter((d) => d.settlement === 'kulanz')), kCharged: mk('Reklamation verrechnet', list.filter((d) => d.settlement === 'verrechnet')),
    total, totalAll: list.reduce((a, d) => a + weight(d, f.mode), 0), quarters: qs,
    year: { q: 4, ...y, quoteKom: y.delKom ? (y.kom * 100) / y.delKom : null, quoteStk: y.delStk ? (y.stk * 100) / y.delStk : null },
    usedCreatedAt: list.filter((d) => !d.deliveryDate).length, defects: list,
  };
}

/** Vorrausschau wie Spalte O: (100 − Verbesserung) × Anzahl / 100. Ohne Bewertung bleibt 100 % (ehrlich konservativ). */
export const forecastOf = (n: number, imp: Improvement | null | undefined) => ((100 - (imp ?? 0)) * n) / 100;

export function forecast(res: ParetoResult, sheet: ParetoSheet | undefined) {
  const items = [...res.rows, ...(res.rest ? [res.rest] : [])];
  const expected = items.reduce((a, r) => a + forecastOf(r.n, sheet?.items[r.key]?.improvement), 0);
  const base = res.year.delStk;
  const expQuote = base ? (expected * 100) / base : null;
  return { expected, expQuote, gain: res.year.quoteStk != null && expQuote != null ? res.year.quoteStk - expQuote : null };
}

export const itemComplete = (it: ParetoSheet['items'][string] | undefined) => !!it && it.measure.trim().length >= 5 && it.improvement != null && !!it.cause.trim() && !!it.status && !!it.owner.trim() && !!it.due;

export const fmtPct = (n: number | null | undefined, d = 1) => (n == null || !isFinite(n) ? '–' : `${n.toFixed(d).replace('.', ',')} %`);
export const fmtN = (n: number, d = 0) => n.toLocaleString('de-AT', { maximumFractionDigits: d, minimumFractionDigits: 0 });

// ---- Liefermengen-CSV -------------------------------------------------------------------------
export const DELIVERY_FIELDS = [
  { key: 'aufnr', label: 'Auftragsnummer', syn: ['aufnr', 'auftrag', 'auftragsnummer', 'auftragsnr', 'kommission', 'kommissionsnr'] },
  { key: 'qty', label: 'Menge', syn: ['summemengeboard', 'menge', 'stk', 'stück', 'anzahl', 'elemente', 'qty'] },
  { key: 'artnr', label: 'Artikelnummer', syn: ['artnr', 'artikelnummer', 'artikelnr', 'artikel', 'art.nr'] },
  { key: 'quarter', label: 'Quartal', syn: ['quartal', 'q', 'quarter'] },
  { key: 'year', label: 'Jahr', syn: ['jahr', 'year'] },
  { key: 'date', label: 'Lieferdatum', syn: ['lieferdatum', 'datum', 'liefertermin', 'versanddatum'] },
  { key: 'group', label: 'Produktgruppe', syn: ['produktgruppe', 'pg', 'kürzel', 'kuerzel', 'gruppe'] },
] as const;
export type DelKey = (typeof DELIVERY_FIELDS)[number]['key'];

export function mapDeliveryHeader(h: string[]): Partial<Record<DelKey, number>> {
  const m: Partial<Record<DelKey, number>> = {};
  h.forEach((x, i) => {
    const k = x.trim().toLowerCase().replace(/[\s_]/g, '');
    for (const f of DELIVERY_FIELDS) if (m[f.key] === undefined && f.syn.some((s) => k === s.replace(/\s/g, ''))) m[f.key] = i;
  });
  return m;
}
export const parseQuarter = (s: string): 1 | 2 | 3 | 4 | null => { const m = s.match(/[1-4]/); return m ? (Number(m[0]) as 1 | 2 | 3 | 4) : null; };
export const DELIVERY_TEMPLATE = 'Quartal;Jahr;Auftragsnummer;Menge;Artikelnummer;Produktgruppe\n1Q;2026;7012345;12;300120;GG\n1Q;2026;7012346;4;300121;GG\n2Q;2026;7013020;8;300120;GG\n';

// ---- Produktgruppen (Startwerte Muster Fertigung GmbH, Automobilzulieferer – je Firma frei pflegbar) --------------------
export const SEED_GROUPS: ProductGroup[] = [
  ['Getriebegehäuse (Alu-Druckguss)', 'GG'], ['Lenkgehäuse', 'LG'], ['Querlenker', 'QL'], ['Motorhalter', 'MH'],
  ['Antriebswellen', 'AW'], ['Ölpumpenmodule (Baugruppe)', 'OP'], ['Ersatzteile / Zubehör', 'ZU'],
].map(([name, code]) => ({ name, code }));

// ---- KI-Vorschläge (Simulation): Maßnahme, Verbesserungsstufe, Verursacher je Fehlerbild ---------
const RULES: [RegExp, { measure: string; imp: Improvement; cause: string }][] = [
  [/kratz|oberfläche|lack|farb|beschicht|ral/i, { measure: 'Schutzfolie / Zwischenlagen an Kontaktstellen, Verpackungsanweisung mit Fotos, Oberflächen-Grenzmuster an der Endkontrolle', imp: 75, cause: 'Produktion / Montage' }],
  [/transport|verpack|versand|bruch|delle/i, { measure: 'Verpackungskonzept überarbeiten (Kantenschutz, Fixierung im Gestell), Verladecheckliste einführen', imp: 75, cause: 'Logistik / Versand' }],
  [/länge|maß|breite|höhe|zuschnitt/i, { measure: 'Maßeingabe im Konfigurator plausibilisieren (Poka-Yoke Min/Max), Anschlag mit Längenskala an der Säge', imp: 75, cause: 'Arbeitsvorbereitung' }],
  [/fehlt|fehlteil|zubehör|vollständig/i, { measure: 'Kommissionier-Checkliste mit Scan je Position, Packliste gegen Stückliste prüfen', imp: 50, cause: 'Logistik / Versand' }],
  [/motor|antrieb|steuerung|ohne funktion|elektr/i, { measure: '100 %-Funktionsprüfung am Prüfstand vor Verpackung, Lieferanten-8D bei Zukaufteil-Fehlern', imp: 50, cause: 'Lieferant' }],
  [/getriebe|welle|schwergängig|lager|klemm/i, { measure: 'Drehmomentprüfung Welle / Lagerstelle in der Endkontrolle, Fett-/Schmierplan überarbeiten', imp: 50, cause: 'Produktion / Montage' }],
  [/dichtung|dicht|verrutscht|schraube/i, { measure: 'Montagevorrichtung für den Dichtungssitz, Schulung der Montage mit Fehlerkatalog', imp: 75, cause: 'Produktion / Montage' }],
  [/montage|einbau|monteur/i, { measure: 'Montageanleitung bebildern, Händler-/Monteurschulung, Hotline-FAQ', imp: 25, cause: 'Monteur / Händler' }],
];
export function suggestFor(key: string, defects: Defect[]) {
  const text = `${key} ${defects.map((d) => d.description).join(' ')}`;
  const hit = RULES.find(([re]) => re.test(text));
  const s = hit ? hit[1] : { measure: 'Ursachenanalyse (5-Why/Ishikawa) starten, Sofortmaßnahme festlegen und Wirksamkeit im nächsten Quartal prüfen', imp: 25 as Improvement, cause: 'Produktion / Montage' };
  const ex = defects.slice(0, 2).map((d) => d.nr).join(', ');
  return { ...s, status: 'offen' as const, why: `Abgeleitet aus Fehlerbild „${key}“${ex ? ` und Meldungen ${ex}` : ''}.` };
}

// ---- Regelkreis: Hat die Maßnahme gewirkt? ----------------------------------------------------
export type Verdict = 'laufend' | 'warten' | 'keine_basis' | 'wirksam' | 'teilweise' | 'nicht_wirksam';
export const VERDICT_LABEL: Record<Verdict, string> = { laufend: 'Maßnahme läuft', warten: 'Wartet auf abgeschlossenes Quartal', keine_basis: 'Keine Ausgangsbasis', wirksam: 'Wirksam', teilweise: 'Teilweise wirksam', nicht_wirksam: 'Nicht wirksam' };
const qStart = (y: number, q: number) => `${y}-${String((q - 1) * 3 + 1).padStart(2, '0')}-01`;
const qEnd = (y: number, q: number) => new Date(Date.UTC(y, q * 3, 0)).toISOString().slice(0, 10);

export interface Effect { key: string; doneAt: string | null; improvement: Improvement | null; base: number | null; expected: number | null; actual: number | null; baseQs: string[]; followQs: string[]; verdict: Verdict; unit: string; last: Defect | null }

/**
 * Vergleicht je bewertetem Fehlerbild die Fehlerrate VOR der Umsetzung (Quartale, die vor dem Erledigt-Datum endeten)
 * mit der Rate DANACH (Quartale, die nach dem Erledigt-Datum begannen und schon abgeschlossen sind).
 * Rate = reklamierte Stück je 100 gelieferte Elemente (ohne Liefermengen: Stück je Quartal). Soll = Basis × (100 − Stufe) / 100.
 */
export function effectiveness(defects: Defect[], deliveries: Delivery[], sheet: ParetoSheet | undefined, measures: Measure[], cat: FaultEntry[], basis: Basis, today: string): Effect[] {
  if (!sheet) return [];
  const kf = keyOf(cat);
  const quarters = [sheet.year, sheet.year + 1].flatMap((y) => [1, 2, 3, 4].map((q) => ({ y, q, s: qStart(y, q), e: qEnd(y, q) })));
  const ds = defects.filter((d) => (basis === 'alle' || d.origin === 'reklamation') && defectGroup(d) === sheet.group && !d.settlement);
  const del = deliveries.filter((x) => x.group === sheet.group);
  const useDel = del.length > 0;
  return Object.entries(sheet.items).filter(([, it]) => it.improvement != null && it.measure.trim()).map(([key, it]) => {
    const m = it.measureId ? measures.find((x) => x.id === it.measureId) : undefined;
    const doneAt = m?.done ? (m.doneAt ?? it.updatedAt.slice(0, 10)) : it.status === 'abgeschlossen' ? it.updatedAt.slice(0, 10) : null;
    const mine = ds.filter((d) => kf(d) === key);
    const last = [...mine].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
    const base: Effect = { key, doneAt, improvement: it.improvement, base: null, expected: null, actual: null, baseQs: [], followQs: [], verdict: 'laufend', unit: useDel ? '% (Stk./100 geliefert)' : 'Stk./Quartal', last };
    if (!doneAt) return base;
    const rate = (qs: typeof quarters) => {
      const stk = mine.filter((d) => { const t = statDate(d); return qs.some((q) => t >= q.s && t <= q.e); }).reduce((a, d) => a + Math.max(1, d.qty ?? 1), 0);
      if (!useDel) return qs.length ? stk / qs.length : null;
      const dl = del.filter((x) => qs.some((q) => q.y === x.year && q.q === x.q)).reduce((a, x) => a + x.qty, 0);
      return dl ? (stk * 100) / dl : null;
    };
    const before = quarters.filter((q) => q.e < doneAt && q.y === sheet.year);
    const after = quarters.filter((q) => q.s > doneAt && q.e < today);
    const b = rate(before);
    const res = { ...base, baseQs: before.map((q) => `Q${q.q}/${q.y}`), followQs: after.map((q) => `Q${q.q}/${q.y}`) };
    if (!before.length || !b) return { ...res, base: b, verdict: 'keine_basis' as Verdict };
    const exp = (b * (100 - (it.improvement ?? 0))) / 100;
    if (!after.length) return { ...res, base: b, expected: exp, verdict: 'warten' as Verdict };
    const a = rate(after) ?? 0;
    const verdict: Verdict = a <= exp * 1.1 + 1e-9 ? 'wirksam' : a < b * 0.9 ? 'teilweise' : 'nicht_wirksam';
    return { ...res, base: b, expected: exp, actual: a, verdict };
  });
}
