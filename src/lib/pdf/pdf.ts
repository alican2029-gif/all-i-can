// PDF-Zeichnungen (AP 2i): pdf.js nur bei Bedarf laden (Legacy-Build – läuft auch auf älteren Tablets), Schriften, CMaps und
// WASM-Decoder vom eigenen Server (public/vendor, scripts/copy-vendor.mjs) – kein CDN. Seiten mit Textzeilen in Welt-Punkten.
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Mat } from '../dxf/geom';
import { getFile } from '../fileStore';
import { textGroups, type PdfTextGroup, type PdfTextItem } from './text';

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let lib: Promise<PdfJs> | null = null;
function pdfjs(): Promise<PdfJs> {
  if (!lib) {
    lib = import('pdfjs-dist/legacy/build/pdf.mjs').then((m) => {
      if (!m.GlobalWorkerOptions.workerPort) {
        m.GlobalWorkerOptions.workerPort = new Worker(new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url), { type: 'module' });
      }
      return m;
    });
    lib.catch(() => { lib = null; });
  }
  return lib;
}

const V = '/vendor/pdfjs/';
export interface PdfFile { doc: PDFDocumentProxy; pages: number }
const files = new Map<string, Promise<PdfFile>>();
/** PDF aus dem Datei-Speicher öffnen (einmal je Datei) */
export function loadPdf(fileId: string): Promise<PdfFile> {
  let p = files.get(fileId);
  if (!p) {
    p = (async () => {
      const blob = await getFile(fileId);
      if (!blob) throw new Error('Datei ist auf diesem Gerät nicht verfügbar und konnte nicht geladen werden.');
      return openPdf(new Uint8Array(await blob.arrayBuffer()));
    })();
    p.catch(() => files.delete(fileId));
    files.set(fileId, p);
  }
  return p;
}
/** Bytes → PDF (auch zum Prüfen vor dem Speichern) */
export async function openPdf(data: Uint8Array): Promise<PdfFile> {
  const m = await pdfjs();
  try {
    const doc = await m.getDocument({
      data, cMapUrl: `${V}cmaps/`, cMapPacked: true, standardFontDataUrl: `${V}standard_fonts/`, wasmUrl: `${V}wasm/`, iccUrl: `${V}iccs/`,
      enableXfa: false, stopAtErrors: false,
    }).promise;
    return { doc, pages: doc.numPages };
  } catch (e) {
    const n = (e as { name?: string }).name;
    const password = n === 'PasswordException';
    throw Object.assign(new Error(password ? 'Die PDF ist mit einem Kennwort geschützt.' : 'Die PDF-Datei ist nicht lesbar.'), { code: password ? 'password' : 'broken' });
  }
}

export interface PdfPage {
  page: PDFPageProxy; n: number;
  /** Seitengröße in Punkten (nach Drehung) */
  w: number; h: number;
  /** PDF-Benutzerraum → Welt (y nach oben) */
  toWorld: Mat;
  groups: PdfTextGroup[];
}
const pages = new WeakMap<PDFDocumentProxy, Map<number, Promise<PdfPage>>>();
export function loadPage(f: PdfFile, n: number): Promise<PdfPage> {
  let m = pages.get(f.doc);
  if (!m) { m = new Map(); pages.set(f.doc, m); }
  let p = m.get(n);
  if (!p) {
    p = (async () => {
      const page = await f.doc.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const t = vp.transform as Mat;               // PDF → Ansicht (y nach unten)
      const toWorld: Mat = [t[0], -t[1], t[2], -t[3], t[4], vp.height - t[5]];
      const tc = await page.getTextContent();
      const items: PdfTextItem[] = tc.items.flatMap((x) => ('str' in x ? [{ str: x.str, transform: x.transform, width: x.width }] : []));
      return { page, n, w: vp.width, h: vp.height, toWorld, groups: textGroups(items, toWorld) };
    })();
    m.set(n, p);
  }
  return p;
}

/** Seite in ein eigenes Canvas zeichnen: q = Bildpunkte je PDF-Punkt */
export async function renderPage(pg: PdfPage, q: number, signal?: { cancelled: boolean }): Promise<HTMLCanvasElement | null> {
  const vp = pg.page.getViewport({ scale: q });
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.floor(vp.width)); c.height = Math.max(1, Math.floor(vp.height));
  const task = pg.page.render({ canvas: c, viewport: vp, background: '#ffffff' });
  const poll = setInterval(() => { if (signal?.cancelled) task.cancel(); }, 50);
  try { await task.promise; return signal?.cancelled ? null : c; }
  catch { return null; }
  finally { clearInterval(poll); }
}
/** Auflösung für die Ansicht: nächste Zweierpotenz über s·dpr, höchstens ~24 Mio. Bildpunkte */
export function renderQuality(w: number, h: number, s: number, dpr: number): number {
  const want = Math.max(0.25, s * dpr);
  const cap = Math.sqrt(24e6 / Math.max(1, w * h));
  return Math.min(2 ** Math.ceil(Math.log2(want)), cap);
}
export const isPdf = (f: { name: string; mime?: string } | null | undefined) => !!f && (f.mime === 'application/pdf' || /\.pdf$/i.test(f.name));
