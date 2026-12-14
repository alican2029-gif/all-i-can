// Puls-Verlauf in der Managementbewertung: reine Logik (Filter, Trendreihen, Auffälligkeiten).
// Regeln: nur Runden mit mindestens 3 Teilnehmenden, nur Fragen mit n >= 3, nur Vorlagen-Fragen (gleicher template_key),
// und nie über Bereiche hinweg gemischt – jede Reihe gehört zu genau einem Bereich (oder „ohne Bereich“ = ganze Firma).
import { PULSE_MIN_N, PULSE_TEMPLATES } from './livePulseLogic.ts';

/** Was Verlauf und Freigabe-Snapshot von einer Runde brauchen (ReviewPulseRound passt strukturell) */
export interface TrendRound {
  sessionId: string; nr: string; title: string; closedAt: string; deptCode: string; department: string; participants: number; comparable: boolean;
  results: { no: number; text: string; templateKey: string; shown: boolean; n: number | null; mean: number | null }[];
}
export interface PulseFilter { from: string; to: string; /** 'all' = alle Bereiche (getrennte Reihen), '' = ohne Bereich (ganze Firma), sonst Bereichscode */ dept: string }
export interface PulsePoint { sessionId: string; nr: string; closedAt: string; participants: number; n: number; mean: number }
export type PulseFlag = 'niedrig' | 'rueckgang';
export interface PulseSeries {
  key: string; text: string; deptCode: string; department: string; points: PulsePoint[];
  last: PulsePoint; /** Veränderung zum vorherigen Punkt derselben Reihe, null bei nur einem Punkt */ delta: number | null; flags: PulseFlag[];
}
export interface PulseExcluded { sessionId: string; nr: string; title: string; closedAt: string; deptCode: string; department: string; participants: number; reason: 'runde' | 'frage' | 'frei'; text?: string; n?: number | null }
export interface PulseOverview { rounds: number; usable: number; series: PulseSeries[]; excluded: PulseExcluded[] }

/** Unter diesem Mittelwert gilt eine Frage als niedrig, bei diesem Rückgang zum vorigen Wert als Rückgang */
export const PULSE_LOW_MEAN = 3;
export const PULSE_DROP = 0.5;
export const NO_DEPT = 'ohne Bereich';

const day = (iso: string) => iso.slice(0, 10);
const r2 = (x: number) => Math.round(x * 100) / 100;
/** 2,67 / 4 – ohne überflüssige Nullen, damit die Zahlenprüfung der KI-Texte passt */
export const meanText = (m: number) => String(r2(m)).replace('.', ',');
export const pointText = (p: { mean: number; n: number }) => `Ø ${meanText(p.mean)} (n = ${p.n})`;
export const deptLabel = (r: { deptCode: string; department: string }) => (r.deptCode ? r.department || r.deptCode : NO_DEPT);

export const inRange = (iso: string, from: string, to: string) => day(iso) >= from && day(iso) <= to;
export const filterRounds = <R extends TrendRound>(rounds: readonly R[], f: PulseFilter): R[] =>
  rounds.filter((r) => inRange(r.closedAt, f.from, f.to) && (f.dept === 'all' || r.deptCode === f.dept));

