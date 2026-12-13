// Regelkarten und Streudiagramme (B6) – reine Rechenlogik, auch unter `node --test`.
// Datengrundlage sind die Messwerte aus den Prüfkarten (pkRecords). Es sind Einzelwerte, deshalb die x-mR-Karte
// (Einzelwerte + gleitende Spannweite), Streuung aus der mittleren Spannweite: σ = MR̄ / 1,128.
import type { PkRecord } from '../types.ts';

export const RUN = 7;            // so viele Punkte auf einer Seite der Mitte bzw. in eine Richtung gelten als auffällig
export const MIN_N = 25;         // darunter sind Eingriffsgrenzen vorläufig und Cp/Cpk nicht aussagekräftig
export const MIN_PAIRS = 10;

export interface Merkmal { key: string; dokId: string; merkmalId: string; label: string; n: number }
export const merkmalKey = (r: Pick<PkRecord, 'dokId' | 'merkmalId'>) => `${r.dokId}|${r.merkmalId}`;

/** Messbare Merkmale mit Werten, neueste Bezeichnung */
export function merkmale(records: PkRecord[]): Merkmal[] {
  const map = new Map<string, Merkmal & { at: string }>();
  for (const r of records) {
    if (r.art !== 'mess' || r.value === null) continue;
    const k = merkmalKey(r);
    const m = map.get(k);
    const label = `${r.nr || 'Prüfkarte'} · ${r.merkmalNr} ${r.merkmal}`.trim();
    if (!m) map.set(k, { key: k, dokId: r.dokId, merkmalId: r.merkmalId, label, n: 1, at: r.at });
    else { m.n++; if (r.at > m.at) { m.at = r.at; m.label = label; } }
  }
  return [...map.values()].map(({ at: _at, ...m }) => m).sort((a, b) => a.label.localeCompare(b.label, 'de', { numeric: true }));
}

export const seriesOf = (records: PkRecord[], key: string, machine = '') =>
  records.filter((r) => r.art === 'mess' && r.value !== null && merkmalKey(r) === key && (!machine || r.machine === machine))
    .sort((a, b) => a.at.localeCompare(b.at));

export type Rule = 'toleranz' | 'grenze' | 'lauf' | 'trend' | 'sprung';
export const RULE_LABEL: Record<Rule, string> = {
  toleranz: 'außerhalb der Toleranz', grenze: 'außerhalb der Eingriffsgrenzen', lauf: `${RUN} Werte in Folge auf einer Seite der Mitte`,
  trend: `${RUN} Werte in Folge steigend oder fallend`, sprung: 'Sprung: Spannweite über der Eingriffsgrenze',
};

export interface Chart {
  n: number; mean: number; mrBar: number; sigma: number; ucl: number; lcl: number; mrUcl: number;
  values: number[]; ranges: (number | null)[]; flags: Rule[][];
  usg: number | null; osg: number | null; tolChanged: boolean;
  cp: number | null; cpk: number | null; provisional: boolean;
}

const EPS = 1e-9;
export function controlChart(series: PkRecord[]): Chart | null {
  const values = series.map((r) => r.value as number);
  const n = values.length;
  if (n < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const ranges = values.map((v, i) => (i ? Math.abs(v - values[i - 1]) : null));
  const mrBar = (ranges.slice(1) as number[]).reduce((a, b) => a + b, 0) / (n - 1);
  const sigma = mrBar / 1.128;
  const ucl = mean + 3 * sigma, lcl = mean - 3 * sigma, mrUcl = 3.267 * mrBar;
  const flags: Rule[][] = values.map(() => []);
  let side = 0, sideLen = 0, dir = 0, dirLen = 1;
  values.forEach((v, i) => {
    const r = series[i];
    if ((r.usg !== null && v < r.usg - EPS) || (r.osg !== null && v > r.osg + EPS)) flags[i].push('toleranz');
    if (v > ucl + EPS || v < lcl - EPS) flags[i].push('grenze');
    const s = v > mean + EPS ? 1 : v < mean - EPS ? -1 : 0;
    sideLen = s !== 0 && s === side ? sideLen + 1 : s !== 0 ? 1 : 0; side = s;
    if (sideLen >= RUN) flags[i].push('lauf');
    if (i) {
      const d = v > values[i - 1] + EPS ? 1 : v < values[i - 1] - EPS ? -1 : 0;
      dirLen = d !== 0 && d === dir ? dirLen + 1 : d !== 0 ? 2 : 1; dir = d;
      if (dirLen >= RUN) flags[i].push('trend');
      if ((ranges[i] as number) > mrUcl + EPS) flags[i].push('sprung');
    }
  });
  const last = series[n - 1];
  const tolChanged = series.some((r) => r.usg !== last.usg || r.osg !== last.osg);
  let cp: number | null = null, cpk: number | null = null;
  if (n >= MIN_N && sigma > 0 && last.usg !== null && last.osg !== null && !tolChanged) {
    cp = (last.osg - last.usg) / (6 * sigma); cpk = Math.min(last.osg - mean, mean - last.usg) / (3 * sigma);
  }
  return { n, mean, mrBar, sigma, ucl, lcl, mrUcl, values, ranges, flags, usg: last.usg, osg: last.osg, tolChanged, cp, cpk, provisional: n < MIN_N };
}

/** Ampel: rot = Wert außerhalb Toleranz/Eingriffsgrenzen oder Sprung, gelb = Muster (Lauf/Trend), sonst grün */
export function chartState(c: Chart): 'gruen' | 'gelb' | 'rot' {
  const all = c.flags.flat();
  if (all.some((f) => f === 'toleranz' || f === 'grenze' || f === 'sprung')) return 'rot';
  return all.length ? 'gelb' : 'gruen';
}

export interface Pair { at: string; x: number; y: number }
/** Wertepaare: beide Merkmale in derselben Prüfung gespeichert (gleicher Zeitstempel, gleiche Charge und Maschine) */
export function pairs(records: PkRecord[], a: string, b: string, machine = ''): Pair[] {
  const id = (r: PkRecord) => `${r.at}|${r.batch}|${r.machine}`;
  const other = new Map(seriesOf(records, b, machine).map((r) => [id(r), r.value as number]));
  return seriesOf(records, a, machine).flatMap((r) => (other.has(id(r)) ? [{ at: r.at, x: r.value as number, y: other.get(id(r))! }] : []));
}

export interface Correlation { n: number; r: number; slope: number; intercept: number }
export function correlation(p: Pair[]): Correlation | null {
  const n = p.length;
  if (n < 3) return null;
  const mx = p.reduce((s, q) => s + q.x, 0) / n, my = p.reduce((s, q) => s + q.y, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const q of p) { sxx += (q.x - mx) ** 2; syy += (q.y - my) ** 2; sxy += (q.x - mx) * (q.y - my); }
  if (sxx <= 0 || syy <= 0) return null;
  const slope = sxy / sxx;
  return { n, r: sxy / Math.sqrt(sxx * syy), slope, intercept: my - slope * mx };
}

export function strength(r: number): string {
  const a = Math.abs(r);
  if (a < 0.3) return 'kein erkennbarer linearer Zusammenhang';
  return `${a < 0.5 ? 'schwacher' : a < 0.8 ? 'mittlerer' : 'starker'} ${r > 0 ? 'gleichläufiger' : 'gegenläufiger'} Zusammenhang`;
}
