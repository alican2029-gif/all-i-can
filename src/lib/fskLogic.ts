// Digitale Fehlersammelkarte & Trend-Analyse – reine Auswertung (Read-Only).
// Quelle ist ausschließlich die Fehleraufnahme (Single Source of Truth). Alles läuft über gruppierte Zeilen (FskRow),
// damit dieselbe Logik später die vorgruppierten Zeilen aus Supabase (RPC fsk_counts) verarbeiten kann.
import type { Defect } from '../types';
import { FEHLERARTEN } from '../types';
import { todayISO } from './util';
import { defectLocKey, defectLocLabel, defectTypeKey, defectTypeLabel, isCustomerLoc, pickItems, pickLabel } from './picklists';
import { activeShifts, dayShiftOf, shiftByCode, shiftName, shiftSub } from './shifts';

/** Fester Code der Schicht (Stammdaten „Schichten“, Paket 3d) */
export type FskShift = string;
/** Anzeige-Name der Schicht („Früh“) */
export const shiftLabel = (code: string) => shiftName(code);
export type FskOrigin = 'intern' | 'reklamation';
/** Eine gruppierte Zeile: so viele Meldungen (n) bzw. Stück (qty) an diesem Tag, dieser Fehlerart, diesem Ort, dieser Schicht */
export interface FskRow { day: string; type: string; location: string; shift: FskShift; origin: FskOrigin; n: number; qty: number }

export type FskCols = 'tage' | 'schicht' | 'ort';
export type FskMeasure = 'meldungen' | 'stueck';
export interface FskOpts { cols: FskCols; range: 7 | 14 | 30; measure: FskMeasure; origin: 'alle' | FskOrigin; today?: string }

const pad = (n: number) => String(n).padStart(2, '0');
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Tag + Schicht in Ortszeit aus den Stammdaten „Schichten“. Schicht über Mitternacht: Zeit danach zählt zum Tag des
 *  Schichtbeginns, wie auf der Papier-Sammelkarte. */
export const dayShift = (iso: string): { day: string; shift: FskShift } => dayShiftOf(iso);
export const addDaysISO = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return localDay(d); };
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const dayLabel = (iso: string) => { const d = new Date(iso + 'T12:00:00'); return { label: WD[d.getDay()], sub: `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.` }; };

/** Fehlermeldungen → gruppierte Zeilen (das macht in Supabase die Funktion fsk_counts) */
export function rowsFromDefects(defects: Defect[]): FskRow[] {
  const map = new Map<string, FskRow>();
  for (const d of defects) {
    if (!d.createdAt || !d.errorType) continue;
    const { day, shift } = dayShift(d.createdAt);
    const origin: FskOrigin = d.origin === 'reklamation' || isCustomerLoc(d) ? 'reklamation' : 'intern';
    // Gruppiert über die stabile id der Auswahllisten, angezeigt mit dem heutigen Namen (umbenannte Einträge zählen zusammen)
    const type = defectTypeLabel(d); const location = defectLocLabel(d) || '–';
    const key = [day, defectTypeKey(d), defectLocKey(d), shift, origin].join('|');
    const r = map.get(key) ?? { day, type, location, shift, origin, n: 0, qty: 0 };
    r.n += 1; r.qty += d.qty && d.qty > 0 ? d.qty : 1;
    map.set(key, r);
  }
  return [...map.values()];
}

const val = (r: FskRow, m: FskMeasure) => (m === 'stueck' ? r.qty : r.n);
const pick = (rows: FskRow[], o: FskOpts) => rows.filter((r) => o.origin === 'alle' || r.origin === o.origin);

export interface FskCol { key: string; label: string; sub: string; today?: boolean }
export interface FskLine { type: string; cells: number[]; total: number; spark: number[]; trend: 'steigend' | 'fallend' | 'gleich'; slope: number }
export interface FskMatrix { cols: FskCol[]; lines: FskLine[]; colTotals: number[]; total: number; max: number; from: string; to: string }

