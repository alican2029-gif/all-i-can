// Bereich „audits“ (AP 1h, Schritt 2): Audits, Bewertungen, Feststellungen und Termine aus Supabase. Tabellen und RPCs aus
// supabase/migrations/*_audits_projekte.sql, Mapper in ../qauditDb.ts.
//   Lesen:     audits (aktive), audit_answers, audit_findings (nicht entfernte), audit_events (aktive) – alle außer Meldern;
//              Audit-Einträge aus audit_trail_v (entity_type 'qaudit').
//   Schreiben: Bearbeiter+ (RLS) per insert/update über sync(); Start, Einreichen, Zurück und Freigabe nur per RPC.
// Setzt „massnahmen“ (Maßnahmen der Feststellungen im Bestand measures) und „struktur“ (Prozess der Landkarte) auf Supabase voraus.
import type { AppState } from '../../types';
import { registerAuditsWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import {
  auditFromRow, diffAudits, eventFromRow, planFromRow, qauditAuditEntry, setAuditPlan24, setAuditTeam24,
  type AuditPlanEventRow, type AuditPlanMemberRow, type AuditPlanRow, type AuditAnswerRow, type AuditEventRow, type AuditFindingRow, type AuditRow, type AuditTeamRow,
} from '../qauditDb';
import { uuid } from '../util';
import { afterArea, backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { insertOnce } from './insertOnce';
import { pageAll } from './paging';

const AREA = 'audits' as const;
const AUDIT_LIMIT = 800;
const COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';

async function loadAudits(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [audits, answers, findings, events, audit, team, planItems, planMembers, planEvents] = await Promise.all([
    pageAll(() => c.from('audits').select('*').eq('org_id', orgId).eq('active', true).order('audit_date', { ascending: false })),
    c.from('audit_answers').select('*').eq('org_id', orgId),
    pageAll(() => c.from('audit_findings').select('*').eq('org_id', orgId).eq('removed', false)),
    pageAll(() => c.from('audit_events').select('*').eq('org_id', orgId).eq('active', true).order('event_date')),
    c.from('audit_trail_v').select(COLS).eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'qaudit').order('at', { ascending: false }).limit(AUDIT_LIMIT),
    // Paket 2.4a: vor dem Einspielen der Migration fehlt die Tabelle – dann bleibt das Auditteam leer (Altbestand), das Laden bricht nicht ab
    pageAll(() => c.from('audit_team_members').select('*').eq('org_id', orgId)),
    // Paket 2.4b: ebenso – ohne die Migration bleibt der Jahresplan leer und lokal-only ist ausgeschlossen (Hinweis in der Ansicht)
    pageAll(() => c.from('audit_plan_items').select('*').eq('org_id', orgId).order('start_date')),
    pageAll(() => c.from('audit_plan_members').select('*').eq('org_id', orgId)),
    c.from('audit_plan_events').select('*').eq('org_id', orgId).order('at'),
  ]);
  for (const r of [audits, answers, findings, events, audit]) if (r.error) throw r.error;
  const byAudit = <T extends { audit_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    rows.forEach((x) => m.set(x.audit_id, [...(m.get(x.audit_id) ?? []), x]));
    return m;
  };
  const ans = byAudit((answers.data ?? []) as AuditAnswerRow[]);
  const fnd = byAudit((findings.data ?? []) as AuditFindingRow[]);
  setAuditTeam24(!team.error);
  const tm = byAudit((team.error ? [] : team.data ?? []) as AuditTeamRow[]);
  const planOk = !planItems.error && !planMembers.error && !planEvents.error;
  setAuditPlan24(planOk);
  const pm = new Map<string, AuditPlanMemberRow[]>();
  const pe = new Map<string, AuditPlanEventRow[]>();
  if (planOk) {
    ((planMembers.data ?? []) as AuditPlanMemberRow[]).forEach((x) => pm.set(x.plan_id, [...(pm.get(x.plan_id) ?? []), x]));
    ((planEvents.data ?? []) as AuditPlanEventRow[]).forEach((x) => pe.set(x.plan_id, [...(pe.get(x.plan_id) ?? []), x]));
  }
  const rows = (audits.data ?? []) as AuditRow[];
  const qmap = new Map(rows.map((a) => [a.id, new Map((a.questions ?? []).map((x) => [x.id, x.ref]))]));
  const qref = (auditId: string, qid: string) => qmap.get(auditId)?.get(qid) ?? '';
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map((r) => qauditAuditEntry(r, qref)).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return {
    audits: rows.map((a) => auditFromRow(a, ans.get(a.id) ?? [], fnd.get(a.id) ?? [], tm.get(a.id) ?? [])),
    auditEvents: ((events.data ?? []) as AuditEventRow[]).map(eventFromRow),
    auditPlan: planOk ? ((planItems.data ?? []) as AuditPlanRow[]).map((r) => planFromRow(r, pm.get(r.id) ?? [], pe.get(r.id) ?? [])) : [],
    serverAudit: { [AREA]: entries },
  };
}

registerAdapter({ area: AREA, slices: ['audits', 'auditEvents', 'auditPlan', 'serverAudit'], load: loadAudits });

// ---------- Schreiben ----------
const rpc = (fn: string, args: Record<string, unknown>) => runQueued(AREA, async () => {
  const { error } = await sb().rpc(fn, args);
  if (error) throw error;
});

registerAuditsWriter({
  active: () => backendOf(AREA) === 'supabase',

  sync: (prev, next) => {
    const o = getActiveOrg();
    if (!o) return Promise.resolve();
    const ops = diffAudits(prev, next, o, uuid);
    if (!ops.length) return Promise.resolve();
    return runQueued(AREA, async () => {
      // Feststellungen verweisen auf Maßnahmen im Bestand measures: erst deren Speichern abwarten
      await afterArea('massnahmen');
      for (const op of ops) {
        if (op.kind === 'insert') {
          await insertOnce(op.table, op.rows);
        } else {
          let qb = sb().from(op.table).update(op.patch).eq('org_id', o);
          for (const [k, v] of Object.entries(op.match)) qb = qb.eq(k, v);
          const r = await qb.select('id');
          if (r.error) throw r.error;
          if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
        }
      }
    }, { resendable: true, label: 'Audit-Änderung' });   // feste IDs, Felder wiederholbar; Statuswechsel (RPC) bleiben bewusst ohne Ausgang
  },

  setStatus: (auditId, action, reason) => rpc('qaudit_set_status', { p_audit: auditId, p_action: action, p_reason: reason ?? '' }),
  release: (auditId, body, score) => rpc('qaudit_release', { p_audit: auditId, p_body: body, p_score: score }),

  // Jahresplan (Paket 2.4b)
  planMove: (id, start, end, reason) => rpc('audit_plan_move', { p_item: id, p_start: start, p_end: end, p_reason: reason }),
  planCancel: (id, reason) => rpc('audit_plan_cancel', { p_item: id, p_reason: reason }),
  planLink: (id, auditId) => rpc('audit_plan_link', { p_item: id, p_audit: auditId }),
  planStartCheck: (id, leadReason, members) => runQueued(AREA, async () => {
    const { error } = await sb().rpc('audit_plan_start_check', { p_item: id, p_lead_reason: leadReason, p_members: members });
    if (error) throw error;
  }),
});
