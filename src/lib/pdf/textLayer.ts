// Textschicht einer PDF lesen (Paket 3.1): pdf.js im Browser, seitenweise, mit Zeitgrenze. Kein OCR, kein Server, kein externer Dienst.
// Das Ergebnis (Status, Seitentexte) berechnet docTextLogic.ts; hier steht nur die Anbindung an pdf.js.
import { MAX_CHARS, MAX_PAGES_READ, MAX_PAGES_TOTAL, READ_TIMEOUT_MS, buildDocText, normalizeLines, pageLines, protectedResult, tooBigResult, type DocTextResult, type RawItem } from '../docTextLogic';
import { openPdf } from './pdf';

export class TextReadError extends Error {
  constructor(public code: 'timeout' | 'broken', message: string) { super(message); }
}

/** PDF-Bytes → Ergebnis. Kennwort → Status „geschuetzt“. Defekt/Zeitüberschreitung → TextReadError (nichts wird gespeichert, neuer Versuch möglich). */
export async function readPdfText(data: Uint8Array): Promise<DocTextResult> {
  let file;
  try { file = await openPdf(data); }
  catch (e) {
    if ((e as { code?: string }).code === 'password') return protectedResult();
    throw new TextReadError('broken', 'Die PDF-Datei ist nicht lesbar.');
  }
  const total = file.pages;
  if (total > MAX_PAGES_TOTAL) { void file.doc.loadingTask.destroy(); return tooBigResult(total); }
  let cancelled = false, timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => { timer = setTimeout(() => { cancelled = true; rej(new TextReadError('timeout', 'Zeitüberschreitung beim Lesen der PDF.')); }, READ_TIMEOUT_MS); });
  const work = async (): Promise<DocTextResult> => {
    const texts: string[] = [];
    let chars = 0;
    for (let n = 1; n <= Math.min(total, MAX_PAGES_READ); n++) {
      if (cancelled) break;
      const page = await file.doc.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const items: RawItem[] = [];
      for (const x of tc.items) {
        if (!('str' in x) || !x.str || !Array.isArray(x.transform)) continue;
        const [px, py] = vp.convertToViewportPoint(x.transform[4], x.transform[5]);
        items.push({ str: x.str, x: px, y: py, w: x.width, h: x.height || Math.hypot(x.transform[2], x.transform[3]) });
      }
      page.cleanup();
      const text = normalizeLines(pageLines(items));
      texts.push(text);
      chars += text.length;
      if (chars > MAX_CHARS) break;   // Limit erreicht: buildDocText kürzt ehrlich, weiter lesen wäre Verschwendung
    }
    return buildDocText(texts, total);
  };
  try { return await Promise.race([work(), timeout]); }
  catch (e) { if (e instanceof TextReadError) throw e; throw new TextReadError('broken', 'Die PDF-Datei ist nicht lesbar.'); }
  finally { clearTimeout(timer); void file.doc.loadingTask.destroy(); }
}
