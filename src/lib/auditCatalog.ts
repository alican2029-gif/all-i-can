// Fragenkataloge für interne Audits. Eigene Formulierungen (kein Normtext) – Kapitelstruktur ISO 9001:2026
// (veröffentlicht 16.09.2026, Harmonized Structure 4–10). „new2026“ markiert Schwerpunkte der Revision (Kennzeichnung ohne Aussage über Normpflichten; maßgeblich ist der Normtext).
// Prozess- und Produktaudit sind eigene Leitfragen nach dem Turtle-Prinzip bzw. Produktmerkmalen – angelehnt an
// die Logik von VDA 6.3 / VDA 6.5, aber keine Wiedergabe der VDA-Fragenkataloge.
import type { AuditQuestion } from '../types';

export const AREAS = ['Geschäftsleitung', 'Qualitätsmanagement', 'Vertrieb / Auftragsabwicklung', 'Entwicklung / Konstruktion', 'Einkauf', 'Wareneingang', 'Produktion', 'Instandhaltung', 'Logistik / Versand', 'Personal'] as const;

export const CHAPTERS: { ch: string; title: string }[] = [
  { ch: '4', title: 'Kontext der Organisation' }, { ch: '5', title: 'Führung' }, { ch: '6', title: 'Planung' }, { ch: '7', title: 'Unterstützung' },
  { ch: '8', title: 'Betrieb' }, { ch: '9', title: 'Bewertung der Leistung' }, { ch: '10', title: 'Verbesserung' },
];

const GL = 'Geschäftsleitung', QM = 'Qualitätsmanagement', VT = 'Vertrieb / Auftragsabwicklung', EW = 'Entwicklung / Konstruktion', EK = 'Einkauf', WE = 'Wareneingang', PR = 'Produktion', IH = 'Instandhaltung', LV = 'Logistik / Versand', PE = 'Personal';
const ALL = [...AREAS];

