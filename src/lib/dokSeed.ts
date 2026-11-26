// Beispieldaten für die Dokumentenlenkung – eindeutig fiktiv, damit man Register, Revisionen und Archiv sofort ausprobieren kann.
import type { AppState, DokFile, DokRevision, DokStep, Dokument, PkMark, PkMerkmal, PkRecord, Pruefkarte, Workplace } from '../types';
import { normCard, workplacesFromCards } from './pkLogic';
import { addMonths, emptyRev, fmtNr, revHash } from './dokLogic';
import { sampleFlow } from './procLogic';
import { addDays, sha256 } from './util';

const day = (n: number) => addDays(n);
const ts = (n: number, h = 9) => `${day(n)}T${String(h).padStart(2, '0')}:15:00.000Z`;
const st = (id: string, text: string, who: string, note = ''): DokStep => ({ id, text, who, note });

// ---- Beispiel-Dateien (werden beim Herunterladen aus diesem Text erzeugt, falls sie im Browser-Speicher fehlen) ----
const SEED_FILES: Record<string, { name: string; type: string; text: string }> = {
  'seed-fb021': {
    name: 'Pruefprotokoll-Wareneingang.csv', type: 'text/csv',
    text: 'Pruefprotokoll Wareneingang;;;;;\r\nLieferant;;Lieferschein-Nr.;;Datum;\r\nArtikel;;Charge;;Menge;\r\n;;;;;\r\nNr.;Pruefmerkmal;Soll / Toleranz;Ist;i.O.;n.i.O.\r\n1;Menge laut Lieferschein;;;;\r\n2;Verpackung unbeschaedigt;;;;\r\n3;Kennzeichnung / Etikett;;;;\r\n4;Sichtpruefung Oberflaeche;;;;\r\n5;Hauptmass laut Zeichnung;;;;\r\n;;;;;\r\nEntscheidung: freigegeben / gesperrt;;;;;\r\nGeprueft von;;Unterschrift;;;\r\n',
  },
  'seed-ext007': {
    name: 'Kundenspezifikation-Oberflaeche_Ausgabe-B.txt', type: 'text/plain',
    text: 'BEISPIELDOKUMENT (fiktiv) - Fahrzeugwerk Beispiel AG\r\nKundenspezifikation Oberflaeche, Ausgabe B\r\n\r\n1 Geltungsbereich\r\nSichtflaechen beschichteter Aluminiumprofile.\r\n\r\n2 Beurteilung\r\nBetrachtung bei diffusem Tageslicht, senkrecht zur Flaeche, Abstand __ m.\r\n\r\n3 Zulaessige Merkmale\r\nKratzer, Einschluesse, Farbabweichung: Grenzwerte laut Vereinbarung __.\r\n\r\n4 Nicht zulaessig\r\nBeschichtungsfehler bis zum Grundmaterial.\r\n',
  },
};
// ---- Platzhalter-Fotos für die Beispiel-Prüfkarten (SVG, eindeutig als Platzhalter beschriftet) ----
const SVG_BG = '<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9dde2"/><stop offset="1" stop-color="#aeb5bd"/></linearGradient><linearGradient id="alu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f6f8"/><stop offset=".5" stop-color="#bfc5cc"/><stop offset="1" stop-color="#e6e9ec"/></linearGradient><linearGradient id="st" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3b434c"/><stop offset="1" stop-color="#59626c"/></linearGradient></defs><rect width="1600" height="1000" fill="url(#bg)"/><rect y="780" width="1600" height="220" fill="#8a929b"/><rect y="780" width="1600" height="8" fill="#6c747d"/>';
const SVG_TAG = '<text x="1560" y="960" text-anchor="end" font-family="Arial, sans-serif" font-size="30" fill="#4b535c">FOTO-PLATZHALTER</text>';
const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000">${SVG_BG}${inner}${SVG_TAG}</svg>`;
SEED_FILES['seed-pk-blech'] = { name: 'Hitzeschutzblech-Biegestation.svg', type: 'image/svg+xml', text: svg('<path d="M300 780 H1250 V740 H350 V250 H300 Z" fill="url(#alu)" stroke="#7d858e" stroke-width="3"/><rect x="1250" y="740" width="14" height="40" fill="#cfd4d9" stroke="#7d858e" stroke-width="2"/><rect x="300" y="236" width="50" height="14" fill="#cfd4d9" stroke="#7d858e" stroke-width="2"/>') };
SEED_FILES['seed-pk-profil'] = { name: 'Distanzstueck-Saege.svg', type: 'image/svg+xml', text: svg('<rect x="200" y="320" width="120" height="460" rx="6" fill="url(#st)"/><rect x="320" y="440" width="940" height="220" fill="url(#alu)" stroke="#7d858e" stroke-width="3"/><rect x="320" y="490" width="940" height="10" fill="#9aa1a9"/><rect x="320" y="600" width="940" height="10" fill="#9aa1a9"/><path d="M1260 440 l14 -6 v220 l-14 6z" fill="#cfd4d9" stroke="#7d858e" stroke-width="2"/>') };

