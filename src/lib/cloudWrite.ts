// Schreibwege der Supabase-Bereiche (AP 1c). Die Fachmodule (masterData, shifts, dokKinds, picklists …) kennen die Datenbank nicht:
// Der Adapter eines Bereichs (src/lib/db/*.ts) meldet hier seine Schreibfunktionen an. Läuft der Bereich über Supabase,
// liefert stammdatenCloud() sie zurück – sonst null, und das Modul schreibt wie bisher lokal (commit mit Audit-Trail).
// Ablauf in der Cloud: Prüfungen wie lokal → Store sofort ändern (setSlices, ohne lokalen Audit-Eintrag – den schreibt die
// Datenbank) → im Hintergrund speichern. Lehnt der Server ab, erscheint „Nicht gespeichert: …“ und der Bereich wird neu geladen.
import type { ListPlan, TemplatePlan } from './industryTemplates';
import type { PackKey, PackPayload, PackResult } from './picklistPacks';
import type { SupplierImportRow } from './supplierDb';
import type { ImportOpPayload } from './articleDb';
import type { AssetPatch } from './assetDb';
import type { ReviewPatch, RiskPatch } from './riskDb';
import type { ShopfloorSlices } from './sfmDb';
import type { PruefSlices } from './pruefDb';
import type { PkSlices } from './pkDb';
import type { FmeaSlices } from './fmeaDb';
import type { AuditSlices } from './qauditDb';
import type { MapTemplate } from './mapLogic';
import type { CostType, Dokument, HandoverItem, HandoverScope, HandoverTraffic, QualityCost, ShiftHandover, Supplier, SupplierScorecard } from '../types';
import type { ItemPatch } from './handoverDb';
import type { AuditEntry, Checklist, ChecklistVersion, LpaAnswer, LpaLayer, LpaPlan, LpaRun } from '../types';
import type { ClosureFeedback, ClosureRef } from '../types';
import type { ClosureInput } from './closureLogic';
import type { TeamPost } from '../types';
import type { TeamDraft } from './teamLogic';
import type { ApprenticeStatus } from '../types';
import type { ApprenticeDraft } from './lehrlingLogic';
import type {
  Analysis, Asset, Delivery, ParetoRelease, ParetoSheet, AssetDoc, Defect, FaultEntry, PkRecord, Department, DokFile, DokKind, DokKindCfg, Employee, ManagementReview, Measure, ReviewDecision, Risk, RiskRating, MapProcess, MapProcType, OrgRole, OrgUnit, PickItem, PickListKey, Product, ProductGroup, ProductVariant, Shift, Skill,
  Project, Report8D, SfmMeeting, Status, StorageLocation, TrainingRecord, TrainingSession,
} from '../types';

export interface StammdatenWriter {
  /** true, wenn der Bereich „stammdaten“ gerade über Supabase läuft */
  active(): boolean;
  saveDepartment(d: Department, isNew: boolean): Promise<void>;
  saveLocation(l: StorageLocation, isNew: boolean): Promise<void>;
  /** Paket 5.3a: Erstprüfung einer Abteilung ein/aus (Frist 10–14 Tage) und Zuordnung Person ⇄ Abteilung (Entziehen = active false) */
  setFirstReview(code: string, on: boolean, days: number): Promise<void>;
  setPersonDept(userId: string, dept: string, active: boolean): Promise<void>;
  setErpName(name: string): Promise<void>;
  saveShifts(list: Shift[]): Promise<void>;
  saveDokKinds(stored: Partial<Record<DokKind, DokKindCfg>>): Promise<void>;
}

let stammdaten: StammdatenWriter | null = null;
export const registerStammdatenWriter = (w: StammdatenWriter) => { stammdaten = w; };
export const stammdatenCloud = (): StammdatenWriter | null => (stammdaten?.active() ? stammdaten : null);

