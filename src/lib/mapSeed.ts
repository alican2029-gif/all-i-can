// Beispieldaten Prozesslandkarte & Organigramm – passend zu den übrigen Demo-Daten (Muster Fertigung GmbH, fiktive Personen).
// Absichtlich mit zwei Lücken, damit der KI-Assistent etwas zu zeigen hat: Leitung Vertrieb unbesetzt, Stabsstelle Sicherheit ohne Vertretung.
import type { AppState, MapProcess, OrgRole, OrgUnit } from '../types';

const NOW = () => new Date().toISOString();
const BY = 'Beispieldaten';

const U: [string, string, string, string | null][] = [
  ['ou-gf', 'Geschäftsführung', 'GF', null], ['ou-qm', 'Qualitätsmanagement', 'QM', 'ou-gf'], ['ou-vt', 'Vertrieb', 'VT', 'ou-gf'], ['ou-te', 'Technik', 'TE', 'ou-gf'],
  ['ou-pr', 'Produktion', 'PR', 'ou-gf'], ['ou-lo', 'Logistik', 'LO', 'ou-gf'], ['ou-ek', 'Einkauf', 'EK', 'ou-gf'], ['ou-hr', 'Personal', 'HR', 'ou-gf'],
];
// id, Titel, Abteilung, berichtet an, Inhaber, Vertretung, Stabsstelle
const R: [string, string, string, string | null, string, string, boolean][] = [
  ['ro-gf', 'Geschäftsführung', 'ou-gf', null, 'C. Modell (GF)', 'M. Muster (Technik)', false],
  ['ro-qm', 'Leitung Qualitätsmanagement', 'ou-qm', 'ro-gf', 'A. Beispiel (QS)', 'E. Vorbild (QS)', true],
  ['ro-sfk', 'Sicherheitsfachkraft', 'ou-gf', 'ro-gf', 'Sicherheitsfachkraft (extern)', '', true],
  ['ro-qs', 'Qualitätsprüfung', 'ou-qm', 'ro-qm', 'E. Vorbild (QS)', 'A. Beispiel (QS)', false],
  ['ro-vt', 'Leitung Vertrieb', 'ou-vt', 'ro-gf', '', '', false],
  ['ro-te', 'Leitung Technik', 'ou-te', 'ro-gf', 'M. Muster (Technik)', 'N. Neutral (AV)', false],
  ['ro-av', 'Arbeitsvorbereitung', 'ou-te', 'ro-te', 'N. Neutral (AV)', '', false],
  ['ro-ih', 'Instandhaltung', 'ou-te', 'ro-te', 'H. Prototyp (Instandhaltung)', 'M. Muster (Technik)', false],
  ['ro-pr', 'Leitung Produktion', 'ou-pr', 'ro-gf', 'G. Generisch (Produktion)', 'M. Mustermann (Zuschnitt)', false],
  ['ro-zu', 'Schichtleitung Zuschnitt', 'ou-pr', 'ro-pr', 'M. Mustermann (Zuschnitt)', 'F. Schema (Zuschnitt)', false],
  ['ro-st', 'Teamleitung Stanzerei', 'ou-pr', 'ro-pr', 'R. Fiktiv (Stanzerei)', '', false],
  ['ro-be', 'Teamleitung Beschichtung', 'ou-pr', 'ro-pr', 'L. Test (Beschichtung)', '', false],
  ['ro-mo', 'Vorarbeiter Montage', 'ou-pr', 'ro-pr', 'S. Test (Montage)', 'A. Exempel (Montage)', false],
  ['ro-lo', 'Leitung Logistik', 'ou-lo', 'ro-gf', 'J. Entwurf (Logistik)', 'A. Anonym (Versand)', false],
  ['ro-we', 'Wareneingang', 'ou-lo', 'ro-lo', 'M. Probe (Wareneingang)', '', false],
  ['ro-vs', 'Teamleitung Versand', 'ou-lo', 'ro-lo', 'A. Anonym (Versand)', 'M. Modul (Versand)', false],
  ['ro-ek', 'Leitung Einkauf', 'ou-ek', 'ro-gf', 'K. Vorlage (Einkauf)', '', false],
  ['ro-hr', 'Personal', 'ou-hr', 'ro-gf', 'D. Dummy (Personal)', 'C. Modell (GF)', false],
];
type PS = [string, string, MapProcess['type'], string, string, string, string, string, { docIds?: string[]; locations?: string[]; teams?: string[]; auditAreas?: string[] }];
// id, Name, Art, Verantwortung, Zweck, Input, Output, Kennzahl, Verknüpfungen
const PR: PS[] = [
  ['mp-f1', 'Strategie & Managementbewertung', 'fuehrung', 'ro-gf', 'Ziele, Kontext, Risiken und Chancen festlegen; jährliche Managementbewertung', 'Kennzahlen, Auditergebnisse, Kundenrückmeldungen', 'Ziele, Entscheidungen, Ressourcen', 'Zielerreichung in %', { docIds: ['dok-qh001'], auditAreas: ['Geschäftsleitung'] }],
  ['mp-f2', 'Qualitäts- & Risikomanagement', 'fuehrung', 'ro-qm', 'Managementsystem pflegen, Risiken bewerten (FMEA), Vorgaben lenken', 'Fehler, Risiken, Normänderungen', 'Aktualisierte Vorgaben, Maßnahmen', 'Reklamationsquote (ppm)', { docIds: ['dok-qh001', 'dok-va003'], auditAreas: ['Qualitätsmanagement'] }],
  ['mp-f3', 'Reklamationen & Verbesserung', 'fuehrung', 'ro-qm', 'Reklamationen bearbeiten (8D), interne Audits, KVP', 'Reklamation, Auditfeststellung', 'Abgestellte Ursache, Maßnahme', '8D in 10 Tagen abgeschlossen', { locations: ['Kundenreklamation'], auditAreas: ['Qualitätsmanagement'] }],
  ['mp-k1', 'Vertrieb & Auftragsabwicklung', 'kern', 'ro-vt', 'Anfrage klären, Angebot erstellen, Auftrag bestätigen', 'Kundenanfrage', 'Auftragsbestätigung', 'Angebot in 48 h', { auditAreas: ['Vertrieb / Auftragsabwicklung'] }],
  ['mp-k2', 'Entwicklung & Arbeitsvorbereitung', 'kern', 'ro-te', 'Produkt festlegen, Zeichnung freigeben, Fertigung planen', 'Auftrag, Lastenheft', 'Freigegebene Zeichnung, Fertigungsauftrag', 'Änderungen nach Freigabe', { auditAreas: ['Entwicklung / Konstruktion'] }],
  ['mp-k3', 'Zuschnitt & Stanzen', 'kern', 'ro-pr', 'Profile sägen, Bleche stanzen und umformen', 'Fertigungsauftrag, Material', 'Geprüfte Einzelteile', 'Ausschuss in ppm', { locations: ['Zuschnitt / Sägen', 'Stanzerei', 'Umformung'], teams: ['Zuschnitt', 'Stanzerei'], auditAreas: ['Produktion'] }],
  ['mp-k4', 'Beschichtung', 'kern', 'ro-be', 'Teile vorbehandeln und pulverbeschichten', 'Einzelteile', 'Beschichtete Teile', 'Schichtdicke i.O. in %', { locations: ['Beschichtung / Lackierung'], teams: ['Beschichtung'], auditAreas: ['Produktion'] }],
  ['mp-k5', 'Montage & Endkontrolle', 'kern', 'ro-pr', 'Getriebe und Baugruppen montieren, prüfen, freigeben', 'Teile, Montageanleitung', 'Geprüftes Produkt', 'Fehler je 100 Einheiten', { locations: ['Montage', 'Endkontrolle'], teams: ['Montage'], auditAreas: ['Produktion'] }],
  ['mp-k6', 'Versand & Logistik', 'kern', 'ro-lo', 'Verpacken, verladen, termingerecht liefern', 'Freigegebenes Produkt', 'Lieferung beim Kunden', 'Liefertreue in %', { locations: ['Verpackung / Versand'], teams: ['Logistik / Versand'], auditAreas: ['Logistik / Versand'] }],
  ['mp-u1', 'Einkauf & Wareneingang', 'unterstuetzung', 'ro-ek', 'Lieferanten bewerten, beschaffen, Ware prüfen', 'Bedarf, Lieferung', 'Freigegebenes Material', 'Lieferantenbewertung', { locations: ['Wareneingang'], auditAreas: ['Einkauf', 'Wareneingang'] }],
  ['mp-u2', 'Personal & Qualifikation', 'unterstuetzung', 'ro-hr', 'Einstellen, einarbeiten (90 Tage), schulen und unterweisen', 'Personalbedarf', 'Qualifizierte Mitarbeitende', 'Pflichtschulungen gültig in %', { teams: ['Zuschnitt', 'Montage', 'QS', 'Verpackung'], auditAreas: ['Personal'] }],
  ['mp-u3', 'Instandhaltung & Prüfmittel', 'unterstuetzung', 'ro-ih', 'Anlagen warten, Prüfmittel kalibrieren, Störungen beheben', 'Wartungsplan, Störung', 'Verfügbare Anlagen, geprüfte Prüfmittel', 'Verfügbarkeit in %', { teams: ['Montage', 'Zuschnitt', 'Stanzerei', 'Beschichtung'], auditAreas: ['Instandhaltung'] }],
  ['mp-u4', 'Steuerung dokumentierter Information', 'unterstuetzung', 'ro-qm', 'Dokumente erstellen, freigeben, verteilen, archivieren', 'Entwürfe, Änderungen', 'Gültige Dokumente', 'Überfällige Überprüfungen', { docIds: ['dok-va003'], auditAreas: ['Qualitätsmanagement'] }],
];

