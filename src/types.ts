export type Role = 'melder' | 'bearbeiter' | 'leitung' | 'leser';
export type Status = 'offen' | 'in_arbeit' | 'in_pruefung' | 'freigegeben';

export const ROLE_LABEL: Record<Role, string> = {
  melder: 'Melder',
  bearbeiter: 'Bearbeiter',
  leitung: 'QM-Leitung',
  leser: 'Auditor / Leser',
};

/** Nur Startwerte der Auswahlliste (src/lib/picklistDefs.ts) – im Programm immer über src/lib/picklists.ts lesen */
export const FEHLERARTEN = [
  'Oberflächenfehler (Kratzer)',
  'Maßabweichung',
  'Beschichtungsfehler',
  'Grat / Kantenfehler',
  'Verformung / Verzug',
  'Verunreinigung',
  'Falsche Kennzeichnung',
  'Materialfehler',
  'Funktionsfehler (Mechanik / Antrieb)',
  'Montagefehler',
  'Fehlteile / Vollständigkeit',
  'Transport- / Verpackungsschaden',
  'Sonstiges',
] as const;

/** Nur Startwerte der Auswahlliste (src/lib/picklistDefs.ts) – im Programm immer über src/lib/picklists.ts lesen */
export const FEHLERORTE = [
  'Wareneingang',
  'Zuschnitt / Sägen',
  'Stanzerei',
  'Umformung',
  'Beschichtung / Lackierung',
  'Montage',
  'Endkontrolle',
  'Verpackung / Versand',
  'Kundenreklamation',
] as const;

// ---------- Auswahllisten je Firma (Verwaltung über „Auswahllisten“, Startwerte in src/lib/picklistDefs.ts) ----------
export type PickListKey = 'fehlerarten' | 'fehlerorte' | 'sfmBereiche' | 'teams' | 'ursachen' | 'abschluss' | 'pruefling' | 'einheiten' | 'anforderungen' | 'eskalation' | 'risikoKategorien' | 'qualiKategorien';
/** Ein Eintrag einer Auswahlliste. Die id bleibt beim Umbenennen gleich – Auswertungen gruppieren darüber. */
export interface PickItem {
  id: string;
  label: string;
  active: boolean;
  /** Fachliche Merkmale, die die App auswertet (z. B. Fehlerort „beim Kunden entdeckt“) – je Liste definiert */
  flags?: string[];
  /** Frühere Namen: alte Datensätze behalten ihren Text, werden aber diesem Eintrag zugeordnet */
  formerLabels?: string[];
}

export const M7 = ['Mensch', 'Maschine', 'Methode', 'Material', 'Mitwelt', 'Messung', 'Management'] as const;
export type M7Cat = (typeof M7)[number];

/** AP 5.1a: Richtung eines Falls */
export type Direction = 'kunde' | 'lieferant' | 'intern';

export interface Defect {
  id: string;
  nr: string;
  createdAt: string;
  reporterRole: Role;
  reporter: string;
  article: string;
  /** Verweis in den Artikelstamm (fehlt bei Freitext und Altdaten) – article behält den damaligen Text */
  articleRef?: ArticleRef;
  /** Lieferant (Zukaufteil, Wareneingang) – Text als Snapshot plus Verweis (AP 3a) */
  supplier?: string;
  supplierId?: string;
  batch: string;
  errorType: string;
  location: string;
  /** Stabile ID aus der Auswahlliste (Snapshot beim Speichern) – errorType/location behalten den damaligen Text */
  errorTypeId?: string;
  locationId?: string;
  blocked: boolean | null;
  qty: number | null;
  description: string;
  photos: string[];
  status: Status;
  /** Abschluss ohne 8D: sofort erledigt oder kurzer Weg (Ursache + Maßnahme) */
  closure?: { kind: 'sofort' | 'kurz'; action: string; reason: string; by: string; at: string };
  // --- Reklamation / Produkt-Pareto (FB-PA-01) – optional ---
  /** intern = Produktion/Wareneingang; reklamation = Kundenreklamation */
  origin?: 'intern' | 'reklamation';
  /** AP 5.1a: wem schulden wir ein 8D / wer ist betroffen? Leer = nicht eingestuft (Altbestand). origin ist der Spiegel (kunde ⇔ reklamation). */
  direction?: Direction;
  /** Herkunft der Einstufung: altbestand (automatisch, eindeutig) | erfasst | umgestuft */
  directionSource?: '' | 'altbestand' | 'erfasst' | 'umgestuft';
  directionReason?: string;
  /** Kunde als Text (Kundenstamm später) – Kopfdaten der Kundenfassung */
  customer?: string;
  /** Produktgruppen-Kürzel (z. B. GG = Getriebegehäuse) – Stammdaten je Firma */
  productGroup?: string;
  /** Lieferdatum der reklamierten Ware – Basis der Statistik (NICHT das Reklamationsdatum) */
  deliveryDate?: string;
  /** Konkretes Fehlerbild für das Pareto (z. B. „Gehäuse verkratzt“) – sonst zählt die Fehlerart */
  fehlerbild?: string;
  /** Kulanz bzw. Reklamation verrechnet → im Pareto getrennt ausgewiesen, nicht bewertet */
  settlement?: '' | 'kulanz' | 'verrechnet';
  /** Vorschlag für ein neues Fehlerbild (nicht im Katalog) – landet im Eingang der QM */
  fehlerbildProposal?: string;
  /** Paket 5.3a – Abteilungs-Erstprüfung (nur interne, nicht gesperrte Meldungen; Server setzt die Werte). Leer = nie in der Erstprüfung. */
  reviewState?: 'erstpruefung' | 'freigegeben' | 'geschlossen';
  reviewDept?: string;
  reviewDue?: string;
  reviewBy?: string;
  reviewAt?: string;
  reviewReason?: string;
}

export type CauseEval = 'moeglich' | 'wahrscheinlich' | 'bestaetigt' | 'ausgeschlossen';
export type CauseSide = 'auftreten' | 'nicht_entdeckt';
export const EVAL_LABEL: Record<CauseEval, string> = { moeglich: 'Möglich (in Bewertung)', wahrscheinlich: 'Wahrscheinlich', bestaetigt: 'Bestätigt', ausgeschlossen: 'Ausgeschlossen' };

export interface IshikawaCause {
  id: string;
  text: string;
  likely: boolean;
  /** Auftreten oder Nicht-Entdecken (VDA 8D) – Standard: Auftreten */
  side?: CauseSide;
  /** Bewertung der Ursache (Ishikawa-Bewertung) */
  eval?: CauseEval;
  /** Bewertungsmethode / Nachweis */
  evidence?: string;
  owner?: string;
  due?: string;
}

export interface Analysis {
  id: string;
  defectId: string;
  nr: string;
  createdAt: string;
  problem: string;
  whys: string[]; // 5
  rootCause: string;
  ishikawa: Record<M7Cat, IshikawaCause[]>;
  status: Status;
  reportId: string | null;
  /** Kurzer Weg: Analyse mit Maßnahme(n) abgeschlossen, ohne 8D-Report */
  shortClosed?: { by: string; at: string };
  /** Begründung des kurzen Wegs (bei Kundenreklamation Pflicht, mind. 15 Zeichen) */
  shortReason?: string;
}

/** Kostenart je Firma (AP 3f): Grundlage fest; Satz in € je Stunde bzw. Stück (Stück: Vorschlag, je Buchung änderbar), Betrag: 1 */
export type CostBasis = 'stunden' | 'stueck' | 'betrag';
export interface CostType { code: string; label: string; basis: CostBasis; rate: number; active: boolean }
export interface CostRules { types: CostType[] }
export type CostClaim = '' | 'offen' | 'belastet' | 'erstattet' | 'abgelehnt';
/** Kostenbuchung (AP 3f): Fehlerkosten an einer Meldung oder Einsparung pro Jahr an einer Maßnahme – fest, nur Forderung/Notiz/Storno änderbar */
export interface QualityCost {
  id: string; kind: 'fehler' | 'einsparung'; refType: 'defect' | 'measure'; refId: string;
  costType: string; typeLabel: string; basis: CostBasis; qty: number; rate: number; amount: number; invest: number;
  date: string; note: string; supplier: string; supplierId?: string; chargeable: boolean; claim: CostClaim;
  removed: boolean; removedReason: string; by: string; createdAt: string;
}
export interface Measure {
  id: string;
  title: string;
  owner: string;
  due: string; // yyyy-mm-dd
  done: boolean;
  doneAt: string | null;
  refType: '8d' | 'fmea' | 'pareto' | 'sfm' | 'audit' | 'analysis' | 'risiko' | 'review' | 'lieferant' | 'lpa' | 'workshop';
  refId: string; // lpaRunId | reportId | fmeaId | paretoSheetId | sfmPointId | riskId | reviewId | supplierId
  phase: 'D5' | 'D7' | 'FMEA' | 'Pareto' | 'Shopfloor' | 'Audit' | 'Analyse' | 'Risiko' | 'Review' | 'Lieferant' | 'LPA' | 'Workshop';
  createdAt: string;
  /** Maßnahmentyp (fehlt = Korrektur); nur Maßnahmen der Tabelle measures, nicht Risiko-Maßnahmen/Beschlüsse */
  kind?: MeasureKind;
  /** Änderungs-Block (ISO 9001 6.3 / 8.5.6), nur beim Typ „Änderung“ */
  change?: ChangeMeta;
  /** Zeitversetzte Wirksamkeitsprüfung: Termin, Ergebnis (Person und Zeitpunkt setzt der Server) */
  verifyDue?: string;
  verifyResult?: VerifyResult | null;
  verifyAt?: string | null;
  verifyBy?: string;
  verifyNote?: string;
}
export type MeasureKind = 'korrektur' | 'vorbeugung' | 'aenderung';
export type VerifyResult = 'offen' | 'wirksam' | 'nicht_wirksam';
/** Kompakter Prüf- und Freigabeblock einer Änderung (6.3 Planung von Änderungen, 8.5.6 Überwachung von Änderungen) */
export interface ChangeMeta { purpose: string; consequences: string; resources: string; approved: boolean; approvedBy: string; approvedAt: string }

export interface IsNotRow { is: string; not: string; diff: string; change: string }
export type IsNotKey = 'was' | 'wo' | 'wann' | 'wieviel';
export const ISNOT_ROWS: { key: IsNotKey; label: string; q: string; isHint: string; notHint: string }[] = [
  { key: 'was', label: 'WAS', q: 'Welches Produkt / Prozess und welche Abweichung?', isHint: 'Welches Produkt/Prozess ist betroffen? Welche Abweichung?', notHint: 'Welche vergleichbaren Produkte/Prozesse sind NICHT betroffen?' },
  { key: 'wo', label: 'WO', q: 'Wo am Produkt / in welchem Prozessschritt?', isHint: 'Wo am Produkt/Prozess trat die Abweichung auf?', notHint: 'Wo könnte sie noch auftreten – tut es aber nicht?' },
  { key: 'wann', label: 'WANN', q: 'Seit wann, wie oft, welches Muster?', isHint: 'Wann trat sie zum ersten Mal auf? Systematik (einmalig, steigend, zyklisch)?', notHint: 'Wann trat sie nicht auf? Kann sie früher aufgetreten sein?' },
  { key: 'wieviel', label: 'WIEVIEL', q: 'Anzahl, PPM, Kosten', isHint: 'Wie hoch ist die Anzahl (Menge, PPM)? Kosten bisher?', notHint: 'Mit wie vielen Ausfällen darf künftig noch gerechnet werden?' },
];

export interface EffortRow { id: string; who: string; what: string; hours: number }

export interface DecisionMatrix {
  goal: string;
  variants: [string, string, string];
  must: { text: string; ok: [boolean | null, boolean | null, boolean | null] }[];
  soll: { text: string; weight: number; scores: [number, number, number] }[];
}

export type CheckState = 'offen' | 'in_arbeit' | 'erledigt' | 'nicht_noetig';
export const D7_ITEMS = [
  { key: 'fmea', label: 'FMEA angepasst' },
  { key: 'prozess', label: 'Prozessbeschreibung / Arbeitsanweisung angepasst' },
  { key: 'fehlermatrix', label: 'Fehlermatrix aktualisiert' },
  { key: 'pruef', label: 'Prüfanweisung / Prüfplan angepasst' },
  { key: 'transfer', label: 'Übertragbarkeit geprüft (Lessons Learned auf ähnliche Produkte)' },
] as const;
export type D7Key = (typeof D7_ITEMS)[number]['key'];
export type D7Checks = Record<D7Key, { state: CheckState; note: string; owner: string }>;

export interface Report8D {
  id: string;
  nr: string;
  defectId: string;
  analysisId: string;
  createdAt: string;
  status: Status;
  d1Leader: string;
  d1Team: string;
  d1Partner: string;
  d2Problem: string;
  d3Containment: string;
  d3Customer: string;
  d4RootCause: string;
  d6Method: string;
  d6Result: '' | 'wirksam' | 'nicht_wirksam' | 'offen';
  d6Date: string;
  d7Text: string;
  d8Text: string;
  d8Date: string;
  approvedBy: string | null;
  approvedAt: string | null;
  // --- erweitert nach VDA-8D / TÜV-Schulung ---
  title: string;
  supplier: string;
  /** Verweis in den Lieferantenstamm (AP 3a; fehlt bei Freitext und Altdaten) – der Text bleibt als Snapshot */
  supplierId?: string;
  sponsor: string;
  startDate: string;
  effort: EffortRow[];
  isNot: Record<IsNotKey, IsNotRow>;
  d2Gap: string;
  d3Effect: string;
  d3Risk: string;
  /** Nicht-Entdeckung (technisch) */
  d4Tun: string;
  /** Systemische Ursache Auftreten */
  d4Sua: string;
  /** Systemische Ursache Nicht-Entdeckung */
  d4Sun: string;
  decision: DecisionMatrix;
  d6Lifted: boolean;
  d7Checks: D7Checks;
  reviewPartner: string;
  d8Understood: boolean;
  d8Effective: boolean;
  d8Comment: string;
  /** 8D→FMEA: bewusst nicht übertragen (Begründung) */
  fmeaSkip?: string;
}