// ---------- Auswahllisten (AP 1c, Schritt 3) ----------
export interface AuswahllistenWriter {
  /** true, wenn der Bereich „auswahllisten“ gerade über Supabase läuft */
  active(): boolean;
  /** Neuer Eintrag am Listenende (index = Position in der Liste) */
  insertItem(key: PickListKey, item: PickItem, index: number): Promise<void>;
  /** Name, Status, Merkmale eines Eintrags (frühere Namen pflegt der Datenbank-Trigger) */
  updateItem(key: PickListKey, item: PickItem): Promise<void>;
  /** Ganze Reihenfolge einer Liste in einem Schritt (picklist_reorder) */
  reorder(key: PickListKey, itemKeys: string[]): Promise<void>;
  /** Ganze Liste in einem Schritt (template_apply ohne Branche) – z. B. wenn der Sammelposten wandert */
  saveList(key: PickListKey, next: PickItem[]): Promise<void>;
  /** Branchen-Vorlage (Paket 4a); withShifts = Schichtmodell mitschreiben (nur wenn „stammdaten“ auch über Supabase läuft) */
  applyTemplate(plan: TemplatePlan, withShifts: boolean): Promise<void>;
  /** Vorlagenpaket (Phase E): Server entscheidet verbindlich (neu/vorhanden/Modul aus); legt fehlende Listen vorher mit Startwerten an */
  applyPack(pack: PackKey, lists: PackPayload, moduleOn: (list: PickListKey) => boolean): Promise<PackResult>;
  /** KI-Vorschlag (Paket 4b): nur neue Einträge */
  applyExtras(plans: ListPlan[]): Promise<void>;
}

let auswahllisten: AuswahllistenWriter | null = null;
export const registerAuswahllistenWriter = (w: AuswahllistenWriter) => { auswahllisten = w; };
export const auswahllistenCloud = (): AuswahllistenWriter | null => (auswahllisten?.active() ? auswahllisten : null);

// ---------- Artikelstamm (AP 1c, Schritt 4) ----------
export interface ArtikelWriter {
  /** true, wenn der Bereich „artikel“ gerade über Supabase läuft */
  active(): boolean;
  saveGroup(g: ProductGroup, isNew: boolean): Promise<void>;
  /** isNew = anlegen, sonst nur die übergebenen Felder ändern */
  saveProduct(p: Product, isNew: boolean, patch?: Partial<Product>): Promise<void>;
  saveVariant(v: ProductVariant, isNew: boolean, patch?: Partial<ProductVariant>): Promise<void>;
  /** CSV-Import in einer Transaktion (articles_import) – scheitert ein Schritt, wird nichts übernommen */
  importArticles(ops: ImportOpPayload[], summary: string): Promise<void>;
}

// ---------- Lieferantenstamm (AP 3a) ----------
export interface LieferantenWriter {
  active(): boolean;
  /** isNew = anlegen, sonst nur die übergebenen Felder ändern */
  saveSupplier(x: Supplier, isNew: boolean, patch?: Partial<Supplier>): Promise<void>;
  importSuppliers(rows: SupplierImportRow[], summary: string): Promise<void>;
  /** Freitext → Lieferant für alle offenen Datensätze (supplier_assign); Ergebnis Anzahl je Tabelle */
  assign(text: string, supplierId: string): Promise<void>;
  merge(fromId: string, intoId: string): Promise<void>;
  /** Regeln je Firma (supplier_rules_save), key = Teilbereich, value = Zeile in snake_case */
  saveRules(key: 'repeat' | 'rating' | 'checklist', value: Record<string, unknown> | Record<string, unknown>[], text: string): Promise<void>;
  /** Jahres-Scorecard freigeben (supplier_scorecard_release) – Version, Zeit, Name und Siegel vom Server */
  releaseScorecard(supplierId: string, year: number, reason: string, snap: string): Promise<SupplierScorecard>;
}
let lieferanten: LieferantenWriter | null = null;
export const registerLieferantenWriter = (w: LieferantenWriter) => { lieferanten = w; };
export const lieferantenCloud = (): LieferantenWriter | null => (lieferanten?.active() ? lieferanten : null);

// ---------- Fehlerkosten & Einsparungen (AP 3f) ----------
export interface KostenWriter {
  active(): boolean;
  /** Buchung anlegen – Betrag, Satz (Stunden), Bezeichnung, Lieferant, Name und Zeit vom Server */
  addCost(c: QualityCost): Promise<QualityCost>;
  /** Forderungsstatus, Notiz oder Storno */
  patchCost(id: string, patch: Partial<Pick<QualityCost, 'claim' | 'note' | 'removed' | 'removedReason'>>): Promise<QualityCost>;
  saveTypes(types: CostType[], text: string): Promise<void>;
}
let kosten: KostenWriter | null = null;
export const registerKostenWriter = (w: KostenWriter) => { kosten = w; };
export const kostenCloud = (): KostenWriter | null => (kosten?.active() ? kosten : null);

