import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

// Dynamisch, damit Next das Nonce der Content-Security-Policy (middleware.ts) an seine Skripte setzen kann.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'ALL I CAN – QM & QS Suite',
  description: 'QM & QS Suite: Fehleraufnahme, 5W/Ishikawa, 8D, Prozess-FMEA, Maßnahmen-Cockpit',
  manifest: '/manifest.webmanifest',
  icons: { icon: [{ url: '/icon.svg', type: 'image/svg+xml' }, { url: '/icon-192.png', sizes: '192x192', type: 'image/png' }], apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }] },
  appleWebApp: { capable: true, title: 'ALL I CAN', statusBarStyle: 'default' },
  applicationName: 'ALL I CAN',
  robots: { index: false, follow: false },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { themeColor: '#18181b', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