export interface FmeaRow {
  id: string;
  nr: string;
  step: string;
  effect: string;
  cause: string;
  controls: string;
  b: number;
  a: number;
  e: number;
  measure: string;
  owner: string;
  due: string;
  status: Status;
  sourceReportId: string | null;
  createdAt: string;
  // --- FMEA-Struktur (AIAG-VDA, 7 Schritte) ---
  docId: string;
  nodeId?: string | null; // Prozessschritt / Systemelement im Strukturbaum
  functionId?: string | null;
  failureMode?: string; // Fehlerart
  effectOwn?: string; // Fehlerfolge eigenes Werk
  effectCustomer?: string; // Fehlerfolge beliefertes Werk / Kunde
  effectUser?: string; // Fehlerfolge Endnutzer
  causeElement?: string; // Ursachenelement (4M)
  prevention?: string; // aktuelle Vermeidungsmaßnahme
  special?: '' | 'sicherheit' | 'gesetz' | 'kunde'; // besondere Merkmale
  actionStatus?: ActionStatus;
  doneDate?: string;
  evidence?: string; // Wirksamkeitsnachweis
  b2?: number | null; // Neubewertung (Ursprungswerte bleiben unverändert)
  a2?: number | null;
  e2?: number | null;
  justification?: string; // Begründung, wenn keine Maßnahme nötig
  ruleVersion?: 1 | 2; // nur zur Laufzeit aus dem Dokument abgeleitet (withRule), wird nie gespeichert
  rev?: number; // Zeilen-Revision (für Familien-Abgleich)
  baseRowId?: string | null; // Familien-Zeile, von der diese Variante-Zeile stammt
  baseRev?: number | null;
  blockId?: string | null; // Herkunft aus Baustein
  /** Eine von vier festen Fehlerarten (Paket 2.1); leer bei Altbestand */
  failureKind?: FmeaFailureKind | null;
}

/** Vier feste Fehlerarten einer Fehlerkette (Paket 2.1): fällt aus, zu schwach/zu stark, zeitweise, unbeabsichtigt */
export type FmeaFailureKind = 'ausfall' | 'teilfunktion' | 'sporadisch' | 'unbeabsichtigt';
/** Quelltyp einer Verknüpfung: 8D, Fehler, Audit, Maßprotokoll/Wareneingang, Dokument */
export type FmeaSourceType = '8d' | 'defect' | 'audit' | 'protocol' | 'document';
/** Feste Verknüpfung einer FMEA-Zeile mit einer Quelle (Tabelle fmea_row_sources); entfernt wird nur markiert, nie gelöscht */
export interface FmeaRowSource {
  id: string; docId: string; rowId: string; type: FmeaSourceType; sourceId: string;
  /** Beschriftung beim Verknüpfen („8D-2026-001 · Kratzer“) – danach fest */
  label: string; note: string;
  /** FMEA-Revision, in der verknüpft wurde; removedInRev = Revision, in der entfernt wurde (die Verknüpfung galt bis davor) */
  revFrom: number; removed: boolean; removedInRev?: number | null; removedAt?: string | null; removedBy?: string;
  /** Bei der Freigabe eingefrorener Stand der Quelle (Revision und Zustand) */
  frozenRev?: number | null; frozenState?: Record<string, unknown> | null;
  createdAt: string; createdBy?: string;
}

export interface LiveSession {
  id: string; nr: string; kind: 'warteraum' | 'board' | 'quiz' | 'qa' | 'puls'; title: string; status: 'offen' | 'beendet'; expiresAt: string;
  maxParticipants: number; createdAt: string; createdBy: string; endedAt: string | null; endedBy: string; joinLocked: boolean;
}
/** Karte im Workshop-Board – bewusst ohne Verfasser */
export interface LiveCard {
  id: string; column: number; text: string; hidden?: boolean; points?: number; is_mine?: boolean; voted?: boolean;
  /** Gruppe: diese Karte gibt den Titel, die übrigen hängen darunter */
  members?: { id: string; column: number; text: string; is_mine?: boolean }[];
  source?: 'manuell' | 'regel' | 'ki'; quadrant?: Quadrant;
  links?: { target: 'massnahme' | '8d'; ref: string; label: string | null }[];
}
export type Quadrant = 'schnell' | 'gross' | 'neben' | 'vermeiden';
export type BoardPhase = 'sammeln' | 'aufgedeckt' | 'punkte' | 'ergebnis';
/** Sicht auf ein Board, wie sie die Datenbank liefert (verdeckte Karten sind dort schon gefiltert) */
export interface BoardView { phase: BoardPhase; layout: 'spalten'; columns: string[]; points: number; counts: number[]; cards: LiveCard[]; votes?: number; left?: number }
export type LiveBoard = BoardView & { sessionId: string };
// ---------- Live-Quiz (4d-1) ----------
/** correct: 1-basiert, 0 = noch nicht gewählt */
export interface QuizQuestionDraft { text: string; options: string[]; correct: number }
export type QuizPhase = 'bereit' | 'laeuft' | 'ergebnis' | 'abgebrochen';
/** Geöffnete Frage; correct / counts kommen erst, wenn sie geschlossen ist */
export interface QuizCurrent { id: string; no: number; text: string; options: string[]; open: boolean; correct?: number; counts?: number[]; answered?: number; mine?: number | null }
export interface QuizResult {
  nr: string; title: string; trainingSessionId: string | null; attempt: number; threshold: number; participants: number;
  correct: number; possible: number; rate: number; passed: boolean; personsPassed: number; finishedAt: string; finishedBy: string;
  questions: { no: number; text: string; options: string[]; correct: number; counts: number[]; unanswered: number }[];
}
/** Sicht der Moderation; die Gast-Seite bekommt statt Termin und Gesamtauswertung nur das eigene Ergebnis (own) */
export interface QuizView {
  phase: QuizPhase; threshold: number; total: number; participants: number | null; current: QuizCurrent | null;
  trainingSessionId?: string | null; attempt?: number; result?: QuizResult | null; resultHash?: string | null; own?: number;
}
export type LiveQuiz = QuizView & { sessionId: string };
// ---------- Anonyme Q&A (4e-1) ----------
export type QaStatus = 'wartet' | 'offen' | 'beantwortet' | 'ausgeblendet';
/** Sichtbare Frage – bewusst ohne Absender; no und link nur für die Moderation, is_mine/voted/withdrawable nur für den Gast */
export interface QaQuestion { id: string; no?: number; text: string; status: 'offen' | 'beantwortet'; votes: number; is_mine?: boolean; voted?: boolean; withdrawable?: boolean; link?: { ref: string; code: string; label: string | null } }
/** Eigene Frage des Gasts, die (noch) nicht für alle sichtbar ist */
export interface QaOwn { id: string; text: string; status: 'wartet' | 'abgelehnt' | 'ausgeblendet'; withdrawable: boolean }
/** Stand, wie ihn die Datenbank liefert. Texte wartender und ausgeblendeter Fragen sind nie enthalten (außer der eigenen). */
export interface QaView { moderated: boolean; accepting: boolean; questions: QaQuestion[]; waiting?: number; hidden?: number; own?: QaOwn[]; left?: number }
export type LiveQa = QaView & { sessionId: string };
/** Nur über die Prüfliste bzw. „Ausgeblendete“ */
export interface QaPending { id: string; no: number; text: string }
export interface QaHidden extends QaPending { reason: 'abgelehnt' | 'ausgeblendet' | 'zurueckgezogen'; redacted: boolean }
export type QaAction = 'freigeben' | 'ablehnen' | 'beantwortet' | 'oeffnen' | 'ausblenden' | 'einblenden';
// ---------- Stimmungsbild / Puls-Check (4e-2) ----------
/** templateKey leer = eigene Frage */
export interface PulseQuestionDraft { text: string; low: string; high: string; templateKey: string }
export interface PulseQuestion { id: string; no: number; text: string; low: string; high: string }
/** Auswertung je Frage; counts / mean nur bei n ≥ 3 (shown) */
export interface PulseResult { no: number; text: string; low: string; high: string; templateKey: string; n: number | null; shown: boolean; counts: number[] | null; mean: number | null; hash: string; intact: boolean }
/** Moderation: offen nur „voted von total“, Ergebnisse erst nach dem Beenden. Gast: nur Fragen und ob schon abgestimmt. */
export interface PulseView {
  questions: PulseQuestion[];
  phase?: 'offen' | 'ausgewertet'; voted?: number | boolean; total?: number; department?: string;
  results?: PulseResult[];
}
export type LivePulse = PulseView & { sessionId: string };
/** Eine ausgewertete Runde im Verlauf; comparable = genug Teilnehmende für Trendvergleiche */
export interface PulseRound { sessionId: string; nr: string; title: string; closedAt: string; closedBy: string; deptCode: string; department: string; participants: number; comparable: boolean; results: PulseResult[] }
/** Puls-Verlauf in der Managementbewertung: nur Aggregate, keine Namen (auch nicht, wer beendet hat) */
export interface ReviewPulseRound { sessionId: string; nr: string; title: string; closedAt: string; deptCode: string; department: string; participants: number; comparable: boolean; results: PulseResult[] }
/** Quiz als Wirksamkeitsnachweis am Schulungstermin (4d-2) – nur Gesamtwerte */
export interface QuizAttempt {
  sessionId: string; nr: string; attempt: number; phase: QuizPhase; threshold: number; participants: number | null;
  result: QuizResult | null; resultHash: string | null; intact: boolean;
  /** Freigegebene Bildanleitung, aus der die Fragen stammen (D4) */
  source?: QuizSource | null;
}
export interface QuizSource { documentId: string; nr: string; title: string; revision: number }
export interface QuizConfirmation { quizSessionId: string; attended: number; participants: number; passed: boolean; reason: string; by: string; at: string }
export interface TrainingQuizOverview { attempts: QuizAttempt[]; confirmation: QuizConfirmation | null }
export interface LiveParticipant { id: string; sessionId: string; no: number; nickname: string; joinedAt: string; leftAt: string | null; removedAt: string | null }

export interface AuditEntry {
  id: string;
  ts: string;
  role: Role;
  /** Angemeldete Person (seit Login-Funktion) */
  user?: string;
  entityType: 'lieferant_8d' | 'lpa' | 'defect' | 'analysis' | '8d' | 'fmea' | 'fmeadoc' | 'measure' | 'system' | 'pruef' | 'mass' | 'norm' | 'rule' | 'pareto' | 'sfm' | 'qaudit' | 'projekt' | 'dok' | 'asset' | 'schulung' | 'struktur' | 'risiko' | 'review' | 'lieferant' | 'uebergabe' | 'checklist' | 'teampost' | 'lehrling' | 'live';
  entityId: string;
  ref: string;
  text: string;
  hash: string;
}

export interface Settings {
  /** Welche KI die Vorschläge liefert: eingebaute Simulation, lokale KI (Ollama auf diesem Rechner) oder n8n */
  aiProvider?: 'sim' | 'n8n' | 'ollama';
  ollamaUrl?: string;
  ollamaModel?: string;
  /** Adresse der App, wie Handys im Netz sie erreichen (für QR-Etiketten), z. B. http://192.168.1.20:3001/ */
  labelBaseUrl?: string;
  /** Name des ERP-/Warenwirtschaftssystems der Firma (Anzeige bei Import/Umbuchung), Standard „ERP“ */
  erpName?: string;
}