export function seedMap(): { units: OrgUnit[]; roles: OrgRole[]; processes: MapProcess[] } {
  const t = NOW();
  const units = U.map(([id, name, short, parentId]) => ({ id, name, short, parentId, active: true, createdAt: t, createdBy: BY }));
  const roles = R.map(([id, title, unitId, reportsTo, holder, deputy, staff]) => ({ id, title, unitId, reportsTo, holder, deputy, staff, active: true, createdAt: t, createdBy: BY }));
  const order: Record<string, number> = {};
  const processes = PR.map(([id, name, type, ownerRoleId, purpose, input, output, kpi, l]) => ({
    id, name, type, order: (order[type] = (order[type] ?? -1) + 1), ownerRoleId, purpose, input, output, kpi,
    docIds: l.docIds ?? [], locations: l.locations ?? [], teams: l.teams ?? [], auditAreas: l.auditAreas ?? [], active: true, createdAt: t, createdBy: BY,
  }));
  return { units, roles, processes };
}

export function withMap(s: AppState): AppState {
  if (s.mapSeeded) return { ...s, orgUnits: s.orgUnits ?? [], orgRoles: s.orgRoles ?? [], mapProcesses: s.mapProcesses ?? [], mapReleases: s.mapReleases ?? [] };
  const x = seedMap();
  return { ...s, mapSeeded: true, orgUnits: [...x.units, ...(s.orgUnits ?? [])], orgRoles: [...x.roles, ...(s.orgRoles ?? [])], mapProcesses: [...x.processes, ...(s.mapProcesses ?? [])], mapReleases: s.mapReleases ?? [] };
}
