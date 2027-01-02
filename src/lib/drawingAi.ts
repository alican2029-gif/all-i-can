// KI-Zeichnungsanalyse: n8n-Webhook (Vision-Modell) oder Simulation mit der Demo-Zeichnung.
// HAFTUNG: Ergebnis ist IMMER ein Entwurf. Die Toleranz-Nachschlagelogik läuft danach deterministisch in der App.
import { aiMode, remoteAi } from './aiBackend';
import type { DimKind, MassRow } from '../types';
import { emptyRow, parseNum } from './pruefLogic';

export type DraftRow = Omit<MassRow, 'id' | 'nr'>;
export interface DrawingResult { mode: 'sim' | 'n8n'; note?: string; generalTol: string; drawingNo: string; drawingRev: string; rows: DraftRow[] }

/** Vertrag mit dem n8n-Workflow (steht auch in den Einstellungen) */
export const DRAWING_CONTRACT = `Anfrage (POST, JSON):
{ "app": "ALL I CAN", "action": "drawing_dimensions", "language": "de",
  "file": { "name": "Z-200512.pdf", "mime": "application/pdf", "base64": "…" },
  "norms": ["ISO 2768-m", …] }

Antwort (JSON):
{ "generalTolerance": "ISO 2768-mK", "drawingNo": "Z-200512", "drawingRev": "C",
  "dimensions": [
    { "feature": "Gesamtlänge", "kind": "linear", "nominal": 80 },
    { "feature": "Lochabstand", "kind": "linear", "nominal": 60, "plus": 0.1, "minus": -0.1 },
    { "feature": "Passbohrung Ø", "kind": "linear", "nominal": 8, "fit": "H7" },
    { "feature": "Abkantwinkel", "kind": "winkel", "nominal": 90, "leg": 15 },
    { "feature": "Radius", "kind": "radius", "nominal": 2, "confidence": 0.8 } ] }

Regeln für den Prompt: nur ablesen, nichts erfinden; plus/minus nur, wenn direkt am Maß angegeben
(sonst weglassen – die App ergänzt die Allgemeintoleranz aus den Toleranztabellen); Werte als Zahl mit Punkt;
"minus" als negative Zahl; unsichere Werte mit "confidence" < 0.8 markieren.`;

const KIND: Record<string, DimKind> = { linear: 'linear', laenge: 'linear', 'länge': 'linear', radius: 'radius', fase: 'radius', winkel: 'winkel', angle: 'winkel' };
const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' ? parseNum(v) : null);

function fromJson(data: unknown): Omit<DrawingResult, 'mode'> {
  let d = data as Record<string, unknown>;
  if (typeof data === 'string' || typeof d?.output === 'string' || typeof d?.text === 'string') {
    const raw = typeof data === 'string' ? data : String(d.output ?? d.text);
    const m = raw.replace(/```json|```/g, '').match(/\{[\s\S]*\}/);
    d = m ? JSON.parse(m[0]) : {};
  }
  if (Array.isArray(data)) d = (data[0] ?? {}) as Record<string, unknown>;
  const dims = (Array.isArray(d.dimensions) ? d.dimensions : Array.isArray(d.dims) ? d.dims : []) as Record<string, unknown>[];
  const rows: DraftRow[] = dims.map((x) => {
    const plus = num(x.plus); const minus = num(x.minus);
    const explicit = plus != null && minus != null;
    const { id: _i, nr: _n, ...base } = emptyRow(0);
    return {
      ...base, feature: String(x.feature ?? x.name ?? ''), kind: KIND[String(x.kind ?? 'linear').toLowerCase()] ?? 'linear', nominal: num(x.nominal ?? x.soll),
      plus: explicit ? plus : null, minus: explicit ? minus : null, tolSource: (explicit ? 'zeichnung' : '') as DraftRow['tolSource'], fit: String(x.fit ?? ''),
      leg: num(x.leg), special: (['sicherheit', 'gesetz', 'kunde'].includes(String(x.special)) ? x.special : '') as DraftRow['special'], confidence: num(x.confidence) ?? undefined,
      remark: String(x.note ?? ''),
    };
  }).filter((r) => r.nominal != null);
  return { generalTol: String(d.generalTolerance ?? d.generalTol ?? ''), drawingNo: String(d.drawingNo ?? ''), drawingRev: String(d.drawingRev ?? ''), rows };
}

