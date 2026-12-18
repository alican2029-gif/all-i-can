// Erscheinungsbild je Firma (7b): Akzentfarbe, Logo-Prüfung und Farbableitung – reine Logik ohne DOM, ohne Laufzeit-Importe.
// Die Grenzen und die Datei-Signaturen spiegeln supabase/migrations/20261216110000_branding.sql (brandingLogic.test.ts liest die Migration).
// Verbindlich prüft der Server (branding_save); hier dieselben Regeln vorab, damit die Oberfläche früh und verständlich meldet.

export const LOGO_MAX_BYTES = 204800;         // 200 KB
export const LOGO_MAX_BASE64 = 280000;        // 200 KB als Base64 (4/3) plus Reserve
export const LOGO_MAX_PIXELS = 4096;          // PNG laut Server
export const LOGO_TARGET_PIXELS = 512;        // der Browser verkleinert das Logo vor dem Senden auf höchstens so viele Bildpunkte
export const LOGO_MIMES = ['image/png', 'image/jpeg'] as const;
export type LogoMime = (typeof LOGO_MIMES)[number];

export interface Branding {
  accent: string | null;
  /** Base64 ohne Präfix; null = kein Logo (oder nicht mitgeladen) */
  logo: string | null;
  logoMime: LogoMime | null;
  logoBytes: number | null;
  logoSha256: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}
export const EMPTY_BRANDING: Branding = { accent: null, logo: null, logoMime: null, logoBytes: null, logoSha256: null, updatedAt: null, updatedBy: null };

/** Antwort von branding_get → Branding (alles Unerwartete fällt auf „Standard“) */
export function brandingFromRow(d: unknown): Branding {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return EMPTY_BRANDING;
  const r = d as Record<string, unknown>;
  const mime = r.logo_mime === 'image/png' || r.logo_mime === 'image/jpeg' ? r.logo_mime : null;
  const logo = typeof r.logo === 'string' && mime ? r.logo : null;
  return {
    accent: typeof r.accent === 'string' && isHexColor(r.accent) ? r.accent.toLowerCase() : null,
    logo, logoMime: mime,
    logoBytes: typeof r.logo_bytes === 'number' ? r.logo_bytes : null,
    logoSha256: typeof r.logo_sha256 === 'string' ? r.logo_sha256 : null,
    updatedAt: typeof r.updated_at === 'string' ? r.updated_at : null,
    updatedBy: typeof r.updated_by === 'string' ? r.updated_by : null,
  };
}

export const isHexColor = (s: string) => /^#[0-9a-fA-F]{6}$/.test(s);
export const logoSrc = (b: Pick<Branding, 'logo' | 'logoMime'> | null | undefined) => (b?.logo && b.logoMime ? `data:${b.logoMime};base64,${b.logo}` : null);

