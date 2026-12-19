// Textschicht der Dokument-Dateien (Paket 3.1) bei Supabase: Tabelle document_texts (nur Metadaten lesbar) und die Funktionen
// document_text_save / document_text_pages / document_search aus supabase/migrations/*_dokument_texte.sql.
// Schreiben läuft bewusst nicht über runQueued: ein Fehler beim Auslesen darf nie wie ein Speicherfehler des Dokuments aussehen.
import { registerDocTextCloud, type DocSearchHit, type DocTextData, type DocTextMeta } from '../docTextStore';
import type { DocTextResult, DocTextStatus } from '../docTextLogic';
import { backendOf, getActiveOrg, queueOf } from './adapter';
import { sb } from './client';

interface MetaRow { document_id: string; rev: number; file_sha256: string; status: DocTextStatus; pages_total: number; pages_read: number; pages_empty: number; chars: number; truncated_from: number | null }
const COLS = 'document_id, rev, file_sha256, status, pages_total, pages_read, pages_empty, chars, truncated_from';
const meta = (r: MetaRow): DocTextMeta => ({ docId: r.document_id, rev: r.rev, fileSha: r.file_sha256, status: r.status, pagesTotal: r.pages_total, pagesRead: r.pages_read, pagesEmpty: r.pages_empty, chars: r.chars, truncatedFrom: r.truncated_from });
const orgOrThrow = () => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma angemeldet'); return o; };

registerDocTextCloud({
  active: () => backendOf('dokumente') === 'supabase',
  settled: () => queueOf('dokumente'),
  save: async (docId, rev, sha, r: DocTextResult) => {
    const { data, error } = await sb().rpc('document_text_save', { p_doc: docId, p_rev: rev, p_file_sha256: sha, p_status: r.status, p_pages_total: r.pagesTotal, p_pages: r.pages, p_pages_empty: r.pagesEmpty });
    if (error) throw new Error(error.message);
    const m = data as MetaRow & { document_id: string };
    return meta(m);
  },
  metas: async (docId) => {
    const { data, error } = await sb().from('document_texts').select(COLS).eq('org_id', orgOrThrow()).eq('document_id', docId);
    if (error) throw error;
    return ((data ?? []) as MetaRow[]).map(meta);
  },
  pages: async (docId, rev) => {
    const { data, error } = await sb().rpc('document_text_pages', { p_doc: docId, p_rev: rev });
    if (error) throw error;
    if (!data) return null;
    const d = data as { file_sha256: string; status: DocTextStatus; pages_total: number; pages_read: number; pages_empty: number; truncated_from: number | null; pages: string[] };
    return { docId, rev, fileSha: d.file_sha256, status: d.status, pagesTotal: d.pages_total, pagesRead: d.pages_read, pagesEmpty: d.pages_empty, chars: 0, truncatedFrom: d.truncated_from, pages: d.pages } satisfies DocTextData;
  },
  search: async (query, includeOld) => {
    const { data, error } = await sb().rpc('document_search', { p_org: orgOrThrow(), p_query: query, p_include_old: includeOld, p_limit: 30 });
    if (error) throw error;
    return ((data ?? []) as { document_id: string; nr: string; title: string; rev: number; rev_status: string; page: number; snippet: string }[])
      .map((x): DocSearchHit => ({ docId: x.document_id, nr: x.nr, title: x.title, rev: x.rev, revStatus: x.rev_status, page: x.page, snippet: x.snippet }));
  },
});
