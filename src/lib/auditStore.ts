// Aktionen Audits & Termine. Jede Änderung → commit() → LocalStorage + unveränderbarer Audit-Trail.
import { AUDIT_KIND_LABEL, AUDIT_STATUS_LABEL, EVENT_LABEL, FINDING_LABEL, RATING_LABEL, type AuditAnswer, type AuditEvent, type AuditFinding, type AuditKind, type AuditRating, type ExternType, type FindingKind, type Measure, type QAudit } from '../types';
import { commit, getState } from './store';
import { me } from './pruefStore';
import { processQuestions, productQuestions, systemQuestions } from './auditCatalog';
import { findingDraft, reportBlockers, score } from './auditLogic';
import { clip, sha256, uid, uuid } from './util';
import { toast } from './toast';
import { auditsCloud, background } from './cloudWrite';
import { DEFAULT_CHECKLIST, isSupplierAudit, supplierAuditQuestions } from './supplierAudit';

const year = () => new Date().getFullYear();
const pad = (n: number) => String(n).padStart(3, '0');
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const setIn = <T extends { id: string }>(arr: T[], id: string, f: (x: T) => T) => arr.map((x) => (x.id === id ? f(x) : x));
const log = (a: Pick<QAudit, 'id' | 'nr'>, text: string) => ({ entityType: 'qaudit' as const, entityId: a.id, ref: a.nr, text });
const get = (id: string) => getState().audits.find((x) => x.id === id);
const fnr = (a: QAudit) => `${a.nr}-F${String(a.findings.length + 1).padStart(2, '0')}`;

export interface NewAudit { kind: AuditKind; title: string; date: string; lead: string; team: string; auditee: string; chapters: string[];
  /** Prozess der Landkarte – beim Prozessaudit Pflicht, beim Systemaudit = Bereichsaudit (Fragen über dessen Fragen-Bereiche) */
  processId?: string | null; areas?: string[]; process?: string; productGroup?: string; article?: string; sample?: number | null; externType?: ExternType; body?: string;
  /** Lieferantenaudit (AP 3e): Lieferant aus dem Stamm – Fragen aus der Audit-Checkliste der Firma */
  supplierId?: string }

