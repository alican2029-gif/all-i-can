// Stufe B2b – Startseite rollenabhängig: Melder sehen „Fehler melden“ und ihre eigenen Aufgaben, QM/Admin sehen Fälliges, Sperrteile und
// Schnellmeldungen mit direktem Sprung. Reine Regeln ohne Store und React (Tests laufen direkt).
import type { Defect, Role } from '../types.ts';
import { needsCompletion } from './quickReportLogic.ts';

export type StartMode = 'melder' | 'qm' | 'leser';
/** Melder: Meldung und eigene Aufgaben · Bearbeitung/Leitung (QM, Admin): Fälliges und Offenes · Leser: ruhig, nur lesen */
export const startModeOf = (role: Role): StartMode => (role === 'melder' ? 'melder' : role === 'leser' ? 'leser' : 'qm');

export interface QmCounts { overdue: number; today: number; blocked: number; toComplete: number }
export interface Jump { key: 'overdue' | 'blocked' | 'complete' | 'today'; n: number; label: string; to: string; tone: 'red' | 'amber' | 'neutral' }

/**
 * Sprungziele für QM/Admin: nur, was offen ist (Zähler > 0), in der Reihenfolge Überfälliges, Sperrteile, Angaben ergänzen, heute Fälliges.
 * Kein Ziel für Bereiche, die die Person nicht sehen darf.
 */
export function qmJumps(c: QmCounts, can: { aufgaben: boolean; fehler: boolean }): Jump[] {
  const out: Jump[] = [];
  if (can.aufgaben && c.overdue > 0) out.push({ key: 'overdue', n: c.overdue, label: c.overdue === 1 ? 'überfällige Aufgabe' : 'überfällige Aufgaben', to: '/aufgaben', tone: 'red' });
  if (can.fehler && c.blocked > 0) out.push({ key: 'blocked', n: c.blocked, label: c.blocked === 1 ? 'Sperrteil offen' : 'Sperrteile offen', to: '/fehler/gesperrt', tone: 'red' });
  if (can.fehler && c.toComplete > 0) out.push({ key: 'complete', n: c.toComplete, label: 'Angaben ergänzen', to: '/fehler/ergaenzen', tone: 'amber' });
  if (can.aufgaben && c.today > 0) out.push({ key: 'today', n: c.today, label: c.today === 1 ? 'Aufgabe heute fällig' : 'Aufgaben heute fällig', to: '/aufgaben', tone: 'amber' });
  return out;
}

/** Sperrteile: gesperrte Meldungen, die noch nicht abgeschlossen sind (übergeben wird die offizielle Sicht ohne Erstprüfung) */
export const blockedOpen = (defects: readonly Pick<Defect, 'blocked' | 'status'>[]): number => defects.filter((d) => d.blocked && d.status !== 'freigegeben').length;
/** Schnellmeldungen mit fehlendem Artikel oder fehlender Charge */
export const toCompleteCount = (defects: readonly Pick<Defect, 'article' | 'batch' | 'status' | 'errorType'>[], isRest: (d: Pick<Defect, 'errorType'>) => boolean): number =>
  defects.filter((d) => needsCompletion(d, isRest(d))).length;

/** Text, wenn nichts offen ist – ruhig und ohne Lob. `empty` = es gibt in der Firma noch gar keine Meldung */
export function calmText(o: { empty: boolean; canReport: boolean }): string {
  if (o.empty) return o.canReport ? 'Noch keine Fehlermeldung erfasst. Mit „Fehler melden“ beginnt ihr.' : 'Noch keine Fehlermeldung erfasst.';
  return 'Nichts Fälliges, keine Sperrteile, keine Schnellmeldungen offen.';
}

export interface DraftPeek { savedAt: number; photos: number }
/** Entwurf einer Fehlermeldung auf diesem Gerät (nur lesen, ohne ihn zu verändern); abgelaufene oder fremde Formate zählen nicht */
export function peekDraft(raw: string | null, now: number, maxAgeMs: number, version: number): DraftPeek | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as { v?: number; savedAt?: number; id?: string; fields?: Record<string, unknown>; photos?: unknown[] };
    if (s.v !== version || typeof s.savedAt !== 'number' || typeof s.id !== 'string' || !s.fields || now - s.savedAt > maxAgeMs) return null;
    return { savedAt: s.savedAt, photos: Array.isArray(s.photos) ? s.photos.length : 0 };
  } catch { return null; }
}

/** „Neu hier?“ (FirstSteps) nur für Rollen mit Werkzeugen jenseits des Meldens – Melder sehen auf dem Start nur „Fehler melden“, Entwurf und eigene Aufgaben */
export const showFirstSteps = (mode: StartMode): boolean => mode !== 'melder';