/** Steigung der Ausgleichsgeraden (Fehler je Tag pro Tag) */
export function slopeOf(v: number[]): number {
  const n = v.length; if (n < 2) return 0;
  const mx = (n - 1) / 2, my = v.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  v.forEach((y, x) => { num += (x - mx) * (y - my); den += (x - mx) ** 2; });
  return den ? num / den : 0;
}
const trendOf = (v: number[]): FskLine['trend'] => {
  const s = slopeOf(v); const avg = v.reduce((a, b) => a + b, 0) / (v.length || 1);
  // Schwelle relativ zum Niveau: ±0,03/Tag oder ±3 % des Mittelwerts pro Tag
  const th = Math.max(0.03, avg * 0.03);
  return s > th ? 'steigend' : s < -th ? 'fallend' : 'gleich';
};

/** Die Fehlersammelkarte: Zeilen = Fehlerarten, Spalten = Tage / Schichten / Fehlerorte im gewählten Zeitraum */
export function buildMatrix(all: FskRow[], o: FskOpts): FskMatrix {
  const today = o.today ?? todayISO();
  const from = addDaysISO(today, -(o.range - 1));
  const rows = pick(all, o).filter((r) => r.day >= from && r.day <= today);
  let cols: FskCol[];
  let colOf: (r: FskRow) => string;
  if (o.cols === 'tage') {
    cols = Array.from({ length: o.range }, (_, i) => { const d = addDaysISO(from, i); return { key: d, ...dayLabel(d), today: d === today }; });
    colOf = (r) => r.day;
  } else if (o.cols === 'schicht') {
    cols = activeShifts().map((x) => ({ key: x.code, label: x.name, sub: shiftSub(x) }));
    colOf = (r) => r.shift;
  } else {
    const used = new Set(rows.map((r) => r.location));
    const known = pickItems('fehlerorte').map((i) => i.label);
    const order = [...known.filter((x) => used.has(x)), ...[...used].filter((x) => !known.includes(x)).sort()];
    cols = order.map((x) => ({ key: x, label: x.split(' / ')[0], sub: x.includes(' / ') ? x.split(' / ').slice(1).join(' / ') : '' }));
    colOf = (r) => r.location;
  }
  const idx = new Map(cols.map((c, i) => [c.key, i]));
  // Sparkline: immer die letzten 14 Tage, unabhängig von der Spaltenwahl
  const sFrom = addDaysISO(today, -13);
  const sparkRows = pick(all, o).filter((r) => r.day >= sFrom && r.day <= today);
  const types = new Set(rows.map((r) => r.type));
  sparkRows.forEach((r) => types.add(r.type));
  const lines: FskLine[] = [...types].map((type) => {
    const cells = new Array<number>(cols.length).fill(0);
    rows.filter((r) => r.type === type).forEach((r) => { const i = idx.get(colOf(r)); if (i !== undefined) cells[i] += val(r, o.measure); });
    const spark = new Array<number>(14).fill(0);
    sparkRows.filter((r) => r.type === type).forEach((r) => { const i = Math.round((new Date(r.day + 'T12:00:00').getTime() - new Date(sFrom + 'T12:00:00').getTime()) / 86400000); if (i >= 0 && i < 14) spark[i] += val(r, o.measure); });
    return { type, cells, total: cells.reduce((a, b) => a + b, 0), spark, trend: trendOf(spark), slope: slopeOf(spark) };
  }).filter((l) => l.total > 0 || l.spark.some((x) => x > 0))
    .sort((a, b) => b.total - a.total || a.type.localeCompare(b.type, 'de'));
  const colTotals = cols.map((_, i) => lines.reduce((a, l) => a + l.cells[i], 0));
  const max = Math.max(0, ...lines.flatMap((l) => l.cells));
  return { cols, lines, colTotals, total: colTotals.reduce((a, b) => a + b, 0), max, from, to: today };
}

/** Farbstufe einer Zelle (0 = leer, 1–6 = red-100 … red-600), relativ zur größten Zelle */
export function heatLevel(v: number, max: number): number {
  if (v <= 0 || max <= 0) return 0;
  return Math.min(6, Math.max(1, Math.ceil((v / max) * 6)));
}