// ---------- Logo: Datei-Signatur wie am Server ----------
const bytesOf = (b64: string): Uint8Array => {
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const eq = (a: Uint8Array, at: number, sig: number[]) => sig.every((v, i) => a[at + i] === v);

/** Meldung (deutsch) oder null, wenn die Bytes ein gültiges PNG/JPEG des angegebenen Typs sind – gleiche Regeln wie branding_logo_error */
export function logoBytesError(mime: string, b: Uint8Array): string | null {
  if (!(LOGO_MIMES as readonly string[]).includes(mime)) return 'Nur PNG oder JPEG erlaubt';
  if (b.length > LOGO_MAX_BYTES) return 'Das Logo ist größer als 200 KB';
  if (b.length < 24) return 'Die Datei ist zu klein für ein Bild';
  if (mime === 'image/png') {
    if (!eq(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'Die Datei ist kein echtes PNG (Signatur fehlt)';
    if (!eq(b, 12, [0x49, 0x48, 0x44, 0x52])) return 'Das PNG hat keinen gültigen Kopf (IHDR)';
    const w = ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0;
    const h = ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0;
    if (w < 1 || h < 1 || w > LOGO_MAX_PIXELS || h > LOGO_MAX_PIXELS) return 'Das PNG ist größer als 4096 Bildpunkte oder leer';
  } else {
    if (!eq(b, 0, [0xff, 0xd8, 0xff])) return 'Die Datei ist kein echtes JPEG (Signatur fehlt)';
    if (!eq(b, b.length - 2, [0xff, 0xd9])) return 'Das JPEG ist unvollständig (Endmarke fehlt)';
  }
  return null;
}
export function logoError(mime: string, base64: string): string | null {
  if (!base64) return 'Das Logo ist leer';
  if (base64.length > LOGO_MAX_BASE64) return 'Das Logo ist größer als 200 KB';
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0) return 'Das Logo ist kein gültiges Base64';
  try { return logoBytesError(mime, bytesOf(base64)); } catch { return 'Das Logo ist kein gültiges Base64'; }
}
/** Dateityp aus den ersten Bytes (der Dateiname oder der vom Browser gemeldete Typ zählt nicht) */
export function sniffMime(b: Uint8Array): LogoMime | null {
  if (b.length >= 8 && eq(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (b.length >= 3 && eq(b, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  return null;
}

// ---------- Farben: WCAG-Kontrast und Ableitung der Farbfamilie ----------
type RGB = [number, number, number];
export const toRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
export const toHex = (c: RGB) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const lin = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
export const luminance = (hex: string) => { const [r, g, b] = toRgb(hex); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
export function contrast(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** Mischt a mit b; t = Anteil von b (0 … 1) */
export const mix = (a: string, b: string, t: number) => { const x = toRgb(a), y = toRgb(b); return toHex([0, 1, 2].map((i) => x[i] * (1 - t) + y[i] * t) as RGB); };

export const WHITE = '#ffffff';
export const DARK = '#111827';
export const BLACK = '#000000';
export const WCAG_TEXT = 4.5;
export const WCAG_UI = 3;

/** Passende Textfarbe zu einem Hintergrund: Weiß, sonst Dunkelblau, sonst Schwarz – immer mit Kontrast ≥ 4,5:1 (Schwarz erreicht auf jeder Farbe mindestens 4,58:1) */
export function onColor(bg: string): string {
  if (contrast(WHITE, bg) >= WCAG_TEXT) return WHITE;
  if (contrast(DARK, bg) >= WCAG_TEXT) return DARK;
  return BLACK;
}
/** Dunkelt eine Farbe in kleinen Schritten ab, bis sie auf allen angegebenen Hintergründen den Kontrast erreicht */
export function ensureOn(fg: string, bgs: string[], min: number): string {
  let c = fg;
  for (let i = 0; i < 40 && !bgs.every((bg) => contrast(c, bg) >= min); i++) c = mix(c, BLACK, 0.06);
  return c;
}

/**
 * Verlauf für flächige Hero-Elemente (Startbanner): Mitte = Akzentfarbe, Enden heller/dunkler, solange die gewählte Schrift (onColor der Mitte)
 * auf JEDEM Punkt den Kontrast ≥ 4,5:1 behält. Sehr helle oder sehr dunkle Firmenfarben bleiben so lesbar. Mitte selbst wird nötigenfalls angepasst.
 */
export function heroGradient(accent: string): { from: string; mid: string; to: string; on: string } {
  const on = onColor(accent);
  const ok = (c: string) => contrast(on, c) >= WCAG_TEXT + 0.1;
  const step = (c: string, target: string) => { let r = c; for (let i = 1; i <= 12; i++) { const n = mix(c, target, i * 0.04); if (!ok(n)) break; r = n; } return r; };
  return { from: step(accent, WHITE), mid: accent, to: step(accent, BLACK), on };
}

export interface BrandTheme {
  /** CSS-Variablen für :root (Tailwind-Farbfamilie brand-50 … 900 und Hilfswerte) */
  vars: Record<string, string>;
  /** Kontrastwerte für die Anzeige in der Verwaltung */
  report: { button: number; buttonText: string; ink: number; edge: number; print: number; printText: string };
}
/**
 * Farbfamilie aus der Akzentfarbe A: brand-600 = A (Hauptfläche der Schaltflächen und der aktiven Navigation), 700/800/900 dunkler,
 * 50 … 500 heller. Textfarbe auf jeder Fläche automatisch (onColor); Schrift in der Akzentfarbe auf Weiß („ink“) wird nötigenfalls abgedunkelt.
 */
export function deriveTheme(accent: string): BrandTheme {
  const a = accent.toLowerCase();
  const s = {
    50: mix(a, WHITE, 0.92), 100: mix(a, WHITE, 0.85), 200: mix(a, WHITE, 0.72), 300: mix(a, WHITE, 0.55), 400: mix(a, WHITE, 0.35), 500: mix(a, WHITE, 0.15),
    600: a, 700: mix(a, BLACK, 0.15), 800: mix(a, BLACK, 0.3), 900: mix(a, BLACK, 0.45),
  };
  const bgs = [WHITE, s[50]];
  const ink = ensureOn(s[700], bgs, WCAG_TEXT);
  const inkStrong = ensureOn(s[900], bgs, WCAG_TEXT);
  const edge = ensureOn(a, [WHITE], WCAG_UI);
  const on600 = onColor(s[600]), on700 = onColor(s[700]), on800 = onColor(s[800]), on900 = onColor(s[900]);
  const soft = mix(on600, s[600], 0.2); // Nebentext auf der Akzentfläche (Zähler in aktiver Auswahl)
  const onSoft = contrast(soft, s[600]) >= WCAG_TEXT ? soft : on600;
  const hero = heroGradient(a);
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(s)) vars[`--color-brand-${k}`] = v;
  Object.assign(vars, {
    '--brand-on-600': on600, '--brand-on-700': on700, '--brand-on-800': on800, '--brand-on-900': on900, '--brand-on-soft': onSoft,
    '--brand-ink': ink, '--brand-ink-strong': inkStrong, '--brand-edge': edge,
    '--pd-accent': a, '--pd-on': on600, '--pd-ink': inkStrong,
    '--brand-hero-from': hero.from, '--brand-hero-mid': hero.mid, '--brand-hero-to': hero.to, '--brand-hero-on': hero.on,
  });
  return { vars, report: { button: contrast(on600, s[600]), buttonText: on600, ink: contrast(ink, WHITE), edge: contrast(edge, WHITE), print: contrast(on600, a), printText: on600 } };
}
export const THEME_VAR_NAMES = Object.keys(deriveTheme('#00616d').vars);

/** Standard-Akzent der Software (Logo und Farbfamilie in globals.css) – Vorschlagswert im Farbwähler */
export const DEFAULT_ACCENT = '#008291';

/** Hinweistext zur gewählten Farbe (leer, wenn alles unauffällig ist) */
export function accentHint(accent: string): string {
  if (!isHexColor(accent)) return 'Bitte einen Farbwert wie #008291 eintragen.';
  const t = deriveTheme(accent);
  const parts: string[] = [];
  if (t.report.buttonText !== WHITE) parts.push('Die Schrift auf Schaltflächen und im Kopf wird automatisch dunkel gesetzt.');
  if (contrast(accent, WHITE) < WCAG_UI) parts.push('Auf weißem Grund ist die Farbe sehr hell; Rahmen und Schrift in dieser Farbe werden automatisch abgedunkelt.');
  return parts.join(' ');
}
