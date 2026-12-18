// Paket 2.2: feste Brücke FMEA-Zeile ↔ Prüfkarte/Prüfmerkmal ↔ Maßprotokoll – rein, ohne Store und React.
//  · Der Verweis liegt im Prüfmerkmal der Karten-Revision (`PkMerkmal.fmea`) und ist mit der Freigabe der Revision unveränderlich.
//    Er trägt die FMEA-Revision, auf der er beruht (Planstand). Wird die FMEA später auf eine neuere Revision gehoben,
//    zeigt die Brücke „FMEA aktualisiert – Prüfkarte prüfen“. Entfernen = neue Karten-Revision ohne den Verweis (die frühere bleibt).
//  · Lücken-Liste: offene und freigegebene Zeilen mit hoher Priorität/Pflicht (Regel 1, Regel 2, A ≥ 9, besondere Merkmale) ohne
//    Prüfmerkmal in einer GÜLTIGEN Karten-Revision.
//  · n.i.O.-Feldbeleg: ein abgeschlossenes Maßprotokoll mit n.i.O.-Zeilen, das nach einer verknüpften Karte gemessen wurde, wird an
//    den betroffenen FMEA-Zeilen angezeigt. Keine stille Änderung: in freigegebenen FMEA nur ein Hinweis, in Entwürfen ein Klick
//    (Quelle über fmea_row_sources aus Paket 2.1, kein zweiter Verknüpfungsweg).
import type { AppState, Dokument, FmeaDoc, FmeaRow, FmeaRowSource, MassProtokoll, PkFmeaLink, PkMerkmal, PkRecord, Pruefkarte } from '../types.ts';
import { AP_RANK, rowAp, ruleOfDoc, type AP } from './fmeaLogic.ts';
import { evalRow } from './pruefLogic.ts';

type DokLike = Pick<Dokument, 'id' | 'nr' | 'title' | 'mode' | 'withdrawnAt' | 'revisions'>;

// ---- Verweise aus den Karten --------------------------------------------------------------------
export interface BridgeLink {
  cardDocId: string; cardNr: string; cardTitle: string; cardRev: number;
  /** gueltig = in der gültigen Karten-Revision (zählt als Absicherung) · entwurf = nur im offenen Entwurf (geplant) */
  state: 'gueltig' | 'entwurf';
  merkmalId: string; merkmalNr: number; merkmal: string;
  link: PkFmeaLink;
}
/** Alle Verweise der nicht zurückgezogenen Prüfkarten: aus der gültigen und aus der offenen Revision */
export function bridgeLinks(dokumente: readonly DokLike[] | undefined): BridgeLink[] {
  const out: BridgeLink[] = [];
  for (const d of dokumente ?? []) {
    if (d.mode !== 'pruefkarte' || d.withdrawnAt) continue;
    for (const r of d.revisions) {
      const state = r.status === 'gueltig' ? 'gueltig' : r.status === 'entwurf' || r.status === 'in_pruefung' ? 'entwurf' : null;
      if (!state || !r.card) continue;
      r.card.merkmale.forEach((m, i) => { for (const l of m.fmea ?? []) out.push({ cardDocId: d.id, cardNr: d.nr, cardTitle: d.title, cardRev: r.rev, state, merkmalId: m.id, merkmalNr: i + 1, merkmal: m.merkmal, link: l }); });
    }
  }
  return out;
}
/** Verweise einer FMEA-Zeile; ein Entwurf, der denselben Verweis schon aus der gültigen Revision hat, zählt nur einmal (gültig) */
export function linksOfRow(all: readonly BridgeLink[], rowId: string): BridgeLink[] {
  const mine = all.filter((x) => x.link.rowId === rowId);
  const valid = new Set(mine.filter((x) => x.state === 'gueltig').map((x) => `${x.cardDocId}|${x.merkmalId}`));
  return mine.filter((x) => x.state === 'gueltig' || !valid.has(`${x.cardDocId}|${x.merkmalId}`)).sort((a, b) => a.cardNr.localeCompare(b.cardNr) || a.merkmalNr - b.merkmalNr);
}

// ---- Planstand ---------------------------------------------------------------------------------
export type Planstand = 'aktuell' | 'veraltet' | 'zeile_fehlt';
export interface PlanstandInfo { state: Planstand; linkedRev: number; currentRev: number | null; text: string }
/** FMEA-Revision beim Verknüpfen gegen die heutige: neuere Revision ⇒ „FMEA aktualisiert – Prüfkarte prüfen“ */
export function planstand(link: PkFmeaLink, docs: readonly Pick<FmeaDoc, 'id' | 'rev'>[], rows: readonly Pick<FmeaRow, 'id'>[]): PlanstandInfo {
  const doc = docs.find((d) => d.id === link.docId);
  if (!doc || !rows.some((r) => r.id === link.rowId)) return { state: 'zeile_fehlt', linkedRev: link.rev, currentRev: doc?.rev ?? null, text: 'FMEA-Zeile nicht mehr vorhanden – Prüfkarte prüfen' };
  if (doc.rev > link.rev) return { state: 'veraltet', linkedRev: link.rev, currentRev: doc.rev, text: `FMEA aktualisiert (Rev. ${link.rev} → ${doc.rev}) – Prüfkarte prüfen` };
  return { state: 'aktuell', linkedRev: link.rev, currentRev: doc.rev, text: `Stand FMEA Rev. ${link.rev}` };
}

