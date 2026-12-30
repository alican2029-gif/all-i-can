'use client';
// Nachgeladene Werkzeuge: ruhiger Ladezustand, bei fehlendem Chunk eine verständliche Meldung mit „Erneut versuchen“.
// Hat das Gerät das Modul einmal geladen (oder im Leerlauf vorab), öffnet es auch ohne Netz.
import { useEffect, useState, type ComponentType } from 'react';
import { Btn } from './ui';
import { CHUNK_ERROR_TEXT, CHUNK_ERROR_TITLE, createModuleLoader, shouldPrefetch } from '../lib/lazyModuleLogic';

const all: { get: () => Promise<unknown> }[] = [];

export function lazyModule<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  const loader = createModuleLoader(load);
  all.push(loader);
  return function LazyModule(props: P) {
    const [C, setC] = useState<ComponentType<P> | null>(() => loader.cached());
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
      if (loader.cached()) { setC(() => loader.cached()); return; }
      let on = true;
      setFailed(false);
      loader.get().then((c) => { if (on) setC(() => c); }, () => { if (on) setFailed(true); });
      return () => { on = false; };
    }, [attempt]);
    if (C) return <C {...props} />;
    if (failed) {
      return (
        <div role="alert" data-testid="chunk-error" className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-slate-900">{CHUNK_ERROR_TITLE}</h1>
          <p className="mt-2 text-sm text-slate-700">{CHUNK_ERROR_TEXT}</p>
          <div className="mt-4 flex justify-center"><Btn onClick={() => setAttempt(attempt + 1)}>Erneut versuchen</Btn></div>
        </div>
      );
    }
    return <div role="status" aria-live="polite" data-testid="chunk-loading" className="p-6 text-center text-sm text-slate-600">Wird geladen …</div>;
  };
}

/** Im Leerlauf nach dem Start alle nachladbaren Werkzeuge holen (nicht bei Datensparmodus/2G): spätere Aufrufe im Funkloch laufen aus dem Speicher des Geräts */
export function prefetchLazyModules() {
  if (typeof window === 'undefined') return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (!shouldPrefetch(conn, navigator.onLine)) return;
  const run = () => { all.reduce((p, l) => p.then(() => l.get().then(() => undefined, () => undefined)), Promise.resolve()); };
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(run, { timeout: 15000 }); else setTimeout(run, 8000);
}
