// Bereich „pareto“ (AP 1g, Schritt 3): Produkt-Pareto aus Supabase. Tabellen und RPCs aus supabase/migrations/*_fmea_pareto.sql,
// Mapper in ../paretoDb.ts.
//   Lesen:     deliveries (nicht entfernte), pareto_sheets, pareto_releases – alle außer Meldern; Audit-Einträge (entity_type 'pareto'
//              ohne den Fehlerbild-Katalog, den der Bereich „fehlerbilder“ lädt).
//   Schreiben: Bewertungen ab Bearbeiter (RLS) per insert/update; Liefermengen nur über deliveries_import / deliveries_clear;
//              Abschlüsse nur über pareto_release (Freigabe-Recht).
// Setzt „fehler“, „massnahmen“ und „fehlerbilder“ auf Supabase voraus: Auswertung über die Meldungen, Maßnahmen im Bestand measures.
import type { AppState } from '../../types';
import { registerParetoWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import {
  deliveryFromRow, deliveryToRpc, diffParetoSheets, paretoAuditEntry, releaseFromRow, sheetFromRow,
  type DeliveryRow, type ParetoReleaseRow, type ParetoSheetRow,
} from '../paretoDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';

const AREA = 'pareto' as const;
const AUDIT_LIMIT = 400;
const PAGE = 1000;
const COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';

/** Liefermengen seitenweise (PostgREST liefert höchstens 1000 Zeilen je Abfrage) */
async function allDeliveries(orgId: string): Promise<DeliveryRow[]> {
  const out: DeliveryRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const r = await sb().from('deliveries').select('id, org_id, year, q, aufnr, qty, artnr, product_group, removed').eq('org_id', orgId).eq('removed', false)
      .order('year').order('q').order('id').range(from, from + PAGE - 1);
    if (r.error) throw r.error;
    out.push(...((r.data ?? []) as DeliveryRow[]));
    if ((r.data ?? []).length < PAGE) return out;
  }
}

async function loadPareto(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [dels, sheets, rels, audit] = await Promise.all([
    allDeliveries(orgId),
    c.from('pareto_sheets').select('*').eq('org_id', orgId).order('sheet_key'),
    c.from('pareto_releases').select('*').eq('org_id', orgId).order('release_key').order('version'),
    c.from('audit_trail_v').select(COLS).eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'pareto').neq('entity_id', 'katalog')
      .order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [sheets, rels, audit]) if (r.error) throw r.error;
  const sheetRows = (sheets.data ?? []) as ParetoSheetRow[];
  const keyOf = new Map(sheetRows.map((s) => [s.id, s.sheet_key]));
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map((r) => paretoAuditEntry(r, (id) => keyOf.get(id) ?? '')).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return {
    deliveries: dels.map(deliveryFromRow), paretoSheets: sheetRows.map(sheetFromRow),
    paretoReleases: ((rels.data ?? []) as ParetoReleaseRow[]).map(releaseFromRow), serverAudit: { [AREA]: entries },
  };
}

registerAdapter({ area: AREA, slices: ['deliveries', 'paretoSheets', 'paretoReleases', 'serverAudit'], load: loadPareto });

// ---------- Schreiben ----------
const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
const rpc = (fn: string, args: Record<string, unknown>) => runQueued(AREA, async () => {
  const { error } = await sb().rpc(fn, args);
  if (error) throw error;
});

registerParetoWriter({
  active: () => backendOf(AREA) === 'supabase',

  syncSheets: (prev, next) => {
    const o = getActiveOrg();
    if (!o) return Promise.resolve();
    const ops = diffParetoSheets(prev, next, o);
    if (!ops.length) return Promise.resolve();
    return runQueued(AREA, async () => {
      for (const op of ops) {
        if (op.kind === 'insert') {
          const { error } = await sb().from('pareto_sheets').insert(op.row);
          if (error) throw error;
        } else {
          const r = await sb().from('pareto_sheets').update(op.patch).eq('org_id', org()).eq('sheet_key', op.key).select('id');
          if (r.error) throw r.error;
          if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Bewertung nicht gefunden).');
        }
      }
    });
  },

  importDeliveries: (rows, replace) => rpc('deliveries_import', { p_org: org(), p_rows: rows.map(deliveryToRpc), p_replace: replace }),
  clearDeliveries: (year, group) => rpc('deliveries_clear', { p_org: org(), p_year: year, p_group: group }),
  release: (p) => rpc('pareto_release', { p_org: org(), p_year: p.year, p_period: p.period, p_group: p.group, p_basis: p.basis, p_mode: p.mode, p_reason: p.reason, p_snap: p.snap }),
});