type Q = [ref: string, text: string, hint: string, evidence: string, areas: string[], new2026?: boolean];
const SYS: Q[] = [
  ['4.1', 'Welche internen und externen Themen beeinflussen die Fähigkeit, die geplanten Ergebnisse zu erreichen – und wann wurden sie zuletzt bewertet?', 'Nach Markt, Technik, Recht, Personal, Lieferkette fragen. Gibt es ein Datum der letzten Bewertung und wurden Folgen abgeleitet?', 'Kontextanalyse / SWOT, Protokoll Managementbewertung', [GL, QM], true],
  ['4.1', 'Ist geprüft, ob der Klimawandel für das Unternehmen relevant ist (z. B. Hitze in der Halle, Lieferketten, Kundenanforderungen)?', 'Festzustellen ist, ob der Klimawandel relevant ist (Amendment 2024). Das Ergebnis sollte nachvollziehbar festgehalten sein – das ist eine Empfehlung, keine Normpflicht; auch „nicht relevant“ ist ein zulässiges Ergebnis.', 'Kontextanalyse mit Klima-Bewertung', [GL, QM],],
  ['4.1', 'Wie wird die Qualitätskultur im Kontext beschrieben – wo steht das Unternehmen heute?', 'Neu 2026: Kultur als Teil des Kontexts. Befragungen, Fehlerkultur, Umgang mit Meldungen ansprechen.', 'Mitarbeiterbefragung, Kultur-Check, Kennzahl Meldungen je MA', [GL, QM, PE], true],
  ['4.2', 'Welche interessierten Parteien sind relevant, welche Anforderungen haben sie und wie werden diese überwacht?', 'Kunden, Mitarbeiter, Behörden, Lieferanten, Eigentümer, Nachbarn. Klimabezogene Anforderungen beachten.', 'Liste interessierte Parteien mit Anforderungen', [GL, QM], true],
  ['4.3', 'Ist der Anwendungsbereich dokumentiert und sind Ausschlüsse nachvollziehbar begründet?', 'Standorte, Produkte, ausgelagerte Prozesse prüfen. Passt er zum Zertifikat?', 'QM-Handbuch / Geltungsbereich, Zertifikat', [QM]],
  ['4.4', 'Sind die Prozesse mit Eingaben, Ausgaben, Verantwortlichen, Kennzahlen und Risiken festgelegt (Prozesslandkarte)?', 'Stichprobe: einen Prozess vom Verantwortlichen erklären lassen und mit Beschreibung vergleichen.', 'Prozesslandkarte, Prozessbeschreibungen / Turtles', [QM, ...ALL]],
  ['5.1.1', 'Wie zeigt die oberste Leitung Führung – und wie fördert und befähigt sie konkret eine Qualitätskultur?', 'Neu 2026. Beispiele verlangen: Teilnahme am Shopfloor, Reaktion auf Fehlermeldungen, Ressourcen für Verbesserungen.', 'Protokolle, Shopfloor-Teilnahme, Kommunikation der GL', [GL], true],
  ['5.1.1', 'Wie wird ethisches Verhalten gefördert und wie können Mitarbeiter Bedenken ohne Nachteile melden?', 'Neu 2026: Ethik/Integrität. Verhaltenskodex, Hinweisgeberweg, Beispiele aus der Praxis.', 'Verhaltenskodex, Hinweisgebersystem, Unterweisung', [GL, PE], true],
  ['5.1.2', 'Wie wird die Kundenorientierung sichergestellt (Anforderungen, Risiken, Zufriedenheit)?', 'Kundenspezifische Anforderungen bekannt? Reklamationsquote im Blick?', 'Kundenanforderungs-Matrix, Reklamationskennzahl', [GL, VT]],
  ['5.2', 'Passt die Qualitätspolitik zum Kontext und zur strategischen Ausrichtung, ist sie bekannt und verstanden?', 'Neu 2026: Bezug zu Kontext/Strategie. 2–3 Mitarbeiter fragen, was die Politik für ihre Arbeit bedeutet.', 'Qualitätspolitik (Aushang, Intranet)', [GL, ...ALL], true],
  ['5.3', 'Sind Rollen, Verantwortungen und Befugnisse festgelegt – inkl. wer über Verbesserungsmöglichkeiten berichtet?', 'Verantwortung für das Berichten von Verbesserungsmöglichkeiten klären. Organigramm, Stellenbeschreibungen, Vertretungen.', 'Organigramm, Stellenbeschreibungen, Funktionsmatrix', [GL, PE, QM], true],
  ['6.1.1', 'Wie werden bei der Planung des QM-Systems Risiken und Chancen aus Kontext und Anforderungen ermittelt?', 'Gibt es einen nachvollziehbaren Weg von 4.1/4.2 zu den Risiken/Chancen?', 'Risiko- und Chancenregister', [GL, QM]],
  ['6.1.2', 'Wie werden Risiken bestimmt, analysiert und bewertet, die die Lieferung konformer Produkte gefährden – und welche Maßnahmen folgen?', 'Risiken werden getrennt von Chancen betrachtet (6.1.3). Bewertungsmethode (z. B. FMEA, Risikomatrix) und Wirksamkeit prüfen.', 'Risikoregister, FMEA, Maßnahmenverfolgung', [GL, QM, PR, EK], true],
  ['6.1.3', 'Wie werden Chancen erkannt, bewertet und genutzt?', 'Getrennte Betrachtung der Chancen (waren bereits in 6.1 enthalten, jetzt eigener Punkt). Beispiele: Automatisierung, neue Märkte, Verbesserungsvorschläge.', 'Chancenregister, Verbesserungsvorschläge, Projekte', [GL, QM], true],
  ['6.2', 'Sind messbare Qualitätsziele für relevante Funktionen festgelegt, mit Plan (wer, was, bis wann) und Bewertung?', 'Ziel → Kennzahl → Ist-Wert → Maßnahme. Ziele auch auf Bereichsebene (z. B. Ausschuss Stanzerei).', 'Zielmatrix, Kennzahlen-Board', [GL, QM, PR]],
  ['6.3', 'Wie werden Änderungen am QM-System geplant (Zweck, Folgen, Ressourcen, Verantwortung) und wie wird ihre Umsetzung überwacht?', 'Neu 2026: Änderungsplanung gestärkt. Beispiel einer Organisations- oder Prozessänderung durchgehen.', 'Änderungsantrag, Projektplan, Kommunikation', [GL, QM], true],
  ['7.1.2', 'Sind ausreichend und qualifizierte Personen für die Prozesse verfügbar?', 'Engpässe, Springer, Qualifikationsmatrix.', 'Personalplanung, Qualifikationsmatrix', [PE, PR]],
  ['7.1.3', 'Wird die Infrastruktur (Maschinen, Gebäude, IT) geplant instand gehalten?', 'Wartungsplan vs. Ist, Stillstände, Ersatzteile.', 'Wartungsplan, Instandhaltungshistorie', [IH, PR]],
  ['7.1.4', 'Wie wird die Prozessumgebung gestaltet – auch soziale und psychologische Faktoren im Sinne der Qualitätskultur?', 'Neu 2026: Bezug Kultur ↔ Umgebung. Klima, Licht, Ordnung, Arbeitsbelastung, Umgang miteinander.', 'Arbeitsplatzbegehung, 5S-Audit, Befragung', [PR, PE], true],
  ['7.1.5', 'Sind Prüf- und Messmittel identifiziert, kalibriert, gegen Verstellen geschützt und ist bei Ausfall eine Rückverfolgung möglich?', 'Stichprobe 3 Prüfmittel am Arbeitsplatz: Kennzeichnung, Kalibrierdatum, was passiert bei „außer Toleranz“?', 'Prüfmittelliste, Kalibrierzertifikate', [QM, PR, WE]],
  ['7.1.6', 'Wie wird Wissen gesichert und aktiv geteilt (z. B. Lessons Learned, Einarbeitung, Ausscheiden von Know-how-Trägern)?', 'Neu 2026: Wissen stärker nutzen und teilen. Beispiele aus 8D/FMEA, Wissensdatenbank.', 'Lessons Learned, Einarbeitungspläne', [QM, PE, EW], true],
  ['7.2', 'Ist die Kompetenz festgelegt, nachgewiesen und die Wirksamkeit von Schulungen bewertet?', 'Stichprobe Mitarbeiter: Qualifikation lt. Matrix vs. Tätigkeit, Schulungsnachweis, Wirksamkeitskontrolle.', 'Qualifikationsmatrix, Schulungsnachweise', [PE, ...ALL]],
  ['7.3', 'Sind sich Mitarbeiter der Qualitätspolitik, der Ziele, ihres Beitrags, der Folgen von Fehlern und der Qualitätskultur bewusst?', 'Neu 2026: Bewusstsein für Qualitätskultur und ethisches Verhalten. Direkt am Arbeitsplatz fragen.', 'Interview am Arbeitsplatz', ALL, true],
  ['7.4', 'Ist die interne und externe Kommunikation geregelt (was, wann, mit wem, wie)?', 'Shopfloor-Meeting, Aushänge, Kundenkommunikation.', 'Kommunikationsmatrix, Shopfloor-Protokolle', [GL, QM, PR]],
  ['7.5', 'Ist klar, welche Dokumente (Vorgaben) und welche Aufzeichnungen (Nachweise) geführt werden – und sind sie gelenkt?', 'Vorgaben (Dokumente) und Nachweise (Aufzeichnungen) unterscheiden. Aktualität am Arbeitsplatz prüfen.', 'Dokumentenmatrix, Freigabevermerke, Archivierung', [QM, ...ALL],],
  ['8.1', 'Wie wird die Produktion geplant und gesteuert (Kriterien, Ressourcen, Freigaben, Notfallpläne)?', 'Arbeitspläne, Erstteilfreigabe, Notfallplan bei Ausfall einer Schlüsselanlage.', 'Arbeitspläne, Notfallpläne', [PR, QM]],
  ['8.2.1', 'Wie wird mit Kunden kommuniziert – auch über vereinbarte Verantwortlichkeiten bei Notfall-/Ausweichmaßnahmen?', 'Neu 2026: Kommunikation zu Notfallmaßnahmen. Reklamationsbearbeitung, Lieferverzug.', 'Kundenkorrespondenz, Notfallplan, 8D-Kommunikation', [VT, QM], true],
  ['8.2.2', 'Werden Anforderungen vor Angebotsabgabe vollständig ermittelt (inkl. gesetzlicher Anforderungen)?', 'Stichprobe Angebot: technische Klärung, Normen, Sondermaße.', 'Angebote, Machbarkeitsprüfung', [VT, EW]],
  ['8.2.3', 'Wird vor Auftragsannahme geprüft, ob die Anforderungen erfüllt werden können, und werden Abweichungen geklärt?', 'Auftragsbestätigung vs. Bestellung vergleichen.', 'Auftragsprüfung, Auftragsbestätigungen', [VT]],
  ['8.2.4', 'Wie werden Änderungen an Anforderungen (z. B. Maße, Farben, Termine) weitergegeben?', 'Stichprobe Änderung: kam sie in Produktion und Versand an?', 'Änderungsmitteilungen, ERP-Historie', [VT, PR]],
  ['8.3', 'Wird Entwicklung geplant mit Eingaben, Prüfungen, Verifizierung, Validierung und gelenkten Änderungen?', 'Entwicklungsprojekt durchgehen: Lastenheft, Reviews, Freigabe, Design-FMEA.', 'Projektakte, Design-FMEA, Freigaben', [EW]],
  ['8.4.1', 'Werden externe Anbieter nach Kriterien ausgewählt, bewertet und neu bewertet?', 'Lieferantenbewertung inkl. n.i.O.-Quote aus dem Wareneingang.', 'Lieferantenbewertung, Freigabeliste', [EK, QM]],
  ['8.4.2', 'Ist Art und Umfang der Überwachung zugekaufter Produkte festgelegt (z. B. Prüfkategorie, Skip-Lot)?', 'Prüfmatrix Wareneingang, Erstmuster.', 'Prüf-Routing, Prüfpläne, Erstmusterprüfberichte', [WE, EK, QM]],
  ['8.4.3', 'Enthalten Bestellungen die nötigen Angaben (Spezifikation, Zeichnungsstand, Prüfanforderungen) – soweit angemessen?', '2026: Zusatz „soweit angemessen“. Stichprobe Bestellung vs. Zeichnungsindex.', 'Bestellungen, Zeichnungsstand', [EK]],
  ['8.5.1', 'Wird unter beherrschten Bedingungen produziert (Arbeitsanweisungen, Prüfungen, Qualifikation, Fehlervermeidung)?', 'Am Arbeitsplatz: aktuelle Anweisung? Prüfung lt. Plan durchgeführt? Poka-Yoke?', 'Arbeitsanweisungen, Prüfpläne, Prüfprotokolle', [PR, QM]],
  ['8.5.2', 'Sind Produkte gekennzeichnet und rückverfolgbar (Charge, Auftrag)?', 'Rückverfolgung eines Fertigteils bis zur Materialcharge durchspielen.', 'Lieferschein, Chargenbuchung, Etiketten', [PR, WE, LV]],
  ['8.5.3', 'Wie wird mit Eigentum des Kunden oder externer Anbieter umgegangen (Werkzeuge, Beistellteile)?', 'Kennzeichnung, Pflege, Meldung bei Verlust/Beschädigung.', 'Werkzeugverzeichnis', [PR, EK]],
  ['8.5.4', 'Werden Produkte bei Lagerung, Transport und Verpackung vor Beschädigung geschützt?', 'Kantenschutz, Gestelle, FIFO, Feuchte.', 'Verpackungsvorschrift, Transportschäden-Kennzahl', [LV, PR]],
  ['8.5.5', 'Sind Tätigkeiten nach der Lieferung (Service, Gewährleistung, Reklamation) geregelt?', 'Reklamationsprozess, Ersatzteilversorgung.', 'Reklamationsabwicklung, Service-Berichte', [VT, QM]],
  ['8.5.6', 'Werden Änderungen in der Produktion überprüft, freigegeben und dokumentiert?', 'Prozessänderung (Werkzeug, Material, Parameter) – wer hat freigegeben?', 'Änderungsfreigaben, Erstteilfreigabe', [PR, QM]],
  ['8.6', 'Erfolgt die Freigabe von Produkten erst nach erfolgreicher Prüfung – mit Nachweis, wer freigegeben hat?', 'Endkontrolle, Maßprotokolle, Freigabevermerk.', 'Prüfprotokolle, Maßprotokolle', [QM, PR]],
  ['8.7', 'Werden fehlerhafte Produkte gekennzeichnet, gesperrt und gelenkt (Nacharbeit, Sonderfreigabe, Verschrottung)?', 'Sperrlager ansehen: Kennzeichnung, Entscheidung, Frist.', 'Fehlermeldungen, Sperrvermerke, Sonderfreigaben', [QM, PR, WE]],
  ['9.1.1', 'Ist festgelegt, was wann wie gemessen und ausgewertet wird?', 'Kennzahlenblatt mit Verantwortlichen und Rhythmus.', 'Kennzahlenübersicht', [QM, GL]],
  ['9.1.2', 'Wie wird die Kundenzufriedenheit ermittelt – auch über indirekte Quellen wie Reklamationen oder Social Media?', '2026: Hinweis auf Social Media. Reklamationsquote, Lieferantenbewertung durch Kunden.', 'Zufriedenheitsauswertung, Reklamationsquote', [VT, QM], true],
  ['9.1.3', 'Werden Daten analysiert (Trends, Pareto, Lieferantenleistung) und führen sie zu Maßnahmen?', 'Pareto-Auswertung, Top-5-Maßnahmen.', 'Produkt-Pareto, Kennzahlen-Trends', [QM]],
  ['9.2', 'Gibt es ein Auditprogramm, das alle Kapitel und Prozesse im Zyklus abdeckt, mit unabhängigen Auditoren?', 'Abdeckungsmatrix, Auditorenqualifikation, Auditor auditiert nicht eigenen Bereich.', 'Auditprogramm, Auditberichte', [QM]],
  ['9.3', 'Enthält die Managementbewertung alle Eingaben (inkl. Risiken, Chancen, Kultur) und führt sie zu Entscheidungen?', 'Protokoll mit Ergebnissen: Ressourcen, Verbesserungen, Änderungsbedarf.', 'Managementbewertung', [GL, QM], true],
  ['10.1', 'Wie werden Verbesserungen systematisch ermittelt und umgesetzt?', 'Shopfloor-OPL, Vorschlagswesen, Projekte.', 'OPL, Verbesserungsvorschläge', [GL, QM, PR]],
  ['10.2', 'Werden Fehler und Reklamationen mit Ursachenanalyse und wirksamen Korrekturmaßnahmen bearbeitet?', '8D/5-Why Stichprobe: Ursache plausibel? Maßnahme fristgerecht? Wirksamkeit geprüft?', '8D-Reports, Maßnahmen-Cockpit', [QM, PR]],
  ['10.3', 'Wird die Eignung und Wirksamkeit des QM-Systems fortlaufend verbessert?', 'Trend Kennzahlen über 3 Jahre, umgesetzte Verbesserungen.', 'Kennzahlenverlauf, Managementbewertung', [GL, QM]],
];