export interface AppState {
  v: 1;
  role: Role;
  defects: Defect[];
  analyses: Analysis[];
  reports: Report8D[];
  fmea: FmeaRow[];
  measures: Measure[];
  audit: AuditEntry[];
  settings: Settings;
  counters: { defect: number; analysis: number; report: number; fmea: number; fmeaDoc?: number; fmeaProject?: number; order?: number; protocol?: number; sfm?: number; sfmMeeting?: number; qaudit?: number; projekt?: number; dok?: Partial<Record<DokKind, number>>; asset?: Partial<Record<AssetKind, number>> };
  fmeaProjects: FmeaProject[];
  fmeaDocs: FmeaDoc[];
  fmeaBlocks: FmeaBlock[];
  /** Mehrfachquellen je FMEA-Zeile (Paket 2.1); fehlt bei Altbestand */
  fmeaSources?: FmeaRowSource[];
  // --- Modul 6/7: Prüf-Routing, Maßprotokoll, Toleranztabellen ---
  dept?: Dept;
  /** Auswahllisten je Firma (fehlt eine Liste, gelten die Startwerte) */
  picklists?: Partial<Record<PickListKey, PickItem[]>>;
  /** Stammdaten je Firma */
  departments?: Department[];
  personDepts?: PersonDept[];
  storageLocations?: StorageLocation[];
  /** Schichten der Firma (Paket 3d) – fehlt/leer = Standardschichten aus src/lib/shifts.ts */
  shifts?: Shift[];
  /** Einstellungen der Dokumentarten (Paket 3e) – fehlt = Standard (Kürzel = Schlüssel, Präfix „AA-“, 3 Stellen) */
  dokKinds?: Partial<Record<DokKind, DokKindCfg>>;
  /** Zuletzt angewendete Branchen-Vorlage (Paket 4a, src/lib/industryTemplates.ts) */
  industry?: 'metall' | 'kunststoff' | 'lebensmittel';
  /** Supabase (AP 1c): vom Server geladene Audit-Trail-Einträge je Datenbereich (master_data_log über audit_trail_v).
   *  Nur Anzeige – die Kette liegt in der Datenbank; der lokale Audit-Trail (audit) bleibt unverändert. */
  serverAudit?: Partial<Record<string, AuditEntry[]>>;
  /** Supabase (AP 1d): Maßnahmen zu Risiken und Beschlüsse der Managementbewertung vom Server (risk_measures / review_decisions).
   *  Nur im Supabase-Modus des Bereichs „risiken“ gesetzt – gelesen wird immer über allMeasures() (src/lib/measureSource.ts). */
  cloudMeasures?: Measure[];
  routingRules: RoutingRule[];
  orders: PruefAuftrag[];
  protocols: MassProtokoll[];
  norms: NormTable[];
  // --- Produkt-Pareto & Quartalsauswertung (FB-PA-01) ---
  productGroups: ProductGroup[];
  /** Artikelstamm: Produktgruppe → Produkt → Variante (Pflege im Werkzeug „Artikelstamm“) */
  products?: Product[];
  productVariants?: ProductVariant[];
  /** Lieferantenstamm (AP 3a; Pflege im Werkzeug „Lieferanten“) */
  suppliers?: Supplier[];
  /** Lieferanten-Regeln je Firma (AP 3b; fehlt = Standard) */
  supplierRules?: SupplierRules;
  /** Freigegebene Jahres-Scorecards (AP 3c) */
  supplierScorecards?: SupplierScorecard[];
  /** Kostenarten je Firma (AP 3f; fehlt = Startwerte aus src/lib/qualityCost.ts) */
  costRules?: CostRules;
  /** Fehlerkosten und Einsparungen (AP 3f) – nie gelöscht, nur storniert */
  qualityCosts?: QualityCost[];
  deliveries: Delivery[];
  paretoSheets: ParetoSheet[];
  faultCatalog: FaultEntry[];
  paretoReleases: ParetoRelease[];
  // --- Shopfloor-Meeting & offene Punkteliste (OPL) ---
  sfmPoints: SfmPoint[];
  sfmMeetings: SfmMeeting[];
  // --- Audits (System / Prozess / Produkt / extern) & Termine ---
  audits: QAudit[];
  auditEvents: AuditEvent[];
  /** Paket 2.4b: Audit-Jahresplan (fehlt im Altbestand → leer) */
  auditPlan?: AuditPlanItem[];
  // --- Projekte (A: voller Entwicklungsprozess mit Phasen-Gates, B: Aktionsplan) ---
  projects: Project[];
  // --- Dokumentenlenkung (ISO 9001, 7.5): Register, Revisionen, Freigabe, Archiv ---
  dokumente: Dokument[];
  /** Beispielprozess des Prozess-Generators wurde einmal angelegt (kommt nach dem Löschen nicht wieder) */
  dokProcSeeded?: boolean;
  /** Beispiel-Prüfkarten (Werker-Ansicht) wurden einmal angelegt */
  dokPkSeeded?: boolean;
  /** Beispiel-Prüfkarte mit mehreren Merkmalen wurde einmal angelegt */
  dokPkMultiSeeded?: boolean;
  /** Arbeitsplatz-Stammdaten (Produktionsteam → Arbeitsplatz) für Prüfkarten */
  workplaces?: Workplace[];
  /** Eigene Prüfmittel (zusätzlich zu den eingebauten) */
  pruefmittel?: PkPruefmittel[];
  /** Anlagen & Prüfmittel (Asset- & Instandhaltungs-Manager) */
  assets?: Asset[];
  /** Historie je Anlage: Defekt, Reparatur, Prüfung, Freigabe … (unveränderlich) */
  assetEvents?: AssetEvent[];
  /** Bedienungsanleitungen, Wartungspläne, Zertifikate je Anlage */
  assetDocs?: AssetDoc[];
  /** Videos an Anlagen/Prüfmitteln (AP 5k) – ungültig setzen statt löschen */
  assetVideos?: AssetVideo[];
  assetsSeeded?: boolean;
  /** Schulungen & Qualifikationen (Kompetenzmatrix) */
  employees?: Employee[];
  skills?: Skill[];
  trainingRecords?: TrainingRecord[];
  trainingSessions?: TrainingSession[];
  skillsSeeded?: boolean;
  /** Prozesslandkarte & Organigramm (Unternehmensstruktur, ISO 9001 4.4 / 5.3) */
  orgUnits?: OrgUnit[];
  orgRoles?: OrgRole[];
  mapProcesses?: MapProcess[];
  mapReleases?: MapRelease[];
  /** Supabase (AP 1d): Freigabe-Zustand und Prüfsumme vom Server (map_state) – die Server-Prüfsumme ist eine andere Zahl als structureHash */
  mapServer?: { state: 'keine' | 'geaendert' | 'aktuell'; hash: string };
  mapSeeded?: boolean;
  /** Risiken & Chancen (ISO 9001 6.1) und Managementbewertungen (9.3) */
  risks?: Risk[];
  reviews?: ManagementReview[];
  risksSeeded?: boolean;
  /** Prüfergebnisse aus der Werker-Ansicht (Nachweise) */
  pkRecords?: PkRecord[];
  // --- Anmeldung & Verwaltung ---
  users: User[];
  company: Company;
  security: SecurityPolicy;
  /** Stufe und Bereichs-Einschränkung der angemeldeten Person (wird beim Login gesetzt) */
  userLevel?: AccessLevel;
  allowedAreas?: string[] | null;
  /** Tablet (AP 5h): Mitarbeiter-ID des per PIN angemeldeten Werkers (Lesebestätigung, „Meine“-Ansichten) */
  meEmployeeId?: string;
  /** Test-Anmeldung: wessen persönliche OPL („Meine Aufgaben“) angezeigt wird – später aus dem Login */
  me?: string;
  /** Digitale Schichtübergabe / Logbuch (AP 5e) – nie gelöscht; Punkte nur entfernt (markiert) oder geschlossen */
  shiftHandovers?: ShiftHandover[];
  handoverItems?: HandoverItem[];
  /** Checklisten-Editor (AP B1) */
  checklists?: Checklist[];
  checklistVersions?: ChecklistVersion[];
  /** LPA-Durchführung (AP B2); lpaTemplates/lpaVersions nur mit Supabase gefüllt */
  lpaTemplates?: LpaTemplate[];
  lpaVersions?: ChecklistVersion[];
  lpaRuns?: LpaRun[];
  lpaAnswers?: LpaAnswer[];
  lpaPlans?: LpaPlan[];
  /** Abschluss-Feedback zu 8D-Reports und Projekten (AP B7) */
  closureFeedback?: ClosureFeedback[];
  /** Team-Board (AP B9) */
  teamPosts?: TeamPost[];
  /** Lehrlingsplan (AP B10) */
  apprenticeships?: Apprenticeship[];
  apprenticeMilestones?: ApprenticeMilestone[];
  apprenticeTalks?: ApprenticeTalk[];
  /** Live-Sitzungen mit QR-Beitritt (Phase C, 4b) – nur mit Supabase */
  liveSessions?: LiveSession[];
  liveParticipants?: LiveParticipant[];
  liveBoards?: LiveBoard[];
  liveQuizzes?: LiveQuiz[];
  liveQa?: LiveQa[];
  livePulses?: LivePulse[];
  pulseRounds?: PulseRound[];
  reviewPulse?: ReviewPulseRound[];
  /** nur mit Supabase; lokal rechnet der Browser aus lpaRuns */
  lpaReport?: LpaReport;
  /** Benachrichtigungen (AP 5j): Glocke der angemeldeten Person – nie gelöscht, nur gelesen bzw. erledigt */
  notifications?: AppNotification[];
  /** Benachrichtigungs-Einstellungen der Firma (org_settings.notify) */
  notify?: NotifySettings;
  /** Firmenschalter „KI darf Live-Inhalte auswerten“ (org_settings.ai_live_content, D5); verbindlich prüft der Server */
  aiLive?: boolean;
  /** Firmenschalter „Anlagen-KI am Tablet“ (org_settings.ai_asset_chat, D8c); verbindlich prüft der Server */
  aiAsset?: boolean;
  /** Module und Funktionen der Firma (7a): Schlüssel → an/aus; fehlt ein Schlüssel oder das Ganze, gilt der Standard (Module an, KI aus). Verbindlich sperren Datenbank und Server. */
  features?: Record<string, boolean>;
  /** KI-Einstellung der Firma (D5b, org_settings.ai_provider/ai_model) – nur mit Datenbank, sonst gelten die Geräte-Einstellungen */
  aiConfig?: { provider: 'sim' | 'n8n' | 'ollama'; model: string };
  /** Erscheinungsbild der Firma (7b: Logo und Akzentfarbe, Tabelle org_branding) – nur mit Datenbank, nur nach der Anmeldung geladen */
  branding?: import('./lib/brandingLogic').Branding;
}

// ===== Audits ====================================================================================
export type AuditKind = 'system' | 'prozess' | 'produkt' | 'extern';
export const AUDIT_KIND_LABEL: Record<AuditKind, string> = { system: 'Systemaudit ISO 9001:2026', prozess: 'Prozessaudit', produkt: 'Produktaudit', extern: 'Externes Audit' };
export type ExternType = 'zertifizierung' | 'ueberwachung' | 'rezertifizierung' | 'umstellung' | 'kunde' | 'lieferant';
export const EXTERN_LABEL: Record<ExternType, string> = { zertifizierung: 'Erstzertifizierung', ueberwachung: 'Überwachungsaudit', rezertifizierung: 'Rezertifizierungsaudit', umstellung: 'Umstellungsaudit ISO 9001:2026', kunde: 'Kundenaudit', lieferant: 'Lieferantenaudit (bei uns beim Lieferanten)' };
export type AuditStatus = 'geplant' | 'durchfuehrung' | 'bericht' | 'abgeschlossen';
export const AUDIT_STATUS_LABEL: Record<AuditStatus, string> = { geplant: 'Geplant', durchfuehrung: 'In Durchführung', bericht: 'Bericht in Prüfung', abgeschlossen: 'Abgeschlossen & freigegeben' };
/** ok = konform, vp = Verbesserungspotenzial, neben/haupt = Neben-/Hauptabweichung, na = nicht anwendbar */
export type AuditRating = '' | 'ok' | 'vp' | 'neben' | 'haupt' | 'na';
export const RATING_LABEL: Record<Exclude<AuditRating, ''>, string> = { ok: 'Konform', vp: 'Verbesserungspotenzial', neben: 'Nebenabweichung', haupt: 'Hauptabweichung', na: 'Nicht anwendbar' };
export interface AuditQuestion { id: string; ref: string; chapter: string; text: string; hint: string; evidence: string; areas: string[]; new2026?: boolean }
export interface AuditAnswer { rating: AuditRating; evidence: string; note: string }
export type FindingKind = 'haupt' | 'neben' | 'vp' | 'positiv';
export const FINDING_LABEL: Record<FindingKind, string> = { haupt: 'Hauptabweichung', neben: 'Nebenabweichung', vp: 'Verbesserungspotenzial', positiv: 'Positive Feststellung' };
export interface AuditFinding {
  id: string; nr: string; qid: string | null; ref: string; kind: FindingKind; text: string;
  cause: string; measure: string; owner: string; due: string; measureId: string | null;
  /** Fehlerklasse im Produktaudit: A = kritisch / Funktion, B = Hauptfehler, C = Nebenfehler */
  defectClass?: 'A' | 'B' | 'C' | '';
  effective: string; closedAt: string | null;
}
/** Paket 2.4a: Rolle einer Person im Auditteam (die Leitung bleibt `lead`) */
export type AuditTeamRole = 'co_auditor' | 'fachexperte' | 'beobachter' | 'betreuer';
export const AUDIT_TEAM_ROLE_LABEL: Record<AuditTeamRole, string> = { co_auditor: 'Co-Auditor', fachexperte: 'Fachexperte', beobachter: 'Beobachter', betreuer: 'Betreuer (aus dem auditierten Bereich)' };
export type AuditExecMode = 'vor_ort' | 'remote' | 'hybrid';
export const AUDIT_EXEC_LABEL: Record<AuditExecMode, string> = { vor_ort: 'Vor Ort', remote: 'Remote', hybrid: 'Hybrid' };
/** Konfliktquelle der Unabhängigkeitsprüfung (gleiche Schlüssel wie audit_conflicts in der Datenbank) */
export type AuditConflict = 'abteilung' | 'prozessverantwortung' | 'auditiert' | 'massnahme';
/** Ausnahme von der Unabhängigkeit: Begründung ≥ 15 Zeichen, Person und Zeit setzt der Server; `self` = Selbst-Ausnahme (einzige Person mit Freigabe-Recht) */
export interface AuditException { reason: string; by: string; at: string; self: boolean; conflicts: AuditConflict[] }
export interface AuditTeamMember { id: string; person: string; role: AuditTeamRole; exception?: AuditException; removed?: boolean; removedAt?: string; removedBy?: string }
export interface AuditExec { mode: AuditExecMode; location: string; link: string; confChecked: boolean; confBy: string; confAt: string }
export interface QAudit {
  id: string; nr: string; kind: AuditKind; externType?: ExternType; body?: string;
  title: string; scope: string; chapters: string[];
  /** Prozess der Landkarte (Paket 3c) – `process` ist der Name als Snapshot zum Planungszeitpunkt; null = nicht (mehr) in der Landkarte */
  processId?: string | null; process?: string; productGroup?: string; article?: string; sample?: number | null;
  /** Lieferantenaudit (AP 3e, externType 'lieferant'): Verweis auf den Lieferantenstamm – `body` ist der Name als Snapshot */
  supplierId?: string;
  date: string; lead: string; team: string; auditee: string; createdAt: string; status: AuditStatus;
  questions: AuditQuestion[]; answers: Record<string, AuditAnswer>; findings: AuditFinding[];
  summary: string; strengths: string; releasedBy: string; releasedAt: string; hash: string;
  /** Paket 2.4a – fehlt im Altbestand (dann gelten die alten Regeln: Freitext-Team, nur Hinweis) */
  exec?: AuditExec; leadException?: AuditException; teamMembers?: AuditTeamMember[];
  /** true = neue Audits (ab 2.4a): Unabhängigkeit der Leitung wird beim Einreichen und bei Änderungen am Umfang hart geprüft */
  teamRules?: boolean;
  /** Paket 2.4b: letzter Tag eines mehrtägigen Audits (fehlt = eintägig); ab „Bericht“ gesperrt, im Siegel nur wenn gesetzt */
  endDate?: string;
}
/** Paket 2.4b: Auditdichte – wie oft ein Umfang auditiert werden soll */
export type AuditInterval = 'halbjaehrlich' | 'jaehrlich' | '18_monate' | '3_jahre';
export const AUDIT_INTERVAL_LABEL: Record<AuditInterval, string> = { halbjaehrlich: '2× pro Jahr', jaehrlich: '1× pro Jahr', '18_monate': 'alle 18 Monate', '3_jahre': 'alle 3 Jahre' };
export const AUDIT_INTERVAL_MONTHS: Record<AuditInterval, number> = { halbjaehrlich: 6, jaehrlich: 12, '18_monate': 18, '3_jahre': 36 };
/** „Verschoben“ ist kein Status: ein verschobener Eintrag bleibt „geplant“ (Hinweis über movedFrom/Historie) */
export type PlanStatus = 'geplant' | 'storniert' | 'uebernommen';
export const PLAN_STATUS_LABEL: Record<PlanStatus, string> = { geplant: 'Geplant', storniert: 'Storniert', uebernommen: 'Als Audit übernommen' };
export interface AuditPlanMember { id: string; person: string; role: AuditTeamRole; removed?: boolean }
export interface AuditPlanEvent { id: string; kind: 'angelegt' | 'verschoben' | 'storniert' | 'uebernommen'; oldStart?: string; oldEnd?: string; newStart?: string; newEnd?: string; reason: string; by: string; at: string; auditId?: string }
/** Nachvollziehbare Begründung der empfohlenen Auditdichte (Snapshot beim Speichern) */
export interface DensityBasis { score: number; thin: boolean; lines: string[]; text: string; blocked?: string }
export interface AuditPlanItem {
  id: string; kind: AuditKind; title: string; scope: string; processId?: string | null; productGroup?: string;
  start: string; end: string; lead: string; auditee: string; status: PlanStatus; planYear: number;
  movedFrom?: string; moveCount: number; cancelReason: string; auditId?: string | null;
  recommended?: AuditInterval; override?: AuditInterval; overrideReason: string; basis?: DensityBasis;
  members: AuditPlanMember[]; events: AuditPlanEvent[]; createdAt: string;
}
export type AuditEventType = 'rezertifizierung' | 'ueberwachung' | 'umstellung' | 'kundenaudit' | 'reklamation' | 'managementreview' | 'sonstiges';
export const EVENT_LABEL: Record<AuditEventType, string> = { rezertifizierung: 'Rezertifizierung', ueberwachung: 'Überwachungsaudit', umstellung: 'Umstellung ISO 9001:2026', kundenaudit: 'Kundenaudit', reklamation: 'Reklamationsfrist Kunde', managementreview: 'Managementbewertung', sonstiges: 'Sonstiger Termin' };
export interface AuditEvent { id: string; type: AuditEventType; title: string; date: string; owner: string; note: string; reportId: string | null; auditId: string | null; done: boolean }

