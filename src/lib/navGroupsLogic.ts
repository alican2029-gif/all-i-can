// Klassische Navigation: Auf-/Zuklappzustand der Gruppen je Nutzer (Paket 0.3). Reine Regeln, kein Browser-Zugriff.
// Ersetzt den früheren Schalter „Mehr Werkzeuge“ (Schlüssel allican.nav.<Nutzer-ID> mit 'alle' / 'einfach'): ein einziges Verhalten.
//  - Gespeicherte Wahl je Gruppe gilt; ohne Wahl ist eine Gruppe offen, wenn sie die aktuelle Seite oder ein Kernwerkzeug enthält,
//    bei einfachen Rollen (höchstens 6 sichtbare Menüpunkte) immer.
//  - Wer die Seite einer zugeklappten Gruppe öffnet, sieht sie aufgeklappt (siehe withActiveOpen).
export type GroupState = Record<string, boolean>;

export const navGroupsKey = (uid: string | undefined | null) => `allican.nav.${uid ?? ''}`;

/** Altbestand 'alle' = alles offen, 'einfach' = Standard; sonst JSON mit Boolean je Gruppe, alles andere wird ignoriert */
export function parseGroupState(raw: string | null | undefined, allGroups: readonly string[] = []): GroupState {
  if (!raw) return {};
  if (raw === 'alle') return Object.fromEntries(allGroups.map((g) => [g, true]));
  if (raw === 'einfach') return {};
  try {
    const o = JSON.parse(raw) as unknown;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
    return Object.fromEntries(Object.entries(o as Record<string, unknown>).filter(([, v]) => typeof v === 'boolean')) as GroupState;
  } catch { return {}; }
}

export const serializeGroupState = (s: GroupState): string => JSON.stringify(s);

/** Einfache Rollen (wenige sichtbare Menüpunkte): nichts verstecken, alle Gruppen standardmäßig offen */
export const SIMPLE_MAX_ITEMS = 6;
export const isSimpleNav = (visibleItems: number): boolean => visibleItems <= SIMPLE_MAX_ITEMS;

export const isGroupOpen = (state: GroupState, group: string, opts: { hasActive: boolean; hasCore: boolean; simple?: boolean }): boolean =>
  state[group] ?? (!!opts.simple || opts.hasActive || opts.hasCore);

/** Gruppe der aktuellen Seite aufklappen (nur wenn sie ausdrücklich zugeklappt war); gleicher Zustand, wenn nichts zu tun ist */
export function withActiveOpen(state: GroupState, activeGroup: string | undefined): GroupState {
  if (!activeGroup || state[activeGroup] !== false) return state;
  return { ...state, [activeGroup]: true };
}