const PROZ: [string, string, string, string][] = [
  ['P1', 'Sind Prozesseingaben (Material, Aufträge, Vorgaben) vollständig und rechtzeitig verfügbar?', 'Was passiert, wenn etwas fehlt? Gibt es Wartezeiten?', 'Arbeitsplan, Materialbereitstellung'],
  ['P2', 'Sind Prozessausgaben und interne Kunden mit ihren Anforderungen bekannt?', 'Nachfolgeprozess befragen: Was stört euch an unserer Lieferung?', 'Schnittstellenvereinbarung'],
  ['P3', 'Ist der Prozessverantwortliche benannt und kennt er Ziele und Kennzahlen seines Prozesses?', 'Ziel, Ist-Wert, Trend direkt abfragen.', 'Kennzahlen-Board'],
  ['P4', 'Sind die eingesetzten Mitarbeiter für ihre Tätigkeit qualifiziert und eingewiesen?', 'Qualifikationsmatrix am Arbeitsplatz, neue Mitarbeiter.', 'Qualifikationsmatrix, Unterweisungsnachweis'],
  ['P5', 'Sind Maschinen, Werkzeuge und Vorrichtungen freigegeben, gewartet und in Ordnung?', 'Wartungsaufkleber, Werkzeugstandzeiten, Störungshistorie.', 'Wartungsplan, Werkzeugkarte'],
  ['P6', 'Sind Prüf- und Messmittel geeignet, kalibriert und am Arbeitsplatz verfügbar?', 'Kalibrierdatum, Handhabung durch Werker.', 'Prüfmittelliste'],
  ['P7', 'Liegen aktuelle Arbeits- und Prüfanweisungen am Arbeitsplatz vor und werden sie eingehalten?', 'Index der Anweisung vs. freigegebener Stand; Beobachten statt fragen.', 'Arbeitsanweisung, Prüfplan'],
  ['P8', 'Erfolgt eine Erstteil-/Anlauffreigabe nach Rüsten, Werkzeugwechsel oder Unterbrechung?', 'Nachweis der letzten Freigabe.', 'Erstteilprotokoll'],
  ['P9', 'Werden Prozessrisiken in der Prozess-FMEA betrachtet und sind die Maßnahmen umgesetzt?', 'Hohe RPZ / Aufgabenpriorität: Maßnahme umgesetzt?', 'Prozess-FMEA'],
  ['P10', 'Werden fehlerhafte Teile sofort gekennzeichnet, getrennt und gemeldet?', 'Roter Behälter, Fehlermeldung, Sperre.', 'Fehlermeldungen, Sperrlager'],
  ['P11', 'Sind Teile und Aufträge im Prozess rückverfolgbar (Charge, Auftrag, Werker/Schicht)?', 'Rückverfolgung eines Teils durchspielen.', 'Laufkarte, ERP-Buchung'],
  ['P12', 'Werden Prozessänderungen (Parameter, Material, Ablauf) freigegeben und dokumentiert?', 'Letzte Änderung zeigen lassen.', 'Änderungsprotokoll'],
  ['P13', 'Sind Ordnung und Sauberkeit am Arbeitsplatz gegeben (5S) und Materialflüsse klar?', 'Kennzeichnung Lagerplätze, FIFO, Laufwege.', '5S-Bewertung'],
  ['P14', 'Werden Prozessprobleme im Shopfloor-Meeting besprochen und Maßnahmen verfolgt?', 'OPL-Punkte des Bereichs, Überfällige.', 'Shopfloor-OPL'],
  ['P15', 'Werden Fehler- und Ausschusskennzahlen ausgewertet und Verbesserungen abgeleitet?', 'Pareto des Bereichs, Top-Fehler und Maßnahmen.', 'Pareto, Ausschussliste'],
  ['P16', 'Sind Arbeitssicherheit und Ergonomie berücksichtigt (Schutzeinrichtungen, PSA)?', 'Schutzeinrichtungen funktionsfähig, nicht überbrückt.', 'Gefährdungsbeurteilung'],
];

