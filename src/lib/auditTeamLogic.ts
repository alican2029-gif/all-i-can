// Paket 2.4a – Auditteam, Unabhängigkeitsprüfung, Durchführungsart: reine Logik (Spiegel von audit_conflicts & Co. in
// supabase/migrations/20261218180000_audit_team_durchfuehrung.sql). Der Server prüft verbindlich; diese Logik zeigt dieselben
// Ergebnisse in der Oberfläche und rechnet im lokalen Prototyp-Modus. Keine Normtexte, nur eigene kurze Hinweise.
import type { AuditConflict, AuditException, AuditExec, AuditTeamMember, AuditTeamRole, Department, Employee, MapProcess, OrgRole, OrgUnit, QAudit, User } from '../types.ts';
import { AUDIT_EXEC_LABEL, AUDIT_TEAM_ROLE_LABEL } from '../types.ts';

export interface TeamCtx {
  users: Pick<User, 'firstName' | 'lastName' | 'dept' | 'active' | 'level'>[];
  employees: Pick<Employee, 'firstName' | 'lastName' | 'team' | 'active'>[];
  orgRoles: Pick<OrgRole, 'id' | 'unitId' | 'holder' | 'deputy'>[];
  orgUnits: Pick<OrgUnit, 'id' | 'name' | 'short' | 'deptCode'>[];
  departments: Pick<Department, 'code' | 'name'>[];
  mapProcesses: Pick<MapProcess, 'id' | 'name' | 'teams' | 'ownerRoleId'>[];
}

export const MIN_EXCEPTION = 15;
export const CONFLICT_LABEL: Record<AuditConflict, string> = {
  abteilung: 'gleicher Bereich wie das Audit',
  prozessverantwortung: 'verantwortet den Prozess (oder vertritt die Verantwortung)',
  auditiert: 'steht bei den Auditierten',
  massnahme: 'ist für die Behebung einer Feststellung dieses Audits verantwortlich',
};
export const TEAM_ROLES: AuditTeamRole[] = ['co_auditor', 'fachexperte', 'beobachter', 'betreuer'];
export const ROLE_HINT: Record<AuditTeamRole, string> = {
  co_auditor: 'prüft mit der Leitung',
  fachexperte: 'bringt Fachwissen ein, bewertet nicht selbst',
  beobachter: 'schaut zu (z. B. Einarbeitung)',
  betreuer: 'Person der auditierten Seite, begleitet das Audit – nur Hinweis, keine Sperre',
};

/** Gleiche Normalisierung wie audit_norm / audit_person_key in der Datenbank */
export const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
export const personKey = (name: string | null | undefined) => norm((name ?? '').split('(')[0]);
const initialName = (first: string, last: string) => `${first.trim().charAt(0).toUpperCase()}. ${last.trim()}`;
const uniq = (a: string[]) => Array.from(new Set(a.filter((x) => x !== '')));

type Scope = Pick<QAudit, 'processId' | 'auditee'> & Partial<Pick<QAudit, 'findings'>>;

/** Konfliktquellen einer Person für einen Auditumfang. `findings` nur übergeben, wenn die Quelle „Maßnahmenverantwortung“ gelten soll. */
export function conflictsFor(person: string, scope: Scope, ctx: TeamCtx): AuditConflict[] {
  const key = personKey(person);
  const out: AuditConflict[] = [];
  if (!key) return out;
  let sc: string[] = [];
  const proc = scope.processId ? ctx.mapProcesses.find((p) => p.id === scope.processId) : undefined;
  if (proc) {
    sc.push(...proc.teams.map(norm), ...proc.name.split('/').map(norm));
    const role = proc.ownerRoleId ? ctx.orgRoles.find((r) => r.id === proc.ownerRoleId) : undefined;
    if (role) {
      if ((role.holder && personKey(role.holder) === key) || (role.deputy && personKey(role.deputy) === key)) out.push('prozessverantwortung');
      const u = role.unitId ? ctx.orgUnits.find((x) => x.id === role.unitId) : undefined;
      if (u) sc.push(norm(u.name), norm(u.short), norm(u.deptCode), norm(ctx.departments.find((d) => d.code === u.deptCode)?.name));
    }
  }
  sc = uniq(sc);
  const mine: string[] = [];
  ctx.users.filter((u) => u.active && personKey(initialName(u.firstName, u.lastName)) === key).forEach((u) => mine.push(norm(u.dept), norm(ctx.departments.find((d) => d.code === u.dept)?.name)));
  ctx.employees.filter((e) => e.active && personKey(initialName(e.firstName, e.lastName)) === key).forEach((e) => mine.push(norm(e.team)));
  const par = /\(([^)]*)\)/.exec(person);
  if (par) mine.push(norm(par[1]));
  if (sc.length && uniq(mine).some((m) => sc.includes(m))) out.push('abteilung');
  if ((scope.auditee ?? '').split(/\s*(?:[,;/\n]|\sund\s)\s*/).some((p) => p.trim() && personKey(p) === key)) out.push('auditiert');
  if (scope.findings?.some((f) => (f.kind === 'haupt' || f.kind === 'neben' || f.kind === 'vp') && f.owner.trim() && personKey(f.owner) === key)) out.push('massnahme');
  return out;
}