const fileOf = (id: string): DokFile => { const f = SEED_FILES[id]; return { id, name: f.name, type: f.type, size: new TextEncoder().encode(f.text).length, sha256: sha256(f.text) }; };
/** Inhalt einer Beispiel-Datei (für den Download, wenn der Browser-Speicher sie nicht hat) */
export const seedBlob = (id: string): Blob | null => (SEED_FILES[id] ? new Blob([SEED_FILES[id].text], { type: SEED_FILES[id].type }) : null);

type RevIn = Partial<DokRevision> & { rev: number; status: DokRevision['status']; by: string; created: number; from?: number; until?: number; approver?: string };
function doc(base: Pick<Dokument, 'id' | 'nr' | 'kind' | 'title' | 'mode' | 'process' | 'owner' | 'audience' | 'reviewMonths'> & Partial<Dokument>, revs: RevIn[], reads: [number, string, number][] = []): Dokument {
  const d: Dokument = {
    issuer: '', nextReview: null, lastReviewAt: null, lastReviewBy: null, revisions: [], reads: reads.map(([rev, user, n]) => ({ rev, user, at: ts(n, 13) })),
    createdAt: ts(revs[0].created), updatedAt: ts(Math.max(...revs.map((r) => Math.max(r.created, r.from ?? -9999, r.until ?? -9999)))), withdrawnAt: null, withdrawnBy: null, withdrawReason: '', ...base,
  };
  d.revisions = revs.map(({ by, created, from, until, approver, ...r }) => {
    const x: DokRevision = { ...emptyRev(r.rev, by), createdAt: ts(created), ...r };
    if (from !== undefined) {
      const who = approver ?? 'QM-Leitung';
      x.submittedAt = ts(from - 1, 15); x.submittedBy = by; x.approvedAt = ts(from, 8); x.approvedBy = who; x.validFrom = day(from); x.validUntil = until !== undefined ? day(until) : null;
      x.hash = revHash(d, x, who, x.approvedAt, x.validFrom);
    }
    return x;
  });
  const v = d.revisions.find((r) => r.status === 'gueltig');
  if (v?.validFrom) d.nextReview = addMonths(v.validFrom, d.reviewMonths);
  return d;
}

const WE_STEPS = (v: 1 | 2 | 3): DokStep[] => [
  st('we1', 'Lieferschein mit der Bestellung vergleichen (Artikel, Menge, Lieferant)', 'Wareneingang', 'Abweichung sofort an den Einkauf melden'),
  st('we2', 'Verpackung und Ware auf Transportschäden prüfen', 'Wareneingang', v >= 2 ? 'Schäden fotografieren und auf dem Lieferschein vermerken' : ''),
  ...(v >= 3 ? [st('we3', 'Lieferung in ALL I CAN scannen: Die App zeigt Prüfkategorie, zuständige Abteilung und Prüflagerplatz', 'Wareneingang', 'Ersetzt die Checker-Mail')] : [st('we3', 'Prüfpflicht laut Liste feststellen und Prüfung per E-Mail anfordern', 'Wareneingang', '')]),
  st('we4', 'Prüfling auf den Prüflagerplatz stellen', 'Wareneingang', ''),
  st('we5', 'Prüfung laut Prüfanweisung durchführen und Ergebnis dokumentieren', 'Qualitätssicherung', 'i.O. → freigeben; n.i.O. → sperren und Fehlermeldung anlegen'),
  st('we6', 'Ware nach der Freigabe auf den Lagerplatz umbuchen', 'Wareneingang', ''),
];