const PROD: [string, string, string, string][] = [
  ['PA1', 'Entspricht das Produkt der gültigen Zeichnung bzw. Spezifikation (Index)?', 'Zeichnungsstand am Arbeitsplatz vs. Auftrag.', 'Zeichnung, Auftrag'],
  ['PA2', 'Liegen die Funktionsmaße innerhalb der Toleranz?', 'Mit Maßprotokoll arbeiten; Funktionsmaße zuerst.', 'Maßprotokoll'],
  ['PA3', 'Ist die Oberfläche frei von Kratzern, Dellen und Verunreinigungen (Sichtprüfung nach Grenzmuster)?', 'Prüfabstand und Licht wie beim Kunden.', 'Grenzmuster'],
  ['PA4', 'Erfüllt die Beschichtung Farbton, Glanzgrad, Schichtdicke und Haftung?', 'Farbvergleich zum Referenzmuster, Gitterschnitt.', 'Beschichtungsprüfprotokoll'],
  ['PA5', 'Ist die Funktion gegeben (Antrieb, Wendung, Leichtgängigkeit, Endlagen)?', 'Funktionsprüfung wie in der Endkontrolle bzw. beim Kunden.', 'Funktionsprüfprotokoll'],
  ['PA6', 'Ist die Montage vollständig und richtig (Schrauben, Clips, Dichtungen, Endkappen)?', 'Stückliste vs. Ist.', 'Stückliste'],
  ['PA7', 'Sind Kennzeichnung und Etikett richtig und lesbar (Artikel, Auftrag, Charge)?', 'Etikett mit Auftrag vergleichen.', 'Etikett, Lieferschein'],
  ['PA8', 'Sind Verpackung und Transportschutz geeignet (Kantenschutz, Ladungssicherung)?', 'Fallbeispiel Transportschaden.', 'Verpackungsvorschrift'],
  ['PA9', 'Liegen alle mitzuliefernden Dokumente bei (Montageanleitung, Prüfzeugnis)?', 'Kundenspezifische Anforderungen.', 'Lieferumfang'],
  ['PA10', 'Sind die Prüfergebnisse der Fertigung (Werkerselbstprüfung, Endkontrolle) plausibel zum Auditergebnis?', 'Abweichung zwischen Audit und Fertigungsprüfung = Prüfprozess hinterfragen.', 'Prüfprotokolle'],
];