/** Verweis anlegen (Entwurf): kein Doppel je Merkmal und Zeile; Revision = heutiger Stand der FMEA */
export function addLink(m: PkMerkmal, row: Pick<FmeaRow, 'id' | 'docId' | 'nr'>, doc: Pick<FmeaDoc, 'rev' | 'nr'>): PkMerkmal | null {
  if ((m.fmea ?? []).some((x) => x.rowId === row.id)) return null;
  return { ...m, fmea: [...(m.fmea ?? []), { docId: row.docId, rowId: row.id, rev: doc.rev, label: `${doc.nr} / ${row.nr}` }] };
}
/** Verweis lösen (nur im Entwurf; frühere Revisionen behalten ihn) */
export function removeLink(m: PkMerkmal, rowId: string): PkMerkmal {
  const rest = (m.fmea ?? []).filter((x) => x.rowId !== rowId);
  const { fmea: _f, ...base } = m;
  return rest.length ? { ...base, fmea: rest } : base;
}
/** Planstand eines Verweises nachziehen (bewusste Bestätigung „Karte gegen neue FMEA-Revision geprüft“) */
export const confirmLink = (m: PkMerkmal, rowId: string, rev: number): PkMerkmal => ({ ...m, fmea: (m.fmea ?? []).map((x) => (x.rowId === rowId ? { ...x, rev } : x)) });

// ---- Lücken-Liste „Risiko ohne Prüfabsicherung“ ------------------------------------------------
export interface Gap {
  docId: string; docNr: string; rowId: string; rowNr: string; step: string; failureMode: string; ap: AP; reasons: string[];
  /** Es gibt einen Verweis, aber nur im Entwurf einer Karte (noch nicht gültig) */
  draftOnly: boolean; to: string;
}
export function gapReasons(r: Pick<FmeaRow, 'b' | 'a' | 'e' | 'special'>, rule: 1 | 2): string[] {
  const out: string[] = [];
  const ap = rowAp({ ...r, ruleVersion: rule });
  if (ap === 'H') out.push('AP hoch');
  if (rule === 2 ? r.a >= 9 && r.b >= 2 : r.b >= 9 || r.a >= 9) out.push(rule === 2 ? 'Auftreten ≥ 9 (Pflichtregel)' : 'Bedeutung/Auftreten ≥ 9');
  if (r.special) out.push(r.special === 'sicherheit' ? 'Besonderes Merkmal: Sicherheit' : r.special === 'gesetz' ? 'Besonderes Merkmal: Gesetz' : 'Besonderes Merkmal: Kunde');
  return out;
}
export function fmeaGaps(docs: readonly FmeaDoc[], rows: readonly FmeaRow[], links: readonly BridgeLink[], only?: string): Gap[] {
  const out: Gap[] = [];
  for (const d of docs) {
    if (only && d.id !== only) continue;
    const rule = ruleOfDoc(d);
    for (const r of rows) {
      if (r.docId !== d.id) continue;
      const reasons = gapReasons(r, rule);
      if (!reasons.length) continue;
      const mine = links.filter((l) => l.link.rowId === r.id);
      if (mine.some((l) => l.state === 'gueltig')) continue;
      out.push({ docId: d.id, docNr: d.nr, rowId: r.id, rowNr: r.nr, step: r.step, failureMode: r.failureMode ?? '', ap: rowAp({ ...r, ruleVersion: rule }), reasons, draftOnly: mine.length > 0, to: `/fmea/${d.id}/s5` });
    }
  }
  return out.sort((a, b) => AP_RANK[b.ap] - AP_RANK[a.ap] || a.docNr.localeCompare(b.docNr) || a.rowNr.localeCompare(b.rowNr, 'de', { numeric: true }));
}

// ---- Prüfergebnisse an der Maschine je FMEA-Zeile (Anzeige, kein Rechnen mit KI) ------------------
export interface RecordStat { total: number; nok: number }
export function recordStats(links: readonly BridgeLink[], records: readonly Pick<PkRecord, 'dokId' | 'merkmalId' | 'ok'>[] | undefined, rowId: string): RecordStat {
  const keys = new Set(links.filter((l) => l.link.rowId === rowId && l.state === 'gueltig').map((l) => `${l.cardDocId}|${l.merkmalId}`));
  let total = 0, nok = 0;
  for (const r of records ?? []) if (keys.has(`${r.dokId}|${r.merkmalId}`)) { total++; if (!r.ok) nok++; }
  return { total, nok };
}

