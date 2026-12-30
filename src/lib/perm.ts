import type { AccessLevel, Role } from '../types';
import { featureOn, lagerAreaLabel } from './featureLogic';
import { getState, useStore } from './store';

export type Area = 'start' | 'lieferanten' | 'kosten' | 'dashboard' | 'fehler' | 'pruefmittel' | 'termine' | 'normen' | 'fehlerbilder' | 'pruefregeln' | 'analyse' | '8d' | 'fmea' | 'capa' | 'pruef' | 'mass' | 'pareto' | 'einstellungen' | 'sfm' | 'audit' | 'aufgaben' | 'projekte' | 'dokumente' | 'karten' | 'anlagen' | 'fsk' | 'schulungen' | 'struktur' | 'risiken' | 'managementbewertung' | 'verwaltung' | 'profil' | 'auswahllisten' | 'artikel' | 'uebergabe' | 'checklisten' | 'lpa' | 'team' | 'lehrlinge' | 'live' | 'pruef_lager' | 'zeugnis';

const ACCESS: Record<Role, Area[]> = {
  melder: ['aufgaben', 'fehler', 'sfm', 'pruef', 'dokumente', 'karten', 'anlagen', 'pruefmittel', 'struktur', 'uebergabe', 'lpa'],
  bearbeiter: ['dashboard', 'fsk', 'schulungen', 'struktur', 'risiken', 'managementbewertung', 'aufgaben', 'projekte', 'audit', 'fehler', 'sfm', 'analyse', '8d', 'fmea', 'pareto', 'capa', 'pruef', 'mass', 'dokumente', 'karten', 'anlagen', 'pruefmittel', 'termine', 'normen', 'fehlerbilder', 'pruefregeln', 'einstellungen', 'auswahllisten', 'artikel', 'lieferanten', 'kosten', 'uebergabe', 'checklisten', 'lpa', 'live'],
  leitung: ['dashboard', 'fsk', 'schulungen', 'struktur', 'risiken', 'managementbewertung', 'aufgaben', 'projekte', 'audit', 'fehler', 'sfm', 'analyse', '8d', 'fmea', 'pareto', 'capa', 'pruef', 'mass', 'dokumente', 'karten', 'anlagen', 'pruefmittel', 'termine', 'normen', 'fehlerbilder', 'pruefregeln', 'einstellungen', 'auswahllisten', 'artikel', 'lieferanten', 'kosten', 'uebergabe', 'checklisten', 'lpa', 'live'],
  leser: ['dashboard', 'fsk', 'schulungen', 'struktur', 'risiken', 'managementbewertung', 'projekte', 'audit', 'sfm', '8d', 'fmea', 'pareto', 'pruef', 'mass', 'dokumente', 'karten', 'anlagen', 'pruefmittel', 'termine', 'normen', 'fehlerbilder', 'pruefregeln', 'artikel', 'lieferanten', 'kosten', 'uebergabe', 'checklisten', 'lpa'],
};

/** Fachliche Freigabe nach Rechte-Stufe, dazu persönliche Bereichs-Einschränkung und Verwaltung nur für Host/Admin */
export const rightsAccess = (role: Role, area: Area) => {
  const s = getState();
  // Team-Board sehen alle, auch mit Bereichs-Einschränkung und am Tablet
  if (area === 'profil' || area === 'start' || area === 'team') return !!s.userLevel;
  // Lehrlingsplan: ab „Bearbeiten & Freigeben“ oder als hinterlegte Ausbildungsperson (der Server liefert nur eigene)
  if (area === 'lehrlinge') return ['host', 'admin', 'freigabe'].includes(s.userLevel ?? '') || !!s.apprenticeships?.length;
  if (area === 'verwaltung') return s.userLevel === 'host' || s.userLevel === 'admin';
  if (!ACCESS[role].includes(area)) return false;
  // Prüfkarten an der Maschine sind gültige Dokumente: wer Dokumente sehen darf, darf auch die Werker-Ansicht öffnen
  return !s.allowedAreas || s.allowedAreas.includes(area) || area === 'aufgaben' || (area === 'karten' && s.allowedAreas.includes('dokumente'));
};
/** Rechte UND Modul der Firma (Feature-Flags, 7a): ein ausgeschaltetes Modul verschwindet aus Menü, Suche, Start und Direktaufruf */
export const canAccess = (role: Role, area: Area) => rightsAccess(role, area) && featureOn(getState().features, area);
/** Alle Bereiche, die eine Rechte-Stufe grundsätzlich sehen darf (für die Bereichs-Auswahl in der Verwaltung) */
export const areasForRole = (role: Role) => ACCESS[role].filter((a) => a !== 'einstellungen');
export const AREA_LABEL: Record<Area, string> = { lpa: 'LPA-Audits', start: 'Start', lieferanten: 'Lieferanten', kosten: 'Fehlerkosten & Einsparungen', dashboard: 'Kennzahlen', aufgaben: 'Meine Aufgaben', pareto: 'Produkt-Pareto', fehler: 'Fehleraufnahme', sfm: 'Shopfloor-Meeting (OPL)', pruef: 'Wareneingangsprüfung', mass: 'Maßprotokoll', analyse: '5W & Ishikawa', '8d': '8D-Reports', capa: 'Maßnahmen-Cockpit (CAPA)', fmea: 'FMEA-Ordner', projekte: 'Projekte', audit: 'Audits', termine: 'Termine & Fristen', dokumente: 'Dokumente', karten: 'Prüfkarten an der Maschine', anlagen: 'Anlagen', pruefmittel: 'Prüfmittel', normen: 'Toleranztabellen', fehlerbilder: 'Fehlerbild-Katalog', pruefregeln: 'Prüfregeln & Lagerplätze', fsk: 'Fehlersammelkarte', schulungen: 'Schulungen & Qualifikationen', struktur: 'Prozesslandkarte & Organigramm', risiken: 'Risiken & Chancen', managementbewertung: 'Managementbewertung', einstellungen: 'Einstellungen', verwaltung: 'Verwaltung', profil: 'Mein Profil', auswahllisten: 'Auswahllisten', artikel: 'Artikelstamm', uebergabe: 'Schichtübergabe', checklisten: 'Checklisten', team: 'Team-Board', lehrlinge: 'Lehrlingsplan', live: 'Live-Sitzungen', pruef_lager: 'Prüflager & Lagerplätze (Teil des Prüf-Routings)', zeugnis: 'Zeugnisprüfung (Teil des Prüf-Routings)' };