/** areas: Fragen-Bereiche (Bereichsaudit über einen Prozess der Landkarte) – leer = alle */
export function systemQuestions(chapters: string[], areas?: string | string[]): AuditQuestion[] {
  const ar = areas === undefined ? [] : Array.isArray(areas) ? areas : [areas];
  return SYS.map(([ref, text, hint, evidence, areas, n], i) => ({ id: `s${i + 1}`, ref, chapter: ref.split('.')[0], text, hint, evidence, areas, new2026: !!n }))
    .filter((q) => (!chapters.length || chapters.some((c) => q.ref === c || q.ref.startsWith(c + '.') || q.chapter === c)) && (!ar.length || q.areas.some((x) => ar.includes(x))));
}
export const processQuestions = (): AuditQuestion[] => PROZ.map(([ref, text, hint, evidence], i) => ({ id: `p${i + 1}`, ref, chapter: 'Prozess', text, hint, evidence, areas: [] }));
export const productQuestions = (): AuditQuestion[] => PROD.map(([ref, text, hint, evidence], i) => ({ id: `d${i + 1}`, ref, chapter: 'Produkt', text, hint, evidence, areas: [] }));
export const allSystemRefs = () => Array.from(new Set(SYS.map((q) => q[0])));
export const SYSTEM_COUNT = SYS.length;