export function seedDok(): Dokument[] {
  const qs = 'A. Beispiel (QS)', tech = 'M. Muster (Technik)', goodsIn = 'M. Probe (Wareneingang)';
  return [
    doc({ id: 'dok-aa014', nr: 'AA-014', kind: 'AA', title: 'Wareneingang prüfen', mode: 'text', process: 'Wareneingang', owner: qs, audience: ['WE', 'QS'], reviewMonths: 12 }, [
      { rev: 1, status: 'ersetzt', by: goodsIn, created: -420, from: -410, until: -190, purpose: 'Diese Arbeitsanweisung legt fest, wie angelieferte Ware im Wareneingang angenommen und geprüft wird.', scope: 'Gilt für alle Mitarbeitenden im Wareneingang.', steps: WE_STEPS(1), related: 'FB-021 Prüfprotokoll Wareneingang' },
      { rev: 2, status: 'ersetzt', by: qs, created: -200, from: -190, until: -1, changeReason: 'Transportschäden müssen fotografiert werden – Vorgabe aus Reklamation gegen den Spediteur.', purpose: 'Diese Arbeitsanweisung legt fest, wie angelieferte Ware im Wareneingang angenommen und geprüft wird.', scope: 'Gilt für alle Mitarbeitenden im Wareneingang und in der Qualitätssicherung.', steps: WE_STEPS(2), related: 'FB-021 Prüfprotokoll Wareneingang' },
      { rev: 3, status: 'gueltig', by: qs, created: -9, from: -1, changeReason: 'Prüfanforderung läuft jetzt über das Prüf-Routing in ALL I CAN statt per E-Mail.', purpose: 'Diese Arbeitsanweisung legt fest, wie angelieferte Ware im Wareneingang angenommen und geprüft wird, damit nur geprüfte Ware ins Lager kommt.', scope: 'Gilt für alle Mitarbeitenden im Wareneingang und in der Qualitätssicherung.', steps: WE_STEPS(3), related: 'FB-021 Prüfprotokoll Wareneingang · Prüf-Routing (ALL I CAN)' },
    ], [[3, goodsIn, -1]]),
    doc({ id: 'dok-aa015', nr: 'AA-015', kind: 'AA', title: 'Hitzeschutzblech abkanten', mode: 'text', process: 'Montage', owner: tech, audience: ['Montage', 'TE'], reviewMonths: 12 }, [
      { rev: 1, status: 'ersetzt', by: tech, created: -300, from: -290, until: -41, purpose: 'Beschreibt das Abkanten der Hitzeschutzbleche HB-80 an der Biegestation, damit Maße und Oberfläche stimmen.', scope: 'Gilt für die Montage, Biegestation 1 und 2.', steps: [st('lb1', 'Auftrag und Blechtyp am Auftragsblatt prüfen', 'Montage'), st('lb2', 'Biegerollen laut Rüstblatt einstellen', 'Montage'), st('lb3', 'Erstes Teil biegen und Winkel messen', 'Montage', 'Soll laut Zeichnung'), st('lb4', 'Serie biegen, jedes 20. Teil sichtprüfen', 'Montage')] },
      { rev: 2, status: 'gueltig', by: tech, created: -48, from: -41, changeReason: 'Biegerollen vor jedem Auftrag auf Grat prüfen – Abstellmaßnahme aus dem 8D zu Längskratzern.', purpose: 'Beschreibt das Abkanten der Hitzeschutzbleche HB-80 an der Biegestation, damit Maße und Oberfläche stimmen.', scope: 'Gilt für die Montage, Biegestation 1 und 2.', steps: [st('lb1', 'Auftrag und Blechtyp am Auftragsblatt prüfen', 'Montage'), st('lb1b', 'Biegerollen auf Grat und Schmutz prüfen, bei Bedarf reinigen', 'Montage', 'Beschädigte Rolle sofort an die Technik melden'), st('lb2', 'Biegerollen laut Rüstblatt einstellen', 'Montage'), st('lb3', 'Erstes Teil biegen und Winkel messen', 'Montage', 'Soll laut Zeichnung'), st('lb4', 'Serie biegen, jedes 20. Teil sichtprüfen', 'Montage', 'Kratzer auf der Sichtseite → Ware sperren, Fehlermeldung anlegen')], related: 'Rüstblatt Biegestation' },
      { rev: 3, status: 'entwurf', by: qs, created: -3, changeReason: 'Prüfhäufigkeit bei Sichtteilen RAL 9006 auf jedes 10. Teil erhöhen.', purpose: 'Beschreibt das Abkanten der Hitzeschutzbleche HB-80 an der Biegestation, damit Maße und Oberfläche stimmen.', scope: 'Gilt für die Montage, Biegestation 1 und 2.', steps: [st('lb1', 'Auftrag und Blechtyp am Auftragsblatt prüfen', 'Montage'), st('lb1b', 'Biegerollen auf Grat und Schmutz prüfen, bei Bedarf reinigen', 'Montage', 'Beschädigte Rolle sofort an die Technik melden'), st('lb2', 'Biegerollen laut Rüstblatt einstellen', 'Montage'), st('lb3', 'Erstes Teil biegen und Winkel messen', 'Montage', 'Soll laut Zeichnung'), st('lb4', 'Serie biegen, jedes 10. Teil sichtprüfen', '', 'Kratzer auf der Sichtseite → Ware sperren, Fehlermeldung anlegen')], related: 'Rüstblatt Biegestation' },
    ], [[2, 'A. Exempel (Montage)', -38], [2, tech, -40]]),
    doc({ id: 'dok-va003', nr: 'VA-003', kind: 'VA', title: 'Lenkung von Dokumenten', mode: 'text', process: 'Managementsystem', owner: qs, audience: [], reviewMonths: 12 }, [
      { rev: 1, status: 'gueltig', by: qs, created: -95, from: -84, purpose: 'Regelt, wie Dokumente erstellt, geprüft, freigegeben, verteilt, überprüft und zurückgezogen werden (ISO 9001, Kapitel 7.5).', scope: 'Gilt für alle gelenkten Dokumente des Managementsystems und alle Mitarbeitenden.', steps: [st('dl1', 'Bedarf für ein neues oder geändertes Dokument feststellen', 'Fachabteilung'), st('dl2', 'Dokument im Bereich „Dokumente“ anlegen bzw. neue Revision mit Änderungsgrund beginnen', 'Ersteller'), st('dl3', 'Entwurf zur Prüfung einreichen', 'Ersteller'), st('dl4', 'Inhalt prüfen und freigeben', 'QM-Leitung', 'Vier-Augen-Prinzip'), st('dl5', 'Neue Fassung lesen und bestätigen', 'Zielgruppe', 'Frist: 14 Tage'), st('dl6', 'Dokument spätestens alle 12 Monate auf Aktualität überprüfen', 'Verantwortliche Person')], body: 'Gültig ist nur die freigegebene Fassung im Register. Ausdrucke unterliegen nicht dem Änderungsdienst. Ersetzte Fassungen bleiben im Archiv und sind als UNGÜLTIG gekennzeichnet.' },
    ], [[1, qs, -83], [1, tech, -80], [1, goodsIn, -79], [1, 'K. Vorlage (Einkauf)', -77]]),
    doc({ id: 'dok-fb021', nr: 'FB-021', kind: 'FB', title: 'Prüfprotokoll Wareneingang', mode: 'datei', process: 'Wareneingang', owner: qs, audience: ['WE', 'QS'], reviewMonths: 24 }, [
      { rev: 1, status: 'gueltig', by: qs, created: -170, from: -164, purpose: 'Vorlage zum Dokumentieren der Wareneingangsprüfung. Ausgefüllt ist das Protokoll ein Nachweis.', file: fileOf('seed-fb021') },
    ], [[1, goodsIn, -160], [1, qs, -163]]),
    doc({ id: 'dok-ext007', nr: 'EXT-007', kind: 'EXT', title: 'Kundenspezifikation Oberfläche', mode: 'datei', process: 'Vertrieb / Qualitätssicherung', owner: qs, issuer: 'Fahrzeugwerk Beispiel AG', audience: ['QS', 'Montage'], reviewMonths: 12 }, [
      { rev: 1, status: 'gueltig', by: qs, created: -430, from: -424, extVersion: 'B', purpose: 'Vorgabe des Kunden zur Beurteilung von Sichtflächen. Bei der Überprüfung beim Kunden nachfragen, ob Ausgabe B noch aktuell ist.', file: fileOf('seed-ext007') },
    ], [[1, qs, -420]]),
    doc({ id: 'dok-qh001', nr: 'QH-001', kind: 'QH', title: 'Qualitätspolitik', mode: 'text', process: 'Managementsystem', owner: 'A. Beispiel (QS)', audience: [], reviewMonths: 12 }, [
      { rev: 1, status: 'entwurf', by: 'QM-Leitung', created: 0, purpose: 'Die Qualitätspolitik beschreibt, wofür wir bei Qualität stehen und woran wir uns messen lassen.', body: 'Unsere Grundsätze:\n1. __\n2. __\n3. __\n\nDie Geschäftsführung stellt die nötigen Mittel bereit und überprüft die Politik jährlich in der Managementbewertung.' },
    ]),
    { ...doc({ id: 'dok-aa009', nr: 'AA-009', kind: 'AA', title: 'Etiketten von Hand beschriften', mode: 'text', process: 'Wareneingang', owner: goodsIn, audience: ['WE'], reviewMonths: 12 }, [
      { rev: 1, status: 'zurueckgezogen', by: goodsIn, created: -500, from: -490, until: -60, purpose: 'Legt fest, wie Lagerware von Hand mit Artikel und Charge beschriftet wird.', scope: 'Gilt für den Wareneingang.', steps: [st('et1', 'Etikett mit Artikelnummer, Charge und Datum beschriften', 'Wareneingang'), st('et2', 'Etikett gut sichtbar an der Stirnseite anbringen', 'Wareneingang')] },
    ]), withdrawnAt: ts(-60, 10), withdrawnBy: 'QM-Leitung', withdrawReason: 'Etiketten kommen seit der Umstellung aus dem Etikettendrucker – die Handbeschriftung entfällt.' },
  ];
}

