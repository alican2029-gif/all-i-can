// Erscheinungsbild je Firma (7b): nur noch das Firmenlogo (Prüfung wie am Server) – reine Logik ohne DOM, ohne Laufzeit-Importe.
// Die frühere Akzentfarbe der Firma ist entfallen (Stufe B1: eine feste Marke Weiß/Fast-Schwarz/Orange); die Spalte `accent` bleibt in der Datenbank ungenutzt.
// Die Grenzen und die Datei-Signaturen spiegeln supabase/migrations/20261216110000_branding.sql (brandingLogic.test.ts liest die Migration).
// Verbindlich prüft der Server (branding_save); hier dieselben Regeln vorab, damit die Oberfläche früh und verständlich meldet.

export const LOGO_MAX_BYTES = 204800;         // 200 KB
export const LOGO_MAX_BASE64 = 280000;        // 200 KB als Base64 (4/3) plus Reserve
export const LOGO_MAX_PIXELS = 4096;          // PNG laut Server
export const LOGO_TARGET_PIXELS = 512;        // der Browser verkleinert das Logo vor dem Senden auf höchstens so viele Bildpunkte
export const LOGO_MIMES = ['image/png', 'image/jpeg'] as const;
export type LogoMime = (typeof LOGO_MIMES)[number];

export interface Branding {
  /** Base64 ohne Präfix; null = kein Logo (oder nicht mitgeladen) */
  logo: string | null;
  logoMime: LogoMime | null;
  logoBytes: number | null;
  logoSha256: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}
export const EMPTY_BRANDING: Branding = { logo: null, logoMime: null, logoBytes: null, logoSha256: null, updatedAt: null, updatedBy: null };

/** Antwort von branding_get → Branding (alles Unerwartete fällt auf „Standard“) */
export function brandingFromRow(d: unknown): Branding {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return EMPTY_BRANDING;
  const r = d as Record<string, unknown>;
  const mime = r.logo_mime === 'image/png' || r.logo_mime === 'image/jpeg' ? r.logo_mime : null;
  const logo = typeof r.logo === 'string' && mime ? r.logo : null;
  return {
    logo, logoMime: mime,
    logoBytes: typeof r.logo_bytes === 'number' ? r.logo_bytes : null,
    logoSha256: typeof r.logo_sha256 === 'string' ? r.logo_sha256 : null,
    updatedAt: typeof r.updated_at === 'string' ? r.updated_at : null,
    updatedBy: typeof r.updated_by === 'string' ? r.updated_by : null,
  };
}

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
