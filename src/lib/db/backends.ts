// Bereichs-Schalter local | supabase (AP 1). Umgestellte und lokale Bereiche laufen nebeneinander.
//   NEXT_PUBLIC_DATA_BACKEND        = local | supabase   (Standard für alle Bereiche, Vorgabe local)
//   NEXT_PUBLIC_DATA_BACKEND_AREAS  = "stammdaten=supabase,artikel=local"   (einzelne Bereiche abweichend)
// Ein Bereich läuft nur dann über Supabase, wenn es für ihn einen Adapter gibt (adapter.ts) – sonst bleibt er lokal.
// „konto“ (Benutzer, Firma, Sicherheit) läuft immer über Supabase, sobald Supabase eingerichtet ist: die Anmeldung hängt daran.
import { cloudEnabled } from './env';

export const DATA_AREAS = {
  konto: { label: 'Benutzer, Firma & Sicherheit', step: '1b' },
  stammdaten: { label: 'Stammdaten (Abteilungen, Lagerorte, Schichten, Dokumentarten)', step: '1c' },
  auswahllisten: { label: 'Auswahllisten', step: '1c' },
  artikel: { label: 'Artikelstamm', step: '1c' },
  struktur: { label: 'Prozesslandkarte & Organigramm', step: '1d' },
  schulungen: { label: 'Schulungen & Qualifikationen', step: '1d' },
  anlagen: { label: 'Anlagen & Prüfmittel', step: '1d' },
  risiken: { label: 'Risiken & Managementbewertung', step: '1d' },
} as const;
export type DataArea = keyof typeof DATA_AREAS;
export type Backend = 'local' | 'supabase';

const parse = (v: string | undefined): Backend | null => (v === 'supabase' ? 'supabase' : v === 'local' ? 'local' : null);
const DEFAULT: Backend = parse((process.env.NEXT_PUBLIC_DATA_BACKEND ?? '').trim()) ?? 'local';
const OVERRIDES: Partial<Record<DataArea, Backend>> = Object.fromEntries(
  (process.env.NEXT_PUBLIC_DATA_BACKEND_AREAS ?? '').split(',').map((x) => x.split('=').map((y) => y.trim()))
    .filter(([k, v]) => k in DATA_AREAS && parse(v)).map(([k, v]) => [k, parse(v)]),
);

/** Gewünschter Schalter laut Umgebung (ohne Prüfung, ob ein Adapter existiert) */
export function wantedBackend(area: DataArea): Backend {
  if (!cloudEnabled) return 'local';
  if (area === 'konto') return 'supabase';
  return OVERRIDES[area] ?? DEFAULT;
}
