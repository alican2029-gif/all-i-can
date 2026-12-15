// Datei-Import (Phase D, 6a-2 / D7a): PDF mit Textebene im Browser lesen. Gelesen wird nur sichtbarer Seitentext –
// nie Metadaten, Kommentare, Anmerkungen oder Lesezeichen. Reiner Scan ohne Textebene → ScanPdfError.
import { IMPORT_MAX_BYTES, ImportError, PDF_MAX_PAGES, ScanPdfError, cleanImportText, pdfPagesText, type PdfPageInput, type PdfTextResult } from './importLogic';
import { loadPage, openPdf } from './pdf/pdf';

export interface PdfRead extends PdfTextResult { kind: 'pdf' }

// pdf.js übernimmt den Puffer und leert ihn – deshalb arbeiten beide Wege mit einer Kopie
export async function readPdfImport(bytes: Uint8Array): Promise<PdfRead> {
  if (!bytes.length) throw new ImportError('Die Datei ist leer.');
  if (bytes.length > IMPORT_MAX_BYTES) throw new ImportError('Die Datei ist größer als 5 MB.');
  if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') throw new ImportError('Die Datei ist keine gültige PDF-Datei.');
  let file;
  try { file = await openPdf(bytes.slice()); } catch (e) { throw new ImportError((e as Error).message); }
  const n = Math.min(file.pages, PDF_MAX_PAGES);
  const pages: PdfPageInput[] = [];
  try {
    for (let i = 1; i <= n; i++) {
      const pg = await loadPage(file, i);
      pages.push({ n: i, w: pg.w, h: pg.h, lines: pg.groups.map((g) => ({ text: g.text, x: g.at[0], y: g.at[1], h: g.h })) });
    }
  } catch { throw new ImportError('Die PDF-Datei ist nicht lesbar.'); }
  const r = pdfPagesText(pages, file.pages);
  r.text = cleanImportText(r.text);
  if (!r.text) {
    const e = new ScanPdfError('Diese PDF enthält keine auslesbare Textebene (vermutlich ein Scan oder ein Foto als PDF). Sie lässt sich nur als Bild auswerten.');
    e.pages = file.pages;
    throw e;
  }
  return { ...r, kind: 'pdf' };
}
