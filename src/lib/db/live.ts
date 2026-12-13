// Live-Basis (Phase C, 4a): ein privater Broadcast-Kanal je Firma. Kommt ein Signal, wird der genannte Bereich neu geladen –
// in derselben Warteschlange wie das Speichern, damit eigene Änderungen nie überholt werden. Nach Verbindungsabbruch oder
// Standby wird einmal alles Angeschlossene nachgeladen, denn verpasste Signale werden nicht wiederholt.
import { useSyncExternalStore } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { areaOfSignal, createBatcher, LIVE_AREAS, liveTopic, type LiveArea } from '../liveLogic';
import { backendOf, refreshArea } from './adapter';
import { sb } from './client';

export type LiveState = 'off' | 'connecting' | 'live' | 'down';
let state: LiveState = 'off';
const subs = new Set<() => void>();
const setState = (s: LiveState) => { if (s !== state) { state = s; subs.forEach((f) => f()); } };
export const useLive = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state, () => state);

let channel: RealtimeChannel | null = null;
let generation = 0;

const watched = () => LIVE_AREAS.filter((a) => backendOf(a) === 'supabase');
const batch = createBatcher<LiveArea>((area) => {
  // false = inzwischen wurde gespeichert: später noch einmal, damit kein Stand verloren geht
  void refreshArea(area).then((done) => { if (!done && channel) batch.add(area); }, () => undefined);
}, 600);
const catchUp = () => watched().forEach((a) => batch.add(a));

export async function stopLive(): Promise<void> {
  generation++;
  batch.clear();
  const c = channel;
  channel = null;
  setState('off');
  if (c) await sb().removeChannel(c).catch(() => undefined);
}

export async function startLive(orgId: string): Promise<void> {
  await stopLive();
  if (!watched().length) return;
  const mine = generation;
  setState('connecting');
  await sb().realtime.setAuth();   // privater Kanal: Recht wird mit der Anmeldung geprüft
  if (mine !== generation) return;
  channel = sb().channel(liveTopic(orgId), { config: { private: true } })
    .on('broadcast', { event: 'changed' }, (m) => {
      const area = areaOfSignal(m.payload);
      if (area && backendOf(area) === 'supabase') batch.add(area);
    })
    .subscribe((status) => {
      if (mine !== generation) return;
      // auch beim ersten Verbinden nachladen: zwischen Laden und Verbinden kann sich etwas geändert haben
      if (status === 'SUBSCRIBED') { setState('live'); catchUp(); }
      else setState('down');
    });
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && channel) catchUp(); });
}
