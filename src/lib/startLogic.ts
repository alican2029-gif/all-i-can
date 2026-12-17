// Startseite: welche Werkzeuge stehen je Rechte-Schablone zuerst (Top-6), der Rest liegt hinter „Alle Werkzeuge“.
import type { Role } from '../types';
import type { Area } from './perm';

/** Reihenfolge je Rolle nach Alltagsnutzen; nur Bereiche mit Karte auf der Startseite, die Rolle sieht sie (Abgleichtest in startLogic.test.ts) */
export const START_TOP: Record<Role, Area[]> = {
  melder: ['fehler', 'aufgaben', 'sfm', 'uebergabe', 'anlagen', 'pruef', 'dokumente'],
  bearbeiter: ['aufgaben', 'fehler', '8d', 'capa', 'dokumente', 'audit', 'dashboard'],
  leitung: ['aufgaben', 'fehler', '8d', 'capa', 'dokumente', 'dashboard', 'audit'],
  leser: ['dokumente', 'dashboard', 'audit', 'sfm', 'anlagen', 'managementbewertung', 'fsk'],
};

export const START_TOP_N = 6;

/** Top-6 aus der Rollenliste, nur erlaubte Bereiche mit Karte; fehlen welche, wird aus der übrigen Reihenfolge aufgefüllt */
export function pickTop(role: Role, available: Area[], n = START_TOP_N): Area[] {
  const ok = new Set(available);
  const out = START_TOP[role].filter((a) => ok.has(a));
  for (const a of available) { if (out.length >= n) break; if (!out.includes(a)) out.push(a); }
  return out.slice(0, n);
}
