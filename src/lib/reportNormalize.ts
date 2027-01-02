import type { DecisionMatrix, D7Checks, D7Key, IsNotKey, IsNotRow, Report8D } from '../types.ts';
import { D7_ITEMS } from '../types.ts';

export const emptyIsNot = (): Record<IsNotKey, IsNotRow> => ({
  was: { is: '', not: '', diff: '', change: '' }, wo: { is: '', not: '', diff: '', change: '' },
  wann: { is: '', not: '', diff: '', change: '' }, wieviel: { is: '', not: '', diff: '', change: '' },
});

export const emptyDecision = (): DecisionMatrix => ({
  goal: '', variants: ['Variante 1', 'Variante 2', 'Variante 3'],
  must: [{ text: '', ok: [null, null, null] }, { text: '', ok: [null, null, null] }, { text: '', ok: [null, null, null] }],
  soll: [1, 2, 3, 4].map(() => ({ text: '', weight: 5, scores: [0, 0, 0] as [number, number, number] })),
});

export const emptyD7 = (): D7Checks => Object.fromEntries(D7_ITEMS.map((i) => [i.key, { state: 'offen', note: '', owner: '' }])) as D7Checks;

export const reportExtras = (): Omit<Report8D, keyof Report8DCore> => ({
  title: '', supplier: '', sponsor: '', startDate: '', effort: [], isNot: emptyIsNot(), d2Gap: '', d3Effect: '', d3Risk: '',
  d4Tun: '', d4Sua: '', d4Sun: '', decision: emptyDecision(), d6Lifted: false, d7Checks: emptyD7(),
  reviewPartner: '', d8Understood: false, d8Effective: false, d8Comment: '',
});
type Report8DCore = Pick<Report8D, 'id' | 'nr' | 'defectId' | 'analysisId' | 'createdAt' | 'status' | 'd1Leader' | 'd1Team' | 'd1Partner' | 'd2Problem' | 'd3Containment' | 'd3Customer' | 'd4RootCause' | 'd6Method' | 'd6Result' | 'd6Date' | 'd7Text' | 'd8Text' | 'd8Date' | 'approvedBy' | 'approvedAt'>;

/** null/undefined nicht über den Standardwert legen */
const known = (v: unknown) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined)) : {});
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Einzige Stelle, die einen 8D-Report mit Standardwerten auffüllt (lokaler Store UND Supabase-Pfad).
 * Fehlende oder unvollständige Unterfelder (is_not, d7_checks, decision, effort, …) aus Altdaten, Demo-Seed
 * oder künftigen Schema-Erweiterungen werden je Schlüssel ergänzt – die Ansichten stürzen nie am JSON ab.
 */
export function normalizeReport<T extends Partial<Report8D>>(r: T): T & Report8D {
  const ex = reportExtras();
  const isNot = isObj(r.isNot) ? r.isNot as Partial<Record<IsNotKey, Partial<IsNotRow>>> : {};
  const d7 = isObj(r.d7Checks) ? r.d7Checks as Partial<Record<string, Partial<D7Checks[D7Key]>>> : {};
  const dec = isObj(r.decision) ? r.decision as Partial<DecisionMatrix> : {};
  const exDec = ex.decision;
  const variants = Array.isArray(dec.variants) ? [0, 1, 2].map((i) => String(dec.variants![i] ?? exDec.variants[i])) as DecisionMatrix['variants'] : exDec.variants;
  const tri = <X,>(a: unknown, fill: X): [X, X, X] => [0, 1, 2].map((i) => (Array.isArray(a) && a[i] !== undefined ? a[i] : fill)) as [X, X, X];
  const out = {
    ...ex, ...r,
    startDate: r.startDate ?? (r.createdAt || '').slice(0, 10),
    effort: Array.isArray(r.effort) ? r.effort : [],
    isNot: Object.fromEntries((Object.keys(ex.isNot) as IsNotKey[]).map((k) => [k, { ...ex.isNot[k], ...known(isNot[k]) }])) as Record<IsNotKey, IsNotRow>,
    d7Checks: Object.fromEntries(D7_ITEMS.map((i) => [i.key, { ...ex.d7Checks[i.key], ...known(d7[i.key]) }])) as D7Checks,
    decision: {
      goal: typeof dec.goal === 'string' ? dec.goal : '', variants,
      must: Array.isArray(dec.must) ? dec.must.filter(isObj).map((m) => ({ text: String(m.text ?? ''), ok: tri<boolean | null>(m.ok, null) })) : exDec.must,
      soll: Array.isArray(dec.soll) ? dec.soll.filter(isObj).map((m) => ({ text: String(m.text ?? ''), weight: Number(m.weight) || 0, scores: tri<number>(m.scores, 0) })) : exDec.soll,
    },
  };
  return out as T & Report8D;
}