export const DEMO_NAME = 'Demo-Zeichnung Z-200512 Motorhalter MH-1.png';
/** auch ältere Protokolle, in denen die Demo-Zeichnung noch als SVG liegt */
export const isDemoDrawing = (name: string | undefined) => name === DEMO_NAME || name === DEMO_NAME.replace(/png$/, 'svg');

function demo(): Omit<DrawingResult, 'mode'> {
  const r = (feature: string, nominal: number, p: Partial<DraftRow> = {}): DraftRow => { const { id: _i, nr: _n, ...b } = emptyRow(0); return { ...b, feature, nominal, confidence: 0.95, ...p }; };
  return {
    generalTol: 'ISO 2768-mK', drawingNo: 'Z-200512', drawingRev: 'C',
    rows: [
      r('Gesamtlänge', 80), r('Breite', 40),
      r('Wandstärke', 3, { plus: 0, minus: -0.1, tolSource: 'zeichnung' }),
      r('Lochabstand', 60, { plus: 0.1, minus: -0.1, tolSource: 'zeichnung', special: 'kunde' }),
      r('Bohrung Ø', 6.5, { plus: 0.2, minus: 0, tolSource: 'zeichnung' }),
      r('Randabstand Bohrung', 10), r('Radius Außenkante', 2, { kind: 'radius' }),
      r('Schlitzbreite', 4.2, { confidence: 0.62, remark: 'Maßzahl schwer lesbar – bitte prüfen' }),
      r('Passbohrung Ø', 8, { fit: 'H7' }), r('Schenkellänge', 15),
      r('Abkantwinkel', 90, { kind: 'winkel', leg: 15 }),
    ],
  };
}

export async function runDrawingAi(file: { name: string; mime: string; base64: string } | null, norms: string[]): Promise<DrawingResult> {
  const isDemo = !file || isDemoDrawing(file.name);
  const mode = aiMode();
  if (mode === 'ollama' && !isDemo) return { mode: 'sim', generalTol: '', drawingNo: '', drawingRev: '', rows: [], note: 'Die lokale KI (Ollama) kann keine Zeichnungen lesen. Maße bitte manuell erfassen – oder für das Zeichnungslesen n8n mit einem Bildmodell nutzen.' };
  if (mode === 'n8n' && !isDemo) {
    try {
      const data = await remoteAi({ app: 'ALL I CAN – QM & QS Suite', version: 1, action: 'drawing_dimensions', language: 'de', file, norms }, 95000);
      const out = fromJson(typeof data.text === 'string' && !data.dimensions ? data.text : data);
      if (!out.rows.length) throw new Error('Antwort ohne Maße');
      return { ...out, mode: 'n8n' };
    } catch (e) {
      return { mode: 'sim', generalTol: '', drawingNo: '', drawingRev: '', rows: [], note: `n8n nicht erreichbar oder Antwort unbrauchbar (${(e as Error).message}). Maße bitte manuell erfassen.` };
    }
  }
  await new Promise((r) => setTimeout(r, 700));
  if (!isDemo) return { mode: 'sim', generalTol: '', drawingNo: '', drawingRev: '', rows: [], note: 'Simulationsmodus: Ohne n8n kann eine echte Zeichnung nicht gelesen werden. Zum Ausprobieren „Demo-Zeichnung laden“ nutzen oder in der Verwaltung n8n wählen.' };
  return { ...demo(), mode: 'sim', note: 'Simulation mit der Demo-Zeichnung (fest hinterlegte Beispielmaße).' };
}