/** Beispielprozess für den Prozess- & SOP-Generator: als Entwurf, damit Diagramm, Matrix und Dokument sofort ausprobiert werden können */
export const PROC_SAMPLE_ID = 'dok-proc-erstmuster';
function sampleProcDoc(nr: string): Dokument {
  return doc({ id: PROC_SAMPLE_ID, nr, kind: 'VA', title: 'Erstmuster prüfen und freigeben', mode: 'prozess', process: 'Beschaffung / Qualitätssicherung', owner: 'A. Beispiel (QS)', audience: ['WE', 'QS', 'EK', 'TE'], reviewMonths: 12 }, [
    { rev: 1, status: 'entwurf', by: 'A. Beispiel (QS)', created: 0, purpose: 'Regelt, wie Erstmuster neuer oder geänderter Zukaufteile geprüft und für die Serie freigegeben werden, damit keine ungeprüften Teile in die Fertigung gelangen.', scope: 'Gilt für alle Zukaufteile mit Zeichnung – vom Eintreffen des Erstmusters bis zur Freischaltung der Serienlieferung.', related: 'FB-021 Prüfprotokoll Wareneingang · EXT-007 Kundenspezifikation Oberfläche', flow: sampleFlow() },
  ]);
}
function addProcSample(s: AppState): AppState {
  if (s.dokProcSeeded || s.dokumente.some((d) => d.id === PROC_SAMPLE_ID)) return s.dokProcSeeded ? s : { ...s, dokProcSeeded: true };
  let n = (s.counters.dok?.VA ?? 0) + 1;
  while (s.dokumente.some((d) => d.nr.toLowerCase() === fmtNr('VA', n, s).toLowerCase())) n++;
  return { ...s, dokProcSeeded: true, dokumente: [sampleProcDoc(fmtNr('VA', n, s)), ...s.dokumente], counters: { ...s.counters, dok: { ...s.counters.dok, VA: n } } };
}

