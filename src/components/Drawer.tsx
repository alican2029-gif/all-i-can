// Slide-Over von rechts (Escape, Fokus bleibt im Panel, Schließen-Knopf) – genutzt von Schulungen und Prozesslandkarte.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LuX } from 'react-icons/lu';
import { cx } from '../lib/util';

/** `panel`: ruhiges Seitenpanel – am Handy vollbreit (Sheet), ab Tablet schmal rechts, ohne Abdunkeln; die Seite dahinter bleibt bedienbar. */
export function Drawer({ label, onClose, children, testId, panel = false }: { label: string; onClose: () => void; children: ReactNode; testId?: string; panel?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // Seitenpanel ab Tablet: unterhalb eines sichtbaren Verbindungs-/Erneut-senden-Banners beginnen, damit dessen Knöpfe frei bleiben
  const [top, setTop] = useState(0);
  useEffect(() => {
    if (!panel) return;
    const b = document.querySelector('[data-testid=connection-banner]');
    if (b) setTop(Math.max(0, Math.round(b.getBoundingClientRect().bottom)));
  }, [panel]);
  // onClose kommt oft als neue Funktion je Rendern – über eine Referenz, damit der Fokus beim Speichern nicht springt
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (ev: KeyboardEvent) => {
      // Ein offener Dialog über dem Panel bekommt Escape zuerst
      if (ev.key === 'Escape' && ![...document.querySelectorAll('[role=dialog]')].some((d) => d !== ref.current)) { ev.stopPropagation(); close.current(); }
      if (ev.key === 'Tab' && ref.current && ref.current.contains(document.activeElement) && !(panel && window.matchMedia('(min-width: 768px)').matches)) {
        const f = [...ref.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])')];
        if (!f.length) return;
        if (ev.shiftKey && document.activeElement === f[0]) { ev.preventDefault(); f[f.length - 1].focus(); } else if (!ev.shiftKey && document.activeElement === f[f.length - 1]) { ev.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); prev?.focus?.(); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // Portal an <body>: sonst liegt die Kopfzeile der App (eigener Stapelkontext) über dem Panel
  return createPortal(
    <div className={cx('no-print fixed inset-0 z-[55] flex justify-end', panel && 'md:pointer-events-none')} role="presentation">
      <button type="button" aria-label="Schließen" className={cx('absolute inset-0 bg-slate-900/40', panel && 'md:hidden')} onClick={onClose} tabIndex={-1} />
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal={panel ? undefined : 'true'} aria-label={label} className={cx('relative flex h-full w-full flex-col overflow-y-auto bg-white shadow-2xl outline-none', panel ? 'md:pointer-events-auto md:max-w-md md:border-l md:border-black/10 md:mt-[var(--drawer-top)] md:h-[calc(100%-var(--drawer-top))]' : 'max-w-2xl')} style={panel ? ({ '--drawer-top': `${top}px` } as React.CSSProperties) : undefined} data-testid={testId}>
        <button type="button" onClick={onClose} aria-label="Schließen" className="absolute right-2 top-2 z-10 flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow-sm hover:bg-white"><LuX className="text-xl" aria-hidden /></button>
        {children}
      </div>
    </div>,
    document.body,
  );
}
