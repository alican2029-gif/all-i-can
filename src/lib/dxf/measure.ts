// Messwerkzeuge auf Ist-Scans (AP 2f): Ergebnis und Messweg für die Maßzeile.
// Punkte immer in Koordinaten des Scans (mm) – Ausrichtung ändert Abstände und Winkel nicht.
import { circle3, dist, distPL, foot, lineAngle, polar, type Pt } from './geom.ts';

export type Tool = 'dist' | 'perp' | 'dia' | 'rad' | 'angle';
export const TOOL_LABEL: Record<Tool, string> = { dist: 'Abstand', perp: 'Punkt–Kante', dia: 'Ø', rad: 'Radius', angle: 'Winkel' };
export const TOOL_HELP: Record<Tool, string> = {
  dist: 'Zwei Punkte anklicken (Fang auf End-, Mittel-, Mittelpunkte)',
  perp: 'Erst einen Punkt, dann die Bezugskante anklicken – senkrechter Abstand',
  dia: 'Kreis oder Bogen anklicken – oder drei Punkte auf dem Umfang',
  rad: 'Bogen oder Kreis anklicken – oder drei Punkte auf dem Umfang',
  angle: 'Zwei Kanten anklicken – spitzer oder stumpfer Winkel wählbar',
};
/** Zahl der Pick-Schritte je Werkzeug (Kreis: 1 Klick auf den Kreis oder 3 Punkte) */
export const STEPS: Record<Tool, number> = { dist: 2, perp: 2, dia: 3, rad: 3, angle: 2 };

export interface Measured { tool: Tool; value: number; pts: Pt[]; snaps: string[]; unit: 'mm' | '°'; /** Hilfsgeometrie für die Anzeige */ guide: Pt[] }
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const rp = (p: Pt): Pt => [r4(p[0]), r4(p[1])];

export function measureDist(a: Pt, b: Pt, snaps: string[] = []): Measured {
  return { tool: 'dist', value: r4(dist(a, b)), pts: [rp(a), rp(b)], snaps, unit: 'mm', guide: [a, b] };
}
export function measurePerp(p: Pt, a: Pt, b: Pt, snap = ''): Measured {
  return { tool: 'perp', value: r4(distPL(p, a, b)), pts: [rp(p), rp(a), rp(b)], snaps: [snap, 'kante'].filter(Boolean), unit: 'mm', guide: [p, foot(p, a, b)] };
}
export function measureCircle(tool: 'dia' | 'rad', c: Pt, r: number, how: 'kreis' | '3punkte', pts3?: Pt[]): Measured {
  const v = tool === 'dia' ? 2 * r : r;
  return { tool, value: r4(v), pts: pts3?.length === 3 ? pts3.map(rp) : [rp(c), rp(polar(c, r, 0))], snaps: [how], unit: 'mm', guide: [c, polar(c, r, Math.PI / 4)] };
}
export function measureCircle3(tool: 'dia' | 'rad', a: Pt, b: Pt, c: Pt): Measured | null {
  const k = circle3(a, b, c);
  return k ? measureCircle(tool, k.c, k.r, '3punkte', [a, b, c]) : null;
}
export function measureAngle(a1: Pt, b1: Pt, a2: Pt, b2: Pt, obtuse = false): Measured {
  const w = lineAngle(a1, b1, a2, b2);
  return { tool: 'angle', value: r4(obtuse ? w.obtuse : w.acute), pts: [rp(a1), rp(b1), rp(a2), rp(b2)], snaps: ['kante', 'kante', obtuse ? 'stumpf' : 'spitz'], unit: '°', guide: [] };
}
/** Messweg für die Maßzeile (ist_meta) – value muss genau dem übernommenen IST entsprechen */
export const toIstMeta = (m: Measured, scan: string) => ({ scan, tool: m.tool, pts: m.pts, snaps: m.snaps.slice(0, 8), value: m.value });
