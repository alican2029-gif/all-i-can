// Bereich „fmea“ (AP 1g, Schritt 2): FMEA-Ordner aus Supabase. Tabellen und RPCs aus supabase/migrations/*_fmea_pareto.sql,
// Mapper in ../fmeaDb.ts.
//   Lesen:     fmea_projects, fmea_docs, fmea_rows (nicht entfernte), fmea_blocks (aktive), fmea_versions – alle außer Meldern;
//              Audit-Einträge aus audit_trail_v (entity_type 'fmea', 'fmeadoc').
//   Schreiben: Bearbeiter+ (RLS) per insert/update über sync(); Team-Bestätigung, Einreichen, Freigabe und neue Revision nur per RPC.
// Leere Bausteinbibliothek: beim ersten Laden legt die App die Startbausteine an (SEED_BLOCKS – dieselbe Quelle wie lokal).
// Setzt „fehler“ und „massnahmen“ auf Supabase voraus (8D-Verweise, Maßnahmen der Fehlerketten im Bestand measures).
import type { AppState } from '../../types';
import { registerFmeaWriter } from '../cloudWrite';
import { SEED_BLOCKS } from '../fmeaLogic';
import {
  blockFromRow, blockToInsert, diffFmea, docFromRow, fmeaAuditEntry, projectFromRow, rowFromRow, versionFromRow,
  type FmeaBlockRow, type FmeaDocRow, type FmeaProjectRow, type FmeaRowRow, type FmeaVersionRow,
} from '../fmeaDb';
import { sourceFromRow, type FmeaSourceRow } from '../fmeaSourceLogic';
import type { AuditTrailRow } from '../masterDataDb';
import { uuid } from '../util';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { insertOnce } from './insertOnce';

const AREA = 'fmea' as const;
const AUDIT_LIMIT = 800;
const COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';

async function loadFmea(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [projects, docs, rows, blocks, versions, sources, audit] = await Promise.all([
    c.from('fmea_projects').select('*').eq('org_id', orgId).eq('active', true).order('created_at'),
    c.from('fmea_docs').select('*').eq('org_id', orgId).eq('active', true).order('created_at'),
    c.from('fmea_rows').select('*').eq('org_id', orgId).eq('removed', false).order('nr'),
    c.from('fmea_blocks').select('*').eq('org_id', orgId).eq('active', true).order('created_at'),
    c.from('fmea_versions').select('*').eq('org_id', orgId).order('rev').order('created_at'),
    c.from('fmea_row_sources').select('*').eq('org_id', orgId).order('created_at'),
    c.from('audit_trail_v').select(COLS).eq('org_id', orgId).eq('source', 'audit').in('entity_type', ['fmea', 'fmeadoc']).order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  // Quellen-Tabelle (Paket 2.1) noch nicht eingespielt: Bereich lädt trotzdem, nur ohne Mehrfachquellen
  const noSources = !!sources.error && ['42P01', 'PGRST205'].includes(String((sources.error as { code?: string }).code));
  for (const r of [projects, docs, rows, blocks, versions, audit]) if (r.error) throw r.error;
  if (sources.error && !noSources) throw sources.error;
  let blockRows = (blocks.data ?? []) as FmeaBlockRow[];
  // Startbausteine einmalig anlegen (Rechte prüft der Server: ohne Bearbeiten-Recht schlägt es fehl, die Bibliothek bleibt leer)
  if (!blockRows.length) {
    const seed = SEED_BLOCKS.map((b) => blockToInsert({ ...b, id: uuid(), uses: 0 }, orgId));
    const r = await c.from('fmea_blocks').insert(seed).select('*');
    if (!r.error) blockRows = (r.data ?? []) as FmeaBlockRow[];
  }
  const vers = new Map<string, ReturnType<typeof versionFromRow>[]>();
  ((versions.data ?? []) as FmeaVersionRow[]).forEach((v) => vers.set(v.doc_id, [...(vers.get(v.doc_id) ?? []), versionFromRow(v)]));
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map(fmeaAuditEntry).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return {
    fmeaProjects: ((projects.data ?? []) as FmeaProjectRow[]).map(projectFromRow),
    fmeaDocs: ((docs.data ?? []) as FmeaDocRow[]).map((d) => docFromRow(d, vers.get(d.id) ?? [])),
    fmea: ((rows.data ?? []) as FmeaRowRow[]).map(rowFromRow),
    fmeaBlocks: blockRows.map(blockFromRow),
    fmeaSources: noSources ? [] : ((sources.data ?? []) as FmeaSourceRow[]).map(sourceFromRow),
    serverAudit: { [AREA]: entries },
  };
}

registerAdapter({ area: AREA, slices: ['fmeaProjects', 'fmeaDocs', 'fmea', 'fmeaBlocks', 'fmeaSources', 'serverAudit'], load: loadFmea });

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

registerFmeaWriter({
  active: () => backendOf(AREA) === 'supabase',

  sync: (prev, next) => {
    const o = getActiveOrg();
    if (!o) return Promise.resolve();
    const ops = diffFmea(prev, next, o);
    if (!ops.length) return Promise.resolve();
    return runQueued(AREA, async () => {
      for (const op of ops) {
        if (op.kind === 'insert') {
          await insertOnce(op.table, op.rows);
        } else {
          const r = await sb().from(op.table).update(op.patch).eq('org_id', org()).eq('id', op.id).select('id');
          if (r.error) throw r.error;
          if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
        }
      }
    }, { resendable: true, label: 'FMEA-Änderung' });
  },

  confirm: (docId, memberId, ch) => rpc('fmea_confirm', { p_doc: docId, p_member: memberId, p_ch: ch }),
  submit: (docId) => rpc('fmea_submit', { p_doc: docId }),
  release: (docId, ch, snapshot, note) => rpc('fmea_release', { p_doc: docId, p_ch: ch, p_snapshot: snapshot, p_note: note }),
  newRevision: (docId, reason) => rpc('fmea_new_revision', { p_doc: docId, p_reason: reason }),
});