// ---- n.i.O.-Feldbeleg aus dem Maßprotokoll -----------------------------------------------------
export interface FieldEvidence {
  rowId: string; docId: string; protocolId: string; protocolNr: string; cardDocId: string; cardNr: string; cardRev: number;
  nok: number; features: string[]; signedAt: string;
  /** merkmal = die n.i.O.-Zeile heißt wie ein verknüpftes Prüfmerkmal · karte = Karte insgesamt n.i.O., Zuordnung nur über die Karte */
  match: 'merkmal' | 'karte';
}
const norm = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
export function fieldEvidence(protocols: readonly MassProtokoll[] | undefined, dokumente: readonly DokLike[] | undefined): FieldEvidence[] {
  const out: FieldEvidence[] = [];
  for (const p of protocols ?? []) {
    if (p.status !== 'freigegeben' || !p.cardDocId || !p.cardRev) continue;
    const nokRows = p.rows.filter((r) => evalRow(r).verdict === 'NON-CONFORM');
    if (!nokRows.length) continue;
    const d = (dokumente ?? []).find((x) => x.id === p.cardDocId);
    const card: Pruefkarte | null | undefined = d?.revisions.find((r) => r.rev === p.cardRev)?.card;
    if (!d || !card) continue;
    const byRow = new Map<string, { rows: Set<string>; narrow: boolean; docId: string }>();
    const nokNames = nokRows.map((r) => norm(r.feature)).filter(Boolean);
    for (const m of card.merkmale) {
      if (!m.fmea?.length) continue;
      const mn = norm(m.merkmal);
      const hit = mn !== '' && nokNames.some((n) => n === mn || n.includes(mn) || mn.includes(n));
      for (const l of m.fmea) { const e = byRow.get(l.rowId) ?? { rows: new Set<string>(), narrow: false, docId: l.docId }; if (hit) e.narrow = true; byRow.set(l.rowId, e); }
    }
    // Trifft mindestens ein Merkmal nach Namen, zählen nur die Zeilen dieser Merkmale; sonst alle Zeilen der Karte
    const anyNarrow = [...byRow.values()].some((e) => e.narrow);
    for (const [rowId, e] of byRow) {
      if (anyNarrow && !e.narrow) continue;
      out.push({ rowId, docId: e.docId, protocolId: p.id, protocolNr: p.nr, cardDocId: d.id, cardNr: d.nr, cardRev: p.cardRev, nok: nokRows.length, features: nokRows.map((r) => r.feature).filter(Boolean).slice(0, 5), signedAt: p.signedAt, match: anyNarrow ? 'merkmal' : 'karte' });
    }
  }
  return out;
}
export const evidenceOfRow = (all: readonly FieldEvidence[], rowId: string): FieldEvidence[] => all.filter((e) => e.rowId === rowId).sort((a, b) => b.signedAt.localeCompare(a.signedAt));

export type EvidenceAction =
  | { kind: 'verknuepft' }                       // als Quelle (Maßprotokoll) bereits an der Zeile
  | { kind: 'verknuepfbar' }                     // FMEA im Entwurf: per Klick als Quelle übernehmen
  | { kind: 'hinweis'; text: string };            // freigegeben/gesperrt: nur Hinweis
export function evidenceAction(e: Pick<FieldEvidence, 'rowId' | 'protocolId'>, doc: Pick<FmeaDoc, 'status'>, sources: readonly FmeaRowSource[] | undefined): EvidenceAction {
  if ((sources ?? []).some((s) => !s.removed && s.rowId === e.rowId && s.type === 'protocol' && s.sourceId === e.protocolId)) return { kind: 'verknuepft' };
  if (doc.status === 'freigegeben') return { kind: 'hinweis', text: 'n.i.O.-Feldbeleg vorhanden – bei nächster Revision berücksichtigen' };
  return { kind: 'verknuepfbar' };
}

// ---- Zusammenfassung für Kopfzeilen -----------------------------------------------------------
export function bridgeSummary(s: Pick<AppState, 'dokumente' | 'fmeaDocs' | 'fmea'>, docId?: string) {
  const links = bridgeLinks(s.dokumente);
  const gaps = fmeaGaps(s.fmeaDocs, s.fmea, links, docId);
  const stale = links.filter((l) => l.state === 'gueltig' && (!docId || l.link.docId === docId) && planstand(l.link, s.fmeaDocs, s.fmea).state !== 'aktuell');
  return { links, gaps, stale };
}
