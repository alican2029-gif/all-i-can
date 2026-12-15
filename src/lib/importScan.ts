// Datei-Import (Phase D, 6a-2 / D7b): Fotos und Scan-PDFs im Browser zu kleinen JPEGs machen und über die KI als Text
// abschreiben lassen. Das Ergebnis ist nur Text für die bearbeitbare Vorschau des Datei-Imports – nie ein fertiger Entwurf.
// Neu gezeichnete Bilder enthalten keine Metadaten (Aufnahmeort, Kamera, Autor); PDF-Anmerkungen werden nicht gezeichnet.
import { AI_SHORT, aiMode, remoteAi, type AiMode } from './aiBackend';
import { SCAN_MAX_CHARS, SCAN_MAX_PAGES } from './aiProxyLogic';
import { ImportError } from './importLogic';
import { redactScanAnswer } from './scanRedact';
import { loadPage, openPdf } from './pdf/pdf';

export const SCAN_MAX_PX = 1600;
export const SCAN_QUALITY = 0.8;
/** Größte Ausgangsdatei (wird ja verkleinert); Handy-Fotos sind oft 5–12 MB */
export const SCAN_FILE_MAX_BYTES = 20 * 1024 * 1024;
export const IMAGE_ACCEPT = '.jpg,.jpeg,.png,.webp';
export const isImageName = (name: string) => /\.(jpe?g|png|webp)$/i.test(name);

export interface ScanPage { id: string; label: string; /** JPEG als data:-URL (Vorschau und Versand) */ url: string }
/** Base64 ohne data:-Vorspann, wie es der Server erwartet */
export const scanData = (p: ScanPage) => p.url.slice(p.url.indexOf(',') + 1);
export const scanChars = (pages: ScanPage[]) => pages.reduce((n, p) => n + scanData(p).length, 0);
export const scanTooBig = (pages: ScanPage[]) => scanChars(pages) > SCAN_MAX_CHARS;
export const SCAN_NO_AI = 'Fotos und Scans lassen sich nur mit KI auslesen (Simulationsmodus sendet nichts). In der Verwaltung n8n oder ein lokales Vision-Modell einstellen – oder den Entwurf von Hand anlegen.';

const fit = (w: number, h: number) => { const k = Math.min(1, SCAN_MAX_PX / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))] as const; };
const jpeg = (c: HTMLCanvasElement) => c.toDataURL('image/jpeg', SCAN_QUALITY);

/** Foto → ein JPEG mit höchstens 1.600 Bildpunkten an der langen Seite (weißer Hintergrund bei Transparenz) */
export async function scanFromImage(file: File, id = 'bild'): Promise<ScanPage> {
  if (/\.hei[cf]$/i.test(file.name) || /hei[cf]/i.test(file.type)) throw new ImportError('HEIC-Fotos werden nicht gelesen. Bitte als JPG speichern oder in den Kameraeinstellungen „Kompatibel“ wählen.');
  if (!isImageName(file.name)) throw new ImportError('Bitte ein Foto im Format JPG, PNG oder WebP wählen.');
  if (!file.size) throw new ImportError('Die Datei ist leer.');
  if (file.size > SCAN_FILE_MAX_BYTES) throw new ImportError('Das Bild ist größer als 20 MB.');
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { throw new ImportError('Das Bild ist beschädigt oder kein gültiges Foto.'); }
  const [w, h] = fit(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return { id, label: 'Foto', url: jpeg(c) };
}

/** Seiten einer PDF → JPEGs (ohne Anmerkungen und Formularfelder). `pages` sind Seitennummern ab 1. */
export async function scanFromPdf(bytes: Uint8Array, pages: number[]): Promise<ScanPage[]> {
  let file;
  try { file = await openPdf(bytes.slice()); } catch (e) { throw new ImportError((e as Error).message); }
  const out: ScanPage[] = [];
  for (const n of pages.slice(0, SCAN_MAX_PAGES)) {
    if (n < 1 || n > file.pages) continue;
    const pg = await loadPage(file, n);
    const q = Math.min(4, SCAN_MAX_PX / Math.max(pg.w, pg.h));
    const vp = pg.page.getViewport({ scale: q });
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
    try { await pg.page.render({ canvas: c, viewport: vp, background: '#ffffff', annotationMode: 0 }).promise; }
    catch { throw new ImportError(`Seite ${n} der PDF konnte nicht gezeichnet werden.`); }
    out.push({ id: `seite-${n}`, label: `Seite ${n}`, url: jpeg(c) });
  }
  if (!out.length) throw new ImportError('Die PDF enthält keine lesbaren Seiten.');
  return out;
}

export interface ScanResult { text: string; mode: AiMode }
/** Bilder von der KI abschreiben lassen. Ohne KI gibt es keinen Ersatz: klare Meldung statt Fehler. */
export async function aiScanText(pages: ScanPage[]): Promise<ScanResult> {
  const mode = aiMode();
  if (mode === 'sim') throw new ImportError(SCAN_NO_AI);
  if (!pages.length || pages.length > SCAN_MAX_PAGES) throw new ImportError(`Bitte 1 bis ${SCAN_MAX_PAGES} Seiten auswählen.`);
  if (scanTooBig(pages)) throw new ImportError('Die Bilder sind zusammen zu groß. Bitte weniger Seiten auswählen.');
  try {
    const data = await remoteAi({ app: 'ALL I CAN – QM & QS Suite', version: 1, language: 'de', action: 'import_scan', images: pages.map(scanData) }, 100000);
    const text = redactScanAnswer(data).text;   // auch hier schwärzen: gilt für jeden Anbieter
    if (!text) throw new Error('Auf den Bildern wurde kein Text erkannt.');
    return { text, mode };
  } catch (e) {
    const m = (e as Error).message;
    throw new ImportError(/Bilder lesen|Vision|erkannt/.test(m) ? m : `${AI_SHORT[mode]} konnte die Bilder nicht auslesen (${m}).`);
  }
}
