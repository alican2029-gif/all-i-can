// Vertretungen für die Oberfläche (E3-2): lädt einmal je Firma (nur Supabase), meldet Änderungen an alle Hooks. Lokal (Prototyp) gibt es keine Vertretung.
import { useEffect, useSyncExternalStore } from 'react';
import { cloudEnabled } from './db/env';
import { loadDeputiesCloud, loadDeputyReturnsCloud } from './db/vertretung';
import type { DeputyList, DeputyReturn } from './deputyLogic';

interface Snap { list: DeputyList | null; returns: DeputyReturn[]; loading: boolean; error: string }
let snap: Snap = { list: null, returns: [], loading: false, error: '' };
let inflight: Promise<void> | null = null;
const subs = new Set<() => void>();
const set = (p: Partial<Snap>) => { snap = { ...snap, ...p }; subs.forEach((f) => f()); };

export const resetDeputies = () => { snap = { list: null, returns: [], loading: false, error: '' }; inflight = null; subs.forEach((f) => f()); };

/** Neu laden (nach Anlegen/Beenden). Fehler stören die übrige Oberfläche nie – sie erscheinen nur in der Verwaltung. */
export function reloadDeputies(): Promise<void> {
  if (!cloudEnabled) return Promise.resolve();
  if (inflight) return inflight;
  set({ loading: true });
  inflight = Promise.all([loadDeputiesCloud(), loadDeputyReturnsCloud().catch(() => [] as DeputyReturn[])])
    .then(([list, returns]) => set({ list, returns, loading: false, error: '' }))
    .catch((e) => set({ loading: false, error: e instanceof Error ? e.message : String(e) }))
    .finally(() => { inflight = null; });
  return inflight;
}

export function useDeputies(): Snap & { enabled: boolean; reload: () => Promise<void> } {
  const s = useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => snap, () => snap);
  useEffect(() => { if (cloudEnabled && !snap.list && !snap.loading && !snap.error) void reloadDeputies(); }, [s.list, s.loading, s.error]);
  return { ...s, enabled: cloudEnabled, reload: reloadDeputies };
}
