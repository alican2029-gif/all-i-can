// Persönliche Navigations-Einstellungen (Paket 0.3): localStorage je Nutzer-ID, sofortige Wirkung über einen kleinen Store.
// Nur Browser-lokal; kein Server, keine Datenbank. Logik und Grenzen: navPrefsLogic.ts.
import { useCallback, useSyncExternalStore } from 'react';
import { DEFAULT_NAV_PREFS, PIN_MIN_WIDTH, navPrefsKey, parseNavPrefs, serializeNavPrefs, type NavPrefs } from './navPrefsLogic';

const cache = new Map<string, NavPrefs>();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function read(uid: string | undefined): NavPrefs {
  const k = navPrefsKey(uid);
  let raw: string | null = null;
  try { raw = localStorage.getItem(k); } catch { /* privater Modus */ }
  const hit = cache.get(k);
  if (hit && serializeNavPrefs(hit) === (raw ? serializeNavPrefs(parseNavPrefs(raw)) : serializeNavPrefs(DEFAULT_NAV_PREFS))) return hit;
  const p = parseNavPrefs(raw);
  cache.set(k, p);
  return p;
}

export function setNavPrefs(uid: string | undefined, patch: Partial<NavPrefs>) {
  const next = parseNavPrefs(serializeNavPrefs({ ...read(uid), ...patch }));
  cache.set(navPrefsKey(uid), next);
  try { localStorage.setItem(navPrefsKey(uid), serializeNavPrefs(next)); } catch { /* privater Modus: gilt bis zum Neuladen */ }
  emit();
}

const subscribe = (f: () => void) => {
  subs.add(f);
  const on = (e: StorageEvent) => { if (e.key?.startsWith('allican.navprefs.')) f(); };
  window.addEventListener('storage', on);
  return () => { subs.delete(f); window.removeEventListener('storage', on); };
};

/** [Einstellungen, ändern] für die angemeldete Person; Wirkung sofort in allen Komponenten */
export function useNavPrefs(uid: string | undefined): [NavPrefs, (patch: Partial<NavPrefs>) => void] {
  const prefs = useSyncExternalStore(subscribe, () => read(uid), () => DEFAULT_NAV_PREFS);
  const update = useCallback((patch: Partial<NavPrefs>) => setNavPrefs(uid, patch), [uid]);
  return [prefs, update];
}

function useMedia(q: string): boolean {
  return useSyncExternalStore(
    (f) => { const m = window.matchMedia(q); m.addEventListener('change', f); return () => m.removeEventListener('change', f); },
    () => window.matchMedia(q).matches,
    () => false,
  );
}
/** Ab Tablet-Breite (md) – darunter gilt immer die Handy-Navigation */
export const useIsMd = () => useMedia('(min-width: 768px)');
/** Ab xl (1280 px): fest angepinntes Panel schiebt den Inhalt nach rechts (PIN_MIN_WIDTH in navPrefsLogic.ts) */
export const useIsXl = () => useMedia(`(min-width: ${PIN_MIN_WIDTH}px)`);
