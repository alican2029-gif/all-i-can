import { useSyncExternalStore, type ReactNode } from 'react';

const subscribe = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};
const snap = () => window.location.hash.replace(/^#/, '') || '/';

export function useRoute() {
  const path = useSyncExternalStore(subscribe, snap, () => '/');
  const parts = path.split('/').filter(Boolean);
  return { path, parts };
}

/** Aktueller Pfad außerhalb von React (z. B. nach der Anmeldung) */
export const getRoute = () => { const path = snap(); return { path, parts: path.split('/').filter(Boolean) }; };

export const go = (p: string) => {
  if (window.location.hash.replace(/^#/, '') === p) window.dispatchEvent(new Event('hashchange'));
  else window.location.hash = '#' + p;
  window.scrollTo({ top: 0 });
};

export function Link({ to, children, className, title, ...rest }: { to: string; children: ReactNode; className?: string; title?: string; [data: `data-${string}`]: string | undefined }) {
  return <a href={'#' + to} className={className} title={title} {...rest}>{children}</a>;
}