// ===== Shopfloor-Meeting: offene Punkteliste (OPL) – abgespeckter Problemlösungs-Kreislauf ==========
export type SfmCat = 'S' | 'Q' | 'L' | 'K' | 'P' | 'A';
export const SFM_CAT_LABEL: Record<SfmCat, string> = { S: 'Sicherheit', Q: 'Qualität', L: 'Liefertreue', K: 'Kosten / Ausschuss', P: 'Personal', A: 'Anlage / Instandhaltung' };
/** Nur Startwerte der Auswahlliste (src/lib/picklistDefs.ts) – im Programm immer über src/lib/picklists.ts lesen */
export const SFM_AREAS = ['Wareneingang', 'Zuschnitt / Sägen', 'Stanzerei', 'Umformung', 'Beschichtung / Lackierung', 'Montage', 'Endkontrolle', 'Verpackung / Versand', 'Instandhaltung', 'Logistik / Lager'] as const;
/** Nur Startwerte der Auswahlliste (src/lib/picklistDefs.ts) – im Programm immer über src/lib/picklists.ts lesen */
export const SFM_TEAMS = ['Montage', 'Stanzerei', 'Zuschnitt', 'Beschichtung', 'Instandhaltung', 'Logistik / Versand', 'Arbeitsvorbereitung', 'QS', 'Technik'] as const;
export type SfmPrio = 'A' | 'B' | 'C';
export const SFM_PRIO_LABEL: Record<SfmPrio, string> = { A: 'A – sofort (Stillstand, Sicherheit, Kunde)', B: 'B – diese Woche', C: 'C – bei Gelegenheit' };

export interface SfmPoint {
  id: string;
  nr: string;
  createdAt: string;
  raisedBy: string;
  area: string;
  cat: SfmCat;
  prio: SfmPrio;
  title: string;
  description: string;
  article: string;
  articleRef?: ArticleRef;
  /** Verknüpfte Fehlermeldung (Modul 1) – Daten werden nicht doppelt erfasst */
  defectId: string | null;
  // Sofortmaßnahme (Eindämmen – heute / bis zum nächsten Meeting)
  sofort: string;
  sofortOwner: string;
  sofortDue: string;
  sofortDone: boolean;
  // Langfristmaßnahme (Abstellen) → wandert als Maßnahme ins Maßnahmen-Cockpit
  lang: string;
  langOwner: string;
  langDue: string;
  measureId: string | null;
  /** Begründung, wenn keine Langfristmaßnahme nötig ist */
  langNotNeeded: string;
  /** Eskalation in die Problemlösung (5W/Ishikawa → 8D) */
  analysisId: string | null;
  closedAt: string | null;
  closeNote: string;
  /** In welchen Meetings besprochen (Meeting-IDs) */
  meetings: string[];
}

export interface SfmMeeting {
  id: string;
  nr: string;
  startedAt: string;
  closedAt: string | null;
  moderator: string;
  teams: string[];
  notes: string;
  discussed: { pointId: string; nr: string; title: string; decision: string; at: string }[];
  summary: { open: number; overdue: number; newPoints: number; closed: number } | null;
  hash: string;
}

export const rpz = (r: Pick<FmeaRow, 'b' | 'a' | 'e'>) => r.b * r.a * r.e;


// ===== FMEA-Ordnerstruktur: Projekt → (Familie → Variante) FMEA → 7 Schritte ===============
export type ActionStatus = 'offen' | 'in_entscheidung' | 'in_umsetzung' | 'abgeschlossen' | 'verworfen';
export const ACTION_LABEL: Record<ActionStatus, string> = { offen: 'Offen', in_entscheidung: 'In Entscheidung', in_umsetzung: 'In Umsetzung', abgeschlossen: 'Abgeschlossen', verworfen: 'Verworfen' };
export type FmeaType = 'pfmea' | 'dfmea';
export type FmeaKind = 'standard' | 'familie' | 'variante';
export type TeamRole = 'moderator' | 'projektleiter' | 'experte' | 'gast';
export const TEAM_ROLE_LABEL: Record<TeamRole, string> = { moderator: 'Moderator:in', projektleiter: 'Projektleiter:in', experte: 'Fachexperte', gast: 'Gast (Kunde / Lieferant)' };

export interface FmeaProject { id: string; nr: string; name: string; customer: string; product: string; productRef?: ArticleRef; description: string; createdAt: string }
export interface FmeaTeamMember { id: string; name: string; fn: string; role: TeamRole }
export interface FmeaNode { id: string; parentId: string | null; name: string; kind: string }
export interface FmeaFunction { id: string; nodeId: string; text: string; requirement: string }
export interface FmeaMeeting { id: string; date: string; topic: string; attendees: string[]; notes: string; decisions: string }
export interface FmeaScope {
  goal: string; inScope: string; outScope: string; sources: string[]; lessons: string;
  customer: string; product: string; productRef?: ArticleRef; start: string; end: string; sourceReportIds: string[];
  /** Bewertungsregel der Aufgabenpriorität: fehlt = 1 (Altbestand), 2 = aktuelle Regel (siehe fmeaLogic.ts) */
  ruleVersion?: 1 | 2;
  /** Lessons Learned beim Abschluss (Paket 2.3): Arbeitsstand der Ableitung und Praxishinweise des Teams; beim Freigeben im Snapshot eingefroren */
  lessonsLearned?: FmeaLessonsLearned;
}
/** Ein abgeleiteter Lessons-Learned-Punkt (rein aus den Daten, deterministisch) */
export interface FmeaLessonItem {
  id: string; group: 'senkung' | 'fehlerart' | 'quelle' | 'standard' | 'rest'; text: string;
  /** Strukturelemente/Prozessschritte, auf die sich der Punkt bezieht (für die Zuordnung in späteren FMEAs) */
  steps: string[]; rows: string[];
}
export interface FmeaLessonsLearned { derivedAt: string; items: FmeaLessonItem[]; notes: string[] }
export interface FmeaConfirm { memberId: string; name: string; fn: string; ts: string; hash: string; ch: string }
export interface FmeaVersion {
  id: string; label: string; rev: number; ts: string; role: Role; by: string; note: string;
  hash: string; snapshot: string; confirms: FmeaConfirm[];
}
export interface FmeaDoc {
  id: string; nr: string; projectId: string; type: FmeaType; kind: FmeaKind; parentId: string | null; title: string;
  status: Status; rev: number; createdAt: string; updatedAt: string;
  scope: FmeaScope; team: FmeaTeamMember[]; nodes: FmeaNode[]; functions: FmeaFunction[]; meetings: FmeaMeeting[];
  review: Record<string, { score: number; note: string }>; questions: Record<string, boolean>;
  summary: string; conclusion: string; residualAccepted: boolean;
  versions: FmeaVersion[]; pendingConfirms: FmeaConfirm[];
}
export interface FmeaBlockChain {
  fn: number; failureMode: string; effectOwn: string; effectCustomer: string; effectUser: string;
  cause: string; causeElement: string; prevention: string; controls: string; b: number; a: number; e: number;
}
export interface FmeaBlock {
  id: string; name: string; category: string; type: FmeaType; description: string; nodeKind: string;
  functions: { text: string; requirement: string }[]; chains: FmeaBlockChain[]; uses: number;
}


// ===== Modul 6: Prüf-Routing (Wareneingang → Prüfstelle → Umbuchung) =====================
/** Abteilungen ergänzen die 4 festen Rollen (Rolle = was man darf, Abteilung = welche Aufgaben man sieht).
 *  Kürzel und Namen sind Stammdaten je Firma (Verwaltung → Abteilungen). WE und QS sind Systemabteilungen des Prüf-Routings. */
export type Dept = string;
export interface Department {
  code: Dept; name: string; active: boolean; system?: boolean;
  /** Paket 5.3a: interne Meldungen dieser Abteilung gehen zuerst in die Erstprüfung (wirkt nur, wenn der Firmenschalter „erstpruefung“ an ist) */
  firstReview?: boolean;
  /** Frist der Erstprüfung in Tagen (10–14, Standard 14) */
  firstReviewDays?: number;
}
/** Paket 5.3a: Zuordnung Person ⇄ Abteilung (mehrere möglich); Entziehen über active/validTo, nie Löschen. `memberships.dept_code` bleibt Hauptabteilung. */
export interface PersonDept { id: string; userId: string; dept: Dept; active: boolean; validFrom: string; validTo: string | null }
export const DEPT_GOODS_IN: Dept = 'WE';
export const DEPT_QS: Dept = 'QS';
export const DEFAULT_DEPARTMENTS: Department[] = [
  { code: 'EK', name: 'Einkauf', active: true }, { code: 'WE', name: 'Wareneingang', active: true, system: true }, { code: 'LO', name: 'Logistik / Lager', active: true },
  { code: 'ZU', name: 'Zuschnitt', active: true }, { code: 'MO', name: 'Montage', active: true }, { code: 'VP', name: 'Verpackung', active: true },
  { code: 'QS', name: 'Qualitätssicherung', active: true, system: true }, { code: 'IH', name: 'Instandhaltung', active: true }, { code: 'TE', name: 'Technik', active: true },
];
export type PruefKat = 'A' | 'B' | 'C' | 'D' | 'X' | 'E' | 'F' | 'G' | 'H' | 'L' | 'S';
export type PruefPhase = 'muster' | 'serie' | 'hochregal' | 'laufend' | 'sonder';
export const PHASE_LABEL: Record<PruefPhase, string> = { muster: 'Muster-Überprüfung', serie: 'Serienlieferung-Überprüfung', hochregal: 'Prüftätigkeiten Hochregallager', laufend: 'Laufende Wareneingangsprüfung', sonder: 'Sonderfall (8D)' };
/** standard: WE liefert Prüfling an Prüfstelle · qs_bestellt: Prüfstelle fordert Länge/Anzahl an · hochregal: Team HR lagert aus und prüft · keine: keine Prüfung */
export type PruefFlow = 'standard' | 'qs_bestellt' | 'hochregal' | 'keine';
export interface RoutingRule {
  cat: PruefKat; phase: PruefPhase; scenario: string; dept: Dept | null; suffix: string | null;
  flow: PruefFlow; keepHook: boolean; dueDays: number; note: string;
}
/** Lagerort = Kürzel aus den Stammdaten (Prüf-Routing → Lagerorte). Prüf-, Frei- und Sperrplätze sind je Lagerort einstellbar. */
export type Lagerort = string;
export interface StorageLocation {
  code: Lagerort; name: string; kind: 'lager' | 'hochregal';
  /** Präfix des Prüflagerplatzes, ergänzt um das Kategorie-Suffix (z. B. PRUEF- + MP) */
  testPrefix: string; releasePlace: string; blockPlace: string;
  /** Abteilung, die hier umbucht bzw. auslagert */
  dept: Dept; active: boolean;
}
export const DEFAULT_LOCATIONS: StorageLocation[] = [
  { code: 'LA', name: 'Hauptlager', kind: 'lager', testPrefix: 'PRUEF-', releasePlace: 'LAGER-A', blockPlace: 'SPERR-01', dept: 'LO', active: true },
  { code: 'LB', name: 'Außenlager', kind: 'lager', testPrefix: 'PRUEF-', releasePlace: 'LAGER-B', blockPlace: 'SPERR-01', dept: 'LO', active: true },
  { code: 'HRL', name: 'Hochregallager', kind: 'hochregal', testPrefix: 'HRL-PRUEF-', releasePlace: 'HRL-FREI', blockPlace: 'HRL-SPERR', dept: 'LO', active: true },
];
export type PruefStage = 'bestellt' | 'eingegangen' | 'angefordert' | 'an_pruefstelle' | 'in_pruefung' | 'abgeschlossen' | 'umgebucht' | 'keine_pruefung';
export const STAGE_LABEL: Record<PruefStage, string> = {
  bestellt: 'Bestellt – Lieferung erwartet', eingegangen: 'Eingegangen – auf Prüfplatz', angefordert: 'Prüfling angefordert', an_pruefstelle: 'An Prüfstelle übergeben',
  in_pruefung: 'In Prüfung', abgeschlossen: 'Prüfung abgeschlossen – Umbuchung offen', umgebucht: 'Umgebucht – erledigt', keine_pruefung: 'Keine Prüfung nötig',
};
export interface PruefAuftrag {
  id: string; nr: string; createdAt: string; source: 'manuell' | 'erp';
  cat: PruefKat; orderNo: string; articleNo: string; article: string; articleRef?: ArticleRef; supplier: string; supplierId?: string; qty: number | null; unit: string;
  expected: string; lagerort: Lagerort; requester: string; note: string;
  reportId: string | null; stage: PruefStage; stageAt: string; due: string;
  bookedPlace: string; request: { length: string; count: string } | null; handoverQty: string;
  result: '' | 'io' | 'nio' | 'sonder'; resultNote: string; protocolId: string | null; defectId: string | null; finalPlace: string;
  /** Skip-Lot: Lieferung ohne Prüfung freigegeben (dynamisierte Prüfung) */
  skipLot?: boolean;
  /** Eingang der Lieferung (AP 3b, Basis der PPM je Zeitraum) – setzt der Ablauf beim Buchen */
  receivedAt?: string;
  /** Liefertreue „termingerecht“ (AP 3b): beim Buchen erfasst, später korrigierbar; fehlt = nicht erfasst */
  onTime?: boolean;
  /** Zeugnis (Paket 3.2): beim Anlegen aus dem Artikelstamm festgehalten; Alt-Aufträge bleiben ohne Pflicht */
  certRequired?: boolean;
  /** Begründete Ausnahme von der Zeugnispflicht (QM-Leitung) */
  certException?: string;
}

