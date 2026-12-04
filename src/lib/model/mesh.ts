// 3D-Modelle (AP 2l): Dreiecksnetz aus STL (eigener Leser, binär und ASCII) bzw. STEP (OpenCascade im Worker, siehe load.ts).
// Rein rechnend, ohne three.js – auch unter `node --test`. Einheit mm.
export type V3 = [number, number, number];
export interface MeshPart {
  name: string;
  /** Eckpunkte x,y,z hintereinander */
  pos: Float32Array;
  /** Dreiecke als Indizes (fehlt = je drei Eckpunkte ein Dreieck) */
  idx?: Uint32Array;
  /** Farbe 0..1 aus der STEP-Datei */
  color?: V3;
}
export interface Mesh { parts: MeshPart[]; triangles: number; min: V3; max: V3; format: 'stl' | 'step'; name?: string }

export const MODEL_MAX = 25 * 1024 * 1024;
export const modelFormat = (name: string): 'stl' | 'step' | null => (/\.stl$/i.test(name) ? 'stl' : /\.(step|stp)$/i.test(name) ? 'step' : null);
export const MODEL_MIME = { stl: 'model/stl', step: 'model/step' } as const;

/** Rahmen und Dreieckszahl aus den Teilen */
export function finish(parts: MeshPart[], format: Mesh['format']): Mesh {
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;
  for (const p of parts) {
    for (let i = 0; i < p.pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = p.pos[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
    triangles += (p.idx ? p.idx.length : p.pos.length / 3) / 3;
  }
  if (!triangles) throw new Error('Das Modell enthält keine Flächen.');
  return { parts, triangles: Math.round(triangles), min, max, format };
}

/** STL lesen (binär oder ASCII). Wirft bei unlesbarer Datei. */
export function parseStl(buf: ArrayBuffer): Mesh {
  const u8 = new Uint8Array(buf);
  if (u8.length < 15) throw new Error('Die STL-Datei ist leer oder beschädigt.');
  const dv = new DataView(buf);
  const n = u8.length >= 84 ? dv.getUint32(80, true) : -1;
  const binary = n >= 0 && 84 + n * 50 === u8.length;
  if (binary) {
    const pos = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) {
      const o = 84 + i * 50 + 12;   // Normale überspringen
      for (let k = 0; k < 9; k++) pos[i * 9 + k] = dv.getFloat32(o + k * 4, true);
    }
    return finish([{ name: 'STL', pos }], 'stl');
  }
  const head = new TextDecoder().decode(u8.subarray(0, Math.min(u8.length, 512)));
  if (!/^\s*solid/i.test(head)) {
    if (n >= 0) throw new Error(`Die STL-Datei ist unvollständig (${n} Dreiecke angekündigt, Größe passt nicht).`);
    throw new Error('Keine gültige STL-Datei.');
  }
  const text = new TextDecoder().decode(u8);
  const vals: number[] = [];
  const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) vals.push(+m[1], +m[2], +m[3]);
  if (!vals.length || vals.length % 9 || vals.some((v) => !Number.isFinite(v))) throw new Error('Keine gültige STL-Datei (ASCII ohne vollständige Dreiecke).');
  return finish([{ name: 'STL', pos: new Float32Array(vals) }], 'stl');
}

/** Ergebnis von occt-import-js → Teile (Meshes mit Index, Farbe) */
export interface OcctResult { success: boolean; meshes?: { name?: string; color?: number[]; attributes: { position: { array: ArrayLike<number> } }; index?: { array: ArrayLike<number> } }[] }
export function fromOcct(r: OcctResult): Mesh {
  if (!r?.success || !r.meshes?.length) throw new Error('Die STEP-Datei ist nicht lesbar oder enthält keine Körper.');
  const parts: MeshPart[] = r.meshes.map((m, i) => ({
    name: m.name || `Körper ${i + 1}`,
    pos: Float32Array.from(m.attributes.position.array),
    ...(m.index ? { idx: Uint32Array.from(m.index.array) } : {}),
    // fast schwarze Farbe (häufig „keine Farbe“ im Export) ergäbe eine unschattierte schwarze Fläche → Standardfarbe
    ...(m.color && m.color.length >= 3 && Math.max(m.color[0], m.color[1], m.color[2]) > 0.08 ? { color: [m.color[0], m.color[1], m.color[2]] as V3 } : {}),
  }));
  return finish(parts, 'step');
}

/** Außenmaße (mm) */
export const extent = (m: Pick<Mesh, 'min' | 'max'>): V3 => [m.max[0] - m.min[0], m.max[1] - m.min[1], m.max[2] - m.min[2]];
/** Abstand zweier Punkte samt Achsanteilen */
export function dist3(a: V3, b: V3): { d: number; dx: number; dy: number; dz: number } {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  return { d: Math.hypot(dx, dy, dz), dx, dy, dz };
}
/** Nächster Eckpunkt eines Dreiecks zum Treffpunkt, wenn näher als tol – sonst der Treffpunkt selbst */
export function snapVertex(hit: V3, tri: [V3, V3, V3], tol: number): { p: V3; vertex: boolean } {
  let best: V3 = hit, bd = tol, vertex = false;
  for (const v of tri) { const d = Math.hypot(v[0] - hit[0], v[1] - hit[1], v[2] - hit[2]); if (d <= bd) { bd = d; best = v; vertex = true; } }
  return { p: best, vertex };
}

/** Kleine Test-/Demo-STL: Quader mit Bohrung angenähert (Halteplatte 80 × 50 × 6, fiktiv), binär */
export function demoStl(): ArrayBuffer {
  const tris: number[][] = [];
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
    for (const t of f) tris.push([...v[t[0]], ...v[t[1]], ...v[t[2]]]);
  };
  box(0, 0, 0, 80, 50, 6);        // Platte
  box(60, 0, 6, 80, 50, 26);      // Winkel
  const buf = new ArrayBuffer(84 + tris.length * 50);
  const dv = new DataView(buf);
  const title = 'ALL I CAN Demo Halteplatte MH-1 (fiktiv)';
  for (let i = 0; i < title.length; i++) dv.setUint8(i, title.charCodeAt(i) & 0x7f);
  dv.setUint32(80, tris.length, true);
  tris.forEach((t, i) => t.forEach((v, k) => dv.setFloat32(84 + i * 50 + 12 + k * 4, v, true)));
  return buf;
}
export const DEMO_STL_NAME = 'Demo MH-1 Halteplatte (3D).stl';