// ---------- Schichtübergabe / Logbuch (AP 5e) ----------
export interface UebergabeWriter {
  active(): boolean;
  /** Übergabe der laufenden Schicht öffnen – Schichttag und Schicht rechnet der Server */
  open(scope: HandoverScope, refId: string): Promise<ShiftHandover>;
  submit(id: string, traffic: HandoverTraffic, summary: string): Promise<ShiftHandover>;
  take(id: string, note: string, alone: boolean, reason: string): Promise<ShiftHandover>;
  addItem(i: HandoverItem): Promise<HandoverItem>;
  patchItem(id: string, patch: ItemPatch): Promise<HandoverItem>;
  closeItem(id: string, note: string): Promise<HandoverItem>;
}
let uebergabe: UebergabeWriter | null = null;
export const registerUebergabeWriter = (w: UebergabeWriter) => { uebergabe = w; };
export const uebergabeCloud = (): UebergabeWriter | null => (uebergabe?.active() ? uebergabe : null);

let artikel: ArtikelWriter | null = null;
export const registerArtikelWriter = (w: ArtikelWriter) => { artikel = w; };
export const artikelCloud = (): ArtikelWriter | null => (artikel?.active() ? artikel : null);

// ---------- Prozesslandkarte & Organigramm (AP 1d, Schritt 2) ----------
export interface StrukturWriter {
  /** true, wenn der Bereich „struktur“ gerade über Supabase läuft */
  active(): boolean;
  saveUnit(u: OrgUnit, isNew: boolean): Promise<void>;
  saveRole(r: OrgRole, isNew: boolean): Promise<void>;
  /** opts.withOrder: Art gewechselt (neue Position am Ende der Bahn); opts.retireReason: beim Stilllegen */
  saveProcess(p: MapProcess, isNew: boolean, opts?: { withOrder?: boolean; retireReason?: string }): Promise<void>;
  /** Reihenfolge einer Bahn in einem Schritt (map_reorder): alle aktiven Prozesse der Art */
  reorder(type: MapProcType, ids: string[]): Promise<void>;
  /** Freigabe (map_release) – Prüfsumme und Name vom Server */
  release(note: string): Promise<void>;
  /** KI-Vorlage (map_apply_template) in einem Schritt */
  applyTemplate(t: MapTemplate, mode: 'ersetzen' | 'ergaenzen'): Promise<void>;
}

let struktur: StrukturWriter | null = null;
export const registerStrukturWriter = (w: StrukturWriter) => { struktur = w; };
export const strukturCloud = (): StrukturWriter | null => (struktur?.active() ? struktur : null);

// ---------- Schulungen & Qualifikationen (AP 1d, Schritt 3) ----------
export interface SchulungWriter {
  /** true, wenn der Bereich „schulungen“ gerade über Supabase läuft */
  active(): boolean;
  /** Anlegen oder Ändern (employee_save); withContact: Telefon/E-Mail/SMS-Einwilligung mitschreiben */
  saveEmployee(e: Employee, withContact: boolean): Promise<void>;
  retireEmployee(id: string, reason: string): Promise<void>;
  saveSkill(k: Skill, isNew: boolean): Promise<void>;
  /** Nachweis direkt eintragen (geschult) – Gültigkeit rechnet der Server */
  recordTraining(r: TrainingRecord): Promise<void>;
  /** Termin + geplante Nachweise in einem Schritt */
  planSession(t: TrainingSession): Promise<void>;
  completeSession(id: string, attended: string[], effective: boolean, note: string, quiz?: { id: string; reason: string }): Promise<void>;
  cancelSession(id: string, reason: string): Promise<void>;
}

let schulung: SchulungWriter | null = null;
export const registerSchulungWriter = (w: SchulungWriter) => { schulung = w; };
export const schulungCloud = (): SchulungWriter | null => (schulung?.active() ? schulung : null);