// ===== Modul 7: Maßprotokoll (FB-MP-01) & Toleranztabellen ===================================
export type DimKind = 'linear' | 'radius' | 'winkel';
export const DIMKIND_LABEL: Record<DimKind, string> = { linear: 'Längenmaß', radius: 'Radius / Fase', winkel: 'Winkel (°)' };
export interface NormRow { id: string; from: number; to: number; plus: number; minus: number; c2From?: number | null; c2To?: number | null }
export interface NormTable {
  id: string; code: string; cls: string; title: string; kind: DimKind; lookup: 'nennmass' | 'schenkel';
  crit2Label: string; rows: NormRow[]; note: string; source: string; active: boolean; updatedAt: string;
}
export interface MassRow {
  id: string; nr: number; feature: string; kind: DimKind; nominal: number | null; plus: number | null; minus: number | null;
  tolSource: 'zeichnung' | 'norm' | 'manuell' | ''; normRef: string; fit: string; leg: number | null; special: '' | 'sicherheit' | 'gesetz' | 'kunde';
  ai: boolean; confirmed: boolean; confidence?: number; ist: number | null; gauge: string; remark: string; release: '' | 'io' | 'nio' | 'sonder';
  /** Ballon auf der Zeichnung (AP 2); Nummer = nr. Fehlt bei Zeilen ohne Ballon (nie leer setzen – sonst ändert sich das lokale Siegel) */
  balloon?: MassBalloon;
  /** Messweg des übernommenen IST-Werts (AP 2); gilt nur, solange ist === istMeta.value */
  istMeta?: MassIstMeta;
}
/** Ballon: src 'dxf' = Zeichnungskoordinaten in mm, 'bild' = Anteil 0..1 der Bildbreite/-höhe, 'pdf' = PDF-Punkte auf Seite page (y nach oben);
 *  lx/ly = Lage des Kreises, x/y = Spitze am Maß; handle = DXF-Bemaßung bzw. PDF-Text („pdf:<Seite>:<Index>“) */
export interface MassBalloon { x: number; y: number; lx?: number; ly?: number; src: 'dxf' | 'bild' | 'pdf'; page?: number; handle?: string }
export type MassTool = 'dist' | 'perp' | 'dia' | 'rad' | 'angle';
export const MASS_TOOL_LABEL: Record<MassTool, string> = { dist: 'Abstand Punkt–Punkt', perp: 'Abstand Punkt–Linie', dia: 'Durchmesser', rad: 'Radius', angle: 'Winkel' };
/** pts in Koordinaten des Ist-Scans (mm, vor der Ausrichtung) */
export interface MassIstMeta { scan: string; tool: MassTool; pts: [number, number][]; snaps?: string[]; value: number }
export type DxfUnits = 'mm' | 'cm' | 'm' | 'in' | 'ft' | 'um';
/** Ausrichtung Ist → Soll: m = [a, b, c, d, e, f] mit x' = a·x + c·y + e, y' = b·x + d·y + f.
 *  2-Punkt (ohne method): je 2 Punkte, dl = Längenabweichung der Bezugsstrecke in %. Best-Fit (method 'fit', AP 2j): 3–50 Punktpaare,
 *  rms/max = Restabstand der Paare in mm. Punkte in mm (Soll) bzw. Scan-Koordinaten (Ist). */
export interface MassAlign { m: [number, number, number, number, number, number]; soll: [number, number][]; ist: [number, number][]; mirror?: boolean; dl?: number; method?: 'fit'; rms?: number; max?: number }
export interface MassFile { id: string; name: string; mime: string; size: number; sha256?: string; units?: DxfUnits }
/** 3D-Modell (AP 2l) am Maßprotokoll: STL oder STEP, SHA-256 im Siegel */
export interface MassModel { id: string; name: string; mime: string; size: number; sha256: string; format: 'stl' | 'step' }
/** Ist-Scan (DXF aus der Messmaschine) je Maßprotokoll – mehrere möglich (Stichproben/Ansichten); entfernt = nicht mehr im Bestand */
export interface MassScan {
  id: string; name: string; sample: string; file: MassFile & { sha256: string }; units: DxfUnits;
  align: MassAlign | null; alignedBy: string; alignedAt: string; createdAt: string;
}
/** Redlining (AP 2k): Markierung auf der Zeichnung – Koordinaten wie die Ballons (dxf mm, pdf Punkte + Seite, bild 0..1).
 *  pen = Freihand (2–2000 Punkte), arrow/rect/cloud = 2 Punkte (Anfang/Ende bzw. Ecken), text = 1 Punkt + Text. Nach dem Anlegen unveränderlich. */
export type MarkKind = 'pen' | 'arrow' | 'rect' | 'cloud' | 'text';
export const MARK_KIND_LABEL: Record<MarkKind, string> = { pen: 'Freihand', arrow: 'Pfeil', rect: 'Rechteck', cloud: 'Wolke', text: 'Text' };
export const MARK_COLORS = ['#dc2626', '#2563eb', '#16a34a', '#0f172a'] as const;
export type MarkColor = (typeof MARK_COLORS)[number];
export interface MassMarkup {
  id: string; src: 'dxf' | 'pdf' | 'bild'; page?: number; kind: MarkKind; pts: [number, number][]; text: string; color: MarkColor;
  createdBy: string; createdAt: string;
}
export interface MassProtokoll {
  id: string; nr: string; createdAt: string; orderId: string | null; status: Status;
  artBez: string; artNr: string; abteilung: string; ersteller: string; pruefling: string; lieferant: string; supplierId?: string; datum: string; detail: string;
  drawingNo: string; drawingRev: string; articleRef?: ArticleRef; generalTol: string; crit2: number | null;
  file: MassFile | null;
  rows: MassRow[]; signedBy: string; signedAt: string; hash: string;
  /** Paket 2.2: Prüfkarte (Dokument) und Revision, nach deren Plan gemessen wurde; fehlt ohne Kartenbezug (nie null – sonst ändert sich das lokale Siegel) */
  cardDocId?: string; cardRev?: number;
  /** Ist-Scans (AP 2); fehlt, solange es keine gibt (nie leeres Array – sonst ändert sich das lokale Siegel) */
  scans?: MassScan[];
  /** Redlining (AP 2k); fehlt, solange es keine gibt (wie scans) */
  markups?: MassMarkup[];
  /** 3D-Modell (AP 2l); fehlt ohne Modell (nie null – sonst ändert sich das lokale Siegel) */
  model?: MassModel;
}


// ===== Produkt-Pareto & Quartalsauswertung (FB-PA-01) =========================================
/** Produktgruppe – wird nie gelöscht, nur deaktiviert (active fehlt bei Altdaten = aktiv) */
export interface ProductGroup { code: string; name: string; active?: boolean }
/** Eine Zeile „Liefermenge“: Auftrag (Kommission) mit gelieferter Elementmenge */
export interface Delivery { id: string; year: number; q: 1 | 2 | 3 | 4; aufnr: string; qty: number; artnr: string; group: string }
/** Verbesserungsstufe wie Spalte J der Vorlage: erwartete Reduktion der Fehlerrate in % */
export type Improvement = 100 | 75 | 50 | 25 | 0;
export interface ParetoItem {
  measure: string; improvement: Improvement | null; cause: string; status: '' | 'offen' | 'abgeschlossen';
  owner: string; due: string; measureId: string | null; updatedAt: string;
  /** Regelkreis: Wirksamkeit nicht erreicht → eskaliert am */
  escalatedAt?: string; escalationMeasureId?: string | null;
}
/** Bewertung je Produktgruppe und Jahr (= eine FB-PA-01-Datei) */
export interface ParetoSheet {
  id: string; year: number; group: string; followUp: string; comment: string; limit: number | null;
  items: Record<string, ParetoItem>;
}

/** Fehlerbild-Katalog: feste Schreibweise je Produktgruppe ('*' = alle Gruppen); Varianten als Alias.
 *  Optional enger: nur für ein Produkt (alle seine Varianten) oder nur für eine Variante – group bleibt die Gruppe des Produkts. */
export interface FaultEntry { id: string; group: string; name: string; aliases: string[]; errorType: string; active: boolean; productId?: string; variantId?: string }

// ===== Artikelstamm (Paket 2): Produktgruppe → Produkt → Variante =====================================
/** Produkt einer Produktgruppe. Ohne Varianten ist das Produkt selbst der wählbare Artikel. Nie löschen, nur deaktivieren. */
export interface Product {
  id: string; groupCode: string; name: string;
  /** Artikelnummer (Pflicht, wenn das Produkt keine Varianten hat) */
  articleNo: string; drawingNo: string; drawingRev: string;
  active: boolean; source: 'manuell' | 'csv'; createdAt: string; updatedAt: string;
  /** Zeugnis (Paket 3.2): Prüfaufträge zu diesem Artikel verlangen vor dem Abschluss ein freigegebenes Zeugnis (Variante erbt vom Produkt) */
  certRequired?: boolean;
}
/** Variante eines Produkts – eigene Artikelnummer (Pflicht); Zeichnung leer = Zeichnung des Produkts */
export interface ProductVariant {
  id: string; productId: string; name: string;
  articleNo: string; drawingNo: string; drawingRev: string;
  active: boolean; source: 'manuell' | 'csv'; createdAt: string; updatedAt: string;
}
/** Verweis eines Datensatzes in den Artikelstamm (Snapshot-Text steht weiter im Datensatz) */
export interface ArticleRef { productId: string; variantId?: string }

/** Eingefrorener Pareto-Stand (Quartals-/Jahresabschluss) mit Siegel */
export interface ParetoSnapRow { key: string; n: number; cases: number; cum: number; pct: number; cumPct: number; top: boolean; ids: string[] }
export interface ParetoRelease {
  id: string; year: number; period: 'J' | 'Q1' | 'Q2' | 'Q3' | 'Q4'; group: string; basis: 'reklamation' | 'alle'; mode: 'stk' | 'anzahl';
  version: number; releasedAt: string; by: string; reason: string; hash: string;
  snap: {
    rows: ParetoSnapRow[]; rest: ParetoSnapRow | null; kGoodwill: ParetoSnapRow | null; kCharged: ParetoSnapRow | null; total: number; totalAll: number;
    quarters: { q: 1 | 2 | 3 | 4; kom: number; stk: number; delKom: number; delStk: number; quoteKom: number | null; quoteStk: number | null }[];
    year: { q: 1 | 2 | 3 | 4; kom: number; stk: number; delKom: number; delStk: number; quoteKom: number | null; quoteStk: number | null };
    sheet: ParetoSheet | null; deliveries: [number, string, number, string][]; defectIds: string[];
  };
}


// ===== Projekte ==================================================================================
export type ProjClass = 'A' | 'B';
export type ProjType = 'produkt' | 'prozess' | 'organisation' | 'kunde';
export const PROJ_TYPE_LABEL: Record<ProjType, string> = { produkt: 'Produktentwicklung', prozess: 'Prozess / Anlage', organisation: 'Organisation / IT', kunde: 'Kundenprojekt' };
export type ProjStatus = 'entwurf' | 'aktiv' | 'pausiert' | 'abgeschlossen' | 'abgebrochen';
export const PROJ_STATUS_LABEL: Record<ProjStatus, string> = { entwurf: 'Entwurf', aktiv: 'Aktiv', pausiert: 'Pausiert', abgeschlossen: 'Abgeschlossen', abgebrochen: 'Abgebrochen' };
export interface ProjCriterion { id: string; name: string; weight: number; unit: string }
export interface ProjCompetitor { id: string; name: string; product: string; own: boolean; note: string }
export type SotaKind = 'Norm / Richtlinie' | 'Fachliteratur' | 'Wettbewerb' | 'Messe / Markt' | 'Lieferant' | 'Forschung' | 'Intern / Erfahrung';
export interface ProjSota { id: string; kind: SotaKind; source: string; finding: string; consequence: string; relevance: 1 | 2 | 3 }
export type PatentRisk = 'konflikt' | 'pruefen' | 'frei' | 'idee';
export const PATENT_RISK_LABEL: Record<PatentRisk, string> = { konflikt: 'Möglicher Konflikt – Patentanwalt', pruefen: 'Genauer prüfen', frei: 'Kein Konflikt erkennbar', idee: 'Anregung / Umgehungslösung' };
export interface ProjPatent { id: string; number: string; title: string; owner: string; date: string; status: 'angemeldet' | 'erteilt' | 'abgelaufen' | 'zurückgezogen'; risk: PatentRisk; note: string; link: string }
export interface ProjPatentSearch { terms: string; ipc: string; databases: string[]; from: string; date: string; by: string; conclusion: '' | 'frei' | 'pruefen' | 'konflikt'; conclusionNote: string }
export type ReqKind = 'muss' | 'soll' | 'kann';
export const REQ_KIND_LABEL: Record<ReqKind, string> = { muss: 'Muss', soll: 'Soll', kann: 'Kann' };
/** Nur Startwerte der Auswahlliste (src/lib/picklistDefs.ts) – im Programm immer über src/lib/picklists.ts lesen */
export const REQ_CATS = ['Funktion', 'Leistung', 'Normen / Gesetz', 'Sicherheit', 'Qualität', 'Umwelt', 'Montage / Service', 'Schnittstellen', 'Kosten', 'Termine', 'Logistik / Verpackung'] as const;
export type VerifyStatus = 'offen' | 'erfuellt' | 'teilweise' | 'nicht';
export const VERIFY_LABEL: Record<VerifyStatus, string> = { offen: 'Offen', erfuellt: 'Erfüllt', teilweise: 'Teilweise', nicht: 'Nicht erfüllt' };
export interface ProjReq {
  id: string; nr: string; cat: string; kind: ReqKind; text: string; value: string; source: string; acceptance: string;
  /** Pflichtenheft: wie wird die Anforderung umgesetzt, wie nachgewiesen */
  solution: string; verification: string; verifyStatus: VerifyStatus; verifyNote: string;
  fmeaFunctionId: string | null;
}
export interface ProjMilestone { id: string; name: string; due: string; owner: string; gate: number | null; criteria: string; doneAt: string | null }
export interface ProjTask { id: string; nr: string; title: string; owner: string; start: string; end: string; progress: number; dependsOn: string[]; milestoneId: string | null; phase: number; doneAt: string | null; note: string }
export interface ProjGate { phase: number; passedAt: string; passedBy: string; note: string }
export interface DocRelease { by: string; at: string; hash: string; rev: number }
export interface Project {
  id: string; nr: string; cls: ProjClass; type: ProjType; title: string; customer: string; product: string;
  reason: string; goal: string; scope: string; outScope: string; kpis: string;
  sponsor: string; lead: string; team: string; start: string; end: string; budget: number | null; costActual: number | null;
  status: ProjStatus; phase: number; gates: ProjGate[]; createdAt: string;
  criteria: ProjCriterion[]; competitors: ProjCompetitor[]; scores: Record<string, number>; benchSummary: string;
  sota: ProjSota[]; sotaSummary: string;
  patentSearch: ProjPatentSearch; patents: ProjPatent[];
  reqs: ProjReq[]; lh: DocRelease | null; ph: DocRelease | null;
  milestones: ProjMilestone[]; tasks: ProjTask[];
  fmeaProjectId: string | null; fmeaDocIds: string[];
  lessons: string; closeNote: string;
}


