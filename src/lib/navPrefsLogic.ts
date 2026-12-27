// Persönliche Navigations-Einstellung: reine Regeln ohne React und ohne Browser-Zugriff.
// Es gibt EINE Navigation (Seitenleiste ab Tablet, Leiste unten auf dem Handy). Persönlich bleibt nur, ob die Seitenleiste
// eingeklappt ist und ob sie angepinnt ist. Gespeichert wird rein lokal im Browser, je Nutzer-ID getrennt (geteilte Geräte/Tablets).
// Ältere gespeicherte Werte (Stil „klassisch“, Deckkraft) werden ignoriert.

export interface NavPrefs { collapsed: boolean; pinned: boolean }

/** Standard für Konten ohne gespeicherte Wahl: eingeklappt, nicht angepinnt */
export const DEFAULT_NAV_PREFS: NavPrefs = { collapsed: true, pinned: false };

/** Feste Deckkraft der Seitenleiste (Lesbarkeit auf schwächeren Displays und im Hallenlicht) und Weichzeichnung in px */
export const SIDEBAR_ALPHA = 0.96;
export const SIDEBAR_BLUR_PX = 12;

export const navPrefsKey = (uid: string | undefined | null) => `allican.navprefs.${uid ?? ''}`;

/** Gespeicherten Text prüfen: kaputtes JSON, falsche Typen oder fremde Werte ergeben je Feld den Standard */
export function parseNavPrefs(raw: string | null | undefined): NavPrefs {
  if (!raw) return { ...DEFAULT_NAV_PREFS };
  try {
    const o = JSON.parse(raw) as Record<string, unknown> | null;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return { ...DEFAULT_NAV_PREFS };
    return {
      collapsed: typeof o.collapsed === 'boolean' ? o.collapsed : DEFAULT_NAV_PREFS.collapsed,
      pinned: typeof o.pinned === 'boolean' ? o.pinned : DEFAULT_NAV_PREFS.pinned,
    };
  } catch { return { ...DEFAULT_NAV_PREFS }; }
}

export const serializeNavPrefs = (p: NavPrefs): string => JSON.stringify({ collapsed: !!p.collapsed, pinned: !!p.pinned });

/** Ab dieser Breite (xl) darf das Panel fest angepinnt den Inhalt nach rechts schieben; schmaler bleibt es ein schließbares Overlay (gespeicherte Wahl bleibt) */
export const PIN_MIN_WIDTH = 1280;
export const pinActive = (p: NavPrefs, width: number): boolean => p.pinned && width >= PIN_MIN_WIDTH;