/** Hintergrund-Speichern starten; Fehler meldet die Adapter-Schicht selbst (Hinweis + Neuladen) */
// ---------- Anlagen & Prüfmittel (AP 1d, Schritt 4) ----------
export interface AnlagenWriter {
  /** true, wenn der Bereich „anlagen“ gerade über Supabase läuft */
  active(): boolean;
  /** Anlegen (asset_create) – die Inventar-Nr. vergibt der Server */
  create(a: Asset): Promise<void>;
  /** Ändern (asset_update) – text = Zusammenfassung für die Historie */
  update(id: string, patch: AssetPatch, text: string): Promise<void>;
  setPhoto(id: string, f: DokFile | null): Promise<void>;
  reportDefect(id: string, text: string, f: DokFile | null): Promise<void>;
  repaired(id: string, text: string): Promise<void>;
  recordCheck(id: string, p: { date: string; result: 'io' | 'nio'; note: string; file: DokFile }): Promise<void>;
  addDoc(d: AssetDoc): Promise<void>;
  retireDoc(docId: string): Promise<void>;
  retire(id: string, reason: string): Promise<void>;
}

let anlagen: AnlagenWriter | null = null;
export const registerAnlagenWriter = (w: AnlagenWriter) => { anlagen = w; };
export const anlagenCloud = (): AnlagenWriter | null => (anlagen?.active() ? anlagen : null);

// ---------- Risiken & Managementbewertung (AP 1d, Schritt 5) ----------
export interface RisikenWriter {
  /** true, wenn der Bereich „risiken“ gerade über Supabase läuft */
  active(): boolean;
  /** Anlegen – die R-/C-Nummer vergibt der Server */
  createRisk(r: Risk): Promise<void>;
  updateRisk(id: string, patch: RiskPatch): Promise<void>;
  /** Neue Maßnahme (risk_measures) – Akzeptanz/Wirksamkeit setzt der Server zurück */
  addMeasure(m: Measure): Promise<void>;
  /** Erledigt / wieder offen – Maßnahme zu einem Risiko oder Beschluss einer Managementbewertung (refType) */
  setMeasureDone(m: Measure, done: boolean): Promise<void>;
  rateEffectiveness(id: string, eff: RiskRating & { note: string }): Promise<void>;
  accept(id: string, reason: string): Promise<void>;
  revokeAcceptance(id: string): Promise<void>;
  close(id: string, reason: string): Promise<void>;
  /** Anlegen – die Nummer MB-<Jahr> vergibt der Server */
  createReview(r: ManagementReview): Promise<void>;
  updateReview(id: string, patch: ReviewPatch): Promise<void>;
  addDecision(reviewId: string, d: ReviewDecision): Promise<void>;
  removeDecision(decisionId: string): Promise<void>;
  /** Freigabe (review_sign): Server friert die Kennzahlen ein und bildet die SHA-256 */
  sign(id: string, snapshot: unknown): Promise<void>;
}

let risiken: RisikenWriter | null = null;
export const registerRisikenWriter = (w: RisikenWriter) => { risiken = w; };
export const risikenCloud = (): RisikenWriter | null => (risiken?.active() ? risiken : null);

// ---------- Maßnahmen-Cockpit (AP 1e, Schritt 2) ----------
export interface MassnahmenWriter {
  /** true, wenn der Bereich „massnahmen“ gerade über Supabase läuft */
  active(): boolean;
  /** Unterschiede zwischen zwei Ständen des Bestands `measures` speichern (neu, geändert, erledigt, entfernt) */
  sync(before: Measure[], after: Measure[]): Promise<void>;
}

let massnahmen: MassnahmenWriter | null = null;
export const registerMassnahmenWriter = (w: MassnahmenWriter) => { massnahmen = w; };
export const massnahmenCloud = (): MassnahmenWriter | null => (massnahmen?.active() ? massnahmen : null);

