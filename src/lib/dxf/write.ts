// Kleiner DXF-Schreiber (ASCII, Einheit mm) für Demo-Zeichnungen, Demo-Scans und Test-Dateien (AP 2).
// Erzeugt nur, was parse.ts liest; Bemaßungen mit eigenem Block (*D…) wie aus einem CAD-System.
import { add, polar, rad, sub, type Pt } from './geom.ts';

type G = [number, string | number];
const f = (n: number) => String(Math.round(n * 1e6) / 1e6);

export interface DimSpec {
  kind: 'linear' | 'aligned' | 'diameter' | 'radius' | 'angular';
  /** linear/aligned: Hilfslinien-Ursprünge; diameter: zwei Punkte auf dem Kreis gegenüber; radius: Mittelpunkt + Punkt auf dem Kreis; angular: Scheitel, Punkt auf Schenkel 1, Punkt auf Schenkel 2 */
  pts: Pt[];
  /** linear: Abstand der Maßlinie (Lage), Text-Lage wird daraus berechnet */
  offset?: number;
  /** linear: Richtung der Maßlinie in Grad (0 = waagrecht) */
  angle?: number;
  /** Text, „<>“ = Messwert (Standard „<>“) */
  text?: string;
  layer?: string;
}

export class DxfWriter {
  private ents: G[][] = [];
  private blocks: { name: string; ents: G[][] }[] = [];
  private h = 0x100;
  private layers = new Set<string>(['0']);
  private units: number;
  /** units: $INSUNITS (4 = mm, 1 = Zoll, 0 = ohne Einheit) */
  constructor(units = 4) { this.units = units; }
  private handle() { return (this.h++).toString(16).toUpperCase(); }
  private add(list: G[][], type: string, layer: string, g: G[]) { this.layers.add(layer); const hd = this.handle(); list.push([[0, type], [5, hd], [8, layer], ...g]); return hd; }
  line(a: Pt, b: Pt, layer = 'KONTUR', list = this.ents) { return this.add(list, 'LINE', layer, [[10, f(a[0])], [20, f(a[1])], [30, 0], [11, f(b[0])], [21, f(b[1])], [31, 0]]); }
  /** mirrorOcs: wie manche Messmaschinen – Extrusion (0,0,-1), x im Objekt-Koordinatensystem gespiegelt */
  circle(c: Pt, r: number, layer = 'KONTUR', mirrorOcs = false, list = this.ents) {
    const x = mirrorOcs ? -c[0] : c[0];
    return this.add(list, 'CIRCLE', layer, [[10, f(x)], [20, f(c[1])], [30, 0], [40, f(r)], ...(mirrorOcs ? [[210, 0], [220, 0], [230, -1]] as G[] : [])]);
  }
  /** Winkel in Grad, gegen den Uhrzeigersinn */
  arc(c: Pt, r: number, a0: number, a1: number, layer = 'KONTUR', list = this.ents) {
    return this.add(list, 'ARC', layer, [[10, f(c[0])], [20, f(c[1])], [30, 0], [40, f(r)], [50, f(a0)], [51, f(a1)]]);
  }
  lwpoly(verts: { p: Pt; b?: number }[], closed: boolean, layer = 'KONTUR', list = this.ents) {
    const g: G[] = [[100, 'AcDbPolyline'], [90, verts.length], [70, closed ? 1 : 0]];
    for (const v of verts) { g.push([10, f(v.p[0])], [20, f(v.p[1])]); if (v.b) g.push([42, f(v.b)]); }
    return this.add(list, 'LWPOLYLINE', layer, g);
  }
  text(p: Pt, s: string, size = 3.5, layer = 'TEXT', rot = 0, list = this.ents) {
    return this.add(list, 'TEXT', layer, [[10, f(p[0])], [20, f(p[1])], [30, 0], [40, f(size)], [1, s], [50, f(rot)]]);
  }
  /** Bemaßung mit Block; gibt die Kennung (Handle) zurück */
  dim(d: DimSpec): string {
    const layer = d.layer ?? 'BEMASSUNG';
    const name = `*D${this.blocks.length + 1}`;
    const be: G[][] = [];
    const tx = d.text ?? '<>';
    let value = 0; let at: Pt; let g: G[];
    if (d.kind === 'linear' || d.kind === 'aligned') {
      const [p1, p2] = d.pts;
      const a = d.kind === 'aligned' ? Math.atan2(p2[1] - p1[1], p2[0] - p1[0]) : rad(d.angle ?? 0);
      const dir: Pt = [Math.cos(a), Math.sin(a)], n: Pt = [-dir[1], dir[0]];
      const off = d.offset ?? 10;
      const proj = (p: Pt) => p[0] * dir[0] + p[1] * dir[1];
      value = Math.abs(proj(p2) - proj(p1));
      const base = add(p1, [n[0] * off, n[1] * off]);
      const q1 = base, q2 = add(base, [dir[0] * (proj(p2) - proj(p1)), dir[1] * (proj(p2) - proj(p1))]);
      this.line(p1, q1, layer, be); this.line(p2, q2, layer, be); this.line(q1, q2, layer, be);
      at = [(q1[0] + q2[0]) / 2 + n[0] * 2, (q1[1] + q2[1]) / 2 + n[1] * 2];
      g = [[10, f(q2[0])], [20, f(q2[1])], [11, f(at[0])], [21, f(at[1])], [70, (d.kind === 'aligned' ? 1 : 0) | 32], [13, f(p1[0])], [23, f(p1[1])], [14, f(p2[0])], [24, f(p2[1])], [50, f(d.kind === 'aligned' ? 0 : d.angle ?? 0)]];
    } else if (d.kind === 'diameter' || d.kind === 'radius') {
      const [p1, p2] = d.pts;
      value = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      this.line(p1, p2, layer, be);
      at = add(p2, [3, 3]);
      g = [[10, f(p1[0])], [20, f(p1[1])], [11, f(at[0])], [21, f(at[1])], [70, (d.kind === 'diameter' ? 3 : 4) | 32], [15, f(p2[0])], [25, f(p2[1])]];
    } else {
      const [c, a1, a2] = d.pts;
      const u = sub(a1, c), v = sub(a2, c);
      value = Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)));
      const r = Math.max(Math.hypot(...u), Math.hypot(...v)) * 0.6;
      let s0 = Math.atan2(u[1], u[0]), s1 = Math.atan2(v[1], v[0]);
      if ((((s1 - s0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) > Math.PI) [s0, s1] = [s1, s0];   // kurzer Weg
      this.arc(c, r, (s0 * 180) / Math.PI, (s1 * 180) / Math.PI, layer, be);
      at = polar(c, r + 3, (s0 + s1) / 2);
      // 3-Punkt-Winkelmaß (Typ 5): 15 = Scheitel, 13/14 = Schenkelpunkte
      g = [[10, f(at[0])], [20, f(at[1])], [11, f(at[0])], [21, f(at[1])], [70, 5 | 32], [13, f(a1[0])], [23, f(a1[1])], [14, f(a2[0])], [24, f(a2[1])], [15, f(c[0])], [25, f(c[1])]];
    }
    const shown = d.kind === 'angular' ? `${String(Math.round((value * 180) / Math.PI * 1000) / 1000).replace('.', ',')}°` : String(Math.round(value * 1000) / 1000).replace('.', ',');
    this.text(at, tx.replace('<>', shown).replace(/%%c/gi, 'Ø').replace(/%%p/gi, '±'), 3.5, layer, 0, be);
    this.blocks.push({ name, ents: be });
    return this.add(this.ents, 'DIMENSION', layer, [[2, name], ...g, [42, f(value)], [1, tx]]);
  }
  toString(): string {
    const out: G[] = [[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1015'], [9, '$INSUNITS'], [70, this.units], [0, 'ENDSEC']];
    out.push([0, 'SECTION'], [2, 'TABLES'], [0, 'TABLE'], [2, 'LAYER'], [70, this.layers.size]);
    for (const l of this.layers) out.push([0, 'LAYER'], [2, l], [70, 0], [62, 7], [6, 'CONTINUOUS']);
    out.push([0, 'ENDTAB'], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'BLOCKS']);
    for (const b of this.blocks) { out.push([0, 'BLOCK'], [8, '0'], [2, b.name], [70, 1], [10, 0], [20, 0], [30, 0], [3, b.name]); for (const e of b.ents) out.push(...e); out.push([0, 'ENDBLK'], [8, '0']); }
    out.push([0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES']);
    for (const e of this.ents) out.push(...e);
    out.push([0, 'ENDSEC'], [0, 'EOF']);
    return out.map(([c, v]) => `${String(c).padStart(3, ' ')}\n${v}`).join('\n') + '\n';
  }
}
