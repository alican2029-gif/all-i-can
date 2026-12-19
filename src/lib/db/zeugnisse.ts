// Zeugnisprüfung (Paket 3.2) bei Supabase: Tabellen material_specs, cert_checks, cert_check_rows und die Funktionen cert_* aus
// supabase/migrations/20261219140000_zeugnispruefung.sql. Der Browser schreibt nur die Originaleingabe (Wert, Einheit, Text);
// Zahl, Umrechnung, Urteil und Siegel entstehen am Server. Schreiben läuft bewusst nicht über runQueued (eigene Fehlermeldungen je Aktion).
import { registerCertCloud, type CertCheck, type CertRow, type CertSpec, type CheckDraft, type RowInput, type SpecDraft } from '../certStore';
import type { CertStatus, RowEval, SpecItem } from '../certLogic';
import { backendOf, getActiveOrg } from './adapter';
import { sb } from './client';
import { uuid } from '../util';

const orgOrThrow = () => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma angemeldet'); return o; };
const str = (x: unknown): string | null => (x === null || x === undefined ? null : String(x));
interface SpecRow { id: string; spec_key: string; rev: number; title: string; article_ref: CertSpec['articleRef']; material: string; supplier_id: string | null; note: string; items: SpecItem[]; status: CertSpec['status']; approved_by: string; approved_at: string | null; self_approved: boolean; withdraw_reason: string; hash: string | null; created_by: string; created_at: string }
interface CheckRow { id: string; nr: string; supplier_id: string; supplier_name: string; order_id: string | null; article_ref: CertCheck['articleRef']; article_text: string; batch: string; cert_no: string; cert_kind: string; cert_date: string; spec_id: string; file_key: string; file_sha256: string; file_name: string; note: string; status: CertStatus; verdict: CertCheck['verdict']; verdict_reason: string; replaces_id: string | null; replaced_by: string | null; void_reason: string; defect_id: string | null; checked_by: string; checked_at: string | null; released_by: string; released_at: string | null; self_released: boolean; hash: string | null; release_body: string; created_by: string; created_at: string }
interface RowRow { id: string; check_id: string; spec_item_id: string; raw_text: string; unit_cert: string; text_value: string; text_ok: boolean | null; remark: string; verdict: RowEval['verdict']; verdict_note: string; cmp: RowEval['cmp']; lo: unknown; hi: unknown; shift: number | null; lo_norm: unknown; hi_norm: unknown; removed: boolean }

const spec = (r: SpecRow): CertSpec => ({ id: r.id, specKey: r.spec_key, rev: r.rev, title: r.title, material: r.material, supplierId: r.supplier_id, articleRef: r.article_ref, note: r.note, items: r.items, status: r.status,
  approvedBy: r.approved_by, approvedAt: r.approved_at, selfApproved: r.self_approved, withdrawReason: r.withdraw_reason, hash: r.hash, createdBy: r.created_by, createdAt: r.created_at });
const row = (r: RowRow): CertRow => ({ itemId: r.spec_item_id, rawText: r.raw_text, unitCert: r.unit_cert, textValue: r.text_value, textOk: r.text_ok, remark: r.remark,
  ev: { verdict: r.verdict, note: r.verdict_note, cmp: r.cmp, lo: str(r.lo), hi: str(r.hi), shift: r.shift, loNorm: str(r.lo_norm), hiNorm: str(r.hi_norm) } });
const check = (r: CheckRow, rows: CertRow[]): CertCheck => ({ id: r.id, nr: r.nr, supplierId: r.supplier_id, supplierName: r.supplier_name, orderId: r.order_id, articleRef: r.article_ref, articleText: r.article_text, batch: r.batch, certNo: r.cert_no,
  certKind: r.cert_kind, certDate: r.cert_date, specId: r.spec_id, fileKey: r.file_key, fileSha: r.file_sha256, fileName: r.file_name, note: r.note, status: r.status, verdict: r.verdict, verdictReason: r.verdict_reason,
  replacesId: r.replaces_id, replacedBy: r.replaced_by, voidReason: r.void_reason, defectId: r.defect_id, checkedBy: r.checked_by, checkedAt: r.checked_at, releasedBy: r.released_by, releasedAt: r.released_at,
  selfReleased: r.self_released, hash: r.hash, releaseBody: r.release_body, createdBy: r.created_by, createdAt: r.created_at, rows });

