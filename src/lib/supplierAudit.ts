// Lieferantenaudits (AP 3e): Audit-Checkliste je Firma, Fragen fürs Audit, Erfüllungsgrad und Ergebnis für die A/B/C-Bewertung.
// Reine Rechnung – ohne Store und React, auch unter `node --test`.
//   Erfüllungsgrad = Punkte ÷ (bewertete Fragen × 10) × 100, gerundet: konform 10, Verbesserungspotenzial 8, Nebenabweichung 4,
//                    Hauptabweichung 0; „nicht anwendbar“ und offene Fragen zählen nicht (gleiche Formel wie supplier_audit_results).
//   Ergebnis       = letztes freigegebenes Lieferantenaudit mit Datum bis zum Ende des Zeitraums, höchstens 3 Jahre alt.
// Eigene Leitfragen (kein Normtext, keine Wiedergabe von VDA-Fragenkatalogen).
import type { AuditAnswer, AuditQuestion, QAudit, Supplier, SupplierAuditItem, SupplierAuditResult } from '../types.ts';
export type { SupplierAuditItem, SupplierAuditResult };

export const AUDIT_VALID_YEARS = 3;
export const CHECKLIST_MAX = 80;
const POINTS: Record<string, number> = { ok: 10, vp: 8, neben: 4, haupt: 0 };

const Q = (code: string, group: string, text: string, hint: string, evidence: string): SupplierAuditItem => ({ code, group, text, hint, evidence, active: true });
const QM = 'QM-System', EN = 'Entwicklung & Änderungen', MA = 'Material & Unterlieferanten', PR = 'Produktion & Prozesslenkung', PM = 'Prüfung & Prüfmittel', FE = 'Fehler & Reklamationen', LO = 'Logistik & Rückverfolgbarkeit';
/** Startwerte der Checkliste (je Firma änderbar) */
export const DEFAULT_CHECKLIST: SupplierAuditItem[] = [
  Q('qm1', QM, 'Ist das QM-System zertifiziert und das Zertifikat für den gelieferten Umfang gültig?', 'Geltungsbereich und Standort mit unseren Teilen vergleichen, Ablaufdatum prüfen.', 'Zertifikat, letzter Auditbericht des Zertifizierers'),
  Q('qm2', QM, 'Gibt es messbare Qualitätsziele mit aktuellem Stand und Maßnahmen bei Zielverfehlung?', 'Ziel → Kennzahl → Ist → Maßnahme durchgehen lassen.', 'Zielmatrix, Kennzahlen-Board'),
  Q('qm3', QM, 'Werden interne Audits geplant durchgeführt und die Feststellungen bis zur Wirksamkeit verfolgt?', 'Letztes internes Audit und Stand der Maßnahmen zeigen lassen.', 'Auditprogramm, Auditberichte, Maßnahmenliste'),
  Q('en1', EN, 'Sind Zeichnungsstand und Kundenanforderungen am Arbeitsplatz aktuell und eindeutig?', 'Index am Arbeitsplatz mit unserer Bestellung vergleichen.', 'Zeichnung, Bestellung, Änderungsliste'),
  Q('en2', EN, 'Werden Produkt- und Prozessänderungen vorher bei uns angezeigt und freigegeben?', 'Beispiel einer Änderung der letzten 12 Monate durchspielen.', 'Änderungsanträge, Freigabe des Kunden'),
  Q('ma1', MA, 'Werden eigene Lieferanten ausgewählt, bewertet und bei Problemen eskaliert?', 'Lieferantenbewertung und Eskalation eines Unterlieferanten zeigen lassen.', 'Lieferantenbewertung, Freigabeliste'),
  Q('ma2', MA, 'Wird Material im Wareneingang nach festgelegtem Plan geprüft und bis zur Freigabe gesperrt?', 'Stichprobe einer Lieferung: Prüfung, Kennzeichnung, Lagerplatz.', 'Wareneingangsprüfung, Werkszeugnisse'),
  Q('pr1', PR, 'Gibt es für unsere Teile einen Produktionslenkungs- bzw. Prüfplan mit Merkmalen, Häufigkeit und Reaktion?', 'Besondere Merkmale und Reaktionsplan bei n.i.O. ansehen.', 'Produktionslenkungsplan, Prozess-FMEA'),
  Q('pr2', PR, 'Werden Anlagen und Werkzeuge vorbeugend instand gehalten?', 'Wartungsplan mit Ist vergleichen, Werkzeugstandzeiten.', 'Wartungsplan, Instandhaltungshistorie'),
  Q('pr3', PR, 'Sind die Mitarbeitenden für ihre Tätigkeit qualifiziert und ist das nachgewiesen?', 'Stichprobe: Werker am Arbeitsplatz vs. Qualifikationsmatrix.', 'Qualifikationsmatrix, Schulungsnachweise'),
  Q('pr4', PR, 'Sind Ordnung, Sauberkeit und Kennzeichnung im Fertigungsbereich gegeben?', 'Lagerplätze, FIFO, Kennzeichnung von Gut- und Schlechtteilen.', '5S-Bewertung, Begehung'),
  Q('pm1', PM, 'Sind die Prüfmittel geeignet, kalibriert und gegen Verstellen geschützt?', 'Drei Prüfmittel am Arbeitsplatz: Kennzeichnung, Kalibrierdatum, Eignung.', 'Prüfmittelliste, Kalibrierzertifikate'),
  Q('pm2', PM, 'Werden Prüfergebnisse dokumentiert und Auffälligkeiten (Trends, Ausreißer) ausgewertet?', 'Regelkarte oder Prüfprotokolle der letzten Wochen ansehen.', 'Prüfprotokolle, Regelkarten, Fähigkeitsnachweise'),
  Q('fe1', FE, 'Werden fehlerhafte Teile sofort gekennzeichnet, getrennt und gesperrt?', 'Sperrlager und Kennzeichnung vor Ort prüfen.', 'Sperrlager, Fehlermeldungen'),
  Q('fe2', FE, 'Werden Reklamationen mit Ursachenanalyse (z. B. 8D) fristgerecht bearbeitet und wirksam abgestellt?', 'Unsere letzten Reklamationen: Ursache, Maßnahme, Wirksamkeit.', '8D-Reports, Reklamationsliste'),
  Q('fe3', FE, 'Werden Erkenntnisse aus Fehlern auf ähnliche Produkte und Prozesse übertragen?', 'Lessons Learned, Aktualisierung der FMEA nach Reklamation.', 'FMEA-Stand, Lessons Learned'),
  Q('lo1', LO, 'Sind Teile vom Rohmaterial bis zur Lieferung rückverfolgbar (Charge, Auftrag)?', 'Rückverfolgung einer gelieferten Charge durchspielen.', 'Laufkarte, ERP-Buchung, Etikett'),
  Q('lo2', LO, 'Sind Verpackung, Kennzeichnung und Termintreue für unsere Lieferungen sichergestellt?', 'Verpackungsvorschrift, Etikett, Liefertreue der letzten Monate.', 'Verpackungsvorschrift, Liefertreue-Kennzahl'),
];