// ---- Beispiel-Prüfkarten für die Werker-Ansicht (Prüfanweisungen als Inhaltsart „Prüfkarte“) ----
const mark = (id: string, typ: PkMark['typ'], farbe: PkMark['farbe'], x1: number, y1: number, x2: number, y2: number): PkMark => ({ id, typ, farbe, x1, y1, x2, y2 });
type SeedCard = Partial<Pruefkarte> & Partial<Omit<PkMerkmal, 'id'>> & { machine: string; article: string; part: string; team: string };
const card = (p: SeedCard): Pruefkarte => normCard({
  photo: null, photoW: 1600, photoH: 1000, marks: [], art: 'mess', soll: 0, plus: 0, minus: 0, einheit: 'mm', stellen: 1, kriterium: '',
  mittel: 'messschieber', intervall: 'jedes', n: 10, intervallText: '', psa: [], reaktion: 'stopp', aktion: 'STOPP – Maschine aus!', ...p,
});
export const PK_SAMPLE_IDS = ['dok-pk-biegewinkel', 'dok-pk-sichtseite', 'dok-pk-distanz'];
export const PK_MULTI_ID = 'dok-pk-erstteil';
function samplePkDocs(nr: (i: number) => string): Dokument[] {
  const tech = 'M. Muster (Technik)', qs = 'A. Beispiel (QS)', assembly = 'A. Exempel (Montage)';
  const blech = { team: 'Montage', machine: 'Biegestation 1', article: 'HB-80-AL', part: 'Hitzeschutzblech HB-80, Alu 0,8 mm', photo: fileOf('seed-pk-blech') };
  const winkelMarks = [mark('m1', 'nullpunkt', 'blau', 0.22, 0.78, 0.78, 0.78), mark('m2', 'markierung', 'rot', 0.16, 0.62, 0.29, 0.84), mark('m3', 'pfeil', 'gelb', 0.47, 0.47, 0.25, 0.68)];
  const winkel = (n: number) => card({ ...blech, merkmal: 'Biegewinkel', soll: 90, plus: 1, minus: -1, einheit: '°', stellen: 0, mittel: 'winkelmesser', intervall: 'n', n, psa: ['handschuhe', 'brille'], reaktion: 'sperren', aktion: 'Teil sperren!', marks: winkelMarks });
  return [
    doc({ id: PK_SAMPLE_IDS[0], nr: nr(0), kind: 'PA', title: 'Prüfkarte Hitzeschutzblech abkanten – Biegewinkel', mode: 'pruefkarte', process: 'Montage', owner: tech, audience: ['Montage'], reviewMonths: 12 }, [
      { rev: 1, status: 'ersetzt', by: tech, created: -130, from: -120, until: -2, card: winkel(20) },
      { rev: 2, status: 'gueltig', by: tech, created: -6, from: -2, changeReason: 'Prüfintervall bei RAL 9006 auf jedes 10. Teil verdichtet – Abstellmaßnahme aus dem 8D zu Längskratzern.', card: winkel(10) },
    ], [[1, assembly, -118], [2, tech, -1]]),
    doc({ id: PK_SAMPLE_IDS[1], nr: nr(1), kind: 'PA', title: 'Prüfkarte Hitzeschutzblech – Sichtseite', mode: 'pruefkarte', process: 'Montage', owner: qs, audience: ['Montage'], reviewMonths: 12 }, [
      { rev: 1, status: 'gueltig', by: qs, created: -45, from: -40, card: card({ ...blech, art: 'attr', merkmal: 'Sichtseite', kriterium: 'Keine Kratzer', mittel: 'sicht', intervall: 'jedes', psa: ['handschuhe'], reaktion: 'schichtleiter', aktion: 'STOPP – Schichtleiter!', marks: [mark('s1', 'markierung', 'rot', 0.17, 0.22, 0.24, 0.74), mark('s2', 'pfeil', 'gelb', 0.42, 0.3, 0.235, 0.42)] }) },
    ], [[1, assembly, -39]]),
    doc({ id: PK_SAMPLE_IDS[2], nr: nr(2), kind: 'PA', title: 'Prüfkarte Distanzstück ablängen', mode: 'pruefkarte', process: 'Zuschnitt', owner: qs, audience: ['Stanzerei'], reviewMonths: 12 }, [
      { rev: 1, status: 'entwurf', by: qs, created: -1, card: card({ team: 'Zuschnitt', machine: 'Säge 3', article: 'AL-4711-050', part: 'Distanzstück Alu-Profil', merkmal: 'Länge', soll: 50, plus: 0, minus: 0, photo: fileOf('seed-pk-profil'), intervall: 'n', n: 25, reaktion: 'schichtleiter', aktion: 'Bitte sofort den Schichtleiter rufen', marks: [mark('d1', 'nullpunkt', 'blau', 0.2, 0.37, 0.2, 0.71), mark('d2', 'pfeil', 'gelb', 0.2, 0.32, 0.7875, 0.32)] }) },
    ]),
  ];
}
/** Beispiel mit mehreren Prüfmerkmalen (Erstteilprüfung) – Nummern im Bild wie in der Zeichnung */
function sampleMultiDoc(nr: string): Dokument {
  const qs = 'A. Beispiel (QS)';
  const mk = (id: string, p: Partial<PkMerkmal>): PkMerkmal => ({ id, art: 'mess', merkmal: '', soll: 0, plus: 0, minus: 0, einheit: 'mm', stellen: 1, kriterium: '', mittel: 'messschieber', intervall: 'erstes', n: 10, intervallText: '', ...p });
  const c: Pruefkarte = {
    team: 'Montage', machine: 'Biegestation 2', article: 'HB-80-AL', part: 'Hitzeschutzblech HB-80, Alu 0,8 mm', photo: fileOf('seed-pk-blech'), photoW: 1600, photoH: 1000,
    merkmale: [
      mk('e1', { merkmal: 'Schenkellänge', soll: 40, plus: 0.3, minus: -0.3, mittel: 'messschieber' }),
      mk('e2', { merkmal: 'Biegewinkel', soll: 90, plus: 1, minus: -1, einheit: '°', stellen: 0, mittel: 'winkelmesser' }),
      mk('e3', { art: 'attr', merkmal: 'Sichtseite', kriterium: 'Keine Kratzer', mittel: 'sicht' }),
    ],
    marks: [mark('x0', 'nullpunkt', 'blau', 0.22, 0.78, 0.78, 0.78), { ...mark('x1', 'pfeil', 'gelb', 0.5, 0.62, 0.21, 0.5), m: 'e1' }, { ...mark('x2', 'markierung', 'rot', 0.16, 0.62, 0.29, 0.84), m: 'e2' }, { ...mark('x3', 'pfeil', 'gelb', 0.56, 0.86, 0.6, 0.79), m: 'e3' }],
    psa: ['handschuhe', 'brille'], reaktion: 'stopp', aktion: 'STOPP – Maschine aus!',
  };
  return doc({ id: PK_MULTI_ID, nr, kind: 'PA', title: 'Prüfkarte Hitzeschutzblech – Erstteilprüfung', mode: 'pruefkarte', process: 'Montage', owner: qs, audience: ['Montage'], reviewMonths: 12 }, [
    { rev: 1, status: 'gueltig', by: qs, created: -30, from: -25, card: c },
  ], [[1, 'A. Exempel (Montage)', -24]]);
}