/** Paket 3c: einmalige Übernahme alter Auditprozess-Namen (vor 3c fest im Katalog) in Fragen-Bereiche */
export function areasForLegacyProcess(name: string): string[] {
  const n = name.trim();
  if (!n) return [];
  if ((AREAS as readonly string[]).includes(n)) return [n];
  if (n === 'Reklamationsmanagement') return ['Qualitätsmanagement'];
  if (['Zuschnitt / Sägen', 'Stanzerei', 'Beschichtung / Lackierung', 'Montage', 'Endkontrolle'].includes(n)) return ['Produktion'];
  return [];
}

/** Leitfaden für Auditoren – Hilfestellung je Phase */
export const GUIDE: { phase: string; items: string[] }[] = [
  { phase: 'Vorbereitung (2–3 Wochen vorher)', items: ['Auditplan mit Datum, Uhrzeit, Bereich, Auditor und Ansprechpartner versenden.', 'Feststellungen und offene Maßnahmen aus dem letzten Audit dieses Bereichs ansehen.', 'Kennzahlen, Reklamationen und Shopfloor-Punkte des Bereichs vorab prüfen (die App zeigt sie je Frage).', 'Unabhängigkeit prüfen: niemand auditiert den eigenen Bereich.', 'Fragenkatalog auf den Bereich zuschneiden, neue Punkte der ISO 9001:2026 einplanen.'] },
  { phase: 'Durchführung', items: ['Eröffnungsgespräch: Ziel, Ablauf, Vertraulichkeit, Zeitrahmen.', 'Vor Ort statt im Besprechungsraum: zeigen lassen, beobachten, Stichproben ziehen.', 'Offene W-Fragen stellen („Wie stellen Sie sicher, dass …?“, „Zeigen Sie mir bitte …“).', 'Jede Bewertung mit Nachweis belegen: Dokument, Datensatz, Beobachtung, Aussage mit Name/Funktion.', 'Abweichungen sofort mit dem Auditierten abstimmen – keine Überraschungen im Bericht.'] },
  { phase: 'Bewertung', items: ['Konform: Forderung erfüllt und nachgewiesen.', 'Verbesserungspotenzial: erfüllt, aber besser möglich – keine Maßnahme verpflichtend.', 'Nebenabweichung: Einzelfall, System funktioniert grundsätzlich – Korrekturmaßnahme nötig.', 'Hauptabweichung: Forderung nicht umgesetzt oder systematischer Ausfall, Risiko für Produkt/Kunde – sofortige Maßnahme, Nachaudit.'] },
  { phase: 'Abschluss & Bericht', items: ['Abschlussgespräch: Stärken zuerst, dann Feststellungen, Fristen vereinbaren.', 'Bericht innerhalb von 5 Arbeitstagen, Freigabe durch QM-Leitung.', 'Jede Abweichung braucht Ursache, Maßnahme, Verantwortlichen und Frist – die Maßnahme läuft im Maßnahmen-Cockpit.', 'Wirksamkeit vor dem Schließen prüfen; Hauptabweichungen mit Nachaudit.'] },
];