// ---------- Prüfung (gleiche Regeln wie supplier_checklist_error in der Datenbank) ----------
export const CODE_RE = /^[a-z0-9_-]{1,30}$/;
export function checklistError(items: SupplierAuditItem[], before?: SupplierAuditItem[]): string | null {
  if (!items.length || items.length > CHECKLIST_MAX) return `Audit-Checkliste: 1 bis ${CHECKLIST_MAX} Fragen.`;
  for (const x of items) {
    if (!CODE_RE.test(x.code)) return `Code „${x.code}“: nur a–z, 0–9, - und _ (bis 30 Zeichen).`;
    const g = x.group.trim().length, t = x.text.trim().length;
    if (g < 1 || g > 60) return `Frage ${x.code}: Gruppe 1 bis 60 Zeichen.`;
    if (t < 5 || t > 500) return `Frage ${x.code}: Frage 5 bis 500 Zeichen.`;
    if (x.hint.length > 500) return `Frage ${x.code}: Hinweis höchstens 500 Zeichen.`;
    if (x.evidence.length > 300) return `Frage ${x.code}: Nachweis höchstens 300 Zeichen.`;
  }
  if (new Set(items.map((x) => x.code)).size !== items.length) return 'Audit-Checkliste: Code doppelt.';
  const act = items.filter((x) => x.active);
  if (!act.length) return 'Audit-Checkliste: mindestens eine aktive Frage.';
  const seen = new Set<string>();
  for (const x of act) { const k = x.text.trim().toLowerCase(); if (seen.has(k)) return `Frage doppelt: „${x.text.trim()}“.`; seen.add(k); }
  if (before) {
    const gone = before.filter((o) => !items.some((x) => x.code === o.code)).map((o) => o.code);
    if (gone.length) return `Fragen werden deaktiviert, nicht gelöscht (${gone.join(', ')}).`;
  }
  return null;
}
/** Text bereinigen; neuer Code aus der Gruppe (Kleinbuchstaben + laufende Nummer), wenn leer */
export function cleanChecklist(items: SupplierAuditItem[]): SupplierAuditItem[] {
  const used = new Set(items.map((x) => x.code).filter(Boolean));
  return items.map((x) => {
    let code = x.code;
    if (!code) {
      const base = (x.group.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '').slice(0, 2) || 'f');
      let n = 1; while (used.has(`${base}${n}`)) n++;
      code = `${base}${n}`; used.add(code);
    }
    return { code, group: x.group.trim(), text: x.text.trim(), hint: x.hint.trim(), evidence: x.evidence.trim(), active: x.active };
  });
}
export const checklistFromRow = (j: unknown): SupplierAuditItem[] | undefined => {
  const c = j && typeof j === 'object' ? (j as Record<string, unknown>).checklist : undefined;
  if (!Array.isArray(c)) return undefined;
  return c.map((x: Record<string, unknown>) => ({ code: String(x.code ?? ''), group: String(x.group ?? ''), text: String(x.text ?? ''), hint: String(x.hint ?? ''), evidence: String(x.evidence ?? ''), active: x.active !== false }));
};
export const checklistToRow = (items: SupplierAuditItem[]) => items.map((x) => ({ code: x.code, group: x.group, text: x.text, hint: x.hint, evidence: x.evidence, active: x.active }));