/** Bereiche, die in den Runden vorkommen (für die Auswahl) */
export function pulseDepts(rounds: readonly TrendRound[]): { code: string; name: string }[] {
  const m = new Map<string, string>();
  rounds.forEach((r) => { if (!m.has(r.deptCode)) m.set(r.deptCode, deptLabel(r)); });
  return [...m.entries()].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

export function pulseOverview(rounds: readonly TrendRound[], f: PulseFilter): PulseOverview {
  const list = filterRounds(rounds, f);
  const excluded: PulseExcluded[] = [];
  const groups = new Map<string, { key: string; deptCode: string; department: string; text: string; points: PulsePoint[] }>();
  let usable = 0;
  for (const r of [...list].sort((a, b) => a.closedAt.localeCompare(b.closedAt) || a.nr.localeCompare(b.nr))) {
    const base = { sessionId: r.sessionId, nr: r.nr, title: r.title, closedAt: r.closedAt, deptCode: r.deptCode, department: deptLabel(r), participants: r.participants };
    if (!r.comparable || r.participants < PULSE_MIN_N) { excluded.push({ ...base, reason: 'runde' }); continue; }
    usable++;
    for (const x of r.results) {
      if (!x.templateKey) { excluded.push({ ...base, reason: 'frei', text: x.text, n: x.n }); continue; }
      if (!x.shown || x.mean === null || x.n === null || x.n < PULSE_MIN_N) { excluded.push({ ...base, reason: 'frage', text: x.text, n: x.n }); continue; }
      const gk = `${x.templateKey}|${r.deptCode}`;
      const g = groups.get(gk) ?? { key: x.templateKey, deptCode: r.deptCode, department: deptLabel(r), text: PULSE_TEMPLATES.find((t) => t.key === x.templateKey)?.text ?? x.text, points: [] };
      g.points.push({ sessionId: r.sessionId, nr: r.nr, closedAt: r.closedAt, participants: r.participants, n: x.n, mean: r2(x.mean) });
      groups.set(gk, g);
    }
  }
  const series: PulseSeries[] = [...groups.values()].map((g) => {
    const last = g.points[g.points.length - 1];
    const prev = g.points.length > 1 ? g.points[g.points.length - 2] : null;
    const delta = prev ? r2(last.mean - prev.mean) : null;
    const flags: PulseFlag[] = [];
    if (last.mean < PULSE_LOW_MEAN) flags.push('niedrig');
    if (delta !== null && delta <= -PULSE_DROP) flags.push('rueckgang');
    return { ...g, last, delta, flags };
  }).sort((a, b) => b.flags.length - a.flags.length || a.text.localeCompare(b.text, 'de') || a.department.localeCompare(b.department, 'de'));
  return { rounds: list.length, usable, series, excluded };
}

export const flagText = (f: PulseFlag) => (f === 'niedrig' ? `Mittelwert unter ${String(PULSE_LOW_MEAN).replace('.', ',')}` : `Rückgang um mindestens ${String(PULSE_DROP).replace('.', ',')}`);
export const deltaText = (d: number | null) => (d === null ? 'erste Messung' : d === 0 ? 'unverändert' : `${d > 0 ? '+' : '−'}${meanText(Math.abs(d))} zum vorigen Wert`);

/** Aus dem Verlauf für die Freigabe eingefroren: nur die Runden des Zeitraums, nur was die Auswertung braucht (keine Verteilung, keine Prüfsummen) */
export function pulseSnapshot(rounds: readonly TrendRound[], period: { from: string; to: string }): TrendRound[] {
  return rounds.filter((r) => inRange(r.closedAt, period.from, period.to)).map((r) => ({
    sessionId: r.sessionId, nr: r.nr, title: r.title, closedAt: r.closedAt, deptCode: r.deptCode, department: r.department, participants: r.participants, comparable: r.comparable,
    results: r.results.map((x) => ({ no: x.no, text: x.text, templateKey: x.templateKey, shown: x.shown, n: x.n, mean: x.mean })),
  }));
}

/** Vorschlag für einen Beschluss aus einer auffälligen Reihe (Entwurf – wird erst mit „Beschließen“ verbindlich) */
export function decisionDraftText(s: PulseSeries): string {
  const area = s.deptCode ? `Bereich ${s.department}` : 'ganze Firma';
  const why = s.flags.includes('rueckgang') && s.delta !== null ? `Rückgang ${deltaText(s.delta)}` : 'niedriger Mittelwert';
  return `Puls-Check „${s.text}“ (${area}): ${pointText(s.last)}, ${why} – Ursachen klären und Maßnahmen festlegen.`;
}
