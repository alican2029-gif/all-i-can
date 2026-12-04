// Ballons (AP 2d): Bemaßung aus der DXF → Maßzeile im Protokoll (SOLL, Art, Toleranz, Passung), Lage des Ballons.
// Rein rechnend, ohne Store – die Aktionen in pruefStore.ts nutzen das.
import { dist, type Pt } from './geom.ts';
import { fmtDim, parseDimText, type DxfDim } from './parse.ts';

export type RowKind = 'linear' | 'radius' | 'winkel';
export interface DimRow {
  feature: string; kind: RowKind; nominal: number | null; plus: number | null; minus: number | null; fit: string; leg: number | null;
  /** Toleranz stand an der Bemaßung */
  fromDrawing: boolean;
}
export interface BalloonPos { x: number; y: number; lx: number; ly: number; src: 'dxf'; handle: string }

const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

/** Kürzerer Schenkel eines Winkelmaßes (für ISO 2768 Winkeltoleranz), aus den Definitionspunkten */
export function angularLeg(d: DxfDim): number | null {
  if (d.kind !== 'angular' || d.defs.length < 3) return null;
  const [a1, a2, v] = d.defs;   // 3-Punkt-Winkelmaß: 13, 14 = Schenkelpunkte, 15 = Scheitel
  const l = Math.min(dist(v, a1), dist(v, a2));
  return l > 0 ? round(l, 3) : null;
}

/** Bemaßung → Vorschlag für eine Maßzeile; Text der Bemaßung hat Vorrang vor dem gemessenen Wert (Text-Überschreibung im CAD) */
export function dimToRow(d: DxfDim): DimRow {
  const t = parseDimText(d.text);
  const kind: RowKind = d.kind === 'angular' || t.angle ? 'winkel' : d.kind === 'radius' || t.radius ? 'radius' : 'linear';
  const nominal = t.nominal ?? (d.value != null ? round(d.value) : null);
  const explicit = t.plus != null && t.minus != null;
  const name = d.kind === 'diameter' || t.dia ? `Ø${fmtDim(nominal ?? 0)}` : kind === 'radius' ? `R${fmtDim(nominal ?? 0)}` : kind === 'winkel' ? `Winkel ${fmtDim(nominal ?? 0)}°` : `Längenmaß ${fmtDim(nominal ?? 0)}`;
  return {
    feature: `${name}${t.fit ? ` ${t.fit}` : ''}`.slice(0, 200), kind, nominal,
    plus: explicit ? t.plus : null, minus: explicit ? t.minus : null, fit: t.fit, leg: kind === 'winkel' ? angularLeg(d) : null, fromDrawing: explicit,
  };
}

/** Ballon neben den Bemaßungstext legen: Spitze am Text, Kreis schräg darüber (Abstand in mm passend zur Zeichnungsgröße) */
export function balloonFor(d: DxfDim, diag: number): BalloonPos {
  const k = Math.max(diag * 0.035, 2);
  return { x: round(d.at[0]), y: round(d.at[1]), lx: round(d.at[0] + k), ly: round(d.at[1] + k), src: 'dxf', handle: d.h.slice(0, 40) };
}

/** Bemaßung unter dem Zeiger: nächster Text innerhalb r (Weltmaß) */
export function dimAt(dims: DxfDim[], p: Pt, r: number): DxfDim | null {
  let best: DxfDim | null = null; let bd = r;
  for (const d of dims) { const x = dist(d.at, p); if (x <= bd) { bd = x; best = d; } }
  return best;
}
