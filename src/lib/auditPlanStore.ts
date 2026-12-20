// Aktionen Audit-Jahresplan (Paket 2.4b). Jede Änderung → commit() → LocalStorage + Audit-Trail (lokal) bzw. Supabase (Datenbank protokolliert).
// Verschieben, Stornieren, Prüfung vor dem Start und Verknüpfung mit dem echten Audit laufen im Supabase-Modus über RPCs;
// die gleichen Regeln (Grund ab 15 Zeichen, Status bleibt „geplant“, Historie) gelten im lokalen Prototyp-Modus.
import { officialState } from './firstReviewLogic';
import type { AuditInterval, AuditKind, AuditPlanItem, AuditTeamRole, QAudit } from '../types';
import { AUDIT_INTERVAL_LABEL, AUDIT_TEAM_ROLE_LABEL } from '../types';
import { auditsCloud } from './cloudWrite';
import { commit, getState } from './store';
import { me } from './pruefStore';
import { actA, gateCtx, teamCtx } from './auditStore';
import { conflictText, conflictsFor, exceptionGate, personKey } from './auditTeamLogic';
import { cancelError, moveError, termError, termText, validReason } from './auditPlanLogic';
import { densityFor, overrideError, type Density, type DensityCtx } from './auditDensityLogic';
import { toast } from './toast';
import { uuid } from './util';

const warn = (t: string) => { toast(t, 'warn'); };
const plan = (s = getState()) => s.auditPlan ?? [];
const get = (id: string) => plan().find((x) => x.id === id);
const setP = (id: string, f: (x: AuditPlanItem) => AuditPlanItem) => (s: ReturnType<typeof getState>) => ({ ...s, auditPlan: plan(s).map((x) => (x.id === id ? f(x) : x)) });
const log = (text: string) => ({ entityType: 'qaudit' as const, entityId: 'jahresplan', ref: 'Jahresplan', text });
const nowIso = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const errText = (e: unknown) => (e instanceof Error ? e.message : (e as { message?: string })?.message ?? 'Unbekannter Fehler');

export const densityCtx = (s = getState()): DensityCtx => ({
  audits: s.audits ?? [], defects: officialState({ defects: s.defects ?? [], features: s.features }).defects, reports: s.reports ?? [], fmeaRows: (s.fmea ?? []) as DensityCtx['fmeaRows'], fmeaDocs: s.fmeaDocs ?? [],
  procs: s.mapProcesses ?? [], today: today(),
});
export const densityOf = (p: Pick<AuditPlanItem, 'kind' | 'processId' | 'productGroup'>, s = getState()): Density => densityFor({ kind: p.kind, processId: p.processId, productGroup: p.productGroup }, densityCtx(s));

export interface NewPlan { kind: AuditKind; title: string; scope?: string; processId?: string | null; productGroup?: string; start: string; end: string; lead: string; auditee: string }