export const validException = (e?: Pick<AuditException, 'reason'> | null) => !!e && e.reason.trim().length >= MIN_EXCEPTION;

export type Independence = 'ok' | 'hinweis' | 'ausnahme' | 'selbst' | 'konflikt';
export const INDEPENDENCE_LABEL: Record<Independence, string> = {
  ok: 'unabhängig', hinweis: 'Hinweis: aus dem auditierten Bereich', ausnahme: 'Ausnahme begründet', selbst: 'Selbst-Ausnahme', konflikt: 'Interessenkonflikt',
};
/** Ampel einer Person: Betreuer nie Sperre; sonst Konflikt ohne gültige Ausnahme = Sperre */
export function independence(role: AuditTeamRole | 'lead', conflicts: AuditConflict[], ex?: AuditException | null): Independence {
  if (role === 'betreuer') return conflicts.length ? 'hinweis' : 'ok';
  if (validException(ex)) return ex!.self ? 'selbst' : 'ausnahme';
  return conflicts.length ? 'konflikt' : 'ok';
}

export const activeMembers = (a: Pick<QAudit, 'teamMembers'>) => (a.teamMembers ?? []).filter((m) => !m.removed);

export interface TeamRow { key: string; person: string; role: AuditTeamRole | 'lead'; label: string; conflicts: AuditConflict[]; status: Independence; exception?: AuditException; id?: string }
/** Alle Personen mit Rolle (Leitung zuerst) samt Prüfergebnis – Quelle für Karte, Druck und Sperren */
export function teamRows(a: QAudit, ctx: TeamCtx): TeamRow[] {
  const scope: Scope = { processId: a.processId, auditee: a.auditee, findings: a.findings };
  const rows: TeamRow[] = [];
  if (a.lead.trim()) {
    const c = conflictsFor(a.lead, scope, ctx);
    rows.push({ key: personKey(a.lead), person: a.lead, role: 'lead', label: 'Leitender Auditor', conflicts: c, status: independence('lead', c, a.leadException), exception: a.leadException });
  }
  activeMembers(a).forEach((m) => {
    const c = conflictsFor(m.person, scope, ctx);
    rows.push({ key: personKey(m.person), person: m.person, role: m.role, label: AUDIT_TEAM_ROLE_LABEL[m.role], conflicts: c, status: independence(m.role, c, m.exception), exception: m.exception, id: m.id });
  });
  return rows;
}

export const conflictText = (c: AuditConflict[]) => c.map((x) => CONFLICT_LABEL[x]).join('; ');

// ---- Ausnahme: Freigabe-Recht, Begründung, Vier-Augen ---------------------------------------------------
export interface GateCtx { canApprove: boolean; me: string; users: Pick<User, 'firstName' | 'lastName' | 'active' | 'level'>[] }
/** Wie audit_exception_gate: ok = darf gesetzt werden; self = Selbst-Ausnahme (einzige Person mit Freigabe-Recht) */
export function exceptionGate(reason: string, person: string, g: GateCtx): { ok: true; self: boolean } | { ok: false; error: string } {
  if (reason.trim().length < MIN_EXCEPTION) return { ok: false, error: `Begründung mit mindestens ${MIN_EXCEPTION} Zeichen nötig.` };
  if (!g.canApprove) return { ok: false, error: 'Eine Ausnahme setzt nur, wer das Freigabe-Recht hat.' };
  const self = !!personKey(person) && personKey(person) === personKey(g.me);
  if (self) {
    const others = g.users.some((u) => u.active && ['host', 'admin', 'freigabe'].includes(u.level) && personKey(initialName(u.firstName, u.lastName)) !== personKey(g.me));
    if (others) return { ok: false, error: 'Vier-Augen-Prinzip: Die Ausnahme für die eigene Person setzt eine zweite Person mit Freigabe-Recht.' };
  }
  return { ok: true, self };
}