export const actA = {
  setMe(name: string) { commit((s) => ({ ...s, me: name })); },

  create(p: NewAudit): QAudit {
    const s0 = getState();
    const n = (s0.counters.qaudit ?? 0) + 1;
    const supplierAudit = p.kind === 'extern' && p.externType === 'lieferant';
    const questions = p.kind === 'system' ? systemQuestions(p.chapters, p.areas) : p.kind === 'prozess' ? processQuestions() : p.kind === 'produkt' ? productQuestions()
      : supplierAudit ? supplierAuditQuestions(s0.supplierRules?.checklist ?? DEFAULT_CHECKLIST) : (p.chapters.length ? systemQuestions(p.chapters) : []);
    const a: QAudit = {
      id: uuid(), nr: `AU-${year()}-${pad(n)}`, kind: p.kind, externType: p.externType, body: p.body, title: p.title.trim(), scope: p.process ?? p.productGroup ?? '',
      chapters: supplierAudit ? [] : p.chapters, ...(supplierAudit && p.supplierId ? { supplierId: p.supplierId } : {}), processId: p.processId ?? undefined, process: p.process, productGroup: p.productGroup, article: p.article, sample: p.sample ?? null, date: p.date, lead: p.lead.trim(), team: p.team.trim(), auditee: p.auditee.trim(),
      createdAt: new Date().toISOString(), status: 'geplant', questions, answers: {}, findings: [], summary: '', strengths: '', releasedBy: '', releasedAt: '', hash: '',
    };
    commit((s) => ({ ...s, audits: [a, ...s.audits], counters: { ...s.counters, qaudit: n } }), log(a, `${supplierAudit ? 'Lieferantenaudit' : AUDIT_KIND_LABEL[a.kind]} geplant für ${a.date} – Auditor ${a.lead}, ${questions.length} Fragen aus ${supplierAudit ? 'der Lieferanten-Checkliste' : 'dem Katalog'}${a.chapters.length ? ` (Kapitel ${a.chapters.join(', ')})` : ''}`));
    return a;
  },

  update(id: string, patch: Partial<Pick<QAudit, 'title' | 'date' | 'lead' | 'team' | 'auditee' | 'summary' | 'strengths' | 'sample' | 'article' | 'body'>>) {
    const a = get(id);
    if (!a || a.status === 'abgeschlossen') return;
    const L: Record<string, string> = { title: 'Titel', date: 'Termin', lead: 'Leitender Auditor', team: 'Auditteam', auditee: 'Auditierte / Ansprechpartner', summary: 'Zusammenfassung', strengths: 'Stärken', sample: 'Stichprobe', article: 'Artikel', body: 'Zertifizierer / Kunde' };
    const lines = (Object.keys(patch) as (keyof typeof patch)[]).filter((k) => (a[k] ?? '') !== (patch[k] ?? '')).map((k) => `${L[k]}: ${show(a[k])} → ${show(patch[k])}`);
    if (!lines.length) return;
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, ...patch })) }), lines.map((t) => log(a, t)));
  },

  /** Lieferant eines Lieferantenaudits ändern – nur solange geplant (danach fest, auch am Server) */
  setSupplier(id: string, name: string, supplierId?: string) {
    const a = get(id);
    if (!a || a.status !== 'geplant' || !isSupplierAudit(a)) return;
    const n = name.trim();
    if (n === (a.body ?? '') && (supplierId ?? '') === (a.supplierId ?? '')) return;
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => { const y: QAudit = { ...x, body: n }; if (supplierId) y.supplierId = supplierId; else delete y.supplierId; return y; }) }),
      log(a, `Lieferant: ${show(a.body)} → ${show(n)}${supplierId ? '' : ' (nicht im Lieferantenstamm)'}`));
  },

  addQuestion(id: string, ref: string, text: string) {
    const a = get(id);
    if (!a || a.status === 'abgeschlossen' || !text.trim()) return;
    const q = { id: 'x' + uid(), ref: ref.trim() || 'Zusatz', chapter: ref.split('.')[0] || 'Zusatz', text: text.trim(), hint: 'Zusatzfrage des Auditors', evidence: '', areas: [] };
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, questions: [...x.questions, q] })) }), log(a, `Zusatzfrage ${q.ref} aufgenommen: ${show(q.text)}`));
  },

  start(id: string) {
    const a = get(id);
    if (!a || a.status !== 'geplant') return;
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, status: 'durchfuehrung' })) }), log(a, `Status: ${AUDIT_STATUS_LABEL.geplant} → ${AUDIT_STATUS_LABEL.durchfuehrung}`));
    const w = auditsCloud();
    if (w) background(w.setStatus(id, 'start'));
  },

  /** Bewertung einer Frage. Abweichung/VP erzeugt automatisch einen Feststellungs-Entwurf (keine Doppelerfassung). */
  answer(id: string, qid: string, patch: Partial<AuditAnswer>) {
    const a = get(id);
    if (!a || a.status === 'abgeschlossen' || a.status === 'bericht') return;
    const q = a.questions.find((x) => x.id === qid);
    if (!q) return;
    const old: AuditAnswer = a.answers[qid] ?? { rating: '', evidence: '', note: '' };
    const next: AuditAnswer = { ...old, ...patch };
    const lines: string[] = [];
    if (patch.rating !== undefined && patch.rating !== old.rating) lines.push(`${q.ref}: Bewertung ${old.rating ? RATING_LABEL[old.rating as Exclude<AuditRating, ''>] : '(offen)'} → ${patch.rating ? RATING_LABEL[patch.rating as Exclude<AuditRating, ''>] : '(offen)'}`);
    if (patch.evidence !== undefined && patch.evidence !== old.evidence) lines.push(`${q.ref}: Nachweis ${show(patch.evidence)}`);
    if (patch.note !== undefined && patch.note !== old.note) lines.push(`${q.ref}: Notiz ${show(patch.note)}`);
    if (!lines.length) return;
    let findings = a.findings;
    const fk: FindingKind | null = next.rating === 'haupt' ? 'haupt' : next.rating === 'neben' ? 'neben' : next.rating === 'vp' ? 'vp' : null;
    const ex = findings.find((f) => f.qid === qid);
    if (fk && !ex) {
      findings = [...findings, { id: uuid(), nr: fnr(a), qid, ref: q.ref, kind: fk, text: findingDraft(q, next), cause: '', measure: '', owner: '', due: '', measureId: null, defectClass: a.kind === 'produkt' && fk !== 'vp' ? (fk === 'haupt' ? 'A' : 'B') : '', effective: '', closedAt: null }];
      lines.push(`${q.ref}: ${FINDING_LABEL[fk]} als Feststellung angelegt`);
    } else if (fk && ex && ex.kind !== fk && !ex.measureId) {
      findings = findings.map((f) => (f.id === ex.id ? { ...f, kind: fk } : f));
    } else if (!fk && ex && !ex.measureId) {
      findings = findings.filter((f) => f.id !== ex.id);
      lines.push(`${q.ref}: Feststellung ${ex.nr} entfernt (Bewertung geändert)`);
    }
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, status: x.status === 'geplant' ? 'durchfuehrung' : x.status, answers: { ...x.answers, [qid]: next }, findings })) }), lines.map((t) => log(a, t)));
  },

  addFinding(id: string, kind: FindingKind, ref: string, text: string) {
    const a = get(id);
    if (!a || a.status === 'abgeschlossen' || !text.trim()) return;
    const f: AuditFinding = { id: uuid(), nr: fnr(a), qid: null, ref: ref.trim() || '–', kind, text: text.trim(), cause: '', measure: '', owner: '', due: '', measureId: null, defectClass: '', effective: '', closedAt: null };
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, findings: [...x.findings, f] })) }), log(a, `${FINDING_LABEL[kind]} ${f.nr} (${f.ref}) erfasst: ${show(f.text)}`));
  },

  updateFinding(id: string, fid: string, patch: Partial<Pick<AuditFinding, 'text' | 'cause' | 'measure' | 'owner' | 'due' | 'kind' | 'defectClass' | 'ref'>>) {
    const a = get(id);
    const f = a?.findings.find((x) => x.id === fid);
    if (!a || !f || f.closedAt) return;
    const L: Record<string, string> = { text: 'Feststellung', cause: 'Ursache', measure: 'Maßnahme', owner: 'Verantwortlich', due: 'Frist', kind: 'Art', defectClass: 'Fehlerklasse', ref: 'Bezug' };
    const lines = (Object.keys(patch) as (keyof typeof patch)[]).filter((k) => (f[k] ?? '') !== (patch[k] ?? '')).map((k) => `${f.nr} ${L[k]}: ${show(k === 'kind' ? FINDING_LABEL[patch[k] as FindingKind] : patch[k])}`);
    if (!lines.length) return;
    const m = f.measureId ? getState().measures.find((x) => x.id === f.measureId) : undefined;
    const mp: Partial<Measure> = {};
    if (m && patch.measure?.trim()) mp.title = `${f.nr}: ${patch.measure.trim()}`;
    if (m && patch.owner?.trim()) mp.owner = patch.owner.trim();
    if (m && patch.due) mp.due = patch.due;
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, findings: setIn(x.findings, fid, (y) => ({ ...y, ...patch })) })), measures: m && Object.keys(mp).length ? setIn(s.measures, m.id, (x) => ({ ...x, ...mp })) : s.measures }), lines.map((t) => log(a, t)));
  },

  removeFinding(id: string, fid: string) {
    const a = get(id);
    const f = a?.findings.find((x) => x.id === fid);
    if (!a || !f || f.measureId || a.status === 'abgeschlossen') return;
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, findings: x.findings.filter((y) => y.id !== fid) })) }), log(a, `Feststellung ${f.nr} entfernt`));
  },

  /** Maßnahme ins Maßnahmen-Cockpit (Poka-Yoke: Text, Verantwortlicher, Frist) */
  pushMeasure(id: string, fid: string): boolean {
    const a = get(id);
    const f = a?.findings.find((x) => x.id === fid);
    if (!a || !f || f.measureId) return false;
    if (!f.measure.trim() || !f.owner.trim() || !f.due) { toast('Maßnahme, Verantwortlicher und Frist eintragen.', 'warn'); return false; }
    const m: Measure = { id: uuid(), title: `${f.nr}: ${f.measure.trim()}`, owner: f.owner.trim(), due: f.due, done: false, doneAt: null, refType: 'audit', refId: a.id, phase: 'Audit', createdAt: new Date().toISOString() };
    commit((s) => ({ ...s, measures: [...s.measures, m], audits: setIn(s.audits, id, (x) => ({ ...x, findings: setIn(x.findings, fid, (y) => ({ ...y, measureId: m.id })) })) }), log(a, `${f.nr}: Maßnahme ins Maßnahmen-Cockpit – ${show(f.measure)}, ${f.owner}, Frist ${f.due}`));
    toast('Maßnahme steht im Maßnahmen-Cockpit und in „Meine Aufgaben“ des Verantwortlichen.');
    return true;
  },

  closeFinding(id: string, fid: string, effective: string) {
    const s0 = getState();
    const a = get(id);
    const f = a?.findings.find((x) => x.id === fid);
    if (!a || !f || f.closedAt) return;
    const m = f.measureId ? s0.measures.find((x) => x.id === f.measureId) : undefined;
    if ((f.kind === 'haupt' || f.kind === 'neben') && !m?.done) { toast('Erst die Maßnahme im Cockpit erledigen – dann Wirksamkeit bestätigen.', 'warn'); return; }
    if (!effective.trim()) { toast('Bitte beschreiben, woran die Wirksamkeit erkannt wurde.', 'warn'); return; }
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, findings: setIn(x.findings, fid, (y) => ({ ...y, effective: effective.trim(), closedAt: new Date().toISOString() })) })) }), log(a, `${f.nr} geschlossen – Wirksamkeit: ${show(effective)}`));
  },

  submit(id: string): boolean {
    const a = get(id);
    if (!a || (a.status !== 'durchfuehrung' && a.status !== 'geplant')) return false;
    const b = reportBlockers(a);
    if (b.length) { toast('Bericht noch nicht vollständig: ' + b[0] + (b.length > 1 ? ` (+${b.length - 1})` : ''), 'warn'); return false; }
    // Lieferantenaudit (AP 3e): Abweichungen gehen beim Einreichen automatisch ins Maßnahmen-Cockpit
    if (isSupplierAudit(a)) {
      const ms: Measure[] = [];
      const links: Record<string, string> = {};
      a.findings.filter((f) => (f.kind === 'haupt' || f.kind === 'neben') && !f.measureId).forEach((f) => {
        const m: Measure = { id: uuid(), title: `${f.nr}: ${f.measure.trim()}`, owner: f.owner.trim(), due: f.due, done: false, doneAt: null, refType: 'audit', refId: a.id, phase: 'Audit', createdAt: new Date().toISOString() };
        ms.push(m); links[f.id] = m.id;
      });
      if (ms.length) {
        commit((s) => ({ ...s, measures: [...s.measures, ...ms], audits: setIn(s.audits, id, (x) => ({ ...x, findings: x.findings.map((y) => (links[y.id] ? { ...y, measureId: links[y.id] } : y)) })) }),
          ms.map((m) => log(a, `${m.title.split(':')[0]}: Maßnahme automatisch ins Maßnahmen-Cockpit – ${show(m.title.slice(m.title.indexOf(':') + 2))}, ${m.owner}, Frist ${m.due}`)));
      }
    }
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, status: 'bericht' })) }), log(a, `Status: ${AUDIT_STATUS_LABEL[a.status]} → ${AUDIT_STATUS_LABEL.bericht} (Bericht zur Freigabe eingereicht)`));
    const w = auditsCloud();
    if (w) background(w.setStatus(id, 'submit'));
    return true;
  },

  back(id: string, reason: string) {
    const a = get(id);
    if (!a || a.status !== 'bericht' || !reason.trim()) return;
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, status: 'durchfuehrung' })) }), log(a, `Bericht zurück an Auditor – ${show(reason)}`));
    const w = auditsCloud();
    if (w) background(w.setStatus(id, 'back', reason.trim()));
  },

  release(id: string) {
    const s0 = getState();
    const a = get(id);
    if (!a || a.status !== 'bericht' || s0.role !== 'leitung') return;
    const sc = score(a);
    const releasedAt = new Date().toISOString();
    const releasedBy = me();
    const content = { nr: a.nr, kind: a.kind, date: a.date, lead: a.lead, questions: a.questions.map((q) => [q.ref, q.text]), answers: a.answers, findings: a.findings.map((f) => [f.nr, f.kind, f.text, f.measure, f.owner, f.due]), summary: a.summary };
    const hash = sha256(JSON.stringify({ ...content, releasedAt, releasedBy }));
    // Supabase: Inhalt ohne Zeit und Name an den Server – der hängt releasedAt/releasedBy an und rechnet dasselbe Siegel
    const w = auditsCloud();
    if (w) background(w.release(id, JSON.stringify(content), `Erfüllungsgrad ${sc.pct ?? '–'} %, ${sc.haupt} Haupt-, ${sc.neben} Nebenabweichungen, ${sc.vp} Verbesserungspotenziale`));
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, status: 'abgeschlossen', releasedAt, releasedBy, hash })) }),
      log(a, `FREIGEGEBEN durch ${releasedBy} – Erfüllungsgrad ${sc.pct ?? '–'} %, ${sc.haupt} Haupt-, ${sc.neben} Nebenabweichungen, ${sc.vp} Verbesserungspotenziale · SHA-256 ${hash.slice(0, 16)}…`));
  },

  // ---------- Termine ----------
  addEvent(e: Omit<AuditEvent, 'id' | 'done'>) {
    const rec: AuditEvent = { ...e, id: uuid(), done: false };
    commit((s) => ({ ...s, auditEvents: [...s.auditEvents, rec] }), { entityType: 'qaudit', entityId: 'termine', ref: 'Termine', text: `Termin angelegt: ${EVENT_LABEL[rec.type]} – ${show(rec.title)} am ${rec.date}${rec.owner ? `, verantwortlich ${rec.owner}` : ''}` });
  },
  toggleEvent(eid: string) {
    const e = getState().auditEvents.find((x) => x.id === eid);
    if (!e) return;
    commit((s) => ({ ...s, auditEvents: setIn(s.auditEvents, eid, (x) => ({ ...x, done: !x.done })) }), { entityType: 'qaudit', entityId: 'termine', ref: 'Termine', text: `Termin ${show(e.title)} ${e.done ? 'wieder offen' : 'erledigt'}` });
  },
  updateEvent(eid: string, patch: Partial<Pick<AuditEvent, 'date' | 'owner' | 'note' | 'title'>>) {
    const e = getState().auditEvents.find((x) => x.id === eid);
    if (!e) return;
    const lines = (Object.keys(patch) as (keyof typeof patch)[]).filter((k) => e[k] !== patch[k]).map((k) => `Termin ${show(e.title)}: ${k === 'date' ? 'Datum' : k === 'owner' ? 'Verantwortlich' : k === 'note' ? 'Notiz' : 'Titel'} ${show(e[k])} → ${show(patch[k])}`);
    if (!lines.length) return;
    commit((s) => ({ ...s, auditEvents: setIn(s.auditEvents, eid, (x) => ({ ...x, ...patch })) }), lines.map((text) => ({ entityType: 'qaudit' as const, entityId: 'termine', ref: 'Termine', text })));
  },
};

