// Aufteilung der QR-Etiketten (reine Logik, Maße in mm, Schrift in pt): QR-Code höchstens halb so breit wie der Inhalt, Schriftgrößen so,
// dass Nummer und Markenname in eine Zeile passen und im Gerätenamen kein Wort abgeschnitten wird.
const MM_PER_PT = 25.4 / 72;

/** Geschätzte Zeichenbreite in em (fette Systemschrift, bewusst etwas großzügig) */
const charEm = (c: string) => (/[mwMW@%–…]/.test(c) ? 0.92 : /[A-ZÄÖÜ]/.test(c) ? 0.72 : /[ilj.,:;|!'·()/ ]/.test(c) ? 0.34 : /[ftr-]/.test(c) ? 0.44 : 0.62);
export const textEm = (t: string) => [...t].reduce((x, c) => x + charEm(c), 0);

/** Größte Schrift bis `base`, bei der `em` Zeichenbreiten in `widthMm` passen; nie kleiner als `min` */
export const fitPt = (em: number, widthMm: number, base: number, min: number) => Math.max(Math.min(min, base), Math.min(base, em > 0 ? widthMm / (em * MM_PER_PT) : base));

/** Breitestes Stück ohne Umbruchstelle (Leerzeichen, Bindestrich) */
export const longestWordEm = (name: string) => Math.max(0, ...name.split(/\s+|(?<=-)/).map(textEm));

export interface LabelLayout { pad: number; qr: number; text: number; k: number; nrPt: number; namePt: number }
export function labelLayout(w: number, h: number, nr: string, name: string): LabelLayout {
  const pad = Math.max(1.5, h * 0.06);
  const inner = w - 3 * pad;                      // zwei Ränder und der Abstand zwischen Code und Text
  const qr = Math.min(h - 2 * pad, inner / 2);
  const text = inner - qr;
  const k = h / 30;                               // Schriftgröße relativ zu 30 mm Höhe
  return {
    pad, qr, text, k,
    nrPt: fitPt([...nr].length * 0.62, text, 12.5 * k, 5),   // Festbreitenschrift
    namePt: fitPt(longestWordEm(name), text, 6.4 * k, 5),
  };
}