// ---------- Anomalie-Warnungen (regelbasiert) ----------
export interface FskAlert { id: string; type: string; kind: 'woche' | 'neu' | 'tag'; level: 'warn' | 'kritisch'; current: number; expected: number; pct: number | null; text: string }
/** Diese Woche (letzte 7 Tage inkl. heute) gegen den Durchschnitt der 30 Tage davor (auf 7 Tage umgerechnet).
 *  Warnung ab +50 % (kritisch ab +100 %), aber erst ab mindestens `minCount` Fällen – sonst schlagen Einzelfälle Alarm.
 *  Zusätzlich: Ausreißer-Tag heute (≥ 3 und mehr als das Dreifache des Tagesschnitts). */
export function anomalies(all: FskRow[], o: Pick<FskOpts, 'measure' | 'origin' | 'today'>, minCount = 3): FskAlert[] {
  const today = o.today ?? todayISO();
  const rows = pick(all, { ...o, cols: 'tage', range: 7 });
  const wFrom = addDaysISO(today, -6), bFrom = addDaysISO(today, -36), bTo = addDaysISO(today, -7);
  const out: FskAlert[] = [];
  const types = [...new Set(rows.map((r) => r.type))];
  const unit = o.measure === 'stueck' ? 'Stück' : 'Meldungen';
  for (const t of types) {
    const of = rows.filter((r) => r.type === t);
    const cur = of.filter((r) => r.day >= wFrom && r.day <= today).reduce((a, r) => a + val(r, o.measure), 0);
    const base30 = of.filter((r) => r.day >= bFrom && r.day <= bTo).reduce((a, r) => a + val(r, o.measure), 0);
    const exp = (base30 / 30) * 7;
    const tod = of.filter((r) => r.day === today).reduce((a, r) => a + val(r, o.measure), 0);
    const daily = base30 / 30;
    if (cur >= minCount) {
      if (base30 === 0) {
        out.push({ id: `neu-${t}`, type: t, kind: 'neu', level: 'kritisch', current: cur, expected: 0, pct: null, text: `„${t}“ tritt diese Woche ${cur}× auf – in den 30 Tagen davor gar nicht.` });
      } else {
        const pct = Math.round(((cur - exp) / exp) * 100);
        if (pct > 50) out.push({ id: `wo-${t}`, type: t, kind: 'woche', level: pct >= 100 ? 'kritisch' : 'warn', current: cur, expected: exp, pct, text: `„${t}“ tritt diese Woche ${pct} % häufiger auf als üblich (${cur} statt Ø ${fmt1(exp)} ${unit} je 7 Tage).` });
      }
    }
    if (tod >= 3 && tod > daily * 3) out.push({ id: `tag-${t}`, type: t, kind: 'tag', level: 'kritisch', current: tod, expected: daily, pct: daily ? Math.round(((tod - daily) / daily) * 100) : null, text: `Heute schon ${tod}× „${t}“ – sonst Ø ${fmt1(daily)} pro Tag.` });
  }
  const rank = (a: FskAlert) => (a.level === 'kritisch' ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b) || (b.pct ?? 999) - (a.pct ?? 999));
}
export const fmt1 = (x: number) => x.toLocaleString('de-AT', { maximumFractionDigits: 1 });

/** Regelbasierte Empfehlung je Warnung (KI-Hinweis, keine Übernahme nötig – das Modul ändert keine Daten) */
export function adviceFor(a: FskAlert, all: FskRow[], o: Pick<FskOpts, 'origin' | 'today'>): string {
  const today = o.today ?? todayISO();
  const rows = pick(all, { cols: 'tage', range: 7, measure: 'meldungen', origin: o.origin }).filter((r) => r.type === a.type && r.day >= addDaysISO(today, -6));
  const top = <K extends keyof FskRow>(k: K) => { const m = new Map<string, number>(); rows.forEach((r) => m.set(String(r[k]), (m.get(String(r[k])) ?? 0) + r.n)); const s = [...m.entries()].sort((x, y) => y[1] - x[1]); return s[0] ? { key: s[0][0], n: s[0][1], share: Math.round((s[0][1] / rows.reduce((x, r) => x + r.n, 0)) * 100) } : null; };
  const ort = top('location'), sch = top('shift');
  const parts: string[] = [];
  if (ort && ort.share >= 60) parts.push(`${ort.share} % davon am Ort „${ort.key}“ – dort zuerst ansehen`);
  const shx = sch ? shiftByCode(sch.key) : undefined;
  if (sch && sch.share >= 60) parts.push(`${sch.share} % in Schicht „${shiftName(sch.key)}“${shx ? ` (${shiftSub(shx)})` : ''} – Übergabe, Einstellung oder Personal prüfen`);
  parts.push(a.level === 'kritisch' ? 'als A-Thema ins nächste Shopfloor-Meeting, bei Wiederholung Ursachenanalyse (5-Warum/Ishikawa)' : 'im Shopfloor-Meeting beobachten');
  return parts.join(' · ') + '.';
}

