// Logo für das Erscheinungsbild im Browser aufbereiten (7b): Typ aus den Bytes (nicht aus Name oder Browser-Angabe), neu zeichnen auf höchstens
// 512 Bildpunkte – dabei fallen Metadaten (EXIF, Ort, Kamera) weg –, höchstens 200 KB, danach dieselbe Prüfung wie am Server.
import { LOGO_MAX_BYTES, LOGO_TARGET_PIXELS, logoBytesError, sniffMime, type LogoMime } from './brandingLogic';

export interface PreparedLogo { mime: LogoMime; data: string; bytes: number; width: number; height: number; scaled: boolean }
const FILE_MAX = 10 * 1024 * 1024;

const toBase64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const toBlob = (c: HTMLCanvasElement, mime: string, q?: number) => new Promise<Blob | null>((res) => c.toBlob(res, mime, q));

export async function prepareLogo(file: File): Promise<PreparedLogo> {
  if (file.size > FILE_MAX) throw new Error('Die Datei ist größer als 10 MB.');
  const src = new Uint8Array(await file.arrayBuffer());
  const mime = sniffMime(src);
  if (!mime) throw new Error('Nur PNG oder JPEG sind erlaubt (SVG, GIF, WebP und andere Formate nicht).');
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(new Blob([src], { type: mime })); } catch { throw new Error('Das Bild lässt sich nicht lesen.'); }
  const ratio = Math.min(1, LOGO_TARGET_PIXELS / Math.max(bmp.width, bmp.height));
  let w = Math.max(1, Math.round(bmp.width * ratio)), h = Math.max(1, Math.round(bmp.height * ratio));
  const scaledFirst = ratio < 1;
  for (let attempt = 0; attempt < 8; attempt++) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    if (!g) throw new Error('Das Bild lässt sich in diesem Browser nicht aufbereiten.');
    if (mime === 'image/jpeg') { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); }
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, w, h);
    const blob = await toBlob(c, mime, mime === 'image/jpeg' ? Math.max(0.5, 0.9 - attempt * 0.07) : undefined);
    if (!blob) throw new Error('Das Bild lässt sich in diesem Browser nicht aufbereiten.');
    if (blob.size <= LOGO_MAX_BYTES) {
      const out = new Uint8Array(await blob.arrayBuffer());
      const err = logoBytesError(mime, out);
      if (err) throw new Error(err);
      bmp.close?.();
      return { mime, data: toBase64(out), bytes: out.length, width: w, height: h, scaled: scaledFirst || w !== bmp.width };
    }
    w = Math.max(1, Math.round(w * 0.8)); h = Math.max(1, Math.round(h * 0.8));
  }
  bmp.close?.();
  throw new Error('Das Logo bleibt auch verkleinert über 200 KB – bitte ein einfacheres Bild wählen.');
}
