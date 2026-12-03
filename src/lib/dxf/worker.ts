// Web Worker: DXF lesen, ohne die Oberfläche zu blockieren (große Scans aus der Messmaschine)
import { parseDxf, type ParseOptions } from './parse.ts';

self.onmessage = (e: MessageEvent<{ id: number; text: string; opt: ParseOptions }>) => {
  const { id, text, opt } = e.data;
  try { (self as unknown as Worker).postMessage({ id, doc: parseDxf(text, opt) }); }
  catch (err) { (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) }); }
};
