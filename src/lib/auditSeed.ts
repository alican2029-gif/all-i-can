// Beispieldaten Audits über drei Jahre (fiktiv): Systemaudits nach Kapiteln, Prozess- und Produktaudits, externe Audits, Termine.
import type { AppState, AuditAnswer, AuditEvent, AuditFinding, Measure, QAudit } from '../types';
import { processQuestions, productQuestions, systemQuestions } from './auditCatalog';
import { sha256 } from './util';

const Y = new Date().getFullYear();
const d = (y: number, m: number, day: number) => `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const rel = (days: number) => { const x = new Date(); x.setDate(x.getDate() + days); return d(x.getFullYear(), x.getMonth() + 1, x.getDate()); };

type Mark = Record<string, { r: AuditAnswer['rating']; e?: string; n?: string }>;
let fseq = 0;
function audit(id: string, n: number, y: number, p: Partial<QAudit> & Pick<QAudit, 'kind' | 'title'>, marks: Mark = {}, rateAll = true, findings: Partial<AuditFinding>[] = []): QAudit {
  const questions = p.questions ?? (p.kind === 'system' ? systemQuestions(p.chapters ?? []) : p.kind === 'prozess' ? processQuestions() : p.kind === 'produkt' ? productQuestions() : []);
  const answers: Record<string, AuditAnswer> = {};
  questions.forEach((q) => {
    const m = marks[q.ref];
    if (m) answers[q.id] = { rating: m.r, evidence: m.e ?? '', note: m.n ?? '' };
    else if (rateAll) answers[q.id] = { rating: 'ok', evidence: q.evidence, note: '' };
  });
  const nr = `AU-${y}-${String(n).padStart(3, '0')}`;
  const fs: AuditFinding[] = findings.map((f, i) => {
    const q = questions.find((x) => x.ref === f.ref);
    fseq++;
    return { id: `af${fseq}`, nr: `${nr}-F${String(i + 1).padStart(2, '0')}`, qid: q?.id ?? null, ref: f.ref ?? '–', kind: f.kind ?? 'neben', text: f.text ?? '', cause: f.cause ?? '', measure: f.measure ?? '', owner: f.owner ?? '', due: f.due ?? '', measureId: f.measureId ?? null, defectClass: f.defectClass ?? '', effective: f.effective ?? '', closedAt: f.closedAt ?? null };
  });
  const base: QAudit = {
    id, nr, kind: p.kind, externType: p.externType, body: p.body, title: p.title, scope: p.scope ?? '', chapters: p.chapters ?? [], ...(p.kind === 'prozess' ? { processId: p.processId ?? null } : {}), process: p.process, productGroup: p.productGroup, article: p.article, sample: p.sample ?? null,
    date: p.date ?? d(y, 5, 1), lead: p.lead ?? 'A. Beispiel (QS)', team: p.team ?? '', auditee: p.auditee ?? '', createdAt: `${p.date ?? d(y, 5, 1)}T08:00:00.000Z`, status: p.status ?? 'abgeschlossen',
    questions, answers, findings: fs, summary: p.summary ?? '', strengths: p.strengths ?? '', releasedBy: '', releasedAt: '', hash: '',
  };
  if (base.status === 'abgeschlossen') { base.releasedBy = 'QM-Leitung'; base.releasedAt = `${base.date}T15:00:00.000Z`; base.hash = sha256(JSON.stringify([base.nr, base.answers, base.findings])); }
  return base;
}
const m = (id: string, refId: string, title: string, owner: string, due: string, done: boolean): Measure => ({ id, title, owner, due, done, doneAt: done ? due : null, refType: 'audit', refId, phase: 'Audit', createdAt: `${due}T08:00:00.000Z` });

export function seedAudits(): { audits: QAudit[]; measures: Measure[]; events: AuditEvent[] } {
  fseq = 0;
  const audits: QAudit[] = [
    // --- vor zwei Jahren ---
    audit('qa1', 1, Y - 2, { kind: 'system', title: 'Systemaudit Kontext, Führung, Planung', chapters: ['4', '5', '6'], date: d(Y - 2, 3, 12), auditee: 'Geschäftsleitung, QM', summary: 'System grundsätzlich wirksam, Ziele auf Bereichsebene ausbaufähig.' }, { '6.2': { r: 'vp', e: 'Zielmatrix 2 Bereiche ohne Kennzahl' } }, true,
      [{ ref: '6.2', kind: 'vp', text: 'Verbesserungspotenzial zu 6.2: Bereichsziele für Stanzerei und Montage ohne messbare Kennzahl.', measure: 'Bereichsziele mit Kennzahl ergänzen', owner: 'A. Beispiel (QS)', due: d(Y - 2, 6, 30), closedAt: `${d(Y - 2, 7, 5)}T09:00:00.000Z`, effective: 'Ziele im Board sichtbar' }]),
    audit('qa2', 2, Y - 2, { kind: 'system', title: 'Systemaudit Unterstützung', chapters: ['7'], date: d(Y - 2, 9, 20), auditee: 'Personal, Instandhaltung, QS' }),
    audit('qa3', 3, Y - 2, { kind: 'prozess', title: 'Prozessaudit Montage Getriebe', processId: 'mp-k5', process: 'Montage', scope: 'Montage', date: d(Y - 2, 6, 8), auditee: 'A. Exempel (Montage)', summary: 'Montageprozess stabil.' }),
    audit('qa4', 4, Y - 2, { kind: 'prozess', title: 'Prozessaudit Stanzerei', processId: 'mp-k3', process: 'Stanzerei', scope: 'Stanzerei', date: d(Y - 2, 10, 14), auditee: 'R. Fiktiv (Stanzerei)' }, { P8: { r: 'neben', e: 'Werkzeugwechsel 14.10. ohne Erstteilprotokoll' } }, true,
      [{ ref: 'P8', kind: 'neben', text: 'Nebenabweichung zu P8: Nach Werkzeugwechsel an Presse P3 keine dokumentierte Erstteilfreigabe.', cause: 'Formular am Arbeitsplatz nicht vorhanden', measure: 'Erstteilprotokoll an jeder Presse aushängen, Werker unterweisen', owner: 'R. Fiktiv (Stanzerei)', due: d(Y - 2, 11, 30), measureId: 'mqa4', closedAt: `${d(Y - 1, 1, 15)}T09:00:00.000Z`, effective: 'Stichprobe 10 Wechsel – alle dokumentiert' }]),
    // --- Vorjahr ---
    audit('qa5', 1, Y - 1, { kind: 'system', title: 'Systemaudit Betrieb (Vertrieb bis Versand)', chapters: ['8.1', '8.2', '8.4', '8.5', '8.6', '8.7'], date: d(Y - 1, 4, 16), auditee: 'Vertrieb, Einkauf, Produktion, Versand', summary: 'Rückverfolgbarkeit im Versand lückenhaft, sonst gut.' },
      { '8.5.2': { r: 'neben', e: 'Lieferung 4711: Charge im Lieferschein fehlt' }, '8.4.3': { r: 'vp' } }, true,
      [{ ref: '8.5.2', kind: 'neben', text: 'Nebenabweichung zu 8.5.2: Für Lieferung 4711 war die Materialcharge nicht rückverfolgbar (Lieferschein ohne Charge).', cause: 'Etikett ohne Chargenfeld', measure: 'Versandetikett um Chargenfeld erweitern', owner: 'D. Demo (Versand)', due: d(Y - 1, 6, 30), measureId: 'mqa5', closedAt: `${d(Y - 1, 7, 10)}T09:00:00.000Z`, effective: 'Rückverfolgung 5 Lieferungen erfolgreich' },
        { ref: '8.4.3', kind: 'vp', text: 'Verbesserungspotenzial zu 8.4.3: Zeichnungsindex in Bestellungen nicht immer angegeben.', closedAt: `${d(Y - 1, 9, 1)}T09:00:00.000Z`, effective: 'ERP-Feld Pflicht' }]),
    audit('qa6', 2, Y - 1, { kind: 'system', title: 'Systemaudit Bewertung der Leistung', chapters: ['9'], date: d(Y - 1, 10, 7), auditee: 'QM, Geschäftsleitung' }),
    audit('qa7', 3, Y - 1, { kind: 'prozess', title: 'Prozessaudit Beschichtung', processId: 'mp-k4', process: 'Beschichtung / Lackierung', scope: 'Beschichtung / Lackierung', date: d(Y - 1, 5, 22), auditee: 'L. Test (Beschichtung)' }),
    audit('qa8', 4, Y - 1, { kind: 'prozess', title: 'Prozessaudit Wareneingang', processId: 'mp-u1', process: 'Wareneingang', scope: 'Wareneingang', date: d(Y - 1, 9, 9), auditee: 'M. Probe (Wareneingang)' }),
    audit('qa9', 5, Y - 1, { kind: 'produkt', title: 'Produktaudit Getriebegehäuse', productGroup: 'GG', scope: 'GG', article: 'Getriebegehäuse GG-200', sample: 5, date: d(Y - 1, 11, 18), auditee: 'Endkontrolle' }, { PA3: { r: 'neben', e: '1 von 5 Gehäusen mit Kratzer 8 mm' } }, true,
      [{ ref: 'PA3', kind: 'neben', defectClass: 'B', text: 'Nebenabweichung zu PA3: 1 von 5 Gehäusen mit Kratzer am Deckel (8 mm, Sichtseite).', measure: 'Zwischenlage beim Stapeln einführen', owner: 'A. Exempel (Montage)', due: d(Y - 1, 12, 20), measureId: 'mqa9', closedAt: `${d(Y, 1, 20)}T09:00:00.000Z`, effective: 'Folgeaudit ohne Kratzer' }]),
    audit('qa10', 6, Y - 1, { kind: 'extern', externType: 'ueberwachung', body: 'Zertifizierungsstelle (Demo)', title: '2. Überwachungsaudit ISO 9001:2015', chapters: [], date: d(Y - 1, 3, 25), lead: 'Externer Auditor', auditee: 'Gesamtes Unternehmen', summary: 'Keine Hauptabweichung, Zertifikat bestätigt.' }, {}, false,
      [{ ref: '7.1.5', kind: 'neben', text: 'Nebenabweichung (extern) zu 7.1.5: Zwei Messschieber in der Stanzerei mit abgelaufenem Kalibrierdatum.', cause: 'Kalibrierintervall nicht im Prüfmittelsystem hinterlegt', measure: 'Prüfmittelüberwachung mit Erinnerung einführen', owner: 'A. Beispiel (QS)', due: d(Y - 1, 5, 15), measureId: 'mqa10', closedAt: `${d(Y - 1, 6, 1)}T09:00:00.000Z`, effective: 'Alle Prüfmittel im Termin' }]),
    // --- laufendes Jahr ---
    audit('qa11', 1, Y, { kind: 'system', title: 'Systemaudit Verbesserung & Dokumentation', chapters: ['10', '7.5'], date: d(Y, 3, 18), auditee: 'QM, Produktion', summary: 'Korrekturmaßnahmen werden konsequent verfolgt; Dokumentenlenkung am Arbeitsplatz mit Lücken.' },
      { '7.5': { r: 'neben', e: 'Montage Linie 2: Arbeitsanweisung Index B ausgehängt, gültig ist Index C' } }, true,
      [{ ref: '7.5', kind: 'neben', text: 'Nebenabweichung zu 7.5: An Montage Linie 2 hing Arbeitsanweisung AA-M-12 Index B aus, gültig ist Index C.', cause: 'Austausch bei Änderung nicht geregelt', measure: 'Aushang-Liste je Arbeitsplatz, Austausch mit Unterschrift bei jeder Freigabe', owner: 'A. Exempel (Montage)', due: rel(-6), measureId: 'mqa11' }]),
    audit('qa12', 2, Y, { kind: 'prozess', title: 'Prozessaudit Montage Getriebe', processId: 'mp-k5', process: 'Montage', scope: 'Montage', date: rel(-2), auditee: 'A. Exempel (Montage)', status: 'durchfuehrung', team: 'M. Muster (Technik)' },
      { P1: { r: 'ok' }, P2: { r: 'ok' }, P3: { r: 'vp', n: 'Kennzahl Nacharbeit nicht am Board' }, P4: { r: 'neben', e: 'Zwei neue MA ohne Einschulung Drehmomentschrauber', n: 'siehe Shopfloor OP-006' } }, false,
      [{ ref: 'P3', kind: 'vp', text: 'Verbesserungspotenzial zu P3 – Nacharbeitsquote der Linie 2 wird erfasst, hängt aber nicht am Board.' },
        { ref: 'P4', kind: 'neben', text: 'Nebenabweichung zu P4 – Zwei neue Mitarbeiter verschrauben Gehäusedeckel ohne dokumentierte Einschulung am Drehmomentschrauber (Qualifikationsmatrix nicht aktualisiert).' }]),
    audit('qa13', 3, Y, { kind: 'produkt', title: 'Produktaudit Querlenker', productGroup: 'QL', scope: 'QL', article: 'Querlenker QL-4', sample: 5, date: rel(9), auditee: 'Endkontrolle', status: 'geplant' }, {}, false),
    audit('qa14', 4, Y, { kind: 'system', title: 'Systemaudit Neuerungen ISO 9001:2026 (Vorbereitung Umstellung)', chapters: ['4.1', '4.2', '5.1.1', '5.2', '5.3', '6.1.2', '6.1.3', '6.3', '7.1.4', '7.1.6', '7.3', '8.2.1', '9.3'], date: rel(16), auditee: 'Geschäftsleitung, QM, Personal', status: 'geplant', lead: 'A. Beispiel (QS)', team: 'K. Vorlage (Einkauf)' }, {}, false),
  ];
  const measures = [
    m('mqa4', 'qa4', `AU-${Y - 2}-004-F01: Erstteilprotokoll an jeder Presse aushängen, Werker unterweisen`, 'R. Fiktiv (Stanzerei)', d(Y - 2, 11, 30), true),
    m('mqa5', 'qa5', `AU-${Y - 1}-001-F01: Versandetikett um Chargenfeld erweitern`, 'D. Demo (Versand)', d(Y - 1, 6, 30), true),
    m('mqa9', 'qa9', `AU-${Y - 1}-005-F01: Zwischenlage beim Stapeln einführen`, 'A. Exempel (Montage)', d(Y - 1, 12, 20), true),
    m('mqa10', 'qa10', `AU-${Y - 1}-006-F01: Prüfmittelüberwachung mit Erinnerung einführen`, 'A. Beispiel (QS)', d(Y - 1, 5, 15), true),
    m('mqa11', 'qa11', `AU-${Y}-001-F01: Aushang-Liste je Arbeitsplatz, Austausch mit Unterschrift bei jeder Freigabe`, 'A. Exempel (Montage)', rel(-6), false),
  ];
  const ev = (id: string, type: AuditEvent['type'], title: string, date: string, owner: string, note = '', done = false, reportId: string | null = null): AuditEvent => ({ id, type, title, date, owner, note, reportId, auditId: null, done });
  const events: AuditEvent[] = [
    ev('ae1', 'rezertifizierung', 'Rezertifizierungsaudit inkl. Umstellung auf ISO 9001:2026', d(Y + 1, 3, 10), 'A. Beispiel (QS)', 'Zertifikat gültig bis 30.04. – Auditplan von der Zertifizierungsstelle ca. 4 Wochen vorher anfordern. Umstellung im Rezertifizierungsaudit spart ein eigenes Umstellungsaudit.'),
    ev('ae2', 'umstellung', 'Ende Übergangsfrist ISO 9001:2015-Zertifikate', '2029-09-30', 'A. Beispiel (QS)', 'Laut Zertifizierungsstellen (DQS) voraussichtlich 30.09.2029, verbindlich nach Vorgabe Global ACI (vormals IAF).'),
    ev('ae3', 'kundenaudit', 'Kundenaudit Automobil Muster AG (Prozess Montage + Reklamationsmanagement)', rel(24), 'A. Beispiel (QS)', 'Schwerpunkt 8D-Abwicklung Gehäusekratzer.'),
    ev('ae4', 'reklamation', 'Reklamation Anlagenbau Muster: 8D-Zwischenbericht D1–D4 an Kunden', rel(3), 'A. Beispiel (QS)', 'Kundenfrist laut Reklamationsschreiben.', false, 'r1'),
    ev('ae5', 'reklamation', 'Reklamation Werkzeugbau Muster AG: Abschlussbericht D8 an Kunden', rel(-1), 'M. Muster (Technik)', 'Frist überschritten – Kunde informieren!'),
    ev('ae6', 'managementreview', 'Managementbewertung inkl. Qualitätskultur und Risiken/Chancen (ISO 9001:2026)', d(Y, 12, 16), 'A. Beispiel (QS)'),
    ev('ae7', 'ueberwachung', '2. Überwachungsaudit ISO 9001:2015', d(Y - 1, 3, 25), 'A. Beispiel (QS)', '', true),
  ];
  return { audits, measures, events };
}

export function withAudit(s: AppState): AppState {
  if (Array.isArray(s.audits)) return { ...s, auditEvents: s.auditEvents ?? [] };
  const { audits, measures, events } = seedAudits();
  return { ...s, audits, auditEvents: events, measures: [...s.measures, ...measures.filter((x) => !s.measures.some((y) => y.id === x.id))], counters: { ...s.counters, qaudit: s.counters.qaudit ?? 4 } };
}
