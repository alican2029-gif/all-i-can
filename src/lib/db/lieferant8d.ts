// Lieferanten-8D (Paket 5.1b) bei Supabase: Tabellen supplier_8d_requests / supplier_8d_events und die Funktionen s8d_request_* aus
// supabase/migrations/20261219180000_lieferant_8d_anforderung.sql. Schreiben geht ausschließlich über diese Funktionen.
import { registerS8dCloud } from '../supplierRequestStore';
import type { S8dEvent, S8dRequest } from '../supplierRequestLogic';
import { backendOf, getActiveOrg } from './adapter';
import { sb } from './client';
import { pageAll } from './paging';

const orgOrThrow = () => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma angemeldet'); return o; };
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
interface RqRow { id: string; defect_id: string; defect_nr: string; report_id: string | null; supplier_id: string; round: number; status: S8dRequest['status']; requested_at: string; response_due: string; received_at: string | null;
  accepted_by: string; accepted_at: string | null; self_released: boolean; cancel_reason: string; note: string; requested_by: string; created_at: string; updated_at: string }
interface EvRow { id: string; request_id: string; round: number; kind: S8dEvent['kind']; channel: S8dEvent['channel']; body: string; event_date: string | null; file_key: string; file_sha256: string; file_name: string; by_name: string; created_at: string }
const rq = (r: RqRow): S8dRequest => ({ id: r.id, defectId: r.defect_id, defectNr: r.defect_nr, reportId: r.report_id, supplierId: r.supplier_id, round: r.round, status: r.status, requestedAt: r.requested_at,
  responseDue: r.response_due, receivedAt: r.received_at, acceptedBy: r.accepted_by, acceptedAt: r.accepted_at, selfReleased: r.self_released, cancelReason: r.cancel_reason, note: r.note, requestedBy: r.requested_by,
  createdAt: r.created_at, updatedAt: r.updated_at });
const ev = (r: EvRow): S8dEvent => ({ id: r.id, requestId: r.request_id, round: r.round, kind: r.kind, channel: r.channel, body: r.body, eventDate: r.event_date, fileKey: r.file_key, fileSha256: r.file_sha256,
  fileName: r.file_name, byName: r.by_name, createdAt: r.created_at });
const call = async (fn: string, args: Record<string, unknown>) => { const { error } = await sb().rpc(fn, args); fail(error); };

registerS8dCloud({
  active: () => backendOf('fehler') === 'supabase',
  org: () => getActiveOrg(),
  load: async () => {
    const org = orgOrThrow();
    const [a, b] = await Promise.all([
      pageAll(() => sb().from('supplier_8d_requests').select('*').eq('org_id', org).order('created_at', { ascending: false })),
      pageAll(() => sb().from('supplier_8d_events').select('*').eq('org_id', org).order('created_at', { ascending: true })),
    ]);
    if (a.error) throw a.error;
    if (b.error) throw b.error;
    return { requests: ((a.data ?? []) as RqRow[]).map(rq), events: ((b.data ?? []) as EvRow[]).map(ev) };
  },
  create: (defectId, due, note) => call('s8d_request_create', { p_defect: defectId, p_due: due, p_note: note }),
  receive: (id, text, received, f) => call('s8d_request_receive', { p_request: id, p_text: text, p_received: received, p_file_key: f?.key ?? '', p_file_sha: f?.sha ?? '', p_file_name: f?.name ?? '' }),
  note: (id, text) => call('s8d_request_note', { p_request: id, p_text: text }),
  setDue: (id, due) => call('s8d_request_set_due', { p_request: id, p_due: due }),
  rework: (id, due, text) => call('s8d_request_rework', { p_request: id, p_due: due, p_text: text }),
  accept: (id, text) => call('s8d_request_accept', { p_request: id, p_text: text }),
  cancel: (id, reason) => call('s8d_request_cancel', { p_request: id, p_reason: reason }),
});
