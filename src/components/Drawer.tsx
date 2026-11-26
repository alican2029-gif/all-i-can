// Slide-Over von rechts (Escape, Fokus bleibt im Panel, Schließen-Knopf) – genutzt von Schulungen und Prozesslandkarte.
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LuX } from 'react-icons/lu';

export function Drawer({ label, onClose, children, testId }: { label: string; onClose: () => void; children: ReactNode; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // onClose kommt oft als neue Funktion je Rendern – über eine Referenz, damit der Fokus beim Speichern nicht springt
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (ev: KeyboardEvent) => {
      // Ein offener Dialog über dem Panel bekommt Escape zuerst
      if (ev.key === 'Escape' && ![...document.querySelectorAll('[role=dialog]')].some((d) => d !== ref.current)) { ev.stopPropagation(); close.current(); }
      if (ev.key === 'Tab' && ref.current && ref.current.contains(document.activeElement)) {
        const f = [...ref.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])')];
        if (!f.length) return;
        if (ev.shiftKey && document.activeElement === f[0]) { ev.preventDefault(); f[f.length - 1].focus(); } else if (!ev.shiftKey && document.activeElement === f[f.length - 1]) { ev.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); prev?.focus?.(); };
  }, []);
  // Portal an <body>: sonst liegt die Kopfzeile der App (eigener Stapelkontext) über dem Panel
  return createPortal(
    <div className="no-print fixed inset-0 z-[55] flex justify-end" role="presentation">
      <button type="button" aria-label="Schließen" className="absolute inset-0 bg-slate-900/40" onClick={onClose} tabIndex={-1} />
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} className="relative flex h-full w-full max-w-2xl flex-col overflow-y-auto bg-white shadow-2xl outline-none" data-testid={testId}>
        <button type="button" onClick={onClose} aria-label="Schließen" className="absolute right-3 top-3 z-10 rounded-full bg-white/90 p-2 text-slate-700 shadow-sm hover:bg-white"><LuX className="text-xl" aria-hidden /></button>
        {children}
      </div>
    </div>,
    document.body,
  );
}
