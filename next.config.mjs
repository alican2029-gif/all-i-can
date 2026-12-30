/** Sicherheits-Header (AP H2). Die Content-Security-Policy mit Nonce setzt `middleware.ts` je Anfrage; hier stehen die festen Header.
 *  HSTS nur im Produktivbetrieb: Der Browser merkt sich es nur über HTTPS, `localhost:3001` bleibt davon unberührt. */
export const securityHeaders = (production = process.env.NODE_ENV === 'production') => [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), interest-cohort=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  // internes QM-System: nie in Suchmaschinen (zusätzlich robots.txt und Meta-Tag)
  { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
  ...(production ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: { ignoreBuildErrors: false },
  eslint: { ignoreDuringBuilds: true },
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders() }];
  },
};
export default nextConfig;