// ===== Anmeldung, Benutzer & Verwaltung ==========================================================
export type AccessLevel = 'host' | 'admin' | 'freigabe' | 'bearbeiten' | 'begrenzt' | 'lesen';
export const LEVEL_LABEL: Record<AccessLevel, string> = { host: 'Host (Inhaber)', admin: 'Administrator', freigabe: 'Bearbeiten & Freigeben', bearbeiten: 'Bearbeiten', begrenzt: 'Begrenzt bearbeiten', lesen: 'Nur lesen' };
export const LEVEL_HINT: Record<AccessLevel, string> = {
  host: 'Alle Rechte inkl. Verwaltung, Administratoren, Sicherheit und Datensicherung. Es gibt genau einen Host.',
  admin: 'Alle fachlichen Rechte inkl. Freigaben, verwaltet Benutzer und Einstellungen (nicht den Host).',
  freigabe: 'Bearbeiten und freigeben: 8D, FMEA, Audits, Lasten-/Pflichtenheft, Gates (bisher QM-Leitung).',
  bearbeiten: 'Analysen, 8D-Entwürfe, FMEA, Audits, Projekte, Maßnahmen bearbeiten – ohne Freigaben.',
  begrenzt: 'Fehler melden, Shopfloor-Punkte einbringen, eigene Aufgaben und Prüfaufträge erledigen.',
  lesen: 'Nur Lesen von freigegebenen Berichten und Auswertungen (z. B. Auditor, Kunde).',
};
/** Abbildung auf die fachlichen Rechte-Schablonen */
export const LEVEL_ROLE: Record<AccessLevel, Role> = { host: 'leitung', admin: 'leitung', freigabe: 'leitung', bearbeiten: 'bearbeiter', begrenzt: 'melder', lesen: 'leser' };
export interface User {
  id: string; personalNr: string; firstName: string; lastName: string; email: string; phone: string;
  dept: Dept | ''; position: string; site: string; level: AccessLevel;
  /** null = alle Bereiche der Stufe; sonst nur diese */
  areas: string[] | null;
  active: boolean; pwHash: string; salt: string; mustChange: boolean;
  createdAt: string; createdBy: string; lastLogin: string | null; failed: number; lockedUntil: string | null; color: string;
  /** Kürzel (bis 4 Zeichen); leer = Anfangsbuchstaben von Vor- und Nachname */
  short?: string;
  /** Art des Kontos (AP 5h): Person oder Tablet (Gerätekonto, Werker melden sich daran mit Personalnummer + PIN an) */
  kind?: 'person' | 'device';
}
export interface Company { name: string; site: string; address: string; claim: string }
export interface SecurityPolicy {
  minPw: number; sessionMin: number; maxFailed: number; lockMin: number; requireMixed: boolean;
  /** PIN-Login am Tablet (AP 5h, nur mit Supabase): PIN-Länge 4–8, Sperre nach Fehlversuchen, Sperrdauer, Werker-Inaktivität, Höchstdauer */
  pinLen?: number; pinMaxFailed?: number; pinLockMin?: number; workerIdleMin?: number; workerMaxH?: number;
}

// ---------- Dokumentenlenkung (ISO 9001, Kapitel 7.5 – dokumentierte Information) ----------
export type DokKind = 'QH' | 'VA' | 'AA' | 'PA' | 'FB' | 'EXT';
export const DOK_KIND_LABEL: Record<DokKind, string> = { QH: 'QM-Handbuch / Politik', VA: 'Verfahrensanweisung', AA: 'Arbeitsanweisung', PA: 'Prüfanweisung', FB: 'Formblatt / Vorlage', EXT: 'Externes Dokument' };
export const DOK_KIND_HINT: Record<DokKind, string> = {
  QH: 'Grundsätze: Qualitätspolitik, Ziele, Aufbau des Managementsystems.', VA: 'Wer macht was im Prozess – über Abteilungen hinweg.', AA: 'Schritt für Schritt für einen Arbeitsplatz oder eine Tätigkeit.',
  PA: 'Was wird wie, womit und wie oft geprüft.', FB: 'Leere Vorlage, die ausgefüllt zum Nachweis wird (Word, Excel, PDF).', EXT: 'Kommt von außen: Norm, Kundenvorgabe, Lieferantenunterlage.',
};
/** entwurf → in_pruefung → gueltig → ersetzt (Archiv) bzw. zurueckgezogen (Archiv) */
export type DokRevStatus = 'entwurf' | 'in_pruefung' | 'gueltig' | 'ersetzt' | 'zurueckgezogen';
export const DOK_REV_LABEL: Record<DokRevStatus, string> = { entwurf: 'Entwurf', in_pruefung: 'In Prüfung', gueltig: 'Gültig', ersetzt: 'Ersetzt (Archiv)', zurueckgezogen: 'Zurückgezogen (Archiv)' };
export interface DokStep { id: string; text: string; who: string; note: string }
/** Hochgeladene Datei – der Inhalt liegt im Datei-Speicher (IndexedDB, später Server), hier nur die Kenndaten */
export interface DokFile { id: string; name: string; type: string; size: number; sha256: string }
export interface DokRevision {
  rev: number; status: DokRevStatus; createdAt: string; createdBy: string;
  /** Pflicht ab Revision 2 */
  changeReason: string;
  purpose: string; scope: string; steps: DokStep[]; body: string; related: string;
  /** Ausgabestand des Herausgebers bei externen Dokumenten (z. B. „B“ oder „2024-03“) */
  extVersion: string;
  file: DokFile | null;
  /** Prozessmodell (Flussdiagramm + RACI) – nur bei mode 'prozess'; Diagramm, Matrix und Dokument sind Ansichten dieser einen Struktur */
  flow?: ProcFlow | null;
  /** Werker-Prüfkarte – nur bei mode 'pruefkarte' (Prüfanweisung als piktogrammgesteuerte Karte für die Maschine) */
  card?: Pruefkarte | null;
  /** Bildanleitung („IKEA-Anleitung“, AP 5c) – nur bei mode 'anleitung': Schritte mit Foto, Markierungen und Piktogrammen */
  guide?: Bildanleitung | null;
  submittedAt: string | null; submittedBy: string | null;
  approvedAt: string | null; approvedBy: string | null; selfApproved?: boolean;
  validFrom: string | null; validUntil: string | null;
  /** SHA-256 über Inhalt und Freigabedaten – wird bei der Freigabe gesetzt */
  hash: string;
}
/** Lesebestätigung einer Fassung: selbst bestätigt (Benutzerkonto) oder – AP 5b – unterwiesen (Mitarbeiter/in ohne Konto, bestätigt durch `by`) */
/** method 'tablet' (AP 5h): Werker hat am Tablet nach PIN-Anmeldung selbst bestätigt (employeeId gesetzt, by = „Werker · Tablet …“) */
export interface DokRead { rev: number; user: string; at: string; method?: 'selbst' | 'unterwiesen' | 'tablet'; employeeId?: string; by?: string; note?: string }
export interface Dokument {
  id: string; nr: string; kind: DokKind; title: string;
  /** 'prozess' = im Prozess- & SOP-Generator modelliert (Flussdiagramm, RACI, Dokument aus einer Quelle), 'text' = in der App geschrieben, 'datei' = hochgeladene Datei (Auschecken → bearbeiten → neue Revision hochladen), 'pruefkarte' = Werker-Prüfkarte (Foto mit Markierung, Soll/Toleranz, Prüfmittel, Intervall, PSA, Reaktion) */
  mode: 'text' | 'datei' | 'prozess' | 'pruefkarte' | 'anleitung';
  process: string; owner: string;
  /** Herausgeber bei externen Dokumenten */
  issuer: string;
  /** Wer muss lesen? Abteilungs-Kürzel oder Funktionen; leer = alle */
  audience: string[];
  reviewMonths: number; nextReview: string | null; lastReviewAt: string | null; lastReviewBy: string | null;
  revisions: DokRevision[]; reads: DokRead[];
  createdAt: string; updatedAt: string;
  withdrawnAt: string | null; withdrawnBy: string | null; withdrawReason: string;
}

// ---------- Bildanleitung (Inhaltsart 'anleitung', AP 5c) ----------
/** Stufe eines Schritts: Info (neutral), Achtung (gelb), Gefahr (rot, Hinweis Pflicht) */
export type GuideLevel = 'info' | 'achtung' | 'gefahr';
/** Piktogramme: Schutzausrüstung (wie Prüfkarte), Warnungen, Verbot, Tätigkeiten, Ergebnis */
export type GuidePicto = PkPsa | 'achtung' | 'strom' | 'heiss' | 'quetsch' | 'verboten' | 'drehmoment' | 'werkzeug' | 'messen' | 'sicht' | 'zeit' | 'reinigen' | 'oel' | 'ok' | 'nok';
/** Ein Schritt: kurzer Titel statt Textwüste, Foto mit Markierungen (wie Prüfkarte), bis zu 3 Piktogramme */
export interface GuideStep {
  id: string; title: string; hint: string; level: GuideLevel; pictos: GuidePicto[];
  photo: DokFile | null; photoW: number; photoH: number; marks: PkMark[];
  /** Werker muss den Schritt am Tablet antippen, bevor es weitergeht (nur Führung, kein Nachweis) */
  confirm: boolean;
  /** Kurzer Clip zum Schritt (AP 5k) – ins Siegel kommt nur die Prüfsumme */
  video?: VideoRef | null;
}
export interface Bildanleitung {
  /** Arbeitsplatz aus den Stammdaten der Prüfkarten (Werker-Ansicht) – Name als Snapshot */
  workplaceId: string | null; machine: string;
  article: string; articleRef?: ArticleRef;
  /** Schutzausrüstung für die ganze Anleitung */
  psa: PkPsa[];
  /** Werkzeuge und Hilfsmittel (Text, kurz) */
  tools: string[];
  /** Dauer in Minuten (optional) */
  minutes: number | null;
  steps: GuideStep[];
}

// ---------- Werker-Prüfkarte (Inhaltsart 'pruefkarte' einer Prüfanweisung) ----------
/** Prüfmittel – jedes fest an ein Piktogramm gekoppelt (siehe modules/Pruefkarte.tsx) */
export type PkMittel = 'messschieber' | 'massband' | 'messuhr' | 'hoehenmess' | 'winkelmesser' | 'lehre' | 'sicht';
/** Eigenes Prüfmittel (Stammdaten): Name + Piktogramm aus einer festen Lucide-Auswahl oder eigenes Bild.
 *  Wird über die id an Merkmalen verwendet. Name/Symbol/Bild sind nur änderbar, solange keine freigegebene Fassung es nutzt – danach nur deaktivieren. */
export interface PkPruefmittel {
  id: string; name: string;
  /** Schlüssel aus PM_ICONS (modules/Pruefkarte.tsx) */
  icon: string;
  /** Eigenes Bild (verkleinert, SHA-256, im Datei-Speicher) – hat Vorrang vor dem Piktogramm */
  image: DokFile | null;
  /** Kleinster Ablesewert in mm (für die Eignungsprüfung), leer = unbekannt */
  resolutionMm: number | null;
  /** Wofür: Messwert, i.O./n.i.O. oder beides */
  art: 'mess' | 'attr' | 'beide';
  active: boolean; createdAt: string; createdBy: string;
}
/** Prüfmittel an einem Merkmal: eingebauter Schlüssel (PkMittel) oder id eines eigenen Prüfmittels */
export type PkMittelId = PkMittel | (string & {});
/** Persönliche Schutzausrüstung – blaue Gebotszeichen (ISO 7010, M-Reihe) */
export type PkPsa = 'handschuhe' | 'brille' | 'gehoer' | 'schuhe' | 'helm' | 'kleidung';
/** Reaktion bei n.i.O. – immer mit rotem Warnzeichen */
export type PkReaktion = 'stopp' | 'schichtleiter' | 'sperren' | 'aussortieren';
export type PkIntervall = 'jedes' | 'erstes' | 'n' | 'schicht' | 'frei';
export type PkMarkTyp = 'pfeil' | 'markierung' | 'nullpunkt';
export type PkFarbe = 'gelb' | 'rot' | 'gruen' | 'blau';
/** Markierung im Prüfbild – Koordinaten 0..1 relativ zum Bild (auflösungsunabhängig, bleibt bearbeitbar).
 *  m = verknüpftes Prüfmerkmal: dann trägt die Markierung dessen Nummer als Ballon (wie in der Zeichnung). */
