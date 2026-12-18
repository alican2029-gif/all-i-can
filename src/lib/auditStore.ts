// Aktionen Audits & Termine. Jede Änderung → commit() → LocalStorage + unveränderbarer Audit-Trail.
import { AUDIT_EXEC_LABEL, AUDIT_KIND_LABEL, AUDIT_STATUS_LABEL, AUDIT_TEAM_ROLE_LABEL, EVENT_LABEL, FINDING_LABEL, RATING_LABEL, type AuditAnswer, type AuditEvent, type AuditException, type AuditExec, type AuditExecMode, type AuditFinding, type AuditKind, type AuditRating, type AuditTeamMember, type AuditTeamRole, type ExternType, type FindingKind, type Measure, type QAudit } from '../types';
import { allDepartments } from './masterData';
import { activeMembers, conflictText, conflictsFor, exceptionGate, personKey, safeHttpLink, sealExtras, startBlockers, submitBlockers, teamRows, validException, type TeamCtx } from './auditTeamLogic';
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
/** Stammdaten für die Unabhängigkeitsprüfung (gleiche Quellen wie am Server: Konten, Mitarbeitende, Rollen, Einheiten, Abteilungen, Prozesse) */
export const teamCtx = (s = getState()): TeamCtx => ({ users: s.users ?? [], employees: s.employees ?? [], orgRoles: s.orgRoles ?? [], orgUnits: s.orgUnits ?? [], departments: allDepartments(s), mapProcesses: s.mapProcesses ?? [] });
export const gateCtx = () => { const s = getState(); return { canApprove: s.role === 'leitung', me: me(), users: s.users ?? [] }; };
export const exceptionOf = (reason: string, person: string, scopeConflicts: ReturnType<typeof conflictsFor>, gate: { self: boolean }): AuditException => ({ reason: reason.trim(), by: me(), at: new Date().toISOString(), self: gate.self, conflicts: scopeConflicts });
const warn = (t: string) => { toast(t, 'warn'); };
const fnr = (a: QAudit) => `${a.nr}-F${String(a.findings.length + 1).padStart(2, '0')}`;

export interface NewAudit { kind: AuditKind; title: string; date: string; lead: string; team: string; auditee: string; chapters: string[];
  /** Prozess der Landkarte – beim Prozessaudit Pflicht, beim Systemaudit = Bereichsaudit (Fragen über dessen Fragen-Bereiche) */
  processId?: string | null; areas?: string[]; process?: string; productGroup?: string; article?: string; sample?: number | null; externType?: ExternType; body?: string;
  /** Lieferantenaudit (AP 3e): Lieferant aus dem Stamm – Fragen aus der Audit-Checkliste der Firma */
  supplierId?: string;
  /** Paket 2.4a: Durchführungsart und Ausnahme der Leitung (nur mit Freigabe-Recht) */
  exec?: { mode: AuditExecMode; location: string; link: string; confChecked: boolean }; leadExceptionReason?: string;
  /** Paket 2.4b: letzter Tag eines mehrtägigen Audits */
  endDate?: string }

