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
  lieferanten: { label: 'Lieferantenstamm', step: '3a' },
  kosten: { label: 'Fehlerkosten & Einsparungen', step: '3f' },
  struktur: { label: 'Prozesslandkarte & Organigramm', step: '1d' },
  schulungen: { label: 'Schulungen & Qualifikationen', step: '1d' },
  anlagen: { label: 'Anlagen & Prüfmittel', step: '1d' },
  risiken: { label: 'Risiken & Managementbewertung', step: '1d' },
  massnahmen: { label: 'Maßnahmen-Cockpit', step: '1e' },
  fehler: { label: 'Fehlermeldungen, Analysen & 8D', step: '1e' },
  shopfloor: { label: 'Shopfloor-OPL & Meetings', step: '1e' },
  fehlerbilder: { label: 'Fehlerbild-Katalog', step: '1f' },
  pruefen: { label: 'Prüf-Routing, Maßprotokolle & Toleranztabellen', step: '1f' },
  pruefkarten: { label: 'Arbeitsplätze, Prüfmittel & Prüfergebnisse', step: '1f' },
  fmea: { label: 'FMEA-Ordner (Projekte, FMEA, Bausteine, Versionen)', step: '1g' },
  pareto: { label: 'Produkt-Pareto (Liefermengen, Bewertung, Abschlüsse)', step: '1g' },
  audits: { label: 'Audits, Feststellungen & Termine', step: '1h' },
  projekte: { label: 'Projekte (Lasten-/Pflichtenheft, Plan, Gates)', step: '1h' },
  dokumente: { label: 'Dokumentensteuerung (Register, Revisionen, Freigaben, Lesebestätigungen)', step: '1i' },
  dateien: { label: 'Dateien (Zeichnungen, Dokument-Dateien, Fotos, Bilder) im Storage', step: '1j' },
  uebergabe: { label: 'Schichtübergabe / Logbuch', step: '5e' },
  benachrichtigungen: { label: 'Benachrichtigungen (Glocke, Erinnerungen)', step: '5j' },
  checklisten: { label: 'Checklisten-Editor', step: 'B1' },
  lpa: { label: 'LPA-Audits (Durchführung & Plan)', step: 'B2/B3' },
  feedback: { label: 'Abschluss-Feedback (8D, Projekte)', step: 'B7' },
  team: { label: 'Team-Board', step: 'B9' },
  lehrlinge: { label: 'Lehrlingsplan', step: 'B10' },
  sitzungen: { label: 'Live-Sitzungen (QR-Beitritt)', step: '4b' },
} as const;
export type DataArea = keyof typeof DATA_AREAS;
/** Bereiche, die nur zusammen mit anderen über Supabase laufen können – sonst bleiben sie lokal.
 *  massnahmen → risiken: sonst landeten lokale Risiko-Maßnahmen im (dann nicht mehr lokal gespeicherten) Bestand measures.
 *  fehler → massnahmen: der kurze Weg prüft am Server die Maßnahmen der Analyse.
 *  shopfloor → fehler, massnahmen: Eskalation (Meldung, Analyse) und Langfristmaßnahme – Verweise zeigen nie auf lokale Datensätze.
 *  fehlerbilder → artikel: der Server prüft Produktgruppe, Produkt und Variante eines Fehlerbilds.
 *  pruefen → fehler, stammdaten: n.i.O. legt eine Fehlermeldung an; Prüf- und Zielplätze rechnet der Server aus den Lagerorten.
 *  pruefkarten → fehler: n.i.O. an der Maschine legt eine gesperrte Fehlermeldung an, die der Server prüft.
 *  fmea → fehler, massnahmen: Verweise auf 8D-Reports, Maßnahmen der Fehlerketten im Bestand measures.
 *  pareto → fehler, massnahmen, fehlerbilder: Auswertung über Meldungen und Katalog, Maßnahmen im Bestand measures.
 *  audits → massnahmen, struktur: Maßnahmen der Feststellungen im Bestand measures, Prozess der Landkarte als echter Verweis.
 *  projekte → fmea: Verknüpfung mit FMEA-Projekt und FMEA-Dokumenten.
 *  kosten → fehler, massnahmen: Buchungen zeigen auf Fehlermeldungen und Maßnahmen, die der Server prüft.
 *  uebergabe → stammdaten, auswahllisten, pruefkarten: Schichten, Shopfloor-Bereiche und Arbeitsplätze prüft der Server.
 *  lpa → checklisten, massnahmen, dateien: freigegebene Stände, Maßnahmen zu Abweichungen und Fotos prüft der Server.
 *  feedback → fehler, projekte: der Server prüft den abgeschlossenen 8D-Report bzw. das Projekt.
 *  team → schulungen, pruefkarten: Teams und Personennamen prüft der Server.
 *  lehrlinge → schulungen, benachrichtigungen: Mitarbeiterstamm, Qualifikationen und die Glocke.
 *  benachrichtigungen → uebergabe: der Server erinnert nur an Übergaben, die in Supabase liegen.
 *  dokumente → stammdaten: Nummernformat und Kürzel der Dokumentarten (org_settings.doc_kinds) rechnet der Server. */
export const AREA_REQUIRES: Partial<Record<DataArea, DataArea[]>> = { massnahmen: ['risiken'], fehler: ['massnahmen'], shopfloor: ['fehler', 'massnahmen'], fehlerbilder: ['artikel'], pruefen: ['fehler', 'stammdaten'], pruefkarten: ['fehler'], fmea: ['fehler', 'massnahmen'], pareto: ['fehler', 'massnahmen', 'fehlerbilder'], audits: ['massnahmen', 'struktur'], projekte: ['fmea'], dokumente: ['stammdaten'], kosten: ['fehler', 'massnahmen'], uebergabe: ['stammdaten', 'auswahllisten', 'pruefkarten'], benachrichtigungen: ['uebergabe'], checklisten: ['struktur', 'pruefkarten'], lpa: ['checklisten', 'massnahmen', 'dateien'], feedback: ['fehler', 'projekte'], team: ['schulungen', 'pruefkarten'], lehrlinge: ['schulungen', 'benachrichtigungen'] };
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