// ---------- Fehlermeldungen, Analysen & 8D (AP 1e, Schritt 3) ----------
export interface FehlerSlices { defects: Defect[]; analyses: Analysis[]; reports: Report8D[] }
export interface FehlerWriter {
  /** true, wenn der Bereich „fehler“ gerade über Supabase läuft */
  active(): boolean;
  /** Feldänderungen zwischen zwei Ständen speichern (neue Meldung inkl. Fotos, geänderte Felder) – ohne Status/Abschluss/Freigabe */
  sync(prev: FehlerSlices, next: FehlerSlices): Promise<void>;
  /** Fotos, die beim Speichern nicht hochgeladen werden konnten, erneut hochladen */
  retryPhotos(defectId: string): Promise<void>;
  startAnalysis(defectId: string, analysisId: string): Promise<void>;
  closeShort(analysisId: string, reason: string): Promise<void>;
  reopenShort(analysisId: string, reason: string): Promise<void>;
  closeDirect(defectId: string, action: string, reason: string): Promise<void>;
  reopenDefect(defectId: string, reason: string): Promise<void>;
  /** AP 5.1a: Richtung setzen/ändern (bei abgeschlossenen Fällen mit Pflichtgrund ab 15 Zeichen) */
  setDirection(defectId: string, direction: string, reason: string): Promise<void>;
  setDirectionBulk(defectIds: string[], direction: string, reason: string): Promise<void>;
  /** Paket 5.3a: Abteilungs-Erstprüfung entscheiden (freigeben | schliessen, Begründung ab 15 Zeichen beim Schließen) */
  decideReview(defectId: string, action: string, reason: string): Promise<void>;
  createReport(analysisId: string, r: Report8D): Promise<void>;
  setReportStatus(id: string, to: Status, note: string): Promise<void>;
}

let fehler: FehlerWriter | null = null;
export const registerFehlerWriter = (w: FehlerWriter) => { fehler = w; };
export const fehlerCloud = (): FehlerWriter | null => (fehler?.active() ? fehler : null);

// ---------- Shopfloor-OPL & Meetings (AP 1e, Schritt 4) ----------
export interface ShopfloorWriter {
  /** true, wenn der Bereich „shopfloor“ gerade über Supabase läuft */
  active(): boolean;
  /** Feldänderungen zwischen zwei Ständen speichern (neue Punkte/Meetings, geänderte Felder) – ohne Schließen, Besprechen, Abschluss */
  sync(prev: ShopfloorSlices, next: ShopfloorSlices): Promise<void>;
  close(pointId: string, note: string): Promise<void>;
  reopen(pointId: string, reason: string): Promise<void>;
  discuss(meetingId: string, pointId: string, decision: string): Promise<void>;
  closeMeeting(meetingId: string, summary: NonNullable<SfmMeeting['summary']>): Promise<void>;
}

let shopfloor: ShopfloorWriter | null = null;
export const registerShopfloorWriter = (w: ShopfloorWriter) => { shopfloor = w; };
export const shopfloorCloud = (): ShopfloorWriter | null => (shopfloor?.active() ? shopfloor : null);

// ---------- Fehlerbild-Katalog (AP 1f, Schritt 2) ----------
export interface FehlerbilderWriter {
  /** true, wenn der Bereich „fehlerbilder“ gerade über Supabase läuft */
  active(): boolean;
  add(e: FaultEntry): Promise<void>;
  /** Unterschiede zwischen zwei Ständen eines Eintrags speichern (Name, Varianten, Fehlerart, aktiv) */
  update(before: FaultEntry, after: FaultEntry): Promise<void>;
}

let fehlerbilder: FehlerbilderWriter | null = null;
export const registerFehlerbilderWriter = (w: FehlerbilderWriter) => { fehlerbilder = w; };
export const fehlerbilderCloud = (): FehlerbilderWriter | null => (fehlerbilder?.active() ? fehlerbilder : null);

// ---------- Prüf-Routing, Maßprotokolle, Normen (AP 1f, Schritt 3) ----------
export type OrderAction = 'buchen' | 'anfordern' | 'liefern' | 'starten' | 'abschliessen' | 'skiplot' | 'umbuchen';
export interface PruefenWriter {
  /** true, wenn der Bereich „pruefen“ gerade über Supabase läuft */
  active(): boolean;
  /** Feldänderungen zwischen zwei Ständen speichern – ohne Ablauf der Prüfaufträge und ohne Status/Siegel der Maßprotokolle */
  sync(prev: PruefSlices, next: PruefSlices): Promise<void>;
  advance(orderId: string, action: OrderAction, data: Record<string, unknown>): Promise<void>;
  /** verhinderte Fehlbuchung protokollieren; soll = Soll-Platz, den die App angezeigt hat */
  misbook(orderId: string, scanned: string, soll: string): Promise<void>;
  /** Liefertreue „termingerecht“ (AP 3b) über order_set_on_time */
  setOnTime(orderId: string, onTime: boolean): Promise<void>;
  generate(protocolId: string): Promise<void>;
  sign(protocolId: string): Promise<void>;
  reopen(protocolId: string, reason: string): Promise<void>;
  /** Siegel am Server nachrechnen (null = nicht unterschrieben) */
  verify(protocolId: string): Promise<boolean | null>;
}

