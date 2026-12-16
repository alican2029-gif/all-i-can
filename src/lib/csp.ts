// Content-Security-Policy je Anfrage (AP H2). Das Nonce erzeugt `middleware.ts` pro Aufruf; 'strict-dynamic' lässt Skripte zu,
// die ein vertrauenswürdiges Skript nachlädt (Next-Chunks), und ignoriert dabei Host-Listen. Reine Funktion, damit sie testbar ist.
export interface CspOptions {
  nonce: string;
  /** Entwicklungsserver: React-Refresh braucht 'unsafe-eval' */
  dev?: boolean;
  /** NEXT_PUBLIC_SUPABASE_URL (leer = lokaler Prototyp) */
  supabaseUrl?: string;
  /** HTTPS-Betrieb: unsichere Unterressourcen automatisch auf https umstellen */
  production?: boolean;
}

/** Ursprung (https://host) und passender WebSocket-Ursprung (wss://host); ungültige oder fremde Werte ergeben nichts */
export function supabaseOrigins(url?: string): { http: string; ws: string } | null {
  try {
    const u = new URL(url ?? '');
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return { http: u.origin, ws: `${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}` };
  } catch { return null; }
}

export function buildCsp(o: CspOptions): string {
  const sb = supabaseOrigins(o.supabaseUrl);
  const script = [`'self'`, `'nonce-${o.nonce}'`, `'strict-dynamic'`, `'wasm-unsafe-eval'`, ...(o.dev ? [`'unsafe-eval'`] : [])];
  // Lokale KI (Ollama) direkt aus dem Browser nur unter den Standard-Adressen; sonst läuft sie über /api/ollama.
  const connect = [`'self'`, ...(sb ? [sb.http, sb.ws] : []), 'http://localhost:11434', 'http://127.0.0.1:11434', ...(o.dev ? ['ws://localhost:3001', 'ws://127.0.0.1:3001'] : [])];
  const d: Record<string, string[]> = {
    'default-src': [`'self'`],
    'script-src': script,
    'style-src': [`'self'`, `'unsafe-inline'`],
    'img-src': [`'self'`, 'data:', 'blob:', ...(sb ? [sb.http] : [])],
    'media-src': [`'self'`, 'blob:', ...(sb ? [sb.http] : [])],
    'font-src': [`'self'`, 'data:'],
    'connect-src': connect,
    'worker-src': [`'self'`, 'blob:'],
    'object-src': [`'self'`, 'blob:'],
    'frame-src': [`'none'`],
    'manifest-src': [`'self'`],
    'base-uri': [`'self'`],
    'form-action': [`'self'`],
    'frame-ancestors': [`'none'`],
  };
  const parts = Object.entries(d).map(([k, v]) => `${k} ${v.join(' ')}`);
  if (o.production) parts.push('upgrade-insecure-requests');
  return parts.join('; ');
}