/** Lagerplatz-/Prüflager-Teil des Prüf-Routings an? (Teil-Flag pruef_lager; aus = „Wareneingangsprüfung“ ohne Lagerort, Scan und Umbuchung) */
export const lagerOn = () => featureOn(getState().features, 'pruef_lager');
export const useLager = () => useStore((s) => featureOn(s.features, 'pruef_lager'));
/** Anzeigename eines Bereichs; Prüf-Routing heißt ohne Lagerteil „Wareneingangsprüfung“, die Regelseite „Prüfregeln“ */
export const areaLabelFor = (area: Area, lager: boolean, fallback: string = AREA_LABEL[area]): string => lagerAreaLabel(area, lager, fallback);
export const areaLabel = (area: Area, fallback?: string) => areaLabelFor(area, lagerOn(), fallback);
export const homeFor = (_role: Role): string => '/start';

export interface Perm {
  role: Role;
  level: AccessLevel | undefined;
  /** Benutzer, Rechte, Unternehmen, Integrationen verwalten (Host, Administrator) */
  manageUsers: boolean;
  /** Sicherheitsrichtlinie, Host-Übertragung, Datensicherung einspielen (nur Host) */
  isHost: boolean;
  createDefect: boolean;
  editDefect: boolean; // Bearbeiter/Leitung (Melder nur eigene, solange offen – siehe Fehler.tsx)
  editAnalysis: boolean;
  edit8D: boolean;
  editFmea: boolean;
  editCapa: boolean;
  /** Shopfloor-OPL: Punkte einbringen (alle außer Leser) bzw. Maßnahmen festlegen, Meeting moderieren, schließen */
  raiseSfm: boolean;
  /** Audits planen, durchführen, Bericht einreichen (Bearbeiter) – Freigabe, Auditprogramm-Termine: QM-Leitung */
  editAudit: boolean;
  /** Projekte anlegen und bearbeiten (Bearbeiter, QM-Leitung); A-Gates, Lasten-/Pflichtenheft-Freigabe nur QM-Leitung */
  editProject: boolean;
  editSfm: boolean;
  /** Dokumentenlenkung: Dokumente anlegen, Revisionen bearbeiten und einreichen (Bearbeiter, QM-Leitung) – Freigabe und Zurückziehen nur QM-Leitung */
  editDok: boolean;
  submit: boolean; // zur Prüfung einreichen
  approve: boolean; // freigeben
  editSettings: boolean;
  seeOnlyReleased: boolean;
  seeOnlyOwn: boolean;
}

export const permsFor = (role: Role, level?: AccessLevel): Perm => ({
  role,
  level,
  manageUsers: level === 'host' || level === 'admin',
  isHost: level === 'host',
  createDefect: role !== 'leser',
  editDefect: role === 'bearbeiter' || role === 'leitung',
  editAnalysis: role === 'bearbeiter' || role === 'leitung',
  edit8D: role === 'bearbeiter' || role === 'leitung',
  editFmea: role === 'bearbeiter' || role === 'leitung',
  editCapa: role === 'bearbeiter' || role === 'leitung',
  raiseSfm: role !== 'leser',
  editAudit: role === 'bearbeiter' || role === 'leitung',
  editProject: role === 'bearbeiter' || role === 'leitung',
  editSfm: role === 'bearbeiter' || role === 'leitung',
  editDok: role === 'bearbeiter' || role === 'leitung',
  submit: role === 'bearbeiter' || role === 'leitung',
  approve: role === 'leitung',
  editSettings: level === 'host' || level === 'admin',
  seeOnlyReleased: role === 'leser',
  seeOnlyOwn: role === 'melder',
});

export const usePerm = (): Perm => { const role = useStore((s) => s.role); const level = useStore((s) => s.userLevel); return permsFor(role, level); };

