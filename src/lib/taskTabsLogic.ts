// „Meine Aufgaben“: drei Reiter statt zwei Bildschirmen Filter. Rein, ohne Store und React.
// Die Zuordnung folgt den bestehenden Gruppen (bucketOf in tasks.ts): nichts wird anders gezählt, nur anders gruppiert.
import type { Bucket } from './tasks.ts';

export type TaskTab = 'jetzt' | 'woche' | 'spaeter' | 'erledigt';

export const TAB_LABEL: Record<TaskTab, string> = { jetzt: 'Jetzt fällig', woche: 'Bis 14 Tage', spaeter: 'Später', erledigt: 'Erledigt' };

/** Gruppen je Reiter; „Ohne Frist“ gehört zu „Später“, damit keine Aufgabe in keinem Reiter fehlt. */
export const TAB_BUCKETS: Record<TaskTab, Bucket[]> = {
  jetzt: ['ueberfaellig', 'heute'],
  woche: ['woche'],
  spaeter: ['spaeter', 'ohne'],
  erledigt: ['erledigt'],
};

export function tabOfBucket(b: Bucket): TaskTab {
  return b === 'ueberfaellig' || b === 'heute' ? 'jetzt' : b === 'woche' ? 'woche' : b === 'erledigt' ? 'erledigt' : 'spaeter';
}

/** Zählung je Reiter aus den Gruppen der sichtbaren Aufgaben */
export function tabCounts(buckets: Bucket[]): Record<TaskTab, number> {
  const c: Record<TaskTab, number> = { jetzt: 0, woche: 0, spaeter: 0, erledigt: 0 };
  for (const b of buckets) c[tabOfBucket(b)]++;
  return c;
}

/** Start-Reiter: der erste mit Inhalt (jetzt → woche → später); sind alle leer, „jetzt“ (zeigt „Keine Aufgaben“). */
export function defaultTab(counts: Record<TaskTab, number>): TaskTab {
  return (['jetzt', 'woche', 'spaeter'] as const).find((t) => counts[t] > 0) ?? 'jetzt';
}

/** Anzahl aktiver Filter (Quelle, Erledigte, fremde Person) für die Beschriftung des Filter-Knopfs */
export function activeFilters(o: { src: string; showDone: boolean; otherPerson: boolean }): number {
  return (o.src ? 1 : 0) + (o.showDone ? 1 : 0) + (o.otherPerson ? 1 : 0);
}
