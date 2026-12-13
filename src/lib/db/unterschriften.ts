// Unterschrift am Tablet (B4, Bereich „schulungen“, nur mit Supabase): RPCs aus supabase/migrations/*_unterschriften.sql.
// Die Bilder werden nicht in den Store geladen, sondern nur für den geöffneten Termin abgefragt.
import type { SignMethod, SignRow, Signature } from '../signLogic';
import { backendOf, reloadArea } from './adapter';
import { sb } from './client';

export const signAvailable = () => backendOf('schulungen') === 'supabase';
const rows = <T>(r: { data: unknown; error: { message: string } | null }): T[] => { if (r.error) throw new Error(r.error.message); return (r.data ?? []) as T[]; };

export async function signList(sessionId: string): Promise<SignRow[]> {
  return rows<{ employee_id: string; name: string; has_pin: boolean; signed_at: string | null; method: SignMethod | null }>(await sb().rpc('training_sign_list', { p_session: sessionId }))
    .map((r) => ({ employeeId: r.employee_id, name: r.name, hasPin: r.has_pin, signedAt: r.signed_at, method: r.method }));
}
export async function sign(sessionId: string, employeeId: string, image: string, pin: string | null): Promise<{ ok: boolean; msg?: string }> {
  const r = await sb().rpc('training_sign', { p_session: sessionId, p_employee: employeeId, p_image: image, p_pin: pin });
  if (r.error) throw new Error(r.error.message);
  return r.data as { ok: boolean; msg?: string };
}
export async function signaturesOf(sessionId: string): Promise<Signature[]> {
  return rows<{ employee_id: string; employee_name: string; method: SignMethod; image: string; signed_at: string; witness_name: string; hash: string; intact: boolean }>(await sb().rpc('training_signatures_of', { p_session: sessionId }))
    .map((r) => ({ employeeId: r.employee_id, name: r.employee_name, method: r.method, image: r.image, signedAt: r.signed_at, witness: r.witness_name, hash: r.hash, intact: r.intact }));
}
/** nach dem Sammeln: Audit-Trail und Termine neu laden */
export const reloadTrainings = () => reloadArea('schulungen').catch(() => undefined);