export interface PkMark { id: string; typ: PkMarkTyp; farbe: PkFarbe; x1: number; y1: number; x2: number; y2: number; m?: string }
/** Ein Prüfmerkmal der Karte – Nummer = Position in der Liste (1, 2, 3 …) */
export interface PkMerkmal {
  id: string;
  /** 'mess' = Messwert mit Toleranz, 'attr' = i.O./n.i.O. (Sichtprüfung, Lehre) */
  art: 'mess' | 'attr';
  /** Kurzname des Merkmals, z. B. „Biegewinkel“ */
  merkmal: string;
  soll: number; plus: number; minus: number; /** aus der Auswahlliste „Maßeinheiten“ */ einheit: string; stellen: number;
  /** i.O.-Kriterium bei 'attr', z. B. „Keine Kratzer“ */
  kriterium: string;
  mittel: PkMittelId;
  intervall: PkIntervall; n: number; intervallText: string;
  /** Paket 2.2: abgesicherte FMEA-Zeilen. Der Verweis liegt in der Karten-Revision (mit der Freigabe unveränderlich) und trägt den FMEA-Stand (Revision), auf dem er beruht. Fehlt ohne Verweis. */
  fmea?: PkFmeaLink[];
}
/** Verweis eines Prüfmerkmals auf eine FMEA-Zeile samt Planstand (FMEA-Revision beim Verknüpfen) */
export interface PkFmeaLink { docId: string; rowId: string; /** FMEA-Revision, auf der die Verknüpfung beruht */ rev: number; /** Beschriftung beim Verknüpfen, z. B. „PF-2026-001 / F-003“ */ label: string }
/** Arbeitsplatz-Stammdaten: Produktionsteam → Arbeitsplatz / Montageplatz / Maschine. Auswahl statt Freitext (keine Tippfehler-Dubletten). */
export interface Workplace { id: string; team: string; name: string; active: boolean }
/** Prüfergebnis an der Maschine (aufbewahrte Information / Nachweis) – wird nie geändert, nur ergänzt */
export interface PkRecord {
  id: string; at: string; by: string;
  dokId: string; nr: string; rev: number;
  team: string; machine: string; article: string;
  /** Charge / Auftrag (optional) */
  batch: string;
  merkmalId: string; merkmalNr: number; merkmal: string;
  art: 'mess' | 'attr';
  /** Messwert (bei 'mess') */
  value: number | null;
  /** Grenzen zum Zeitpunkt der Prüfung (bleiben richtig, auch wenn die Karte später geändert wird) */
  usg: number | null; osg: number | null; einheit: string;
  ok: boolean;
  note: string;
  /** Bei n.i.O.: angelegte Fehlermeldung */
  defectId: string | null;
}
export interface Pruefkarte {
  /** Produktionsteam (z. B. „Montage“) – Filter im Register und in der Werker-Ansicht */
  team: string;
  /** Arbeitsplatz / Montageplatz / Maschine, z. B. „Biegestation 1“ – danach sortiert die Werker-Ansicht */
  machine: string;
  article: string;
  articleRef?: ArticleRef;
  /** Bezeichnung des Bauteils (Kopfzeile der Karte) */
  part: string;
  /** Bauteil-Foto im Datei-Speicher (IndexedDB, später Server) mit SHA-256 */
  photo: DokFile | null; photoW: number; photoH: number;
  marks: PkMark[];
  /** Prüfmerkmale (1 bis 6) – Reihenfolge = Nummer im Ballon */
  merkmale: PkMerkmal[];
  psa: PkPsa[];
  reaktion: PkReaktion;
  /** Text im roten Kasten – höchstens 3 Worte */
  aktion: string;
}

// ---------- Prozess- & SOP-Generator: eine Datenstruktur, drei Ansichten (Editor, RACI-Matrix, Dokument) ----------
/** Normierte Flussdiagramm-Elemente */
export type ProcKind = 'start' | 'end' | 'step' | 'decision' | 'doc' | 'data' | 'sub';
export const PROC_KIND_LABEL: Record<ProcKind, string> = { start: 'Start', end: 'Ende', step: 'Prozessschritt / Tätigkeit', decision: 'Entscheidung (Ja / Nein)', doc: 'Dokument', data: 'Daten / Datei', sub: 'Teilprozess (vordefinierter Prozess)' };
/** RACI je Rolle: R = führt aus, A = verantwortet (höchstens ein A je Schritt), C = wirkt mit, I = wird informiert; „RA“ = führt aus und verantwortet */
export type Raci = 'R' | 'A' | 'RA' | 'C' | 'I';
export interface ProcRole { id: string; name: string; short: string }
export interface ProcNode { id: string; kind: ProcKind; title: string; text: string; input: string; output: string; raci: Record<string, Raci> }
export interface ProcEdge { id: string; from: string; to: string; label: '' | 'Ja' | 'Nein' }
export interface ProcFlow { roles: ProcRole[]; nodes: ProcNode[]; edges: ProcEdge[] }

// =====================================================================================================
// Asset- & Instandhaltungs-Manager: Maschinen und Prüfmittel in einer gemeinsamen Struktur
// (Spiegel der Supabase-Tabellen assets / asset_events / asset_documents, siehe supabase/migrations/*_assets.sql)
// =====================================================================================================
export type AssetKind = 'maschine' | 'pruefmittel';
/** Grün = freigegeben · Gelb = Prüfung/Wartung fällig · Rot = gesperrt/defekt – wird aus Sperre und Fälligkeit berechnet */
export type AssetAmpel = 'gruen' | 'gelb' | 'rot';
export interface AssetContact { name: string; company: string; phone: string; email: string }
export interface Asset {
  id: string;
  /** Inventar-Nr. (AN-001 Maschine, PM-001 Prüfmittel) – steht auch im QR-Code */
  nr: string;
  kind: AssetKind;
  name: string;
  serial: string;
  /** Standort (Halle, Raum, Schrank) */
  location: string;
  /** Maschine: Verknüpfung zu den Arbeitsplatz-Stammdaten (Prüfkarten) */
  workplaceId: string | null;
  /** Prüfmittel: Typ aus den Prüfmittel-Stammdaten (eingebaut oder eigenes) */
  mittelId: string | null;
  photo: DokFile | null;
  /** Art der wiederkehrenden Prüfung, z. B. Wartung, Kalibrierung, UVV-Prüfung */
  checkKind: string;
  /** Intervall in Monaten, 0 = keine wiederkehrende Prüfung */
  intervalMonths: number;
  /** Vorwarnung in Tagen (Gelb vor Fälligkeit) */
  warnDays: number;
  /** Abgelaufene Prüfung sperrt das Asset (Standard bei Prüfmitteln: darf nicht mehr verwendet werden) */
  blockOnExpiry: boolean;
  lastCheck: string | null;
  nextDue: string | null;
  /** Gesperrt: Defekt gemeldet, Prüfung n.i.O. oder nach Reparatur noch nicht geprüft */
  locked: boolean;
  lockReason: string;
  lockedAt: string | null;
  lockedBy: string | null;
  /** Nach Reparatur ist erst eine Prüfung i.O. nötig, bevor es wieder frei ist (Prüfmittel) */
  needsCheck: boolean;
  /** Ansprechpartner intern (Name wie in der App, z. B. „M. Probe (TE)“) – bekommt fällige Prüfungen in „Meine Aufgaben“ */
  owner: string;
  service: AssetContact;
  procurement: AssetContact;
  note: string;
  active: boolean;
  retiredAt: string | null;
  createdAt: string;
  createdBy: string;
}
export type AssetEventKind = 'anlage' | 'defekt' | 'reparatur' | 'pruefung' | 'freigabe' | 'aenderung' | 'dokument' | 'ausgeschieden';
export interface AssetEvent {
  id: string; assetId: string; at: string; by: string; kind: AssetEventKind; text: string;
  /** nur bei Prüfung */
  result?: 'io' | 'nio';
  checkDate?: string;
  nextDue?: string | null;
  /** Prüfprotokoll bzw. Foto zum Defekt */
  file?: DokFile | null;
}
export type AssetDocKind = 'anleitung' | 'wartungsplan' | 'zertifikat' | 'sonstiges';
export interface AssetDoc { id: string; assetId: string; title: string; kind: AssetDocKind; file: DokFile; at: string; by: string; active: boolean }

// =====================================================================================================
// Schulungen & Qualifikationen (Kompetenzmatrix, 90-Tage-Onboarding, Schulungs-Planer)
// Spiegel der Supabase-Tabellen employees / skills / training_records / training_sessions (supabase/migrations/*_schulungen.sql)
// =====================================================================================================
/** Feste id eines Eintrags der Auswahlliste „Qualifikations-Kategorien“ (z. B. „qualiKategorien:maschine“) – Name über src/lib/picklists.ts */
export type SkillCategory = string;
/** Mitarbeitende – auch ohne App-Konto (Werker). Verknüpfung zu einem Konto über den Namen „V. Nachname“. */
export interface Employee {
  id: string; firstName: string; lastName: string; personalNr: string;
  team: string; position: string;
  /** Eintrittsdatum – Start des 90-Tage-Onboardings */
  startDate: string;
  phone: string; email: string;
  /** Einwilligung für SMS-Erinnerungen (ohne: keine SMS) */
  smsConsent: boolean;
  /** Zusätzliche Pflicht-Qualifikationen und ausdrücklich nicht relevante (überschreiben die Team-Vorgabe) */
  extraSkills: string[]; exemptSkills: string[];
  active: boolean; leftAt: string | null; createdAt: string; createdBy: string;
}
export interface Skill {
  id: string; name: string; category: SkillCategory;
  /** Gültigkeit in Monaten, 0 = einmalig (unbefristet) */
  intervalMonths: number;
  /** Pflicht für diese Teams („*“ = alle) */
  teams: string[];
  /** Teil des Onboardings: spätestens nach so vielen Tagen ab Eintritt (30/60/90), sonst null */
  onboardingDay: 30 | 60 | 90 | null;
  /** Maschine aus den Arbeitsplatz-Stammdaten (optional) */
  workplaceId: string | null;
  /** Mindestens so viele Freigegebene je Team (Vertretung), 0 = egal */
  minQualified: number;
  description: string; active: boolean; createdAt: string; createdBy: string;
}
export type TrainingStatus = 'geplant' | 'geschult' | 'abgesagt';
/** Ein Eintrag je Person und Schulung (unveränderlich bis auf geplant → geschult/abgesagt) */
export interface TrainingRecord {
  id: string; employeeId: string; skillId: string; status: TrainingStatus;
  trainedAt: string | null; trainer: string; validUntil: string | null;
  sessionId: string | null;
  /** Wirksamkeit bestätigt (ISO 9001, 7.2 d) */
  effective: boolean;
  note: string; createdAt: string; createdBy: string;
}
export interface TrainingSession {
  id: string; skillId: string; date: string; time: string; durationMin: number; location: string; trainer: string;
  participants: string[]; status: 'geplant' | 'durchgefuehrt' | 'abgesagt';
  note: string; createdAt: string; createdBy: string; doneAt: string | null;
}

// ---------- Prozesslandkarte & Organigramm (ISO 9001 4.4 Prozesse, 5.3 Rollen/Verantwortung) ----------
/** Führungs-, Kern- (Wertschöpfung) oder Unterstützungsprozess */
export type MapProcType = 'fuehrung' | 'kern' | 'unterstuetzung';
/** Abteilung / Bereich (Hierarchie über parentId) */
export interface OrgUnit {
  id: string; name: string; short: string; parentId: string | null;
  /** Verknüpfte Stammdaten-Abteilung (Kürzel aus „departments“, z. B. QS) – optional, je Stammdaten-Abteilung höchstens eine aktive */
  deptCode?: string | null;
  active: boolean; createdAt: string; createdBy: string;
}
/** Rolle / Stelle im Organigramm */
export interface OrgRole {
  id: string; title: string; unitId: string | null;
  /** Vorgesetzte Rolle (null = oberste Ebene) */
  reportsTo: string | null;
  /** Stelleninhaber (Name wie in der App, z. B. „A. Beispiel (QS)“) – leer = unbesetzt */
  holder: string;
  /** Stellvertretung (leer = keine) */
  deputy: string;
  /** Stabsstelle (z. B. QM-Beauftragte): wird seitlich der vorgesetzten Rolle gezeichnet */
  staff: boolean;
  active: boolean; createdAt: string; createdBy: string;
}
/** Prozess der Prozesslandkarte. Die Nummer (F1, K1, U1 …) ergibt sich aus Art und Reihenfolge. */
export interface MapProcess {
  id: string; name: string; type: MapProcType;
  /** Reihenfolge von links nach rechts innerhalb der Art */
  order: number;
  /** Prozessverantwortliche Rolle */
  ownerRoleId: string | null;
  purpose: string; input: string; output: string;
  /** Kennzahl, an der der Prozess gemessen wird */
  kpi: string;
  /** Verknüpfungen für den Drill-down: gelenkte Dokumente, Fehlerorte, Produktionsteams (Prüfkarten, Anlagen, Mitarbeitende) */
  docIds: string[]; locations: string[]; teams: string[];
  /** Fragen-Bereiche des Systemaudit-Katalogs (feste Liste AREAS) für das Bereichsaudit dieses Prozesses */
  auditAreas: string[];
  active: boolean; createdAt: string; createdBy: string;
}
/** Freigegebener Stand der Unternehmensstruktur (eingefroren mit SHA-256) */
export interface MapRelease { id: string; version: number; at: string; by: string; hash: string; note: string; processes: number; roles: number }

// ---------- Risiken & Chancen (ISO 9001:2026 6.1.2 / 6.1.3) und Managementbewertung (9.3) ----------
export type RiskKind = 'risiko' | 'chance';
/** Feste id eines Eintrags der Auswahlliste „Risiko-Kategorien“ (z. B. „risikoKategorien:maschine“) – Name über src/lib/picklists.ts */
export type RiskCategory = string;
/** Behandlung: Risiken vermeiden / vermindern / übertragen / akzeptieren – Chancen nutzen */
export type RiskStrategy = 'vermeiden' | 'vermindern' | 'uebertragen' | 'akzeptieren' | 'nutzen';
export interface RiskRating { impact: number; likelihood: number }
export interface Risk {
  id: string; nr: string; kind: RiskKind; title: string; description: string; category: RiskCategory;
  /** Bezug für Drill-down und Vorschläge: Prozess der Landkarte, Anlage, Lieferant */
  processId: string | null; assetId: string | null; supplier: string; supplierId?: string;
  /** Bewertung vor (neuen) Maßnahmen: Auswirkung × Wahrscheinlichkeit, je 1–5 */
  impact: number; likelihood: number;
  /** Ziel nach den Maßnahmen (Netto) */
  target: RiskRating | null;
  strategy: RiskStrategy; owner: string;
  /** Nächste Überprüfung der Bewertung */
  reviewDate: string;
  /** Akzeptiert (nur QM-Leitung, mit Begründung) */
  acceptance: { by: string; at: string; reason: string } | null;
  /** Neu bewertet, nachdem die Maßnahmen umgesetzt sind → Status „gemindert“ */
  effectiveness: (RiskRating & { by: string; at: string; note: string }) | null;
  /** Herkunft: manuell oder Schlüssel des KI-Vorschlags (verhindert doppelte Vorschläge) */
  source: string;
  active: boolean; closedAt: string | null; closeReason: string; createdAt: string; createdBy: string;
}
/** Beschluss der Managementbewertung (ISO 9001 9.3.3) – wird als Maßnahme verfolgt */
export interface ReviewDecision { id: string; kind: 'verbesserung' | 'aenderung' | 'ressource'; text: string; owner: string; due: string; measureId: string | null }
export interface ManagementReview {
  id: string; nr: string; year: number; from: string; to: string;
  status: 'entwurf' | 'freigegeben';
  /** Veränderungen bei externen und internen Themen (9.3.2 b, c: Themen und interessierte Parteien) – das weiß nur die Leitung */
  context: string;
  /** Übernommene Bewertung (KI-Vorschlag oder eigener Text) */
  aiSummary: string; aiSource: string; aiAcceptedBy: string; aiAcceptedAt: string | null;
  /** Rückmeldung / Stellungnahme der Geschäftsführung */
  feedback: string;
  decisions: ReviewDecision[];
  /** Eingefrorene Kennzahlen bei der Freigabe (danach unveränderlich) */
  snapshot: unknown | null; hash: string | null;
  signedBy: string; signedAt: string | null;
  createdAt: string; createdBy: string;
}

