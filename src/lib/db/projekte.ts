// Bereich „projekte“ (AP 1h, Schritt 3): Projekte mit Anforderungen, Meilensteinen und Arbeitspaketen aus Supabase. Tabellen und
// RPCs aus supabase/migrations/*_audits_projekte.sql, Mapper in ../projectDb.ts.
//   Lesen:     projects (aktive), project_reqs / project_milestones / project_tasks (nicht entfernte) – alle außer Meldern;
//              Audit-Einträge aus audit_trail_v (entity_type 'projekt').
//   Schreiben: Bearbeiter+ (RLS) per insert/update über sync(); Phasen-Gates und Freigaben von Lasten-/Pflichtenheft nur per RPC.
// Setzt „fmea“ auf Supabase voraus (Verknüpfung Projekt ⇄ FMEA-Projekt und FMEA-Dokumente).
import type { AppState } from '../../types';
import { registerProjekteWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import { diffProjects, projectAuditEntry, projectFromRow, type ProjectMilestoneRow, type ProjectReqRow, type ProjectRow, type ProjectTaskRow } from '../projectDb';
import { afterArea, backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { insertOnce } from './insertOnce';
import { pageAll } from './paging';

const AREA = 'projekte' as const;
const AUDIT_LIMIT = 800;
const COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';

async function loadProjekte(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [projects, reqs, ms, tasks, audit] = await Promise.all([
    pageAll(() => c.from('projects').select('*').eq('org_id', orgId).eq('active', true).order('created_at', { ascending: false })),
    c.from('project_reqs').select('*').eq('org_id', orgId).eq('removed', false),
    pageAll(() => c.from('project_milestones').select('*').eq('org_id', orgId).eq('removed', false).order('due')),
    pageAll(() => c.from('project_tasks').select('*').eq('org_id', orgId).eq('removed', false)),
    c.from('audit_trail_v').select(COLS).eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'projekt').order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [projects, reqs, ms, tasks, audit]) if (r.error) throw r.error;
  const group = <T extends { project_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    rows.forEach((x) => m.set(x.project_id, [...(m.get(x.project_id) ?? []), x]));
    return m;
  };
  const R = group((reqs.data ?? []) as ProjectReqRow[]);
  const M = group((ms.data ?? []) as ProjectMilestoneRow[]);
  const T = group((tasks.data ?? []) as ProjectTaskRow[]);
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map(projectAuditEntry).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return {
    projects: ((projects.data ?? []) as ProjectRow[]).map((p) => projectFromRow(p, R.get(p.id) ?? [], M.get(p.id) ?? [], T.get(p.id) ?? [])),
    serverAudit: { [AREA]: entries },
  };
}

registerAdapter({ area: AREA, slices: ['projects', 'serverAudit'], load: loadProjekte });

// ---------- Schreiben ----------
const rpc = (fn: string, args: Record<string, unknown>) => runQueued(AREA, async () => {
  const { error } = await sb().rpc(fn, args);
  if (error) throw error;
});

registerProjekteWriter({
  active: () => backendOf(AREA) === 'supabase',

  sync: (prev, next) => {
    const o = getActiveOrg();
    if (!o) return Promise.resolve();
    const ops = diffProjects(prev, next, o);
    if (!ops.length) return Promise.resolve();
    return runQueued(AREA, async () => {
      // Projekte verweisen auf FMEA-Projekte: ein gerade angelegtes erst speichern lassen
      await afterArea('fmea');
      for (const op of ops) {
        if (op.kind === 'insert') {
          await insertOnce(op.table, op.rows);
        } else {
          const r = await sb().from(op.table).update(op.patch).eq('org_id', o).eq('id', op.id).select('id');
          if (r.error) throw r.error;
          if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
        }
      }
    }, { resendable: true, label: 'Projekt-Änderung' });
  },

  release: (projectId, which, reqs) => rpc('project_release', { p_project: projectId, p_which: which, p_reqs: reqs }),
  revise: (projectId, which, reason) => rpc('project_revise', { p_project: projectId, p_which: which, p_reason: reason }),
  passGate: (projectId, note) => rpc('project_pass_gate', { p_project: projectId, p_note: note }),
});