let pruefen: PruefenWriter | null = null;
export const registerPruefenWriter = (w: PruefenWriter) => { pruefen = w; };
export const pruefenCloud = (): PruefenWriter | null => (pruefen?.active() ? pruefen : null);

// ---------- Prüfkarten: Arbeitsplätze, eigene Prüfmittel, Prüfergebnisse (AP 1f, Schritt 4) ----------
export interface PruefkartenWriter {
  /** true, wenn der Bereich „pruefkarten“ gerade über Supabase läuft */
  active(): boolean;
  /** Arbeitsplätze und Prüfmittel: Unterschiede zwischen zwei Ständen speichern */
  sync(prev: PkSlices, next: PkSlices): Promise<void>;
  /** Eine Prüfung an der Maschine (pk_records_save) – Prüfer und Zeit vom Server */
  saveRecords(dokId: string, card: { nr: string; rev: number; team: string; machine: string; article: string }, batch: string, recs: PkRecord[], defectId: string | null): Promise<void>;
}

let pruefkarten: PruefkartenWriter | null = null;
export const registerPruefkartenWriter = (w: PruefkartenWriter) => { pruefkarten = w; };
export const pruefkartenCloud = (): PruefkartenWriter | null => (pruefkarten?.active() ? pruefkarten : null);

// ---------- FMEA-Ordner (AP 1g, Schritt 2) ----------
export interface FmeaWriter {
  /** true, wenn der Bereich „fmea“ gerade über Supabase läuft */
  active(): boolean;
  /** Projekte, FMEA, Fehlerketten, Bausteine: Unterschiede zwischen zwei Ständen speichern */
  sync(prev: FmeaSlices, next: FmeaSlices): Promise<void>;
  confirm(docId: string, memberId: string, ch: string): Promise<void>;
  submit(docId: string): Promise<void>;
  /** Freigabe: snapshot = JSON.stringify({projekt, fmea, fehlerketten}) – Zeit, Name und Siegel vom Server */
  release(docId: string, ch: string, snapshot: string, note: string): Promise<void>;
  newRevision(docId: string, reason: string): Promise<void>;
}

let fmea: FmeaWriter | null = null;
export const registerFmeaWriter = (w: FmeaWriter) => { fmea = w; };
export const fmeaCloud = (): FmeaWriter | null => (fmea?.active() ? fmea : null);

// ---------- Produkt-Pareto (AP 1g, Schritt 3) ----------
export interface ParetoWriter {
  /** true, wenn der Bereich „pareto“ gerade über Supabase läuft */
  active(): boolean;
  /** Bewertungen je Jahr und Produktgruppe: Unterschiede speichern */
  syncSheets(prev: ParetoSheet[], next: ParetoSheet[]): Promise<void>;
  importDeliveries(rows: Omit<Delivery, 'id'>[], replace: boolean): Promise<void>;
  clearDeliveries(year: number, group: string): Promise<void>;
  /** Abschluss: snap = JSON.stringify(snap) – Version, Zeit, Name und Siegel vom Server */
  release(p: { year: number; period: ParetoRelease['period']; group: string; basis: ParetoRelease['basis']; mode: ParetoRelease['mode']; reason: string; snap: string }): Promise<void>;
}

let pareto: ParetoWriter | null = null;
export const registerParetoWriter = (w: ParetoWriter) => { pareto = w; };
export const paretoCloud = (): ParetoWriter | null => (pareto?.active() ? pareto : null);

