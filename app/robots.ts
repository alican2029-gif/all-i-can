import type { MetadataRoute } from 'next';

// Internes QM-System: keine Suchmaschine soll Seiten oder Gäste-Links aufnehmen.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', disallow: '/' } };
}
