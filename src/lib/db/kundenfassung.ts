// Kundenfassung des 8D (Paket 5.1a) bei Supabase: Tabelle report_customer_views und die Funktionen customer_view_* aus
// supabase/migrations/20261219160000_richtung_kundenfassung.sql. Kopfdaten, Stand, Siegel und Freigabe-Prüfung setzt der Server;
// der Browser schreibt nur Funktion, Ansprechperson und die Texte D2–D8 des Entwurfs.
import { registerCvCloud, type DraftPatch } from '../customerViewStore';
import type { CustomerView, CvHead, CvKind, CvStatus } from '../customerViewLogic';
import { backendOf, getActiveOrg } from './adapter';
import { sb } from './client';
import { pageAll } from './paging';

const orgOrThrow = () => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma angemeldet'); return o; };
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
interface Row {
  id: string; report_id: string; report_nr: string; version: number | null; status: CvStatus; kind: CvKind; head: CvHead; contact_function: string; contact_person: string;
  d2_problem: string; d3_containment: string; d4_cause: string; d5_actions: string; d6_effect: string; d7_prevention: string; d8_closing: string;
  released_by: string; released_at: string | null; self_released: boolean; scan_hits: number; scan_ack: boolean; release_body: string; hash: string | null;
  created_by: string; updated_by: string; updated_at: string;
}
const view = (r: Row): CustomerView => ({
  id: r.id, reportId: r.report_id, reportNr: r.report_nr, version: r.version, status: r.status, kind: r.kind, head: r.head, contactFunction: r.contact_function, contactPerson: r.contact_person,
  sections: { d2: r.d2_problem, d3: r.d3_containment, d4: r.d4_cause, d5: r.d5_actions, d6: r.d6_effect, d7: r.d7_prevention, d8: r.d8_closing },
  releasedBy: r.released_by, releasedAt: r.released_at, selfReleased: r.self_released, scanHits: r.scan_hits, scanAck: r.scan_ack, releaseBody: r.release_body, hash: r.hash,
  createdBy: r.created_by, updatedBy: r.updated_by, updatedAt: r.updated_at,
});
const COLS: Record<string, string> = { d2: 'd2_problem', d3: 'd3_containment', d4: 'd4_cause', d5: 'd5_actions', d6: 'd6_effect', d7: 'd7_prevention', d8: 'd8_closing' };

registerCvCloud({
  active: () => backendOf('fehler') === 'supabase',
  load: async () => {
    const org = orgOrThrow();
    const rows = await pageAll(() => sb().from('report_customer_views').select('*').eq('org_id', org).order('created_at', { ascending: false }));
    if (rows.error) throw rows.error;
    return ((rows.data ?? []) as Row[]).map(view);
  },
  start: async (reportId) => { const { error } = await sb().rpc('customer_view_start', { p_report: reportId }); fail(error); },
  save: async (id, p: DraftPatch) => {
    const body: Record<string, unknown> = {};
    if (p.contactFunction !== undefined) body.contact_function = p.contactFunction;
    if (p.contactPerson !== undefined) body.contact_person = p.contactPerson;
    for (const [k, v] of Object.entries(p.sections ?? {})) body[COLS[k]] = v;
    const { data, error } = await sb().from('report_customer_views').update(body).eq('id', id).select('id');
    fail(error);
    if (!data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Fassung nicht mehr im Entwurf).');
  },
  release: async (id, kind, ack) => { const { error } = await sb().rpc('customer_view_release', { p_view: id, p_kind: kind, p_ack: ack }); fail(error); },
  verify: async () => {
    const { data, error } = await sb().rpc('customer_view_verify', { p_org: orgOrThrow() });
    fail(error);
    return ((data ?? []) as { nr: string; version: number | null; ok: boolean }[]).map((x) => ({ nr: x.nr, version: x.version, ok: x.ok }));
  },
});
