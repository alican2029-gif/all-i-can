// Paket 5.2 – Zählwerte je Person für Personen-Picker und Team-Übersicht: einmal je Store-Stand und Monat vorberechnet (WeakMap),
// nie beim Tippen neu gescannt. Rechte: eigene Zahlen für alle; fremde Zahlen nur ab Bearbeitung (canSeeTeamLoad) und nur aus Bereichen,
// die die betrachtende Person selbst sehen darf. Die Regeln selbst stehen in loadLogic.ts.
import type { AppState } from '../types';
import { calEntries } from './auditPlanLogic';
import { featureOn } from './featureLogic';
import { rightsAccess, type Area } from './perm';
import { personKey } from './personKey';
import { allPeople, defaultMe, tasksFor } from './tasks';
import { todayISO } from './util';
import { auditDaysByPerson, canSeeTeamLoad, gateAll, hiddenAreaCount, loadRow, periodFor, type Gate, type LoadRow } from './loadLogic';
import { useStore } from './store';

export interface LoadIndex {
  ym: string; today: string;
  /** darf fremde Zählwerte sehen (Team-Übersicht und Kurzzeile für andere) */
  teamView: boolean;
  /** eigene Zeile (ohne Rechte-Filter: eigene Aufgaben bleiben sichtbar), nur ausgeschaltete Module fehlen */
  own: LoadRow; ownKey: string;
  /** fremde Zeilen nach Rechten der betrachtenden Person; leer ohne teamView */
  others: Map<string, LoadRow>;
  /** Bereiche ohne Recht der betrachtenden Person (unabhängig vom Inhalt) */
  hidden: number;
}

export const gateOf = (s: AppState): Gate => ({ rights: (a: Area) => rightsAccess(s.role, a), module: (a: Area) => featureOn(s.features, a) });

const cache = new WeakMap<AppState, Map<string, LoadIndex>>();

export function loadIndexFor(s: AppState, ym: string): LoadIndex {
  let per = cache.get(s);
  if (!per) { per = new Map(); cache.set(s, per); }
  const hit = per.get(ym);
  if (hit) return hit;
  const today = todayISO();
  const gate = gateOf(s);
  const visible = gateAll(gate);
  const teamView = canSeeTeamLoad(s.role);
  const entries = gate.module('audit') ? calEntries(s.auditPlan ?? [], s.audits) : [];
  const days = auditDaysByPerson(entries, ym);
  const me = defaultMe(s);
  const own = loadRow(me, tasksFor(s, me), () => true, today, gate.module('audit') ? days : null);
  const others = new Map<string, LoadRow>();
  if (teamView) {
    const aud = visible('audit') ? days : null;
    for (const name of allPeople(s)) {
      const k = personKey(name);
      if (k) others.set(k, loadRow(name, tasksFor(s, name), visible, today, aud));
    }
  }
  const idx: LoadIndex = { ym, today, teamView, own, ownKey: personKey(me), others, hidden: hiddenAreaCount(gate) };
  per.set(ym, idx);
  return idx;
}

/** Zählwerte für Picker und Team-Übersicht; `contextDate` = Datum aus dem Vorgang (z. B. Termin), sonst gilt der aktuelle Monat */
export const useLoadIndex = (contextDate?: string | null): LoadIndex => {
  const ym = periodFor(contextDate, todayISO());
  return useStore((s) => loadIndexFor(s, ym));
};
