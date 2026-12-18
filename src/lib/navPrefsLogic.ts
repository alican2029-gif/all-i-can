// Persönliche Navigations-Einstellungen (Paket 0.3): reine Regeln ohne React und ohne Browser-Zugriff.
// Gespeichert wird rein lokal im Browser, je Nutzer-ID getrennt (geteilte Geräte/Tablets); siehe navPrefsStore.ts.

export type NavStyle = 'glass' | 'classic';
export interface NavPrefs { style: NavStyle; opacity: number; collapsed: boolean; pinned: boolean }

export const OPACITY_MIN = 65;
export const OPACITY_MAX = 100;
export const OPACITY_STEP = 5;
/** Standard für Konten ohne gespeicherte Wahl: Glas-Sidebar, ausgewogen 82 %, eingeklappt (Entscheidung 18.12.2026) */
export const DEFAULT_NAV_PREFS: NavPrefs = { style: 'glass', opacity: 82, collapsed: true, pinned: false };

export const navPrefsKey = (uid: string | undefined | null) => `allican.navprefs.${uid ?? ''}`;

/** Deckkraft auf 65–100 begrenzen; Unsinn (NaN, Text, Unendlich) fällt auf den Standard */
export function clampOpacity(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_NAV_PREFS.opacity;
  return Math.min(OPACITY_MAX, Math.max(OPACITY_MIN, Math.round(n)));
}

/** Gespeicherten Text prüfen: kaputtes JSON, falsche Typen oder fremde Werte ergeben je Feld den Standard */
export function parseNavPrefs(raw: string | null | undefined): NavPrefs {
  if (!raw) return { ...DEFAULT_NAV_PREFS };
  try {
    const o = JSON.parse(raw) as Record<string, unknown> | null;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return { ...DEFAULT_NAV_PREFS };
    return {
      style: o.style === 'classic' || o.style === 'glass' ? o.style : DEFAULT_NAV_PREFS.style,
      opacity: clampOpacity(o.opacity),
      collapsed: typeof o.collapsed === 'boolean' ? o.collapsed : DEFAULT_NAV_PREFS.collapsed,
      pinned: typeof o.pinned === 'boolean' ? o.pinned : DEFAULT_NAV_PREFS.pinned,
    };
  } catch { return { ...DEFAULT_NAV_PREFS }; }
}

export const serializeNavPrefs = (p: NavPrefs): string => JSON.stringify({ style: p.style, opacity: clampOpacity(p.opacity), collapsed: !!p.collapsed, pinned: !!p.pinned });

/** Weichzeichnung in px: je durchsichtiger, desto stärker (Lesbarkeit); bei 100 % deckend ohne Blur */
export function glassBlur(opacity: number): number {
  const o = clampOpacity(opacity);
  if (o >= OPACITY_MAX) return 0;
  return Math.round(10 + ((OPACITY_MAX - o) / (OPACITY_MAX - OPACITY_MIN)) * 14);
}

/** Ab dieser Breite (xl) darf das Panel fest angepinnt den Inhalt nach rechts schieben; schmaler bleibt es ein schließbares Overlay (gespeicherte Wahl bleibt) */
export const PIN_MIN_WIDTH = 1280;
export const pinActive = (p: NavPrefs, width: number): boolean => p.style === 'glass' && p.pinned && width >= PIN_MIN_WIDTH;