/** Fragen eines neuen Lieferantenaudits aus der Checkliste (Snapshot) – Bezug L<Gruppe>.<Frage> */
export function supplierAuditQuestions(items: SupplierAuditItem[]): AuditQuestion[] {
  const groups: string[] = [];
  const n: Record<string, number> = {};
  return items.filter((x) => x.active).map((x) => {
    if (!groups.includes(x.group)) groups.push(x.group);
    n[x.group] = (n[x.group] ?? 0) + 1;
    return { id: `l-${x.code}`, ref: `L${groups.indexOf(x.group) + 1}.${n[x.group]}`, chapter: x.group, text: x.text, hint: x.hint, evidence: x.evidence, areas: [] };
  });
}

// ---------- Ergebnis ----------
export const isSupplierAudit = (a: Pick<QAudit, 'kind' | 'externType'>) => a.kind === 'extern' && a.externType === 'lieferant';
/** Erfüllungsgrad in % (ganze Zahl) oder null, wenn noch nichts bewertet ist */
export function answersPct(questions: Pick<AuditQuestion, 'id'>[], answers: Record<string, Pick<AuditAnswer, 'rating'>>): number | null {
  const r = questions.map((q) => answers[q.id]?.rating).filter((x): x is 'ok' | 'vp' | 'neben' | 'haupt' => !!x && x in POINTS);
  return r.length ? Math.round((r.reduce((s, x) => s + POINTS[x], 0) * 10) / r.length) : null;
}
const norm = (t: string) => t.toLowerCase().replace(/\b(gmbh|gesmbh|ag|kg|ohg|og|ug|se|co|ltd|inc|llc|sa|srl|spa|bv|nv)\b\.?/g, ' ').replace(/[^\p{L}\p{N}]+/gu, '');
/** Gehört das Audit zum Lieferanten? Verweis; sonst Freitext-Name bzw. zusammengeführter (deaktivierter) Lieferant über Name/Alias */
export function auditOfSupplier(a: Pick<QAudit, 'supplierId' | 'body'>, x: Supplier, all: Supplier[]): boolean {
  const keys = new Set([x.name, ...x.aliases].map(norm).filter(Boolean));
  if (a.supplierId === x.id) return true;
  if (!a.supplierId) return !!a.body && keys.has(norm(a.body));
  const f = all.find((y) => y.id === a.supplierId);
  return !!f && !f.active && x.aliases.map(norm).includes(norm(f.name));
}
/** Letztes freigegebenes Lieferantenaudit bis `to`, höchstens AUDIT_VALID_YEARS Jahre alt */
export function supplierAuditResult(audits: QAudit[], x: Supplier, all: Supplier[], to: string): SupplierAuditResult | null {
  const from = `${Number(to.slice(0, 4)) - AUDIT_VALID_YEARS}${to.slice(4, 10)}`;
  const hit = audits.filter((a) => isSupplierAudit(a) && a.status === 'abgeschlossen' && a.date <= to && a.date > from && auditOfSupplier(a, x, all))
    .map((a) => ({ a, pct: answersPct(a.questions, a.answers) })).filter((y) => y.pct !== null)
    .sort((p, q) => q.a.date.localeCompare(p.a.date) || q.a.releasedAt.localeCompare(p.a.releasedAt))[0];
  return hit ? { id: hit.a.id, nr: hit.a.nr, date: hit.a.date, pct: hit.pct! } : null;
}