/** Arbeitsplatz-Stammdaten (Beispiel): Produktionsteam → Arbeitsplatz / Montageplatz */
const WP_SEED: [string, string][] = [
  ['Montage', 'Biegestation 1'], ['Montage', 'Biegestation 2'], ['Montage', 'Montageplatz 1'], ['Montage', 'Montageplatz 2'], ['Montage', 'Endmontage Getriebe'],
  ['Zuschnitt', 'Säge 3'], ['Zuschnitt', 'Säge 4'], ['Stanzerei', 'Stanze 1'], ['Stanzerei', 'Stanze 2'], ['Beschichtung', 'Pulverkabine'], ['Logistik / Versand', 'Packplatz 1'],
];
export const seedWorkplaces = (): Workplace[] => WP_SEED.map(([team, name], i) => ({ id: `wp-${i + 1}`, team, name, active: true }));

/** Beispiel-Prüfergebnisse (Nachweise) – gleichmäßig streuende Werte, damit Verlauf und Cpk sofort sichtbar sind */
function seedRecords(s: AppState): PkRecord[] {
  const out: PkRecord[] = [];
  const bw = s.dokumente.find((d) => d.id === PK_SAMPLE_IDS[0]);
  const sv = s.dokumente.find((d) => d.id === PK_SAMPLE_IDS[1]);
  const who = ['A. Exempel (Montage)', 'M. Probe (Wareneingang)'];
  // fester Ablauf statt Zufall: die Daten sehen bei jedem Start gleich aus
  const wave = [0.1, -0.2, 0.3, 0.0, -0.4, 0.2, 0.5, -0.1, 0.1, -0.3, 0.4, 0.2, -0.2, 0.0, 0.6, -0.1, 0.3, -0.5, 0.1, 0.2, -0.3, 0.4, 0.0, 0.2, -0.2, 0.3, 1.2, 0.1, -0.1, 0.3, 0.2, -0.4];
  const at = (i: number, n: number) => { const d = new Date(); d.setDate(d.getDate() - Math.round(((n - i) * 18) / n)); d.setHours(6 + (i % 9), (i * 17) % 60, 0, 0); return d.toISOString(); };
  if (bw) {
    const m = bw.revisions.find((r) => r.status === 'gueltig')?.card?.merkmale[0];
    if (m) wave.forEach((w, i) => { const v = Math.round((90.1 + w) * 10) / 10; const rev = i < wave.length - 4 ? 1 : 2; out.push({ id: `pr-bw-${i}`, at: at(i, wave.length), by: who[i % 2], dokId: bw.id, nr: bw.nr, rev, team: 'Montage', machine: 'Biegestation 1', article: 'HB-80-AL', batch: `FA-26-${4410 + Math.floor(i / 4)}`, merkmalId: m.id, merkmalNr: 1, merkmal: 'Biegewinkel', art: 'mess', value: v, usg: 89, osg: 91, einheit: '°', ok: v >= 89 && v <= 91, note: v > 91 ? 'Rolle nachgestellt' : '', defectId: null }); });
  }
  if (sv) {
    const m = sv.revisions.find((r) => r.status === 'gueltig')?.card?.merkmale[0];
    if (m) for (let i = 0; i < 20; i++) out.push({ id: `pr-sv-${i}`, at: at(i, 20), by: who[i % 2], dokId: sv.id, nr: sv.nr, rev: 1, team: 'Montage', machine: 'Biegestation 1', article: 'HB-80-AL', batch: `FA-26-${4410 + Math.floor(i / 4)}`, merkmalId: m.id, merkmalNr: 1, merkmal: 'Sichtseite', art: 'attr', value: null, usg: null, osg: null, einheit: '', ok: i !== 13, note: i === 13 ? 'Längskratzer, aussortiert' : '', defectId: null });
  }
  return out;
}
function addPkExtras(s: AppState): AppState {
  let x = s;
  if (!x.dokPkMultiSeeded) {
    if (!x.dokumente.some((d) => d.id === PK_MULTI_ID)) {
      let n = (x.counters.dok?.PA ?? 0) + 1;
      while (x.dokumente.some((d) => d.nr.toLowerCase() === fmtNr('PA', n, x).toLowerCase())) n++;
      x = { ...x, dokumente: [sampleMultiDoc(fmtNr('PA', n, x)), ...x.dokumente], counters: { ...x.counters, dok: { ...x.counters.dok, PA: n } } };
    }
    x = { ...x, dokPkMultiSeeded: true };
  }
  if (!Array.isArray(x.workplaces)) x = { ...x, workplaces: seedWorkplaces() };
  x = { ...x, workplaces: workplacesFromCards(x) };
  if (!Array.isArray(x.pkRecords)) x = { ...x, pkRecords: seedRecords(x) };
  return x;
}

