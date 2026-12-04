// Demo-PDF (AP 2i, fiktiv, Muster Fertigung GmbH): Halteplatte Motorhalter MH-1 wie die Demo-DXF, als zweiseitige PDF-Zeichnung
// mit echten Textmaßen (Helvetica, WinAnsi: Ø ± ° sind enthalten), senkrechtem Maßtext und Schriftfeld. Ohne Bibliothek erzeugt,
// damit „Demo-PDF laden“ und die Tests ohne Fremddatei auskommen.
export const DEMO_PDF_NAME = 'Demo ZN-MH1-100 Motorhalter MH-1 (Zeichnung).pdf';

const MM = 72 / 25.4;
/** Inhaltsstrom-Baustein: Text (rot in Grad), Linie, Rechteck, Kreis */
class Page {
  ops: string[] = ['0.15 0.2 0.3 RG 0.15 0.2 0.3 rg 0.8 w 1 J 1 j'];
  text(x: number, y: number, s: string, size = 9, rot = 0) {
    const r = (rot * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r);
    this.ops.push(`BT /F1 ${size} Tf ${f(c)} ${f(sn)} ${f(-sn)} ${f(c)} ${f(x)} ${f(y)} Tm (${esc(s)}) Tj ET`);
  }
  line(x1: number, y1: number, x2: number, y2: number, w = 0.8) { this.ops.push(`${f(w)} w ${f(x1)} ${f(y1)} m ${f(x2)} ${f(y2)} l S`); }
  rect(x: number, y: number, w: number, h: number, lw = 0.8) { this.ops.push(`${f(lw)} w ${f(x)} ${f(y)} ${f(w)} ${f(h)} re S`); }
  circle(cx: number, cy: number, r: number, lw = 1.2) {
    const k = 0.5523 * r;
    this.ops.push(`${f(lw)} w ${f(cx + r)} ${f(cy)} m ${f(cx + r)} ${f(cy + k)} ${f(cx + k)} ${f(cy + r)} ${f(cx)} ${f(cy + r)} c ${f(cx - k)} ${f(cy + r)} ${f(cx - r)} ${f(cy + k)} ${f(cx - r)} ${f(cy)} c ${f(cx - r)} ${f(cy - k)} ${f(cx - k)} ${f(cy - r)} ${f(cx)} ${f(cy - r)} c ${f(cx + k)} ${f(cy - r)} ${f(cx + r)} ${f(cy - k)} ${f(cx + r)} ${f(cy)} c S`);
  }
  arrowDim(x1: number, y1: number, x2: number, y2: number) { this.line(x1, y1, x2, y2, 0.4); }
}
const f = (v: number) => String(Math.round(v * 100) / 100);
/** PDF-Zeichenkette in WinAnsi (Latin-1-Teil) mit Escapes */
const esc = (s: string) => s.replace(/[\\()]/g, (m) => `\\${m}`);

function sheet(p: Page, title: string, page: number) {
  const W = 842, H = 595;
  p.rect(20, 20, W - 40, H - 40, 1.2);
  // Schriftfeld
  const x = W - 20 - 300, y = 20;
  p.rect(x, y, 300, 90, 1);
  for (const yy of [42, 64]) p.line(x, y + yy, x + 300, y + yy, 0.5);
  p.line(x + 150, y, x + 150, y + 90, 0.5);
  p.text(x + 6, y + 72, 'Muster Fertigung GmbH (fiktiv)', 9);
  p.text(x + 156, y + 72, title, 9);
  p.text(x + 6, y + 50, 'Zeichnungsnr.: ZN-MH1-100', 8);
  p.text(x + 156, y + 50, 'Index: C', 8);
  p.text(x + 6, y + 28, 'Werkstoff: S235JR', 8);
  p.text(x + 156, y + 28, 'Allgemeintoleranz ISO 2768-m', 8);
  p.text(x + 6, y + 8, 'Maßstab 1:1 · 04.12.2026', 8);
  p.text(x + 156, y + 8, `Blatt ${page} von 2`, 8);
}

