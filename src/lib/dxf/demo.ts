// Demo-Zeichnung und Demo-Scans (fiktiv, Muster Fertigung GmbH): Motorhalter MH-1, Halteplatte – für „Demo-DXF laden“ und Tests.
// Soll: Kontur 80 × 50 mit R5-Ecken und Fase 10 × 45°, Bohrungen Ø8 H7 (Abstand 50 ±0,1) und Ø12, mit Bemaßungen.
// Ist-Scans: gleiche Kontur aus der Messmaschine, gedreht und verschoben, mit kleinen Abweichungen.
import { apply, mul, rotate, rad, translate, type Mat, type Pt } from './geom.ts';
import { DxfWriter } from './write.ts';

export const DEMO_SOLL_NAME = 'Demo ZN-MH1-100 Motorhalter MH-1 (Soll).dxf';
export const DEMO_SCAN_NAMES = ['Demo Scan MH-1 Teil 1.dxf', 'Demo Scan MH-1 Teil 2.dxf'] as const;
const B90 = Math.tan(Math.PI / 8);   // Wölbung eines Viertelkreises

export interface PartDev { length: number; width: number; holeDist: number; d1: number; d2: number; d3: number; chamfer: number }
export const SOLL: PartDev = { length: 80, width: 50, holeDist: 50, d1: 8, d2: 8, d3: 12, chamfer: 10 };
/** Abweichungen der beiden Demo-Scans (die Tests prüfen die Messwerte dagegen) */
export const SCAN_DEV: [PartDev, PartDev] = [
  { length: 80.12, width: 50.02, holeDist: 50.05, d1: 8.01, d2: 8.006, d3: 11.96, chamfer: 10 },
  { length: 79.95, width: 49.97, holeDist: 49.98, d1: 8.02, d2: 8.004, d3: 12.03, chamfer: 10.2 },
];
/** Lage der Demo-Scans im Messmaschinen-Koordinatensystem */
export const SCAN_POSE: [Mat, Mat] = [mul(translate(100, 20), rotate(rad(3))), mul(translate(-15, 140), rotate(rad(-90)))];

function contour(w: DxfWriter, d: PartDev, m: Mat) {
  const L = d.length, W = d.width, c = d.chamfer;
  const P = (x: number, y: number): Pt => apply(m, [x, y]);
  w.lwpoly([
    { p: P(5, 0) }, { p: P(L - 5, 0), b: B90 }, { p: P(L, 5) }, { p: P(L, W - c) }, { p: P(L - c, W) }, { p: P(5, W), b: B90 }, { p: P(0, W - 5) }, { p: P(0, 5), b: B90 },
  ], true, 'KONTUR');
}
function holes(w: DxfWriter, d: PartDev, m: Mat, mirrorOcs = false) {
  const x1 = 15, x2 = 15 + d.holeDist;
  w.circle(apply(m, [x1, 15]), d.d1 / 2, 'BOHRUNG', mirrorOcs);
  w.circle(apply(m, [x2, 15]), d.d2 / 2, 'BOHRUNG', mirrorOcs);
  w.circle(apply(m, [40, 32]), d.d3 / 2, 'BOHRUNG', mirrorOcs);
}

/** Soll-Zeichnung mit Bemaßungen (Allgemeintoleranz ISO 2768-mK im Schriftfeld) */
export function demoSollDxf(): string {
  const w = new DxfWriter();
  const I: Mat = [1, 0, 0, 1, 0, 0];
  contour(w, SOLL, I);
  holes(w, SOLL, I);
  w.dim({ kind: 'linear', pts: [[0, 5], [80, 5]], offset: -15, text: '<>' });
  w.dim({ kind: 'linear', pts: [[0, 0], [0, 50]], angle: 90, offset: 12, text: '<>' });
  w.dim({ kind: 'linear', pts: [[15, 15], [65, 15]], offset: 25, text: '<> %%p0,1' });
  w.dim({ kind: 'diameter', pts: [[15 - 4, 15], [15 + 4, 15]], text: '%%c<> H7' });
  w.dim({ kind: 'diameter', pts: [[40 - 6, 32], [40 + 6, 32]], text: '%%c<>' });
  w.dim({ kind: 'radius', pts: [[5, 45], [5 - Math.SQRT1_2 * 5, 45 + Math.SQRT1_2 * 5]], text: 'R<>' });
  w.dim({ kind: 'angular', pts: [[70, 50], [80, 50], [80, 40]], text: '<>' });
  w.text([0, -30], 'Muster Fertigung GmbH (Demo) · Motorhalter MH-1 Halteplatte · ZN-MH1-100 Index A · Allgemeintoleranz ISO 2768-mK', 2.5, 'SCHRIFTFELD');
  return w.toString();
}
/** Ist-Scan Nr. 0 oder 1 (nur Geometrie, keine Bemaßungen – wie aus der Messmaschine) */
export function demoScanDxf(i: 0 | 1): string {
  const w = new DxfWriter();
  contour(w, SCAN_DEV[i], SCAN_POSE[i]);
  holes(w, SCAN_DEV[i], SCAN_POSE[i], i === 1);
  return w.toString();
}