// ---------- Audits & Termine (AP 1h, Schritt 2) ----------
export interface AuditsWriter {
  /** true, wenn der Bereich „audits“ gerade über Supabase läuft */
  active(): boolean;
  /** Audits, Bewertungen, Feststellungen, Termine: Unterschiede zwischen zwei Ständen speichern */
  sync(prev: AuditSlices, next: AuditSlices): Promise<void>;
  setStatus(auditId: string, action: 'start' | 'submit' | 'back', reason?: string): Promise<void>;
  /** Freigabe: body = JSON.stringify({nr, kind, date, lead, questions, answers, findings, summary}) – Zeit, Name und Siegel vom Server */
  release(auditId: string, body: string, score: string): Promise<void>;
  /** Jahresplan (Paket 2.4b): Verschieben/Stornieren mit Grund, frühe Unabhängigkeitsprüfung, Verknüpfung mit dem echten Audit */
  planMove(id: string, start: string, end: string, reason: string): Promise<void>;
  planCancel(id: string, reason: string): Promise<void>;
  planLink(id: string, auditId: string): Promise<void>;
  planStartCheck(id: string, leadReason: string, members: { person: string; reason: string }[]): Promise<void>;
}
let audits: AuditsWriter | null = null;
export const registerAuditsWriter = (w: AuditsWriter) => { audits = w; };
export const auditsCloud = (): AuditsWriter | null => (audits?.active() ? audits : null);

// ---------- Projekte (AP 1h, Schritt 3) ----------
export interface ProjekteWriter {
  /** true, wenn der Bereich „projekte“ gerade über Supabase läuft */
  active(): boolean;
  /** Projekte, Anforderungen, Meilensteine, Arbeitspakete: Unterschiede zwischen zwei Ständen speichern */
  sync(prev: Project[], next: Project[]): Promise<void>;
  /** Lasten-/Pflichtenheft freigeben: reqs = JSON.stringify(reqs) – Revision, Zeit, Name und Siegel vom Server */
  release(projectId: string, which: 'lh' | 'ph', reqs: string): Promise<void>;
  revise(projectId: string, which: 'lh' | 'ph', reason: string): Promise<void>;
  passGate(projectId: string, note: string): Promise<void>;
}
let projekte: ProjekteWriter | null = null;
export const registerProjekteWriter = (w: ProjekteWriter) => { projekte = w; };
export const projekteCloud = (): ProjekteWriter | null => (projekte?.active() ? projekte : null);

// ---------- Dokumentenlenkung (AP 1i) ----------
export interface DokumenteWriter {
  /** true, wenn der Bereich „dokumente“ gerade über Supabase läuft */
  active(): boolean;
  /** Neue Dokumente, Stammdaten, neue Revisionen und Inhalt des Entwurfs: Unterschiede zwischen zwei Ständen speichern */
  sync(prev: Dokument[], next: Dokument[]): Promise<void>;
  submit(docId: string): Promise<void>;
  reject(docId: string, reason: string): Promise<void>;
  /** Freigabe: body = revBody(d, r) – Name, Zeitpunkt, Gültig-ab und Siegel vom Server */
  approve(docId: string, body: string, selfOk: boolean): Promise<void>;
  withdraw(docId: string, reason: string): Promise<void>;
  confirmReview(docId: string, note: string): Promise<void>;
  confirmRead(docId: string): Promise<void>;
  /** Unterweisung (AP 5b): Lesebestätigung für Mitarbeitende ohne Konto durch Bearbeiter – Name, Zeit, „bestätigt durch“ vom Server */
  confirmReadFor(docId: string, employeeIds: string[], note: string): Promise<void>;
  discard(docId: string): Promise<void>;
  logDownload(docId: string, rev: number): Promise<void>;
}
let dokumente: DokumenteWriter | null = null;
export const registerDokumenteWriter = (w: DokumenteWriter) => { dokumente = w; };
export const dokumenteCloud = (): DokumenteWriter | null => (dokumente?.active() ? dokumente : null);