// ---- Sperren (Start, Einreichen) --------------------------------------------------------------------------
export const execNeedsConfirm = (e?: AuditExec | null) => !!e && (e.mode === 'remote' || e.mode === 'hybrid');
/** Was fehlt vor dem Start bzw. vor dem Bericht? (Spiegel des Servers: Hinweis zur Vertraulichkeit bei remote/hybrid) */
export function startBlockers(a: QAudit): string[] {
  return execNeedsConfirm(a.exec) && !a.exec!.confChecked ? ['Remote/Hybrid: Hinweis zur Vertraulichkeit bestätigen'] : [];
}
/** Zusätzlich vor dem Einreichen: Unabhängigkeit aller Personen (nur Audits ab 2.4a, wie team_rules am Server) */
export function submitBlockers(a: QAudit, ctx: TeamCtx): string[] {
  const out = startBlockers(a);
  if (a.teamRules === false) return out;
  teamRows(a, ctx).filter((r) => r.status === 'konflikt').forEach((r) => out.push(`${r.person}: Interessenkonflikt (${conflictText(r.conflicts)}) – Person wechseln oder Ausnahme eintragen`));
  return out;
}
/** Alte Audits (ohne `teamRules`) bleiben beim Einreichen unberührt */
export const hasTeamRules = (a: Pick<QAudit, 'teamRules'>) => a.teamRules !== false;

// ---- Anzeige, Druck, Siegel -------------------------------------------------------------------------------
export function execLine(e?: AuditExec | null): string {
  if (!e) return '';
  const parts = [AUDIT_EXEC_LABEL[e.mode]];
  if (e.mode !== 'remote' && e.location.trim()) parts.push(`Ort: ${e.location.trim()}`);
  if (e.mode !== 'vor_ort' && e.link.trim()) parts.push(`Link: ${e.link.trim()}`);
  return parts.join(' · ');
}
export const EXEC_CONF_TEXT = 'Vertraulichkeit besprochen: nur befugte Personen sind dabei, Bildschirmfreigabe und Aufzeichnung sind geregelt.';
export const safeHttpLink = (v: string) => /^https?:\/\/[^\s<>"]+$/.test(v.trim());

/** Eingefrorener Zusatz im Siegel – nur was gesetzt ist, damit bestehende Siegel gültig bleiben */
export function sealExtras(a: QAudit): Record<string, unknown> {
  const x: Record<string, unknown> = {};
  if (a.endDate && a.endDate > a.date) x.enddatum = a.endDate; // Paket 2.4b: nur wenn gesetzt, Alt-Siegel bleiben gültig
  if (a.exec) x.durchfuehrung = [a.exec.mode, a.exec.location, a.exec.link, a.exec.confChecked ? a.exec.confBy : ''];
  const team = activeMembers(a);
  if (team.length) x.team = team.map((m) => [m.person, m.role, m.exception ? `${m.exception.self ? 'Selbst-Ausnahme' : 'Ausnahme'}: ${m.exception.reason}` : '']);
  if (a.leadException && validException(a.leadException)) x.leitungAusnahme = [a.leadException.self ? 'Selbst-Ausnahme' : 'Ausnahme', a.leadException.reason, a.leadException.by];
  return x;
}
export const roleLabel = (r: AuditTeamRole | 'lead') => (r === 'lead' ? 'Leitender Auditor' : AUDIT_TEAM_ROLE_LABEL[r]);
export const memberOf = (a: Pick<QAudit, 'teamMembers'>, id: string): AuditTeamMember | undefined => (a.teamMembers ?? []).find((m) => m.id === id);
