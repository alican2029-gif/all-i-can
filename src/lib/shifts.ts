// Schichten je Firma (Paket 3d): Name, Beginn, Ende im 15-Minuten-Raster. Die aktiven Schichten müssen zusammen
// 24 Stunden lückenlos und ohne Überschneidung abdecken. Die Schicht einer Meldung wird immer aus der Erfassungszeit
// berechnet (kein Snapshot) – geänderte Zeiten ordnen also auch bereits erfasste Meldungen neu zu.
// Nichts wird gelöscht: Schichten werden deaktiviert. Supabase: Tabelle shifts + RPC shifts_save in stammdaten.sql.
// Tag und Uhrzeit rechnen mit Supabase in der Zeitzone der Firma (orgTime.ts, wie fsk_counts), lokal in Ortszeit.
import type { AppState, Shift } from '../types';
import { background, stammdatenCloud } from './cloudWrite';
import { isoDay, zonedParts } from './orgTime';
import { commit, getState, setSlices } from './store';

export const STEP = 15;
export const DAY = 24 * 60;
export const MAX_ACTIVE = 4;

/** Startwerte (eine Quelle, auch für Supabase): die bisher festen Schichten */
export const DEFAULT_SHIFTS: Shift[] = [
  { code: 'frueh', name: 'Früh', start: 6 * 60, end: 14 * 60, order: 0, active: true },
  { code: 'spaet', name: 'Spät', start: 14 * 60, end: 22 * 60, order: 1, active: true },
  { code: 'nacht', name: 'Nacht', start: 22 * 60, end: 6 * 60, order: 2, active: true },
];

type S = Pick<AppState, 'shifts'>;
const st = (): S => getState();
const byOrder = (a: Shift, b: Shift) => a.order - b.order || a.start - b.start;
export const allShifts = (s: S = st()): Shift[] => [...(s.shifts?.length ? s.shifts : DEFAULT_SHIFTS)].sort(byOrder);
export const activeShifts = (s: S = st()): Shift[] => {
  const a = allShifts(s).filter((x) => x.active);
  return a.length ? a : DEFAULT_SHIFTS;
};
export const shiftByCode = (code: string, s: S = st()) => allShifts(s).find((x) => x.code === code);
export const shiftName = (code: string, s: S = st()) => shiftByCode(code, s)?.name ?? code;

const pad = (n: number) => String(n).padStart(2, '0');
/** 360 → „06:00“ */
export const hhmm = (min: number) => `${pad(Math.floor((((min % DAY) + DAY) % DAY) / 60))}:${pad((((min % DAY) + DAY) % DAY) % 60)}`;
/** „06:00–14:00“ */
export const shiftRange = (x: Pick<Shift, 'start' | 'end'>) => `${hhmm(x.start)}–${hhmm(x.end)}`;
/** Kurzform wie bisher in der Fehlersammelkarte: „6–14 Uhr“, mit Minuten „5:45–13:45 Uhr“ */
export const shiftSub = (x: Pick<Shift, 'start' | 'end'>) => {
  const f = (m: number) => (m % 60 ? `${Math.floor(m / 60)}:${pad(m % 60)}` : String(Math.floor(m / 60)));
  return `${f(x.start)}–${f(x.end)} Uhr`;
};
/** Dauer in Minuten (über Mitternacht korrekt) */
export const shiftLength = (x: Pick<Shift, 'start' | 'end'>) => ((x.end - x.start + DAY) % DAY) || DAY;
export const crossesMidnight = (x: Pick<Shift, 'start' | 'end'>) => x.end < x.start;
/** Liegt die Minute (0–1439) in der Schicht? Beginn inklusive, Ende exklusive */
export const covers = (x: Pick<Shift, 'start' | 'end'>, m: number) => (x.start < x.end ? m >= x.start && m < x.end : m >= x.start || m < x.end);
/** Alle Uhrzeiten im 15-Minuten-Raster für Auswahlfelder */
export const TIME_OPTIONS = Array.from({ length: DAY / STEP }, (_, i) => i * STEP);

/** Schicht zu einer Minute des Tages; prevDay = Zeit nach Mitternacht einer Schicht über Mitternacht (zählt zum Vortag) */
export function shiftAt(m: number, list: Shift[]): { shift: Shift; prevDay: boolean } {
  const sh = list.find((x) => covers(x, m)) ?? list[0];
  return { shift: sh, prevDay: crossesMidnight(sh) && m < sh.end };
}

/**
 * Tag + Schicht aus der Erfassungszeit – in der Zeitzone der Firma (mit Supabase), sonst in Ortszeit.
 * Schicht über Mitternacht: Zeit danach zählt zum Tag des Schichtbeginns. `zone` nur für Tests angeben.
 */
export function dayShiftOf(iso: string, list: Shift[] = activeShifts(), zone?: string | null): { day: string; shift: string } {
  const p = zonedParts(new Date(iso), zone);
  const { shift, prevDay } = shiftAt(p.hour * 60 + p.minute, list);
  return { day: isoDay(p, prevDay ? -1 : 0), shift: shift.code };
}

