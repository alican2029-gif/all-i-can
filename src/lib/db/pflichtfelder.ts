// Pflichtfelder (E2-5): Lesen über required_fields_get (alle Mitglieder), Schreiben nur über required_fields_save
// (Host/Administrator, nie Tablet; Audit mit altem und neuem Stand). Zeilen werden bei Bedarf geladen und kurz zwischengespeichert.
import type { RequiredFormRow, RequiredLevel } from '../requiredLogic';
import { getActiveOrg, runQueued } from './adapter';
import { sb } from './client';

const orgOrThrow = () => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
const rowsOf = (d: unknown): RequiredFormRow[] => (Array.isArray(d) ? (d as RequiredFormRow[]) : []);

export async function loadRequiredCloud(): Promise<RequiredFormRow[]> {
  const r = await sb().rpc('required_fields_get', { p_org: orgOrThrow() });
  if (r.error) throw r.error;
  return rowsOf(r.data);
}

/** fields = Stufe je Feld (Server-Prüfung an); null = Server-Prüfung für dieses Formular aus */
export const saveRequiredCloud = (form: string, fields: Record<string, RequiredLevel> | null) => runQueued('konto', async () => {
  const r = await sb().rpc('required_fields_save', { p_org: orgOrThrow(), p_form: form, p_fields: fields });
  if (r.error) throw r.error;
  return rowsOf(r.data);
}, { reload: false });