function page1(): string {
  const p = new Page();
  sheet(p, 'Halteplatte Motorhalter MH-1', 1);
  // Platte 80 × 50 mm im Maßstab 2:1 → Punkte
  const s = 2 * MM, ox = 140, oy = 200;
  const X = (v: number) => ox + v * s, Y = (v: number) => oy + v * s;
  p.ops.push(`1.4 w ${f(X(5))} ${f(Y(0))} m ${f(X(75))} ${f(Y(0))} l ${f(X(80))} ${f(Y(5))} l ${f(X(80))} ${f(Y(40))} l ${f(X(70))} ${f(Y(50))} l ${f(X(5))} ${f(Y(50))} l ${f(X(0))} ${f(Y(45))} l ${f(X(0))} ${f(Y(5))} l h S`);
  p.circle(X(15), Y(15), 4 * s); p.circle(X(65), Y(15), 4 * s); p.circle(X(40), Y(32), 6 * s);
  // Maße
  p.arrowDim(X(0), Y(-12), X(80), Y(-12)); p.text(X(36), Y(-10.5), '80 ±0,2');
  p.arrowDim(X(-12), Y(0), X(-12), Y(50)); p.text(X(-13.5), Y(21), '50', 9, 90);
  p.arrowDim(X(15), Y(-5), X(65), Y(-5)); p.text(X(36), Y(-3.8), '50 ±0,1');
  p.line(X(15) + 4 * s, Y(15) + 4 * s, X(24), Y(26), 0.4); p.text(X(24.5), Y(26.5), 'Ø8 H7');
  p.line(X(40) + 6 * s, Y(32) + 6 * s, X(52), Y(44), 0.4); p.text(X(52.5), Y(44.5), 'Ø12 ±0,05');
  p.text(X(81), Y(46), '10 x 45°');
  p.text(X(-6), Y(-4), 'R5');
  p.text(140, 520, 'Vorderansicht (2:1)', 10);
  return p.ops.join('\n');
}
function page2(): string {
  const p = new Page();
  sheet(p, 'Halteplatte – Detail A', 2);
  const s = 4 * MM, ox = 200, oy = 220;
  p.rect(ox, oy, 30 * s, 6 * s, 1.4);
  p.line(ox + 10 * s, oy, ox + 10 * s, oy + 6 * s, 0.4); p.line(ox + 18 * s, oy, ox + 18 * s, oy + 6 * s, 0.4);
  p.arrowDim(ox, oy - 14, ox + 30 * s, oy - 14); p.text(ox + 12 * s, oy - 12, '30');
  p.arrowDim(ox + 30 * s + 14, oy, ox + 30 * s + 14, oy + 6 * s); p.text(ox + 30 * s + 12, oy + 1.5 * s, '6 -0,1/-0,3', 9, 90);
  p.text(ox + 10 * s, oy + 6 * s + 8, 'Ø8 H7');
  p.text(140, 520, 'Detail A – Schnitt durch Bohrung (4:1)', 10);
  return p.ops.join('\n');
}

/** Zweiseitige PDF (A4 quer) als Bytes */
export function demoPdf(): Uint8Array {
  const pages = [page1(), page2()];
  const objs: string[] = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  pages.forEach((c, i) => {
    const pn = 4 + i * 2, cn = pn + 1;
    objs[pn] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ${cn} 0 R >>`;
    objs[cn] = `<< /Length ${latin1(c).length} >>\nstream\n${c}\nendstream`;
  });
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offs: number[] = [];
  for (let i = 1; i < objs.length; i++) { offs[i] = latin1(out).length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = latin1(out).length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offs.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info << /Title (Demo Halteplatte MH-1 - fiktiv) /Producer (ALL I CAN) >> >>\nstartxref\n${xref}\n%%EOF\n`;
  return latin1(out);
}
/** Zeichen bis U+00FF als ein Byte (WinAnsi stimmt hier mit Latin-1 überein) */
function latin1(s: string): Uint8Array {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
  return b;
}
