// Setzt je Anfrage ein neues Nonce und die Content-Security-Policy (AP H2). Statische Dateien (Skripte, Bilder, Vendor-Dateien) laufen daran vorbei.
import { NextResponse, type NextRequest } from 'next/server';
import { buildCsp } from './src/lib/csp';

export function middleware(req: NextRequest) {
  // Transportdateien gehören nie in den Webroot (QA-Lauf 1, F1); sollte dort wieder etwas liegen, wird es nicht ausgeliefert
  if (req.nextUrl.pathname.startsWith('/_sql')) return new NextResponse(null, { status: 404 });
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp({
    nonce, dev: process.env.NODE_ENV !== 'production', production: process.env.NODE_ENV === 'production',
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  });
  const headers = new Headers(req.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp); // Next liest das Nonce aus der Anfrage und setzt es an seine Skripte
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  return res;
}

export const config = {
  matcher: [{ source: '/((?!_next/static|_next/image|vendor/|favicon.ico|icon|apple-touch-icon|manifest.webmanifest|occt-worker.js).*)', missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }] }],
};
