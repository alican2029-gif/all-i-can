// Bereich „massnahmen“ (AP 1e, Schritt 2): Maßnahmen-Cockpit aus Supabase (Tabelle measures, Migration *_qualitaet.sql, Mapper ../measureDb.ts).
//   Lesen:     measures (alle Mitglieder; entfernte nur für den Audit-Trail), Audit-Einträge aus audit_trail_v (entity_type 'measure').
//   Schreiben: Bearbeiter+ (RLS) per insert/update. Die Fachmodule ändern den Bestand `measures` wie bisher; store.commit schickt die
//              Unterschiede (diffMeasures) über sync() – alle Änderungen eines Schritts nacheinander, danach einmal neu laden.
// Setzt den Bereich „risiken“ auf Supabase voraus (backends.ts: requires), damit Risiko-Maßnahmen nie im lokalen Bestand landen.
import type { AppState, Measure } from '../../types';
import { registerMassnahmenWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import { getState } from '../store';
import { diffMeasures, measureAuditEntry, measureFromRow, measureToInsert, type MeasureRefType, type MeasureRow } from '../measureDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { insertOnce } from './insertOnce';
import { pageAll } from './paging';

const AREA = 'massnahmen' as const;
/** So viele Protokolleinträge werden für die Anzeige geladen (neueste zuerst) */
const AUDIT_LIMIT = 800;

/** Nummer/Bezeichnung des Bezugs aus dem (noch lokalen) Bestand der Fachmodule */
function refLabel(s: AppState, refType: MeasureRefType, refId: string): string {
  switch (refType) {
    case '8d': return s.reports.find((x) => x.id === refId)?.nr ?? '8D';
    case 'analysis': return s.analyses.find((x) => x.id === refId)?.nr ?? 'Analyse';
    case 'sfm': return s.sfmPoints.find((x) => x.id === refId)?.nr ?? 'Shopfloor';
    case 'audit': return s.audits.find((x) => x.id === refId)?.nr ?? 'Audit';
    case 'pareto': return `Pareto ${refId}`;
    case 'workshop': return (s.liveSessions ?? []).find((x) => x.id === refId)?.nr ?? 'Workshop';
    case 'lpa': return (s.lpaRuns ?? []).find((x) => x.id === refId)?.nr ?? 'LPA';
    case 'lieferant': return (s.suppliers ?? []).find((x) => x.id === refId)?.name ?? 'Lieferant';
    case 'fmea': {
      const r = s.fmea.find((x) => x.id === refId);
      const d = r ? s.fmeaDocs.find((x) => x.id === r.docId) : undefined;
      return r ? `${d?.nr ?? ''} / ${r.nr}` : 'FMEA';
    }
  }
}

async function loadMassnahmen(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [rows, audit] = await Promise.all([
    pageAll(() => c.from('measures').select('*').eq('org_id', orgId).order('created_at')),
    c.from('audit_trail_v').select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash')
      .eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'measure').order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [rows, audit]) if (r.error) throw r.error;
  const all = (rows.data ?? []) as MeasureRow[];
  const byId = new Map(all.map((m) => [m.id, m]));
  const s = getState();
  const look = { measure: (id: string) => byId.get(id), refLabel: (t: MeasureRefType, id: string) => refLabel(s, t, id) };
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map((r) => measureAuditEntry(r, look)).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return { measures: all.filter((m) => !m.removed).map(measureFromRow), serverAudit: { [AREA]: entries } };
}

registerAdapter({ area: AREA, slices: ['measures', 'serverAudit'], load: loadMassnahmen });

// ---------- Schreiben ----------
const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
/** Update ohne Treffer: Supabase meldet bei fehlendem Recht (RLS) keinen Fehler, sondern ändert einfach nichts */
const changed = (r: { data: unknown[] | null; error: unknown }) => {
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Maßnahme nicht gefunden).');
};

registerMassnahmenWriter({
  active: () => backendOf(AREA) === 'supabase',

  sync: (before: Measure[], after: Measure[]) => {
    const ops = diffMeasures(before, after);
    if (!ops.length) return Promise.resolve();
    return runQueued(AREA, async () => {
      const o = org();
      for (const op of ops) {
        if (op.kind === 'insert') await insertOnce('measures', measureToInsert(op.m, o));
        else if (op.kind === 'update') changed(await sb().from('measures').update(op.patch).eq('org_id', o).eq('id', op.id).select('id'));
        else changed(await sb().from('measures').update({ removed: true }).eq('org_id', o).eq('id', op.id).select('id'));
      }
    }, { resendable: true, label: 'Maßnahmen-Änderung' });
  },
});