export const MATRIX: { recht: string; melder: boolean; bearbeiter: boolean; leitung: boolean; leser: boolean }[] = [
  { recht: 'Fehler & Fotos erfassen (Modul 1)', melder: true, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Nur eigene Meldungen sehen', melder: true, bearbeiter: false, leitung: false, leser: false },
  { recht: 'Alle Meldungen ansehen & ergänzen', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: '5W / Ishikawa bearbeiten (Modul 2)', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: '8D-Entwürfe bearbeiten (Modul 3)', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'FMEA bearbeiten (Modul 4)', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Shopfloor-OPL: Punkt einbringen, eigene Sofortmaßnahme abhaken', melder: true, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Shopfloor-Meeting moderieren, Maßnahmen festlegen, Punkte schließen / eskalieren', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Audits planen, durchführen, Feststellungen & Bericht erstellen', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Auditbericht freigeben (SHA-256), Feststellungen schließen', melder: false, bearbeiter: false, leitung: true, leser: false },
  { recht: 'Freigegebene Auditberichte lesen', melder: false, bearbeiter: true, leitung: true, leser: true },
  { recht: 'Projekte anlegen, Benchmark, Recherchen, Lasten-/Pflichtenheft, Plan bearbeiten', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Lasten-/Pflichtenheft freigeben, Phasen-Gates von A-Projekten entscheiden', melder: false, bearbeiter: false, leitung: true, leser: false },
  { recht: 'Gültige Dokumente lesen, herunterladen, Lesebestätigung geben', melder: true, bearbeiter: true, leitung: true, leser: true },
  { recht: 'Prüfkarten an der Maschine ansehen (Werker-Ansicht), neue Fassung bestätigen', melder: true, bearbeiter: true, leitung: true, leser: true },
  { recht: 'Kompetenzmatrix & Mitarbeiter-Akten ansehen', melder: false, bearbeiter: true, leitung: true, leser: true },
  { recht: 'Prozesslandkarte & Organigramm ansehen', melder: true, bearbeiter: true, leitung: true, leser: true },
  { recht: 'Prozesse, Rollen und Abteilungen pflegen, KI-Vorlage übernehmen', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Prozesslandkarte & Organigramm freigeben (SHA-256)', melder: false, bearbeiter: false, leitung: true, leser: false },
  { recht: 'Risiken & Chancen (Risikomatrix) ansehen', melder: false, bearbeiter: true, leitung: true, leser: true },
  { recht: 'Risiken/Chancen anlegen, Maßnahmen und Wirksamkeit eintragen', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Risiko akzeptieren', melder: false, bearbeiter: false, leitung: true, leser: false },
  { recht: 'Managementbewertung ansehen', melder: false, bearbeiter: true, leitung: true, leser: true },
  { recht: 'Managementbewertung vorbereiten (KI-Analyse, Themen, Beschlüsse)', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Managementbewertung als Geschäftsführung freigeben (SHA-256)', melder: false, bearbeiter: false, leitung: true, leser: false },
  { recht: 'Schulungen planen, Teilnahme/Wirksamkeit eintragen, Mitarbeiter & Qualifikationen pflegen', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Fehlersammelkarte & Trend-Warnungen ansehen (nur Auswertung)', melder: false, bearbeiter: true, leitung: true, leser: true },
  { recht: 'Anlagen und Prüfmittel ansehen, Defekt melden (sperrt sofort)', melder: true, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Anlagen und Prüfmittel anlegen, Wartung/Kalibrierung mit Protokoll eintragen, Reparatur bestätigen, Dokumente hochladen', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Dokumente anlegen, neue Revision bearbeiten, zur Prüfung einreichen', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Dokumente freigeben (SHA-256), zurückziehen, Überprüfung bestätigen', melder: false, bearbeiter: false, leitung: true, leser: false },
  { recht: 'Archiv (ersetzte Revisionen, zurückgezogene Dokumente) einsehen', melder: false, bearbeiter: true, leitung: true, leser: true },
  { recht: 'Meine Aufgaben (persönliche OPL) sehen und abhaken', melder: true, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Maßnahmen-Cockpit bedienen (Modul 5)', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: '8D / FMEA auf „Freigegeben“ setzen', melder: false, bearbeiter: false, leitung: true, leser: false },
  { recht: 'Freigegebene 8D & Auswertungen lesen', melder: false, bearbeiter: true, leitung: true, leser: true },
  { recht: 'Prüfaufträge anlegen / ERP-Import (Modul 6)', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Wareneingang buchen, Prüfling liefern, umbuchen (je Abteilung)', melder: true, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Prüfentscheidung i.O. / n.i.O., Maßprotokoll (Modul 7)', melder: false, bearbeiter: true, leitung: true, leser: false },
  { recht: 'Sonderfreigabe trotz NON-CONFORM, Toleranztabellen, Prüfregeln & Lagerplätze ändern', melder: false, bearbeiter: false, leitung: true, leser: false },
  { recht: 'KI-Anbindung wählen und n8n testen', melder: false, bearbeiter: false, leitung: true, leser: false },
];