// ---------- KI-Übernahmen und Exporte im Audit-Trail ----------
export interface KiWriter {
  /** true, wenn der Bereich des Eintrags gerade über Supabase läuft */
  active(entityType: AuditEntry['entityType']): boolean;
  log(entityType: AuditEntry['entityType'], entityId: string, ref: string, text: string): Promise<void>;
  exported(entityType: AuditEntry['entityType'], entityId: string, ref: string, text: string): Promise<void>;
  /** Alle Server-Einträge zu einem Vorgang (ohne die Grenzen der Bereichs-Listen), für den PDF-Anhang */
  trail(types: AuditEntry['entityType'][], ids: string[]): Promise<AuditEntry[]>;
  /** Prüfung der Hash-Kette am Server; null = die angemeldete Person darf sie nicht prüfen (nur Host/Administrator) */
  verify(): Promise<{ ok: boolean; entries: number } | null>;
}
let ki: KiWriter | null = null;
export const registerKiWriter = (w: KiWriter) => { ki = w; };
export const kiCloud = (entityType: AuditEntry['entityType']): KiWriter | null => (ki?.active(entityType) ? ki : null);

export const background = (p: Promise<unknown>) => { void p.catch(() => undefined); };

export interface ChecklistWriter {
  active(): boolean;
  create(c: Checklist): Promise<Checklist>;
  save(c: Checklist): Promise<Checklist>;
  release(id: string, note: string): Promise<ChecklistVersion>;
  setActive(id: string, active: boolean, reason: string): Promise<Checklist>;
}
let checklisten: ChecklistWriter | null = null;
export const registerChecklistWriter = (w: ChecklistWriter) => { checklisten = w; };
export const checklistCloud = (): ChecklistWriter | null => (checklisten?.active() ? checklisten : null);

// ---------- LPA-Durchführung (AP B2) ----------
export interface LpaWriter {
  active(): boolean;
  start(checklistId: string, workplaceId: string | null, layer: LpaLayer): Promise<LpaRun>;
  answer(runId: string, a: Pick<LpaAnswer, 'itemId' | 'result' | 'value' | 'note' | 'photoKey' | 'fixedNow'>): Promise<LpaAnswer>;
  finish(runId: string): Promise<LpaRun>;
  cancel(runId: string, reason: string): Promise<LpaRun>;
  measure(runId: string, itemId: string, title: string, owner: string, due: string): Promise<LpaAnswer>;
  createPlan(p: Omit<LpaPlan, 'id' | 'active'>): Promise<LpaPlan>;
  updatePlan(id: string, owner: string, active: boolean): Promise<LpaPlan>;
}
let lpa: LpaWriter | null = null;
export const registerLpaWriter = (w: LpaWriter) => { lpa = w; };
export const lpaCloud = (): LpaWriter | null => (lpa?.active() ? lpa : null);

// ---------- Abschluss-Feedback (AP B7) ----------
export interface ClosureWriter {
  active(): boolean;
  submit(refType: ClosureRef, refId: string, x: ClosureInput): Promise<ClosureFeedback>;
}
let closure: ClosureWriter | null = null;
export const registerClosureWriter = (w: ClosureWriter) => { closure = w; };
export const closureCloud = (): ClosureWriter | null => (closure?.active() ? closure : null);

// ---------- Team-Board (AP B9) ----------
export interface TeamWriter {
  active(): boolean;
  publish(d: TeamDraft): Promise<TeamPost>;
  setHidden(id: string, hidden: boolean, reason: string): Promise<TeamPost>;
}
let team: TeamWriter | null = null;
export const registerTeamWriter = (w: TeamWriter) => { team = w; };
export const teamCloud = (): TeamWriter | null => (team?.active() ? team : null);

// ---------- Lehrlingsplan (AP B10) ----------
export interface ApprenticeWriter {
  active(): boolean;
  create(d: ApprenticeDraft): Promise<void>;
  update(id: string, p: { trainerId?: string; status?: ApprenticeStatus; reason?: string }): Promise<void>;
  addMilestone(id: string, m: { year: number; title: string; due: string; skillId: string | null }): Promise<void>;
  setMilestone(id: string, action: 'erfuellt' | 'gestrichen', note: string): Promise<void>;
  addTalk(id: string, d: { date: string; good: string; goals: string }): Promise<void>;
}
let apprentice: ApprenticeWriter | null = null;
export const registerApprenticeWriter = (w: ApprenticeWriter) => { apprentice = w; };
export const apprenticeCloud = (): ApprenticeWriter | null => (apprentice?.active() ? apprentice : null);
