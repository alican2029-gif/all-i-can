// Geometrie des Pareto-Diagramms (reine Logik): Balkenbreite ist nach oben begrenzt, damit ein einzelner Datenpunkt
// keinen vollbreiten Block ergibt; bei wenigen Balken ist das Diagramm schmaler (kein leeres 640-px-Feld).
export const BAR_MAX_W = 72;
export const MIN_CHART_W = 640;
export const MIN_CHART_W_FEW = 420;

/** Mindestbreite des Diagramms: ≤ 3 Balken brauchen keine 640 px */
export const chartWidth = (bars: number, perBar = 58, pad = 90): number => Math.max(bars <= 3 ? MIN_CHART_W_FEW : MIN_CHART_W, bars * perBar + pad);

/** Platz und Breite des i-ten Balkens im Innenbereich (iw) – mittig im Streifen, höchstens BAR_MAX_W breit */
export function barBox(i: number, count: number, iw: number, left: number, maxW = BAR_MAX_W): { x: number; w: number; cx: number } {
  const bw = iw / Math.max(1, count);
  const w = Math.min(bw * 0.72, maxW);
  return { x: left + i * bw + (bw - w) / 2, w, cx: left + i * bw + bw / 2 };
}
