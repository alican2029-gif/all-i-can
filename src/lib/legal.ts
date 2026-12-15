/**
 * Pflichtangaben für Impressum und Datenschutzerklärung – an EINER Stelle.
 * Alles in [eckigen Klammern] ist ein Platzhalter und muss vom Betreiber ausgefüllt werden.
 * Es werden bewusst KEINE Angaben erfunden. Rechtsgrundlagen und Speicherdauern sind mit
 * dem Anwalt abzustimmen (siehe „Für den Anwalt“ im Prüfbericht).
 */
export const LEGAL = {
  stand: '[PLATZHALTER: Stand der Angaben, z. B. Datum]',

  // ---- Impressum / Offenlegung (§ 5 ECG, § 14 UGB bzw. § 63 GewO, § 25 MedienG) ----
  anbieter: '[PLATZHALTER: Name bzw. Firma laut Firmenbuch]',
  rechtsform: '[PLATZHALTER: Rechtsform, z. B. Einzelunternehmen / e.U. / GmbH]',
  anschrift: '[PLATZHALTER: Straße Hausnummer, PLZ Ort, Land]',
  email: '[PLATZHALTER: E-Mail-Adresse]',
  telefon: '[PLATZHALTER: Telefonnummer]',
  firmenbuch: '[PLATZHALTER: Firmenbuchnummer und Firmenbuchgericht – falls eingetragen, sonst Zeile löschen]',
  uid: '[PLATZHALTER: UID-Nummer – falls vorhanden]',
  gegenstand: '[PLATZHALTER: Unternehmensgegenstand]',
  gewerbe: '[PLATZHALTER: Gewerbe / Berufsrecht und Gewerbebehörde]',
  kammer: '[PLATZHALTER: Kammer- bzw. Verbandszugehörigkeit, z. B. Wirtschaftskammer … , Fachgruppe …]',
  vertretung: '[PLATZHALTER: vertretungsbefugte Person(en) / Geschäftsführung – bei Gesellschaften]',
  medieninhaber: '[PLATZHALTER: Medieninhaber (Name, Wohnort bzw. Sitz)]',
  blattlinie: '[PLATZHALTER: grundlegende Richtung (Blattlinie)]',

  // ---- Datenschutz ----
  verantwortlicher: '[PLATZHALTER: Verantwortlicher im Sinne der DSGVO – Name, Anschrift, E-Mail]',
  dsb: '[PLATZHALTER: Datenschutzbeauftragter – falls bestellt, sonst Zeile löschen]',
  hosting: '[PLATZHALTER: Wo die App ausgeliefert wird – Hoster, Sitz, Land, Auftragsverarbeitungsvertrag ja/nein]',
  kontaktBetroffene: '[PLATZHALTER: Kontakt für Auskunft, Berichtigung, Löschung]',
};

export const isPlaceholder = (s: string) => /\[PLATZHALTER/.test(s);

/** Verwendete Fremdsoftware (aus den Paketangaben – keine Bilder/Fotos Dritter enthalten) */
export const LICENSES: { name: string; use: string; license: string; url: string }[] = [
  { name: 'React / React DOM', use: 'Oberfläche', license: 'MIT', url: 'https://github.com/facebook/react' },
  { name: 'Next.js', use: 'Web-Rahmen', license: 'MIT', url: 'https://github.com/vercel/next.js' },
  { name: 'Tailwind CSS', use: 'Gestaltung', license: 'MIT', url: 'https://github.com/tailwindlabs/tailwindcss' },
  { name: 'react-icons', use: 'Icon-Paket', license: 'MIT', url: 'https://github.com/react-icons/react-icons' },
  { name: 'Lucide Icons (über react-icons/lu)', use: 'Symbole', license: 'ISC', url: 'https://github.com/lucide-icons/lucide' },
  { name: 'JSZip', use: 'Excel-Export', license: 'MIT oder GPLv3 (genutzt unter MIT)', url: 'https://github.com/Stuk/jszip' },
  { name: 'supabase-js', use: 'Anbindung an die Datenbank (Supabase)', license: 'MIT', url: 'https://github.com/supabase/supabase-js' },
  { name: 'PDF.js (pdfjs-dist)', use: 'PDF-Zeichnungen anzeigen, Maßtexte lesen (Maßprotokoll), Text für den Datei-Import lesen', license: 'Apache-2.0', url: 'https://github.com/mozilla/pdf.js' },
  { name: 'three.js', use: '3D-Ansicht von STL/STEP-Modellen (Maßprotokoll)', license: 'MIT', url: 'https://github.com/mrdoob/three.js' },
  { name: 'occt-import-js', use: 'STEP-Dateien lesen (WebAssembly, eigene Datei, unverändert)', license: 'LGPL-2.1', url: 'https://github.com/kovacsv/occt-import-js' },
  { name: 'Open CASCADE Technology (in occt-import-js)', use: 'Geometrie-Kern für STEP (eigene, austauschbare WebAssembly-Datei)', license: 'LGPL-2.1 mit Open-CASCADE-Ausnahme', url: 'https://dev.opencascade.org/resources/licensing' },
];

// ---- Zustimmung Spracheingabe (nur lokal gemerkt; Widerruf unter „Mein Profil“) ----
const SPEECH_KEY = 'allican.consent.speech';
export const speechConsent = (): string | null => { try { return localStorage.getItem(SPEECH_KEY); } catch { return null; } };
export const setSpeechConsent = (on: boolean) => { try { if (on) localStorage.setItem(SPEECH_KEY, new Date().toISOString()); else localStorage.removeItem(SPEECH_KEY); } catch { /* privat-Modus */ } };
