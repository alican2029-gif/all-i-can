// Vertreterregelung (E3-2): nur Supabase. Lesen über deputies_list / deputy_returns, Schreiben ausschließlich über RPC
// (deputy_save, deputy_revoke, deputy_return_seen, deputy_act_log) – Rechte, Ketten, Zeitraum und Audit prüft der Server.
import type { DeputyActRow, DeputyList, DeputyReturn } from '../deputyLogic';
import { getActiveOrg, runQueued } from './adapter';
import { sb } from './client';

const orgOrThrow = () => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};

export async function loadDeputiesCloud(): Promise<DeputyList> {
  const r = await sb().rpc('deputies_list', { p_org: orgOrThrow() });
  if (r.error) throw r.error;
  return r.data as DeputyList;
}
export async function loadDeputyReturnsCloud(): Promise<DeputyReturn[]> {
  const r = await sb().rpc('deputy_returns', { p_org: orgOrThrow() });
  if (r.error) throw r.error;
  return (Array.isArray(r.data) ? r.data : []) as DeputyReturn[];
}
export const saveDeputyCloud = (absent: string, deputy: string, from: string, to: string, note: string) => runQueued('konto', async () => {
  const r = await sb().rpc('deputy_save', { p_org: orgOrThrow(), p_absent: absent, p_deputy: deputy, p_from: from, p_to: to, p_note: note });
  if (r.error) throw r.error;
  return r.data as string;
}, { reload: false });
export const revokeDeputyCloud = (id: string) => runQueued('konto', async () => {
  const r = await sb().rpc('deputy_revoke', { p_org: orgOrThrow(), p_id: id });
  if (r.error) throw r.error;
}, { reload: false });
export const returnSeenCloud = (id: string) => runQueued('konto', async () => {
  const r = await sb().rpc('deputy_return_seen', { p_org: orgOrThrow(), p_id: id });
  if (r.error) throw r.error;
}, { reload: false });
/** „Im Auftrag von …“ protokollieren – nach der eigentlichen Aktion in der Gruppe „In Vertretung“ */
export const logDeputyActCloud = (absent: string, refType: string, refId: string, label: string, action: string) => runQueued('konto', async () => {
  const r = await sb().rpc('deputy_act_log', { p_org: orgOrThrow(), p_absent: absent, p_ref_type: refType, p_ref_id: refId, p_label: label, p_action: action });
  if (r.error) throw r.error;
}, { reload: false });
/** Handlungen „im Auftrag“ einer Vertretung – für Host/Administrator (RLS: sehen alle, die Betroffenen nur ihre eigenen) */
export async function loadDeputyActsCloud(deputyId: string): Promise<DeputyActRow[]> {
  const r = await sb().from('deputy_acts').select('ref_type, ref_id, ref_label, action, acted_at').eq('org_id', orgOrThrow()).eq('deputy_id', deputyId).order('acted_at', { ascending: true });
  if (r.error) throw r.error;
  return ((r.data ?? []) as { ref_type: string; ref_id: string; ref_label: string; action: string; acted_at: string }[])
    .map((a) => ({ refType: a.ref_type, refId: a.ref_id, label: a.ref_label, action: a.action, at: a.acted_at }));
}