export const actP = {
  create(p: NewPlan): AuditPlanItem | null {
    const title = p.title.trim();
    if (!title) { warn('Titel angeben.'); return null; }
    const te = termError(p.start, p.end);
    if (te) { warn(te); return null; }
    if (p.kind === 'prozess' && !p.processId) { warn('Prozess aus der Landkarte wählen.'); return null; }
    if (p.kind === 'produkt' && !p.productGroup) { warn('Produktgruppe wählen.'); return null; }
    const d = densityOf({ kind: p.kind, processId: p.processId, productGroup: p.productGroup });
    const item: AuditPlanItem = {
      id: uuid(), kind: p.kind, title, scope: p.scope ?? '', processId: p.processId ?? null, ...(p.productGroup ? { productGroup: p.productGroup } : {}),
      start: p.start, end: p.end, lead: p.lead.trim(), auditee: p.auditee.trim(), status: 'geplant', planYear: +p.start.slice(0, 4), moveCount: 0, cancelReason: '', auditId: null,
      recommended: d.interval, overrideReason: '', basis: d.basis, members: [], createdAt: nowIso(),
      events: [{ id: uuid(), kind: 'angelegt', newStart: p.start, newEnd: p.end, reason: '', by: me(), at: nowIso() }],
    };
    commit((s) => ({ ...s, auditPlan: [...plan(s), item] }), log(`Plan angelegt: ${title} (${termText(p.start, p.end)}), Leitung ${item.lead || '–'}. ${d.basis.text}`));
    return item;
  },

  /** Stammfelder ändern (Termin nur über move) – nur solange „geplant“ */
  update(id: string, patch: Partial<Pick<AuditPlanItem, 'title' | 'lead' | 'auditee' | 'scope'>>): boolean {
    const p = get(id);
    if (!p || p.status !== 'geplant') { warn('Nur ein offener Plan-Eintrag ist änderbar.'); return false; }
    if (patch.title !== undefined && !patch.title.trim()) { warn('Titel angeben.'); return false; }
    if (patch.lead !== undefined && patch.lead.trim() && p.members.some((m) => !m.removed && personKey(m.person) === personKey(patch.lead))) { warn('Diese Person ist schon als Mitglied eingeplant – dort zuerst entfernen.'); return false; }
    const next = { ...patch, ...(patch.title !== undefined ? { title: patch.title.trim() } : {}), ...(patch.lead !== undefined ? { lead: patch.lead.trim() } : {}), ...(patch.auditee !== undefined ? { auditee: patch.auditee.trim() } : {}) };
    const lines = (Object.keys(next) as (keyof typeof next)[]).filter((k) => (p[k] ?? '') !== (next[k] ?? '')).map((k) => `${({ title: 'Titel', lead: 'Leitung', auditee: 'Auditierte', scope: 'Umfang' })[k]}: „${p[k] || '–'}“ → „${next[k] || '–'}“`);
    if (!lines.length) return true;
    commit(setP(id, (x) => ({ ...x, ...next })), log(`Plan „${p.title}“: ${lines.join('; ')}`));
    return true;
  },

  /** Empfehlung neu berechnen (z. B. nach neuen Fehlermeldungen); eigene Häufigkeit bleibt unberührt */
  refreshDensity(id: string) {
    const p = get(id);
    if (!p || p.status !== 'geplant') return;
    const d = densityOf(p);
    if (d.interval === p.recommended && d.basis.text === p.basis?.text) return;
    commit(setP(id, (x) => ({ ...x, recommended: d.interval, basis: d.basis })), log(`Plan „${p.title}“: empfohlene Häufigkeit ${AUDIT_INTERVAL_LABEL[d.interval]} – ${d.basis.text}`));
  },

  /** Eigene Häufigkeit (Pflichtgrund, z. B. Kunden- oder Managementvorgabe); leer = Empfehlung gilt */
  setOverride(id: string, interval: AuditInterval | '', reason: string): boolean {
    const p = get(id);
    if (!p || p.status !== 'geplant') { warn('Nur ein offener Plan-Eintrag ist änderbar.'); return false; }
    const e = overrideError(interval, reason);
    if (e) { warn(e); return false; }
    commit(setP(id, (x) => { const y = { ...x, overrideReason: interval ? reason.trim() : '' }; if (interval) y.override = interval; else delete y.override; return y; }),
      log(interval ? `Plan „${p.title}“: eigene Häufigkeit ${AUDIT_INTERVAL_LABEL[interval]} statt empfohlen ${p.recommended ? AUDIT_INTERVAL_LABEL[p.recommended] : '–'} – Grund: ${reason.trim()}` : `Plan „${p.title}“: eigene Häufigkeit zurückgenommen`));
    return true;
  },

  addMember(id: string, person: string, role: AuditTeamRole): boolean {
    const p = get(id);
    const name = person.trim();
    if (!p || !name) return false;
    if (p.status !== 'geplant') { warn('Der Plan-Eintrag ist nicht mehr offen.'); return false; }
    if (personKey(name) === personKey(p.lead)) { warn('Diese Person ist schon Leitender Auditor.'); return false; }
    if (p.members.some((m) => !m.removed && personKey(m.person) === personKey(name))) { warn('Diese Person ist schon eingeplant.'); return false; }
    commit(setP(id, (x) => ({ ...x, members: [...x.members, { id: uuid(), person: name, role }] })), log(`Plan „${p.title}“: ${name} als ${AUDIT_TEAM_ROLE_LABEL[role]} eingeplant`));
    return true;
  },
  removeMember(id: string, mid: string) {
    const p = get(id);
    const m = p?.members.find((x) => x.id === mid && !x.removed);
    if (!p || !m || p.status !== 'geplant') return;
    commit(setP(id, (x) => ({ ...x, members: x.members.map((y) => (y.id === mid ? { ...y, removed: true } : y)) })), log(`Plan „${p.title}“: ${m.person} entfernt`));
  },

  /** Verschieben: Termin ändern, altes Datum und Grund in der Historie – der Status bleibt „geplant“ */
  move(id: string, start: string, end: string, reason: string): boolean {
    const p = get(id);
    if (!p) return false;
    const e = moveError(p, start, end, reason);
    if (e) { warn(e); return false; }
    const w = auditsCloud();
    commit(setP(id, (x) => ({
      ...x, start, end, movedFrom: x.start, moveCount: x.moveCount + 1, planYear: +start.slice(0, 4),
      events: [...x.events, { id: uuid(), kind: 'verschoben', oldStart: x.start, oldEnd: x.end, newStart: start, newEnd: end, reason: reason.trim(), by: me(), at: nowIso() }],
    })), log(`Plan „${p.title}“ verschoben: ${termText(p.start, p.end)} → ${termText(start, end)} – ${reason.trim()}`));
    if (w) void w.planMove(id, start, end, reason.trim()).catch((x) => warn(errText(x)));
    return true;
  },

  cancel(id: string, reason: string): boolean {
    const p = get(id);
    if (!p) return false;
    const e = cancelError(p, reason);
    if (e) { warn(e); return false; }
    const w = auditsCloud();
    commit(setP(id, (x) => ({
      ...x, status: 'storniert', cancelReason: reason.trim(),
      events: [...x.events, { id: uuid(), kind: 'storniert', oldStart: x.start, oldEnd: x.end, reason: reason.trim(), by: me(), at: nowIso() }],
    })), log(`Plan „${p.title}“ storniert – ${reason.trim()}`));
    if (w) void w.planCancel(id, reason.trim()).catch((x) => warn(errText(x)));
    return true;
  },

  /** Unabhängigkeit der Leitung und der Mitglieder (ohne Betreuer) vor dem Anlegen des Audits – Ergebnis je Person */
  startCheck(id: string): { person: string; role: 'lead' | AuditTeamRole; conflicts: ReturnType<typeof conflictsFor> }[] {
    const p = get(id);
    if (!p) return [];
    const ctx = teamCtx();
    const scope = { processId: p.processId ?? undefined, auditee: p.auditee };
    const rows: { person: string; role: 'lead' | AuditTeamRole; conflicts: ReturnType<typeof conflictsFor> }[] = [];
    if (p.lead.trim()) rows.push({ person: p.lead, role: 'lead', conflicts: conflictsFor(p.lead, scope, ctx) });
    p.members.filter((m) => !m.removed).forEach((m) => rows.push({ person: m.person, role: m.role, conflicts: m.role === 'betreuer' ? [] : conflictsFor(m.person, scope, ctx) }));
    return rows;
  },

  /** Plan-Eintrag als echtes Audit starten: Unabhängigkeit zuerst prüfen (lokal und am Server), dann Audit mit Fragen anlegen und verknüpfen */
  async start(id: string, o: { leadReason?: string; memberReasons?: Record<string, string>; chapters?: string[] } = {}): Promise<QAudit | null> {
    const p = get(id);
    if (!p || p.status !== 'geplant') { warn('Nur ein offener Plan-Eintrag kann als Audit gestartet werden.'); return null; }
    if (!p.lead.trim()) { warn('Für den Start fehlt der Leitende Auditor.'); return null; }
    const rows = actP.startCheck(id);
    const reasons: Record<string, string> = Object.fromEntries(Object.entries(o.memberReasons ?? {}).map(([k, v]) => [personKey(k), v]));
    for (const r of rows) {
      if (!r.conflicts.length) continue;
      const reason = r.role === 'lead' ? o.leadReason ?? '' : reasons[personKey(r.person)] ?? '';
      if (!validReason(reason)) { warn(`Interessenkonflikt${r.role === 'lead' ? ' der Leitung' : ' im Auditteam'}: ${r.person} (${conflictText(r.conflicts)}) – andere Person wählen oder Ausnahme mit Begründung durch eine Person mit Freigabe-Recht.`); return null; }
      const g = exceptionGate(reason, r.person, gateCtx());
      if (!g.ok) { warn(g.error); return null; }
    }
    const w = auditsCloud();
    if (w) {
      try { await w.planStartCheck(id, o.leadReason ?? '', Object.entries(o.memberReasons ?? {}).map(([person, reason]) => ({ person, reason }))); } catch (x) { warn(errText(x)); return null; }
    }
    const proc = p.processId ? (getState().mapProcesses ?? []).find((x) => x.id === p.processId) : undefined;
    const procName = proc?.name;
    const leadConflicts = rows.find((r) => r.role === 'lead')?.conflicts ?? [];
    const a = actA.create({
      kind: p.kind, title: p.title, date: p.start, endDate: p.end, lead: p.lead, team: '', auditee: p.auditee, chapters: o.chapters ?? [],
      processId: p.processId ?? undefined, areas: p.kind === 'system' && proc?.auditAreas?.length ? proc.auditAreas : undefined, process: procName, productGroup: p.productGroup,
      sample: p.kind === 'produkt' ? 5 : null, externType: p.kind === 'extern' ? 'kunde' : undefined, body: p.kind === 'extern' ? p.title : undefined,
      exec: { mode: 'vor_ort', location: '', link: '', confChecked: false }, leadExceptionReason: leadConflicts.length ? o.leadReason ?? '' : '',
    });
    if (!a) return null;
    const skipped: string[] = [];
    for (const m of p.members.filter((x) => !x.removed)) {
      const r = rows.find((x) => x.role !== 'lead' && personKey(x.person) === personKey(m.person));
      if (!actA.addMember(a.id, m.person, m.role, r?.conflicts.length ? reasons[personKey(m.person)] ?? '' : '')) skipped.push(m.person);
    }
    commit(setP(id, (x) => ({
      ...x, status: 'uebernommen', auditId: a.id,
      events: [...x.events, { id: uuid(), kind: 'uebernommen', newStart: x.start, newEnd: x.end, reason: a.nr, by: me(), at: nowIso(), auditId: a.id }],
    })), log(`Plan „${p.title}“ als Audit ${a.nr} übernommen`));
    if (w) {
      const link = () => w.planLink(id, a.id);
      void link().catch(() => link()).catch((x) => warn(`Audit ${a.nr} ist angelegt, die Verknüpfung mit dem Plan-Eintrag ist aber fehlgeschlagen (${errText(x)}). Bitte KEIN zweites Audit anlegen: das vorhandene Audit weiterverwenden und den Plan-Eintrag mit Grund „Audit bereits angelegt“ stornieren.`));
    }
    if (skipped.length) warn(`Nicht übernommen (bitte im Audit nachtragen): ${skipped.join(', ')}.`);
    return a;
  },
};
