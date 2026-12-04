// Redlining (AP 2k): Markierungen auf Zeichnungen – reine Rechenhilfen (Prüfung wie am Server, Vereinfachen von Freihand-Linien,
// Wolken- und Pfeilformen in Bildschirmpunkten). Ohne React, auch unter `node --test`.
import type { MarkColor, MarkKind, MassMarkup } from '../types.ts';
import { MARK_COLORS } from '../types.ts';

type P = [number, number];
export const MARK_MAX_PTS = 2000;
export const MARK_MAX_TEXT = 500;

/** Freihand-Linie ausdünnen (Ramer-Douglas-Peucker, tol in Weltmaß) – höchstens MARK_MAX_PTS Punkte */
export function simplify(pts: P[], tol: number): P[] {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = 1; keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const [ax, ay] = pts[i], [bx, by] = pts[j];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let best = -1, bd = tol;
    for (let k = i + 1; k < j; k++) {
      const [px, py] = pts[k];
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > bd) { bd = d; best = k; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([i, best], [best, j]); }
  }
  let out = pts.filter((_, k) => keep[k]);
  if (out.length > MARK_MAX_PTS) { const st = out.length / MARK_MAX_PTS; out = Array.from({ length: MARK_MAX_PTS }, (_, k) => out[Math.min(out.length - 1, Math.round(k * st))]); out[out.length - 1] = pts[pts.length - 1]; }
  return out;
}

/** Gleiche Regeln wie `mass_markup_ok` am Server; null = in Ordnung */
export function markupProblem(m: Pick<MassMarkup, 'src' | 'page' | 'kind' | 'pts' | 'text' | 'color'>): string | null {
  if (!(['dxf', 'pdf', 'bild'] as const).includes(m.src)) return 'Unbekannte Zeichnungsart';
  if ((m.src === 'pdf') !== (m.page != null)) return 'Seite nur bei PDF';
  if (m.page != null && (!Number.isInteger(m.page) || m.page < 1 || m.page > 9999)) return 'Seite 1–9999';
  if (!(MARK_COLORS as readonly string[]).includes(m.color)) return 'Farbe nicht erlaubt';
  if (!m.pts.every((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))) return 'Ungültiger Punkt';
  if (m.src === 'bild' && !m.pts.every((p) => p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1)) return 'Punkt außerhalb des Bilds';
  const n = m.pts.length;
  if (m.kind === 'pen') { if (n < 2 || n > MARK_MAX_PTS) return 'Freihand braucht 2–2000 Punkte'; }
  else if (m.kind === 'text') { if (n !== 1) return 'Text braucht genau einen Punkt'; }
  else if (n !== 2) return 'Zwei Punkte nötig';
  else if (m.pts[0][0] === m.pts[1][0] && m.pts[0][1] === m.pts[1][1]) return 'Anfang und Ende fallen zusammen';
  const t = m.text.trim();
  if (m.kind === 'text' ? t.length < 1 || t.length > MARK_MAX_TEXT : m.text !== '') return m.kind === 'text' ? 'Text 1–500 Zeichen' : 'Text nur bei der Text-Markierung';
  return null;
}

/** Pfeilspitze (Bildschirmpunkte): zwei Flügelpunkte am Ende b */
export function arrowHead(a: P, b: P, size = 12): [P, P] {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const w = Math.PI / 7;
  return [[b[0] - size * Math.cos(ang - w), b[1] - size * Math.sin(ang - w)], [b[0] - size * Math.cos(ang + w), b[1] - size * Math.sin(ang + w)]];
}
/** Revisionswolke um das Rechteck a–b (Bildschirmpunkte) als SVG-Pfad: Bögen nach außen, Bogenlänge etwa r */
export function cloudPath(a: P, b: P, r = 9): string {
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
  const corners: P[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  let d = `M${x0.toFixed(1)},${y0.toFixed(1)}`;
  for (let i = 0; i < 4; i++) {
    const p = corners[i], q = corners[(i + 1) % 4];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n = Math.max(1, Math.round(len / (2 * r)));
    for (let k = 1; k <= n; k++) {
      const x = p[0] + ((q[0] - p[0]) * k) / n, y = p[1] + ((q[1] - p[1]) * k) / n;
      const rr = len / n / 2;
      d += ` A${rr.toFixed(1)},${rr.toFixed(1)} 0 0 1 ${x.toFixed(1)},${y.toFixed(1)}`;
    }
  }
  return d + ' Z';
}
/** Rundung für die Speicherung (dxf/pdf 1/10 000, bild 1/100 000) */
export const roundPt = (p: P, src: MassMarkup['src']): P => { const k = src === 'bild' ? 1e5 : 1e4; return [Math.round(p[0] * k) / k, Math.round(p[1] * k) / k]; };
export const isMarkColor = (c: string): c is MarkColor => (MARK_COLORS as readonly string[]).includes(c);
export const MARK_HINT: Record<MarkKind, string> = {
  pen: 'Ziehen = Freihand-Linie', arrow: 'Vom Anfang zur Spitze ziehen', rect: 'Rechteck aufziehen', cloud: 'Wolke um den Bereich aufziehen', text: 'Text oben eingeben, dann Stelle anklicken',
};