// ---------- Schichten (Paket 3d) ----------
/** Eine Schicht der Firma. Zeiten in Minuten ab Mitternacht (15-Minuten-Raster). end < start = über Mitternacht:
 *  die Zeit nach Mitternacht zählt zum Tag des Schichtbeginns. code ist nach dem Anlegen fest. */
export interface Shift { code: string; name: string; start: number; end: number; order: number; active: boolean }

// ---------- Dokumentarten (Paket 3e) ----------
/** Einstellbar je Firma: Bezeichnung, Kürzel (fest, sobald ein Dokument der Art existiert) und Nummernformat.
 *  Verhalten (Pflichtfelder, Inhaltsart, Erklärung) hängt am festen Schlüssel DokKind und bleibt gleich. */
export interface DokKindCfg { label: string; short: string; prefix: string; digits: number }

/** Lieferant (AP 3a): Nummer aus dem ERP, Name, frühere Namen/Aliase; deaktivieren statt löschen */
export interface Supplier {
  id: string; nr: string; name: string; aliases: string[];
  street: string; zip: string; city: string; country: string;
  contactName: string; contactEmail: string; contactPhone: string; note: string;
  active: boolean; source: 'manuell' | 'csv'; createdAt: string; updatedAt: string;
}

/** Wiederholfehler-Regel je Firma (AP 3b): gleiche Fehlerart beim selben Lieferanten `count`× in `days` Tagen,
 *  bei kritischen Fehlern (Fehlerart in der Liste oder – wenn eingeschaltet – mit Sofort-Sperre) schon `criticalCount`× */
export interface RepeatRule { days: number; count: number; criticalCount: number; criticalTypes: string[]; blockedCritical: boolean }
/** Lieferanten-Regeln je Firma (org_settings.supplier_rules); 3c/3f ergänzen Gewichtung und Kosten */
export interface SupplierRules { repeat: RepeatRule; rating?: RatingRule; checklist?: SupplierAuditItem[] }
/** Frage der Lieferantenaudit-Checkliste je Firma (AP 3e) – Code fest, Fragen werden deaktiviert statt gelöscht */
export interface SupplierAuditItem { code: string; group: string; text: string; hint: string; evidence: string; active: boolean }
/** Ergebnis eines freigegebenen Lieferantenaudits (Kriterium „Audit“ der A/B/C-Bewertung) */
export interface SupplierAuditResult { id: string; nr: string; date: string; pct: number }
/** A/B/C-Bewertung je Firma (AP 3c): Gewichte in % (Summe 100), PPM bis ppmGood = 100 Punkte, ab ppmBad = 0 Punkte,
 *  Klasse A ab aMin, B ab bMin Punkten. Fehlt ein Kriterium, verteilt sich sein Gewicht auf die vorhandenen. */
export interface RatingRule { wQuality: number; wAudit: number; wDelivery: number; ppmGood: number; ppmBad: number; aMin: number; bMin: number }
/** Freigegebene Jahres-Scorecard eines Lieferanten (AP 3c) – unveränderlich, SHA-256 über den Stand */
export interface SupplierScorecard {
  id: string; supplierId: string; year: number; version: number; releasedAt: string; by: string; reason: string;
  cls: 'A' | 'B' | 'C' | null; score: number | null; snap: ScorecardSnap; hash: string;
}
export interface ScorecardSnap {
  supplier: { id: string; nr: string; name: string }; year: number; from: string; to: string;
  rule: RatingRule;
  kpi: { deliveries: number; deliveredQty: number; otherUnits: number; nioQty: number; ppm: number | null; complaints: number; openComplaints: number;
    reports: number; openReports: number; onTimeKnown: number; onTimeYes: number; onTimeRate: number | null; level: number;
    repeats: { errorType: string; n: number; level: number }[] };
  rating: RatingResult;
  /** Lieferantenaudit, dessen Erfüllungsgrad in die Bewertung eingeht (AP 3e); null/fehlt = kein Audit */
  audit?: SupplierAuditResult | null;
  defects: { id: string; nr: string; date: string; errorType: string; qty: number | null; status: string }[];
}
export interface RatingResult {
  quality: number | null; audit: number | null; delivery: number | null;
  /** tatsächlich verwendete Gewichte (normalisiert auf 100) */
  weights: { quality: number; audit: number; delivery: number };
  total: number | null; class: 'A' | 'B' | 'C' | null; missing: ('quality' | 'audit' | 'delivery')[];
}

// ---------- Schichtübergabe / Logbuch (AP 5e) ----------
/** Übergabe je Arbeitsplatz (Stammdaten) oder je Shopfloor-Bereich (Auswahlliste sfmBereiche) */
export type HandoverScope = 'arbeitsplatz' | 'bereich';
export type HandoverStatus = 'offen' | 'uebergeben' | 'uebernommen';
export type HandoverTraffic = 'gruen' | 'gelb' | 'rot';
export type HandoverKind = 'stoerung' | 'qualitaet' | 'sicherheit' | 'material' | 'info' | 'aufgabe';
export type HandoverLinkType = 'defect' | 'sfm' | 'asset';
export interface ShiftHandover {
  id: string;
  scope: HandoverScope;
  /** Arbeitsplatz-ID (scope arbeitsplatz) bzw. Auswahllisten-ID „sfmBereiche:…“ (scope bereich) */
  refId: string;
  /** Bezeichnung beim Anlegen (bleibt lesbar, auch wenn der Arbeitsplatz später umbenannt wird) */
  scopeName: string;
  /** Schichttag (Tag des Schichtbeginns) und Schicht-Code */
  day: string;
  shift: string;
  shiftName: string;
  status: HandoverStatus;
  traffic: HandoverTraffic;
  summary: string;
  handedBy: string; handedByUserId?: string; handedAt?: string;
  takenBy: string; takenByUserId?: string; takenAt?: string;
  /** AP 5i: Person (Werker am Tablet bzw. verknüpftes Mitarbeiter-Profil) und Tablet von Übergabe/Übernahme */
  handedByEmployeeId?: string; handedDeviceId?: string; takenByEmployeeId?: string; takenDeviceId?: string;
  takeNote: string;
  /** Übernahme durch dieselbe Person (allein in der Schicht) – nur mit Begründung */
  alone: boolean; aloneReason: string;
  createdAt: string; createdBy: string;
}
export interface HandoverItem {
  id: string;
  handoverId: string;
  kind: HandoverKind;
  text: string;
  /** Foto im Datei-Speicher (Schlüssel „ue:<id>“) */
  photoKey?: string;
  /** geht an die nächsten Schichten, bis jemand ihn schließt */
  open: boolean;
  link?: { type: HandoverLinkType; id: string; label: string };
  closedAt?: string; closedBy?: string; closeNote?: string;
  removed: boolean;
  by: string; createdAt: string;
}

// ===== Benachrichtigungen (AP 5j) ================================================================
/** Anlass: Übergabe nicht übernommen (5j); Termin/Unterweisung folgen in Phase B */
export type NotificationKind = 'uebergabe_offen' | 'termin' | 'unterweisung' | 'info';
export type MailStatus = 'aus' | 'offen' | 'gesendet' | 'fehler' | 'entfallen';
export interface AppNotification {
  id: string;
  kind: NotificationKind;
  /** Empfänger (Konto) – lokal die angemeldete Person */
  userId: string;
  title: string; body: string;
  /** Sprungziel in der App, z. B. /uebergabe/a/<Arbeitsplatz> */
  link: string;
  refType: string; refId: string;
  /** ein Anlass je Empfänger nur einmal */
  dedupeKey: string;
  createdAt: string;
  readAt?: string;
  /** Anlass erledigt (z. B. Übergabe übernommen) */
  resolvedAt?: string;
  mailStatus: MailStatus;
}
export interface NotifySettings {
  /** Erinnerung, wenn eine Übergabe so lange nicht übernommen wurde (15–720 min, Standard 120) */
  handoverRemindMin: number;
  /** zusätzlich per Mail über n8n (eigener SMTP) */
  mail: boolean;
  /** Empfänger (Konten-IDs); leer = alle Personen ab „Bearbeiten & Freigeben“ mit Bereich Schichtübergabe */
  handoverTo: string[];
}

// ===== Videos (AP 5k) ============================================================================
/** Kurzer Clip im Video-Speicher (Schlüssel „vid:<id>“; mit Supabase privater Bucket „videos“, Pfad <org>/<sha256>) */
export interface VideoRef {
  key: string; sha256: string; name: string; type: string; size: number;
  /** Dauer in Sekunden (eine Nachkommastelle) */
  durationS: number;
  title: string;
}
export interface AssetVideo { id: string; assetId: string; title: string; video: VideoRef; at: string; by: string; active: boolean }

// ---------- Checklisten-Editor (AP B1) ----------
export type ChecklistKind = 'lpa' | 'allgemein';
export type ChecklistItemType = 'ok_nok' | 'zahl' | 'text';
/** Layer eines Layered Process Audits: 1 = Schicht/Team … 4 = Werks-/Geschäftsleitung */
export type LpaLayer = 1 | 2 | 3 | 4;
export interface ChecklistItem {
  id: string; text: string; hint: string; type: ChecklistItemType;
  /** nur bei Zahlenwerten */
  unit: string; min: number | null; max: number | null;
  /** bei LPA: für welche Layer die Frage gilt */
  layers: LpaLayer[];
  picto: GuidePicto | '';
  /** kritische Frage: Abweichung zählt besonders */
  critical: boolean;
  /** bei Abweichung ist ein Foto Pflicht */
  photoOnNok: boolean;
}
export interface Checklist {
  id: string; nr: string; kind: ChecklistKind; title: string; description: string;
  processId: string | null; workplaceId: string | null; estMinutes: number | null;
  /** Arbeitsstand; verbindlich ist erst die freigegebene Version */
  draft: ChecklistItem[];
  currentVersionId: string | null; currentVersion: number;
  active: boolean; createdAt: string; createdBy: string; updatedAt: string; updatedBy: string;
}
/** Freigegebene Version – unveränderlich, mit Prüfsumme */
export interface ChecklistVersion {
  id: string; checklistId: string; version: number;
  title: string; kind: ChecklistKind; description: string; estMinutes: number | null;
  items: ChecklistItem[]; note: string;
  releasedBy: string; releasedAt: string; hash: string;
}

// ---------- LPA-Durchführung (AP B2) ----------
export type LpaResult = 'ok' | 'nok' | 'na';
export type LpaStatus = 'offen' | 'abgeschlossen' | 'abgebrochen';
/** Startbare Checkliste: aktiv, freigegeben, Art LPA */
export type LpaRhythm = 'tag' | 'woche' | 'monat' | 'quartal' | 'jahr';
/** LPA-Plan (AP B3): Soll je Checkliste, Layer und optional Arbeitsplatz (null = alle) */
export interface LpaPlan {
  id: string; checklistId: string; workplaceId: string | null; layer: LpaLayer; rhythm: LpaRhythm; target: number; owner: string; validFrom: string; active: boolean;
}
/** Abgeschlossenes Audit für die Auswertung: Kalendertag der Firma, ohne Personen */
export interface LpaDone { checklistId: string; workplaceId: string | null; layer: LpaLayer; day: string; ok: number; nok: number }
export interface LpaFinding { checklistId: string; itemId: string; layer: LpaLayer; day: string; text: string }
/** Vom Server gerechnete Grundlage der Auswertung (auch für „Begrenzt bearbeiten“ vollständig) */
export interface LpaReport { today: string; runs: LpaDone[]; findings: LpaFinding[] }
export interface LpaTemplate { checklistId: string; nr: string; versionId: string; workplaceId: string | null }
export interface LpaRun {
  id: string; nr: string; checklistId: string; versionId: string; title: string; layer: LpaLayer; workplaceId: string | null;
  byName: string; byUser: string | null; employeeId: string | null; startedAt: string; finishedAt: string | null; status: LpaStatus;
  okCount: number; nokCount: number; naCount: number; cancelReason: string; hash: string | null;
}
export interface LpaAnswer {
  id: string; runId: string; itemId: string; result: LpaResult; value: string; note: string; photoKey: string | null;
  fixedNow: boolean; measureId: string | null; answeredBy: string; answeredAt: string;
}

// ---------- Abschluss-Feedback (AP B7) ----------
export type ClosureRef = '8d' | 'projekt';
export interface ClosureFeedback {
  id: string; refType: ClosureRef; refId: string; userId: string; byName: string;
  /** Bewertungen 1–5 */
  goal: number; teamwork: number; effort: number; knowledge: number;
  wentWell: string; improve: string; createdAt: string;
}

// ---------- Team-Board (AP B9) ----------
export type TeamPostKind = 'erfolg' | 'kvp' | 'dank';
export interface TeamPost {
  id: string; kind: TeamPostKind; title: string; body: string;
  /** Immer ein Team, nie eine Person */
  team: string;
  date: string; hidden: boolean; hiddenReason: string; createdAt: string; createdBy: string;
}

// ---------- Lehrlingsplan (AP B10) ----------
export type ApprenticeStatus = 'laufend' | 'abgeschlossen' | 'abgebrochen';
export interface Apprenticeship {
  id: string; employeeId: string; employeeName: string; occupation: string; start: string; end: string;
  /** Konto der Ausbildungsperson – nur sie und „Bearbeiten & Freigeben“ sehen den Plan */
  trainerId: string; trainerName: string; status: ApprenticeStatus; closedReason: string;
}
export interface ApprenticeMilestone {
  id: string; apprenticeshipId: string; year: number; title: string; due: string; skillId: string | null;
  doneAt: string | null; doneBy: string; note: string; cancelled: boolean;
  /** Schulungsdatum der gekoppelten Qualifikation (erfüllt den Meilenstein automatisch) */
  skillDoneAt?: string | null;
}
export interface ApprenticeTalk { id: string; apprenticeshipId: string; date: string; good: string; goals: string; createdAt: string; createdBy: string }