/** So bereitet sich ein Bereich auf ein Audit vor – Alltagssprache, ohne Norm-Deutsch (für Mitarbeiter ohne QM-Ausbildung) */
export const PREP_TIPS: string[] = [
  'Lesen Sie die Fragen unten durch und markieren Sie, was in Ihrem Alltag wirklich vorkommt. Nicht jede Frage trifft jede Person.',
  'Legen Sie bereit, was Sie zeigen können: Ordner, Liste, Foto, Bildschirm. Die Spalte „Das wird gern gezeigt“ gibt Beispiele.',
  'Prüfen Sie, ob Ihre Unterlagen aktuell sind: Datum oder Stand vorhanden, am Arbeitsplatz hängt die neueste Version, nichts Veraltetes liegt herum.',
  'Erklären Sie in eigenen Worten, was Sie tun und warum. Normtexte müssen Sie nicht kennen. „Das weiß ich nicht, ich frage nach“ ist eine gute Antwort.',
  'Sagen Sie offen, wo etwas noch nicht rund läuft. Das Audit soll helfen, besser zu werden, und sucht keine Schuldigen.',
];

export interface SheetItem { id: string; ref: string; text: string; evidence: string }
export interface DepartmentSheet { area: string; items: SheetItem[]; chapters: { ch: string; title: string; items: SheetItem[] }[] }
/** Vorbereitungsblatt je Bereich: dieselben Fragen wie im Systemaudit (kein eigener Katalog), gruppiert nach Kapitel, mit erwartetem Nachweis */
export function departmentSheet(area: string): DepartmentSheet {
  const items = systemQuestions([], area).map((q) => ({ id: q.id, ref: q.ref, text: q.text, evidence: q.evidence }));
  const chapters = CHAPTERS.map((c) => ({ ...c, items: items.filter((i) => i.ref.split('.')[0] === c.ch) })).filter((c) => c.items.length);
  return { area, items, chapters };
}
/** Anzahl Fragen je Bereich (für die Auswahl) */
export const areaCounts = (): Record<string, number> => Object.fromEntries(AREAS.map((a) => [a, systemQuestions([], a).length]));