// ---------- Beispieldaten (nur Anzeige, werden NICHT gespeichert) ----------
/** 45 Tage Produktionsalltag mit einem klaren Ausreißer: „Maßabweichung“ steigt diese Woche stark (Spitze vorgestern in der
 *  Spätschicht an der Stanzerei), „Beschichtungsfehler“ fällt, der Rest rauscht normal. Fester Zufall → immer gleiches Bild. */
export function mockRows(today = todayISO()): FskRow[] {
  let seed = 42; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const out: FskRow[] = [];
  const base: [string, number, string[]][] = [
    [FEHLERARTEN[0], 1.1, ['Montage', 'Endkontrolle', 'Verpackung / Versand']],
    ['Maßabweichung', 0.6, ['Stanzerei', 'Zuschnitt / Sägen', 'Umformung']],
    [FEHLERARTEN[2], 0.9, ['Beschichtung / Lackierung']],
    [FEHLERARTEN[3], 0.5, ['Stanzerei', 'Zuschnitt / Sägen']],
    [FEHLERARTEN[9], 0.45, ['Montage']],
    [FEHLERARTEN[10], 0.3, ['Montage', 'Endkontrolle']],
    [FEHLERARTEN[5], 0.2, ['Beschichtung / Lackierung', 'Wareneingang']],
  ];
  const shifts: FskShift[] = activeShifts().map((x) => x.code);
  const peak = shifts[Math.min(1, shifts.length - 1)]; // Ausreißer in der zweiten Schicht (Standard: Spät)
  const acc: Record<string, number> = {};
  for (let i = 44; i >= 0; i--) {
    const day = addDaysISO(today, -i);
    const wd = new Date(day + 'T12:00:00').getDay();
    if (wd === 0) continue; // Sonntag kein Betrieb
    const f = wd === 6 ? 0.35 : 1;
    for (const [type, rate, orte] of base) {
      let lam = rate * f;
      if (type === 'Maßabweichung' && i <= 6) lam = rate * 2.6 * f;          // diese Woche deutlich mehr
      if (type === FEHLERARTEN[2]) lam = rate * f * (0.15 + (i / 44) * 2.2);  // Beschichtung: deutlich fallender Trend
      // gleichmäßig verteilt (Fehlerdiffusion statt Zufall), damit nur der gewollte Ausreißer Alarm schlägt
      acc[type] = (acc[type] ?? rnd()) + lam; let k = Math.floor(acc[type]); acc[type] -= k;
      if (type === 'Maßabweichung' && i === 2) k += 4;                        // Ausreißer-Tag
      for (let j = 0; j < k; j++) {
        const shift = type === 'Maßabweichung' && i <= 6 && rnd() < 0.7 ? peak : shifts[Math.floor(rnd() * (wd === 6 ? 1 : Math.min(3, shifts.length)))];
        const location = type === 'Maßabweichung' && i <= 6 && rnd() < 0.75 ? 'Stanzerei' : orte[Math.floor(rnd() * orte.length)];
        out.push({ day, type: pickLabel('fehlerarten', type), location: pickLabel('fehlerorte', location), shift, origin: 'intern', n: 1, qty: 1 + Math.floor(rnd() * (type === 'Maßabweichung' ? 12 : 5)) });
      }
    }
  }
  return out;
}
