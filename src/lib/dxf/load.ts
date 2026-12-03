// DXF aus dem Datei-Speicher laden und lesen (Web Worker, sonst direkt) – mit Zwischenspeicher je Datei und Einheit.
import { getFile } from '../fileStore';
import { parseDxf, type DxfDoc, type DxfUnits, type ParseOptions } from './parse.ts';

export const isDxf = (f: { name: string; mime?: string } | null | undefined) => !!f && (/\.dxf$/i.test(f.name) || /dxf/i.test(f.mime ?? ''));
export const DXF_MIME = 'image/vnd.dxf';

let worker: Worker | null | undefined;
let seq = 0;
const waiting = new Map<number, { ok: (d: DxfDoc) => void; fail: (e: Error) => void }>();
function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; doc?: DxfDoc; error?: string }>) => {
      const w = waiting.get(e.data.id); if (!w) return;
      waiting.delete(e.data.id);
      if (e.data.doc) w.ok(e.data.doc); else w.fail(new Error(e.data.error ?? 'DXF nicht lesbar'));
    };
    worker.onerror = () => { worker = null; };
  } catch { worker = null; }
  return worker;
}
export function parseText(text: string, opt: ParseOptions = {}): Promise<DxfDoc> {
  const w = getWorker();
  if (!w || text.length < 200_000) {
    try { return Promise.resolve(parseDxf(text, opt)); } catch (e) { return Promise.reject(e); }
  }
  return new Promise((ok, fail) => { const id = ++seq; waiting.set(id, { ok, fail }); w.postMessage({ id, text, opt }); });
}

const cache = new Map<string, Promise<DxfDoc>>();
/** Datei (Schlüssel im Datei-Speicher) lesen; units nur, wenn die Datei keine Einheit nennt bzw. ausdrücklich überschrieben */
export function loadDxf(fileId: string, units?: DxfUnits, force = false): Promise<DxfDoc> {
  const key = `${fileId}|${units ?? ''}|${force ? 1 : 0}`;
  let p = cache.get(key);
  if (!p) {
    p = getFile(fileId).then(async (b) => {
      if (!b) throw new Error('Datei ist auf diesem Gerät nicht verfügbar und konnte nicht geladen werden.');
      return parseText(await b.text(), { units, forceUnits: force });
    });
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}
/** Datei vor dem Speichern prüfen (ist es eine lesbare DXF, welche Einheit?) */
export async function inspectDxf(blob: Blob): Promise<DxfDoc> { return parseText(await blob.text()); }