/** Was verhindert das Speichern? (leer = gültig) */
export function shiftProblems(list: Shift[]): string[] {
  const out: string[] = [];
  const act = list.filter((x) => x.active);
  if (!act.length) out.push('Mindestens eine Schicht muss aktiv sein');
  if (act.length > MAX_ACTIVE) out.push(`Höchstens ${MAX_ACTIVE} aktive Schichten (jetzt ${act.length})`);
  const seen = new Map<string, number>();
  list.forEach((x) => {
    const n = x.name.trim();
    if (!n) out.push('Jede Schicht braucht einen Namen');
    else if (n.length > 30) out.push(`Name „${n.slice(0, 30)}…“ ist zu lang (höchstens 30 Zeichen)`);
    else seen.set(n.toLowerCase(), (seen.get(n.toLowerCase()) ?? 0) + 1);
    if (x.start % STEP || x.end % STEP || x.start < 0 || x.end < 0 || x.start >= DAY || x.end >= DAY) out.push(`${n || 'Schicht'}: Zeiten nur im 15-Minuten-Raster`);
    else if (x.start === x.end) out.push(`${n || 'Schicht'}: Beginn und Ende sind gleich`);
  });
  [...seen.entries()].filter(([, c]) => c > 1).forEach(([n]) => out.push(`Name „${list.find((x) => x.name.trim().toLowerCase() === n)!.name.trim()}“ kommt mehrfach vor`));
  if (!act.length || out.some((p) => p.includes('Raster') || p.includes('gleich'))) return out;
  // 24-h-Abdeckung im 15-Minuten-Raster: jedes Feld genau einmal
  const slots = TIME_OPTIONS.map((m) => act.filter((x) => covers(x, m)));
  const kind = (i: number) => (slots[i].length === 1 ? '' : slots[i].length ? 'over:' + slots[i].map((x) => x.name.trim()).join(', ') : 'gap');
  const n = slots.length;
  if (slots.every((_, i) => kind(i) === '')) return out;
  // bei einem gültigen Feld beginnen, damit Abschnitte über Mitternacht zusammenbleiben
  const first = slots.findIndex((_, i) => kind(i) === '');
  const start = first < 0 ? 0 : first;
  let i = 0;
  while (i < n) {
    const k = kind((start + i) % n);
    let j = i;
    while (j + 1 < n && kind((start + j + 1) % n) === k) j++;
    if (k) {
      const from = ((start + i) % n) * STEP, to = (((start + j + 1) % n) * STEP);
      const range = first < 0 && k === 'gap' ? 'ganztägig' : `${hhmm(from)}–${hhmm(to)}`;
      out.push(k === 'gap' ? `Lücke ${range} – keine Schicht` : `Überschneidung ${range} (${k.slice(5)})`);
    }
    i = j + 1;
  }
  return out;
}

/** Fester Code aus dem Namen (nur beim Anlegen) */
export function codeFor(name: string, taken: string[]): string {
  const base = name.trim().toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'schicht';
  let c = base, k = 2;
  while (taken.includes(c)) c = `${base}-${k++}`;
  return c;
}

/** Wie viele Meldungen wechseln Tag oder Schicht, wenn statt `from` die Schichten `to` gelten? (Hinweis vor dem Speichern) */
export function reassigned(createdAt: string[], from: Shift[], to: Shift[]): number {
  const f = from.filter((x) => x.active), t = to.filter((x) => x.active);
  if (!f.length || !t.length) return 0;
  return createdAt.filter((iso) => { const a = dayShiftOf(iso, f), b = dayShiftOf(iso, t); return a.day !== b.day || a.shift !== b.shift; }).length;
}

const desc = (x: Shift) => `${x.name.trim()} ${shiftRange(x)}`;
export const actShift = {
  /** Speichert den ganzen Satz auf einmal (nie ein halb gültiger Zustand). Liefert false bei Fehlern. */
  save(next: Shift[]): boolean {
    if (getState().role !== 'leitung') return false;
    if (shiftProblems(next).length) return false;
    const prev = allShifts();
    if (prev.some((p) => !next.some((x) => x.code === p.code))) return false; // nichts löschen, nur deaktivieren
    const clean = next.map((x, i) => ({ ...x, name: x.name.trim(), order: i }));
    const lines: string[] = [];
    clean.forEach((x) => {
      const o = prev.find((p) => p.code === x.code);
      if (!o) { lines.push(`Schicht angelegt: ${desc(x)}${x.active ? '' : ' (inaktiv)'}`); return; }
      if (o.name !== x.name) lines.push(`Schicht ${o.name}: Name → „${x.name}“`);
      if (o.start !== x.start || o.end !== x.end) lines.push(`Schicht ${x.name}: Zeit ${shiftRange(o)} → ${shiftRange(x)}`);
      if (o.active !== x.active) lines.push(`Schicht ${x.name} ${x.active ? 'wieder aktiviert' : 'deaktiviert'}`);
    });
    const ord = (l: Shift[]) => l.map((x) => x.code).join('|');
    if (ord(prev) !== ord(clean) && prev.every((p) => clean.some((x) => x.code === p.code))) lines.push(`Reihenfolge: ${clean.map((x) => x.name).join(' → ')}`);
    if (!lines.length) return true;
    const cloud = stammdatenCloud();
    if (cloud) { setSlices({ shifts: clean }); background(cloud.saveShifts(clean)); return true; }
    commit((s) => ({ ...s, shifts: clean }), lines.map((text) => ({ entityType: 'system' as const, entityId: 'shifts', ref: 'Schichten', text })));
    return true;
  },
};
