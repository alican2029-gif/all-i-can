// 3D-Modelle laden (AP 2l): STL im Hauptthread (schnell, eigener Leser), STEP in /occt-worker.js (OpenCascade-WASM). Zwischenspeicher je Datei.
import { getFile } from '../fileStore';
import { fromOcct, parseStl, type Mesh, type OcctResult } from './mesh';

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { ok: (r: OcctResult) => void; fail: (e: Error) => void }>();
function occtWorker(): Worker {
  if (worker) return worker;
  worker = new Worker('/occt-worker.js');
  worker.onmessage = (e: MessageEvent<{ id: number; result?: OcctResult; error?: string }>) => {
    const w = waiting.get(e.data.id); if (!w) return;
    waiting.delete(e.data.id);
    if (e.data.result) w.ok(e.data.result); else w.fail(new Error(e.data.error ?? 'STEP nicht lesbar'));
  };
  worker.onerror = () => { for (const w of waiting.values()) w.fail(new Error('Der STEP-Leser konnte nicht gestartet werden.')); waiting.clear(); worker = null; };
  return worker;
}
function readStep(buf: ArrayBuffer): Promise<Mesh> {
  return new Promise((ok, fail) => {
    const id = ++seq;
    waiting.set(id, { ok: (r) => { try { ok(fromOcct(r)); } catch (e) { fail(e as Error); } }, fail });
    occtWorker().postMessage({ id, buffer: buf }, [buf]);
  });
}
/** Datei lesen (wirft bei unlesbarer Datei) */
export async function readModel(blob: Blob, format: 'stl' | 'step'): Promise<Mesh> {
  const buf = await blob.arrayBuffer();
  return format === 'stl' ? parseStl(buf) : readStep(buf);
}
const cache = new Map<string, Promise<Mesh>>();
export function loadModel(fileId: string, format: 'stl' | 'step'): Promise<Mesh> {
  let p = cache.get(fileId);
  if (!p) {
    p = getFile(fileId).then((b) => { if (!b) throw new Error('Datei ist auf diesem Gerät nicht verfügbar und konnte nicht geladen werden.'); return readModel(b, format); });
    p.catch(() => cache.delete(fileId));
    cache.set(fileId, p);
  }
  return p;
}
