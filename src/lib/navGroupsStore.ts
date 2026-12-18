// Klappzustand der Gruppen in der klassischen Navigation (localStorage je Nutzer-ID, Logik in navGroupsLogic.ts)
import { useCallback, useSyncExternalStore } from 'react';
import { navGroupsKey, parseGroupState, serializeGroupState, type GroupState } from './navGroupsLogic';

const cache = new Map<string, { raw: string | null; state: GroupState }>();
const subs = new Set<() => void>();
const EMPTY: GroupState = {};

function read(uid: string | undefined, groups: readonly string[]): GroupState {
  const k = navGroupsKey(uid);
  let raw: string | null = null;
  try { raw = localStorage.getItem(k); } catch { /* privater Modus */ }
  const hit = cache.get(k);
  if (hit && hit.raw === raw) return hit.state;
  const state = raw ? parseGroupState(raw, groups) : EMPTY;
  cache.set(k, { raw, state });
  return state;
}

export function useNavGroups(uid: string | undefined, groups: readonly string[]): [GroupState, (next: GroupState) => void] {
  const state = useSyncExternalStore(
    (f) => { subs.add(f); return () => subs.delete(f); },
    () => read(uid, groups), () => EMPTY);
  const set = useCallback((next: GroupState) => {
    const raw = serializeGroupState(next);
    try { localStorage.setItem(navGroupsKey(uid), raw); } catch { /* privater Modus: gilt bis zum Neuladen */ }
    cache.set(navGroupsKey(uid), { raw, state: next });
    subs.forEach((f) => f());
  }, [uid]);
  return [state, set];
}