function addPkSample(s: AppState): AppState {
  if (s.dokPkSeeded) return s;
  if (s.dokumente.some((d) => PK_SAMPLE_IDS.includes(d.id))) return { ...s, dokPkSeeded: true };
  let n = s.counters.dok?.PA ?? 0;
  const nrs: string[] = [];
  for (let i = 0; i < 3; i++) { n++; while (s.dokumente.some((d) => d.nr.toLowerCase() === fmtNr('PA', n, s).toLowerCase())) n++; nrs.push(fmtNr('PA', n, s)); }
  return { ...s, dokPkSeeded: true, dokumente: [...samplePkDocs((i) => nrs[i]), ...s.dokumente], counters: { ...s.counters, dok: { ...s.counters.dok, PA: n } } };
}

export function withDok(s0: AppState): AppState {
  const s = withDokBase(s0);
  return addPkExtras(addPkSample(addProcSample(s)));
}
function withDokBase(s: AppState): AppState {
  if (Array.isArray(s.dokumente)) {
    // Altbestand reparieren: fehlende Felder auffüllen
    return { ...s, dokumente: s.dokumente.map((d) => ({ ...d, audience: d.audience ?? [], reads: d.reads ?? [], issuer: d.issuer ?? '', revisions: (d.revisions ?? []).map((r) => ({ ...emptyRev(r.rev, r.createdBy ?? ''), ...r, steps: r.steps ?? [], card: r.card ? normCard(r.card, d.process) : r.card ?? null })) })) };
  }
  return { ...s, dokumente: seedDok(), counters: { ...s.counters, dok: { AA: 15, VA: 3, FB: 21, EXT: 7, QH: 1, PA: 0, ...s.counters.dok } } };
}
