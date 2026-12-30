// Bereich „dokumente“ (AP 1i): gelenkte Dokumente, Revisionen und Lesebestätigungen aus Supabase. Tabellen und RPCs aus
// supabase/migrations/*_dokumente.sql, Mapper in ../dokDb.ts.
//   Lesen:     documents (aktive), document_revisions (nicht entfernte), document_reads – Melder sehen per RLS nur gültige Dokumente
//              und Fassungen sowie eigene Lesebestätigungen; Audit-Einträge aus audit_trail_v (entity_type 'dok').
//   Schreiben: Bearbeiter+ (RLS) per insert/update über sync(); Einreichen, Zurückweisen, Freigabe, Zurückziehen, Überprüfung,
//              Lesebestätigung, Verwerfen und Herunterladen nur per RPC.
// Setzt „stammdaten“ voraus (Nummernformat der Dokumentarten aus org_settings.doc_kinds).
import type { AppState } from '../../types';
import { registerDokumenteWriter } from '../cloudWrite';
import { dokAuditEntry, dokFromRow, diffDokumente, type DocumentRow, type ReadRow, type RevisionRow } from '../dokDb';
import type { AuditTrailRow } from '../masterDataDb';
import { uuid } from '../util';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { insertOnce } from './insertOnce';
import { pageAll } from './paging';

const AREA = 'dokumente' as const;
const AUDIT_LIMIT = 1500;
const COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';

async function loadDokumente(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [docs, revs, reads, audit] = await Promise.all([
    pageAll(() => c.from('documents').select('*').eq('org_id', orgId).eq('active', true).order('nr')),
    pageAll(() => c.from('document_revisions').select('*').eq('org_id', orgId).eq('removed', false)),
    pageAll(() => c.from('document_reads').select('*').eq('org_id', orgId)),
    c.from('audit_trail_v').select(COLS).eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'dok').order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [docs, revs, reads, audit]) if (r.error) throw r.error;
  const group = <T extends { document_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    rows.forEach((x) => m.set(x.document_id, [...(m.get(x.document_id) ?? []), x]));
    return m;
  };
  const rv = group((revs.data ?? []) as RevisionRow[]);
  const rd = group((reads.data ?? []) as ReadRow[]);
  return {
    dokumente: ((docs.data ?? []) as DocumentRow[]).map((d) => dokFromRow(d, rv.get(d.id) ?? [], rd.get(d.id) ?? [])).filter((d) => d.revisions.length),
    serverAudit: { [AREA]: ((audit.data ?? []) as AuditTrailRow[]).map(dokAuditEntry).filter((e): e is NonNullable<typeof e> => !!e).reverse() },
  };
}

registerAdapter({ area: AREA, slices: ['dokumente', 'serverAudit'], load: loadDokumente });

// ---------- Schreiben ----------
const rpc = <T = unknown>(fn: string, args: Record<string, unknown>) => runQueued(AREA, async () => {
  const { data, error } = await sb().rpc(fn, args);
  if (error) throw error;
  return data as T;
});

registerDokumenteWriter({
  active: () => backendOf(AREA) === 'supabase',

  sync: (prev, next) => {
    const o = getActiveOrg();
    if (!o) return Promise.resolve();
    const ops = diffDokumente(prev, next, o, uuid);
    if (!ops.length) return Promise.resolve();
    return runQueued(AREA, async () => {
      for (const op of ops) {
        if (op.kind === 'insert') {
          await insertOnce(op.table, op.rows);
        } else {
          let qb = sb().from(op.table).update(op.patch).eq('org_id', o);
          for (const [k, v] of Object.entries(op.match)) qb = qb.eq(k, v);
          const r = await qb.select('id');
          if (r.error) throw r.error;
          if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Entwurf nicht gefunden).');
        }
      }
    }, { resendable: true, label: 'Dokument-Änderung' });
  },

  submit: (id) => rpc('dok_submit', { p_doc: id }).then(() => undefined),
  reject: (id, reason) => rpc('dok_reject', { p_doc: id, p_reason: reason }).then(() => undefined),
  approve: (id, body, selfOk) => rpc('dok_approve', { p_doc: id, p_body: body, p_self_ok: selfOk }).then(() => undefined),
  withdraw: (id, reason) => rpc('dok_withdraw', { p_doc: id, p_reason: reason }).then(() => undefined),
  confirmReview: (id, note) => rpc('dok_confirm_review', { p_doc: id, p_note: note }).then(() => undefined),
  confirmRead: (id) => rpc('dok_confirm_read', { p_doc: id }).then(() => undefined),
  confirmReadFor: (id, employees, note) => rpc('dok_confirm_read_for', { p_doc: id, p_employees: employees, p_note: note }).then(() => undefined),
  discard: (id) => rpc('dok_discard', { p_doc: id }).then(() => undefined),
  logDownload: (id, rev) => runQueued(AREA, async () => {
    const { error } = await sb().rpc('dok_download', { p_doc: id, p_rev: rev });
    if (error) throw error;
  }, { reload: false }),
});