/** Demo-Zeichnung als SVG (Schriftfeld mit Allgemeintoleranz, Bemaßung) */
export function demoDrawingSvg(): string {
  const dim = (x1: number, y1: number, x2: number, y2: number, t: string, tx: number, ty: number, rot = 0) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1d4ed8" stroke-width="1" marker-start="url(#a)" marker-end="url(#a)"/><text x="${tx}" y="${ty}" font-size="13" fill="#1d4ed8" text-anchor="middle"${rot ? ` transform="rotate(${rot} ${tx} ${ty})"` : ''}>${t}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 560" font-family="Arial, sans-serif">
<defs><marker id="a" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10z" fill="#1d4ed8"/></marker></defs>
<rect width="900" height="560" fill="#fff"/><rect x="8" y="8" width="884" height="544" fill="none" stroke="#111" stroke-width="2"/>
<text x="24" y="36" font-size="14" font-weight="bold">Vorderansicht</text><text x="600" y="36" font-size="14" font-weight="bold">Seitenansicht</text>
<rect x="100" y="100" width="400" height="200" rx="10" fill="#f8fafc" stroke="#111" stroke-width="2"/>
<circle cx="150" cy="150" r="16" fill="#fff" stroke="#111" stroke-width="2"/><circle cx="450" cy="150" r="16" fill="#fff" stroke="#111" stroke-width="2"/>
<circle cx="300" cy="170" r="20" fill="#fff" stroke="#111" stroke-width="2"/><rect x="290" y="235" width="21" height="65" fill="#fff" stroke="#111" stroke-width="2"/>
${dim(100, 340, 500, 340, '80', 300, 334)}${dim(60, 100, 60, 300, '40', 52, 200, -90)}${dim(150, 75, 450, 75, '60 ±0,1', 300, 69)}
${dim(118, 100, 118, 150, '10', 110, 128, -90)}<text x="172" y="128" font-size="13" fill="#1d4ed8">Ø6,5 +0,2/0</text>
<text x="326" y="166" font-size="13" fill="#1d4ed8">Ø8 H7</text><text x="318" y="282" font-size="13" fill="#1d4ed8">4,2</text>
<text x="470" y="292" font-size="13" fill="#1d4ed8">R2</text><path d="M500 300 L480 285" stroke="#1d4ed8"/>
<path d="M640 100 L640 300 L715 300 L715 285 L655 285 L655 100 Z" fill="#f8fafc" stroke="#111" stroke-width="2"/>
${dim(640, 80, 655, 80, '3 0/−0,1', 648, 72)}${dim(640, 330, 715, 330, '15', 678, 324)}<text x="668" y="270" font-size="13" fill="#1d4ed8">90°</text>
<g transform="translate(470 400)"><rect width="410" height="140" fill="#fff" stroke="#111" stroke-width="1.5"/>
<line x1="0" y1="35" x2="410" y2="35" stroke="#111"/><line x1="0" y1="70" x2="410" y2="70" stroke="#111"/><line x1="0" y1="105" x2="410" y2="105" stroke="#111"/><line x1="200" y1="0" x2="200" y2="140" stroke="#111"/>
<text x="8" y="23" font-size="13">Benennung: Motorhalter MH-1</text><text x="208" y="23" font-size="13">Zeichnungsnr.: Z-200512</text>
<text x="8" y="58" font-size="13">Werkstoff: GD-ZnAl4Cu1</text><text x="208" y="58" font-size="13">Index: C</text>
<text x="8" y="93" font-size="13" font-weight="bold">Allgemeintoleranz ISO 2768-mK</text><text x="208" y="93" font-size="13">Maßstab 5:1</text>
<text x="8" y="128" font-size="12">DEMO – keine echte Zeichnung</text><text x="208" y="128" font-size="12">Maße in mm</text></g>
</svg>`;
}

/** Demo-Zeichnung als PNG (im Browser gerendert) – SVG nimmt der Datei-Speicher bewusst nicht an */
export async function demoDrawingPng(): Promise<Blob> {
  const W = 1800, H = 1120;
  const svg = demoDrawingSvg().replace('<svg ', `<svg width="${W}" height="${H}" `);   // feste Größe: sonst zeichnet Firefox nichts
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    c.getContext('2d')!.drawImage(img, 0, 0, W, H);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Demo-Zeichnung konnte nicht erzeugt werden.'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