/** Alle Zeilen seitenweise (PostgREST begrenzt auf 1000 je Abruf) */
async function all<T>(table: string, cols: string, org: string, order: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb().from(table).select(cols).eq('org_id', org).order(order).order('id').range(from, from + 999);
    if (error) throw error;
    const part = (data ?? []) as unknown as T[];
    out.push(...part);
    if (part.length < 1000) break;
  }
  return out;
}
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

registerCertCloud({
  active: () => backendOf('pruefen') === 'supabase',
  load: async () => {
    const org = orgOrThrow();
    const [specs, checks, rows] = await Promise.all([
      all<SpecRow>('material_specs', '*', org, 'created_at'),
      all<CheckRow>('cert_checks', '*', org, 'created_at'),
      all<RowRow>('cert_check_rows', '*', org, 'created_at'),
    ]);
    const by = new Map<string, CertRow[]>();
    for (const r of rows) if (!r.removed) by.set(r.check_id, [...(by.get(r.check_id) ?? []), row(r)]);
    return { specs: specs.map(spec).reverse(), checks: checks.map((c) => check(c, by.get(c.id) ?? [])).reverse() };
  },
  specSave: async (d: SpecDraft, id) => {
    const body = { title: d.title, material: d.material, supplier_id: d.supplierId, article_ref: d.articleRef, note: d.note, items: d.items };
    const { error } = id ? await sb().from('material_specs').update(body).eq('id', id) : await sb().from('material_specs').insert({ id: uuid(), org_id: orgOrThrow(), ...body });
    fail(error);
  },
  specAction: async (kind, id, reason) => {
    const { error } = kind === 'release' ? await sb().rpc('cert_spec_release', { p_spec: id }) : kind === 'revise' ? await sb().rpc('cert_spec_revise', { p_spec: id }) : await sb().rpc('cert_spec_withdraw', { p_spec: id, p_reason: reason });
    fail(error);
  },
  checkSave: async (d: CheckDraft, id) => {
    const body = { supplier_id: d.supplierId, order_id: d.orderId, article_ref: d.articleRef, article_text: d.articleText, batch: d.batch, cert_no: d.certNo, cert_kind: d.certKind, cert_date: d.certDate, spec_id: d.specId,
      file_key: d.fileKey, file_sha256: d.fileSha, file_name: d.fileName, note: d.note };
    if (id) { const { error } = await sb().from('cert_checks').update(body).eq('id', id); fail(error); return id; }
    const nid = uuid();
    const { error } = await sb().from('cert_checks').insert({ id: nid, org_id: orgOrThrow(), ...body, ...(d.replacesId ? { replaces_id: d.replacesId } : {}) });
    fail(error);
    return nid;
  },
  rowSave: async (checkId, itemId, r: RowInput) => {
    const org = orgOrThrow();
    const { data, error } = await sb().from('cert_check_rows').select('id').eq('org_id', org).eq('check_id', checkId).eq('spec_item_id', itemId).eq('removed', false).maybeSingle();
    fail(error);
    const body = { raw_text: r.rawText, unit_cert: r.unitCert, text_value: r.textValue, text_ok: r.textOk, remark: r.remark };
    const res = data ? await sb().from('cert_check_rows').update(body).eq('id', (data as { id: string }).id) : await sb().from('cert_check_rows').insert({ id: uuid(), org_id: org, check_id: checkId, spec_item_id: itemId, ...body });
    fail(res.error);
  },
  checkAction: async (kind, id, o) => {
    const { error } = kind === 'submit' ? await sb().rpc('cert_check_submit', { p_check: id })
      : kind === 'return' ? await sb().rpc('cert_check_return', { p_check: id, p_reason: o.reason })
      : kind === 'release' ? await sb().rpc('cert_check_release', { p_check: id, p_special: o.special, p_reason: o.reason })
      : await sb().rpc('cert_check_void', { p_check: id, p_reason: o.reason });
    fail(error);
  },
  verify: async () => {
    const { data, error } = await sb().rpc('cert_check_verify', { p_org: orgOrThrow() });
    fail(error);
    return ((data ?? []) as { nr: string; ok: boolean }[]).map((x) => ({ nr: x.nr, ok: x.ok }));
  },
});