export const actA = {
  setMe(name: string) { commit((s) => ({ ...s, me: name })); },

  create(p: NewAudit): QAudit | null {
    const s0 = getState();
    // Unabhängigkeit der Leitung (Paket 2.4a): harte Sperre, Ausnahme nur mit Freigabe-Recht, Begründung und Vier-Augen
    const conf = conflictsFor(p.lead, { processId: p.processId ?? undefined, auditee: p.auditee }, teamCtx(s0));
    let leadException: AuditException | undefined;
    if (conf.length || p.leadExceptionReason?.trim()) {
      if (!p.leadExceptionReason?.trim()) { warn(`Interessenkonflikt der Leitung (${conflictText(conf)}) – andere Person wählen oder Ausnahme durch eine Person mit Freigabe-Recht.`); return null; }
      const g = exceptionGate(p.leadExceptionReason, p.lead, gateCtx());
      if (!g.ok) { warn(g.error); return null; }
      leadException = exceptionOf(p.leadExceptionReason, p.lead, conf, g);
    }
    const execMode = p.exec?.mode;
    if (p.exec && (execMode === 'remote' || execMode === 'hybrid') && p.exec.link.trim() && !safeHttpLink(p.exec.link)) { warn('Link bitte mit https:// oder http:// angeben.'); return null; }
    const n = (s0.counters.qaudit ?? 0) + 1;
    const supplierAudit = p.kind === 'extern' && p.externType === 'lieferant';
    const questions = p.kind === 'system' ? systemQuestions(p.chapters, p.areas) : p.kind === 'prozess' ? processQuestions() : p.kind === 'produkt' ? productQuestions()
      : supplierAudit ? supplierAuditQuestions(s0.supplierRules?.checklist ?? DEFAULT_CHECKLIST) : (p.chapters.length ? systemQuestions(p.chapters) : []);
    const a: QAudit = {
      id: uuid(), nr: `AU-${year()}-${pad(n)}`, kind: p.kind, externType: p.externType, body: p.body, title: p.title.trim(), scope: p.process ?? p.productGroup ?? '',
      chapters: supplierAudit ? [] : p.chapters, ...(supplierAudit && p.supplierId ? { supplierId: p.supplierId } : {}), processId: p.processId ?? undefined, process: p.process, productGroup: p.productGroup, article: p.article, sample: p.sample ?? null, date: p.date, lead: p.lead.trim(), team: p.team.trim(), auditee: p.auditee.trim(),
      createdAt: new Date().toISOString(), status: 'geplant', questions, answers: {}, findings: [], summary: '', strengths: '', releasedBy: '', releasedAt: '', hash: '',
      teamRules: true, teamMembers: [], ...(leadException ? { leadException } : {}), ...(p.endDate && p.endDate > p.date ? { endDate: p.endDate } : {}),
      ...(p.exec ? { exec: { mode: p.exec.mode, location: p.exec.mode === 'remote' ? '' : p.exec.location.trim(), link: p.exec.mode === 'vor_ort' ? '' : p.exec.link.trim(), confChecked: p.exec.mode !== 'vor_ort' && p.exec.confChecked, confBy: p.exec.mode !== 'vor_ort' && p.exec.confChecked ? me() : '', confAt: p.exec.mode !== 'vor_ort' && p.exec.confChecked ? new Date().toISOString() : '' } } : {}),
    };
    commit((s) => ({ ...s, audits: [a, ...s.audits], counters: { ...s.counters, qaudit: n } }), log(a, `${supplierAudit ? 'Lieferantenaudit' : AUDIT_KIND_LABEL[a.kind]} geplant für ${a.date} – Auditor ${a.lead}, ${questions.length} Fragen aus ${supplierAudit ? 'der Lieferanten-Checkliste' : 'dem Katalog'}${a.chapters.length ? ` (Kapitel ${a.chapters.join(', ')})` : ''}`));
    return a;
  },

  update(id: string, patch: Partial<Pick<QAudit, 'title' | 'date' | 'lead' | 'team' | 'auditee' | 'summary' | 'strengths' | 'sample' | 'article' | 'body' | 'endDate'>>) {
    const a = get(id);
    if (!a || a.status === 'abgeschlossen') return;
    // Paket 2.4b: Ende eines mehrtägigen Audits – nicht vor dem Beginn, ab „Bericht“ gesperrt (wie am Server)
    if (patch.endDate !== undefined) {
      if (patch.endDate && patch.endDate < (patch.date ?? a.date)) { warn('Das Ende liegt vor dem Beginn.'); return; }
      if (a.status === 'bericht' && (patch.endDate || '') !== (a.endDate ?? '')) { warn('Der Bericht ist eingereicht – das Ende ist gesperrt (Bericht zuerst zurückgeben).'); return; }
    }
    if (patch.date !== undefined && patch.endDate === undefined && a.endDate && patch.date > a.endDate) { warn('Der Beginn liegt hinter dem Ende – zuerst das Ende ändern.'); return; }
    const L: Record<string, string> = { title: 'Titel', date: 'Termin', lead: 'Leitender Auditor', team: 'Auditteam', auditee: 'Auditierte / Ansprechpartner', summary: 'Zusammenfassung', strengths: 'Stärken', sample: 'Stichprobe', article: 'Artikel', body: 'Zertifizierer / Kunde', endDate: 'Ende' };
    const lines = (Object.keys(patch) as (keyof typeof patch)[]).filter((k) => (a[k] ?? '') !== (patch[k] ?? '')).map((k) => `${L[k]}: ${show(a[k])} → ${show(patch[k])}`);
    if (!lines.length) return;
    const ctx = teamCtx();
    // Ab „Bericht“ sind Leitung und Freitext-Team gesperrt (Bericht zuerst zurückgeben) – wie am Server
    if (a.status === 'bericht' && ('lead' in patch || 'team' in patch) && (patch.lead ?? a.lead) + (patch.team ?? a.team) !== a.lead + a.team) { warn('Der Bericht ist eingereicht – Auditteam und Leitung sind gesperrt (Bericht zuerst zurückgeben).'); return; }
    let next: Partial<QAudit> = { ...patch };
    const leadChanged = patch.lead !== undefined && patch.lead !== a.lead;
    if (leadChanged) {
      const c = conflictsFor(patch.lead!, { processId: a.processId, auditee: patch.auditee ?? a.auditee, findings: a.findings }, ctx);
      if (c.length) { warn(`Interessenkonflikt der Leitung (${conflictText(c)}) – Person wählen, die nicht aus dem Bereich kommt, oder eine Person mit Freigabe-Recht trägt eine Ausnahme ein.`); return; }
      if (personKey(patch.lead!) && activeMembers(a).some((m) => personKey(m.person) === personKey(patch.lead!))) { warn('Diese Person ist schon im Auditteam eingetragen – dort zuerst entfernen.'); return; }
      next = { ...next, leadException: undefined };
    }
    // Neue Audits: Änderung der Auditierten prüft das Team neu
    if (patch.auditee !== undefined && patch.auditee !== a.auditee && a.teamRules !== false) {
      const bad = teamRows({ ...a, auditee: patch.auditee }, ctx).filter((r) => r.role !== 'lead' && r.status === 'konflikt');
      if (bad.length) { warn(`${bad[0].person} wäre dann Auditierte/r (${conflictText(bad[0].conflicts)}) – erst aus dem Team nehmen oder Ausnahme eintragen.`); return; }
    }
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => { const y = { ...x, ...next } as QAudit; if (!y.leadException) delete y.leadException; return y; }) }), lines.map((t) => log(a, t)));
  },

  // ---------- Auditteam, Ausnahme, Durchführungsart (Paket 2.4a) ----------
  /** Person mit Rolle ins Team (Konflikt: Sperre, außer Betreuer; Ausnahme nur mit Freigabe-Recht und Begründung) */
  addMember(id: string, person: string, role: AuditTeamRole, exceptionReason = ''): boolean {
    const a = get(id);
    const name = person.trim();
    if (!a || !name) return false;
    if (a.status === 'bericht' || a.status === 'abgeschlossen') { warn('Das Auditteam ist ab dem eingereichten Bericht gesperrt (Bericht zuerst zurückgeben).'); return false; }
    if (personKey(name) === personKey(a.lead)) { warn('Diese Person ist schon Leitender Auditor.'); return false; }
    if (activeMembers(a).some((m) => personKey(m.person) === personKey(name))) { warn('Diese Person hat in diesem Audit schon eine Rolle.'); return false; }
    const c = role === 'betreuer' ? [] : conflictsFor(name, { processId: a.processId, auditee: a.auditee, findings: a.findings }, teamCtx());
    let exception: AuditException | undefined;
    if (exceptionReason.trim()) {
      const g = exceptionGate(exceptionReason, name, gateCtx());
      if (!g.ok) { warn(g.error); return false; }
      exception = exceptionOf(exceptionReason, name, c, g);
    } else if (c.length) { warn(`Interessenkonflikt (${conflictText(c)}): ${name} darf in dieser Rolle nicht prüfen – andere Person wählen oder Ausnahme durch eine Person mit Freigabe-Recht.`); return false; }
    const m: AuditTeamMember = { id: uuid(), person: name, role, ...(exception ? { exception } : {}) };
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, teamMembers: [...(x.teamMembers ?? []), m] })) }), log(a, `Auditteam: ${name} als ${AUDIT_TEAM_ROLE_LABEL[role]} aufgenommen${exception ? ` – ${exception.self ? 'Selbst-Ausnahme' : 'Ausnahme'}: ${show(exception.reason)}` : ''}`));
    return true;
  },
  setMemberRole(id: string, mid: string, role: AuditTeamRole): boolean {
    const a = get(id);
    const m = a?.teamMembers?.find((x) => x.id === mid && !x.removed);
    if (!a || !m || m.role === role) return false;
    if (a.status === 'bericht' || a.status === 'abgeschlossen') { warn('Das Auditteam ist ab dem eingereichten Bericht gesperrt (Bericht zuerst zurückgeben).'); return false; }
    const c = role === 'betreuer' ? [] : conflictsFor(m.person, { processId: a.processId, auditee: a.auditee, findings: a.findings }, teamCtx());
    if (c.length && !validException(m.exception)) { warn(`Interessenkonflikt (${conflictText(c)}): ${m.person} darf in dieser Rolle nicht prüfen – Ausnahme durch eine Person mit Freigabe-Recht oder Rolle „Betreuer“.`); return false; }
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, teamMembers: setIn(x.teamMembers ?? [], mid, (y) => ({ ...y, role })) })) }), log(a, `Auditteam: ${m.person} ${AUDIT_TEAM_ROLE_LABEL[m.role]} → ${AUDIT_TEAM_ROLE_LABEL[role]}`));
    return true;
  },
  /** Entfernen = Soft-Unlink: bleibt in der Historie sichtbar */
  removeMember(id: string, mid: string) {
    const a = get(id);
    const m = a?.teamMembers?.find((x) => x.id === mid && !x.removed);
    if (!a || !m) return;
    if (a.status === 'bericht' || a.status === 'abgeschlossen') { warn('Das Auditteam ist ab dem eingereichten Bericht gesperrt (Bericht zuerst zurückgeben).'); return; }
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, teamMembers: setIn(x.teamMembers ?? [], mid, (y) => ({ ...y, removed: true, removedAt: new Date().toISOString(), removedBy: me() })) })) }), log(a, `Auditteam: ${m.person} (${AUDIT_TEAM_ROLE_LABEL[m.role]}) entfernt`));
  },
  /** Ausnahme von der Unabhängigkeit für die Leitung ('lead') oder ein Mitglied (nur mit Freigabe-Recht, Begründung ≥ 15 Zeichen, Vier-Augen); leere Begründung hebt sie auf */
  setException(id: string, who: 'lead' | string, reason: string): boolean {
    const a = get(id);
    if (!a || a.status === 'bericht' || a.status === 'abgeschlossen') { if (a) warn('Ab dem eingereichten Bericht gesperrt (Bericht zuerst zurückgeben).'); return false; }
    const m = who === 'lead' ? undefined : a.teamMembers?.find((x) => x.id === who && !x.removed);
    const person = who === 'lead' ? a.lead : m?.person;
    if (!person) return false;
    const c = conflictsFor(person, { processId: a.processId, auditee: a.auditee, findings: a.findings }, teamCtx());
    const clear = !reason.trim();
    let ex: AuditException | undefined;
    if (clear) { if (!gateCtx().canApprove) { warn('Eine Ausnahme ändert nur, wer das Freigabe-Recht hat.'); return false; } }
    else {
      const g = exceptionGate(reason, person, gateCtx());
      if (!g.ok) { warn(g.error); return false; }
      ex = exceptionOf(reason, person, c, g);
    }
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => {
      if (who === 'lead') { const y = { ...x }; if (ex) y.leadException = ex; else delete y.leadException; return y; }
      return { ...x, teamMembers: setIn(x.teamMembers ?? [], who, (y) => { const z = { ...y }; if (ex) z.exception = ex; else delete z.exception; return z; }) };
    }) }), log(a, `Auditteam: ${person} – ${ex ? `${ex.self ? 'Selbst-Ausnahme' : 'Ausnahme'} von der Unabhängigkeit: ${show(ex.reason)}` : 'Ausnahme aufgehoben'}`));
    return true;
  },
  /** Durchführungsart und Ort/Link – nur bis „In Durchführung“; Wechsel der Art setzt den Vertraulichkeits-Haken zurück */
  setExec(id: string, patch: Partial<Pick<AuditExec, 'mode' | 'location' | 'link'>> & { confChecked?: boolean }) {
    const a = get(id);
    if (!a || a.status === 'bericht' || a.status === 'abgeschlossen') { if (a) warn('Ab dem eingereichten Bericht gesperrt (Bericht zuerst zurückgeben).'); return; }
    const o: AuditExec = a.exec ?? { mode: 'vor_ort', location: '', link: '', confChecked: false, confBy: '', confAt: '' };
    const mode = patch.mode ?? o.mode;
    const link = (patch.link ?? o.link).trim();
    if (link && !safeHttpLink(link)) { warn('Link bitte mit https:// oder http:// angeben.'); return; }
    let conf = patch.confChecked ?? o.confChecked;
    if (patch.mode !== undefined && patch.mode !== o.mode && patch.confChecked === undefined) conf = false;
    if (mode === 'vor_ort') conf = false;
    const next: AuditExec = { mode, location: mode === 'remote' ? '' : (patch.location ?? o.location).trim(), link: mode === 'vor_ort' ? '' : link, confChecked: conf,
      confBy: conf ? (o.confChecked && o.mode === mode ? o.confBy : me()) : '', confAt: conf ? (o.confChecked && o.mode === mode ? o.confAt : new Date().toISOString()) : '' };
    if (JSON.stringify(next) === JSON.stringify(a.exec ?? null)) return;
    const lines: string[] = [];
    if (next.mode !== o.mode || !a.exec) lines.push(`Durchführungsart: ${a.exec ? AUDIT_EXEC_LABEL[o.mode] : '(offen)'} → ${AUDIT_EXEC_LABEL[next.mode]}`);
    if (next.location !== o.location) lines.push(`Durchführung Ort: ${show(next.location)}`);
    if (next.link !== o.link) lines.push(`Durchführung Link: ${show(next.link)}`);
    if (next.confChecked !== o.confChecked) lines.push(`Vertraulichkeit bei ${AUDIT_EXEC_LABEL[next.mode]}: ${next.confChecked ? 'bestätigt' : 'Bestätigung zurückgesetzt'}`);
    commit((s) => ({ ...s, audits: setIn(s.audits, id, (x) => ({ ...x, exec: next })) }), (lines.length ? lines : [`Durchführung angepasst`]).map((t) => log(a, t)));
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
    const sb = startBlockers(a);
    if (sb.length) { warn(sb[0]); return; }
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
    if (a.status === 'geplant') { const sb = startBlockers(a); if (sb.length) { warn(sb[0]); return; } }   // die erste Bewertung startet das Audit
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
    const tb = submitBlockers(a, teamCtx());
    if (tb.length) { warn(`Bericht kann noch nicht eingereicht werden: ${tb[0]}${tb.length > 1 ? ` (+${tb.length - 1})` : ''}`); return false; }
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
    const content = { nr: a.nr, kind: a.kind, date: a.date, lead: a.lead, questions: a.questions.map((q) => [q.ref, q.text]), answers: a.answers, findings: a.findings.map((f) => [f.nr, f.kind, f.text, f.measure, f.owner, f.due]), summary: a.summary, ...sealExtras(a) };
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

