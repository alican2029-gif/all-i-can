// Nummernkreise (E2-2): Lesen über number_formats_get (alle Mitglieder), Schreiben nur über number_formats_save / counter_set
// (Host/Administrator, nie Tablet; der Server prüft verbindlich und schreibt den Audit-Trail mit altem und neuem Stand).
// Die Zeilen werden bei Bedarf geladen (Verwaltungsseite), nicht in den globalen Store.
import type { NumberFormat, NumberRow } from '../numberLogic';
import { getActiveOrg, runQueued } from './adapter';
import { sb } from './client';

const orgOrThrow = () => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};

const rowsOf = (d: unknown): NumberRow[] => (Array.isArray(d) ? (d as NumberRow[]) : []);

export async function loadNumbersCloud(): Promise<NumberRow[]> {
  const r = await sb().rpc('number_formats_get', { p_org: orgOrThrow() });
  if (r.error) throw r.error;
  return rowsOf(r.data);
}

/** Speichert die Formate der übergebenen Arten (ungeänderte Arten bleiben); Antwort = neuer Stand */
export const saveNumbersCloud = (formats: Record<string, NumberFormat>) => runQueued('konto', async () => {
  const r = await sb().rpc('number_formats_save', { p_org: orgOrThrow(), p_formats: formats });
  if (r.error) throw r.error;
  return rowsOf(r.data);
}, { reload: false });

/** Setzt die nächste zu vergebende Laufnummer (nur erhöhen; Absenken nur ohne Datensatz der Art) */
export const setCounterCloud = (key: string, next: number) => runQueued('konto', async () => {
  const r = await sb().rpc('counter_set', { p_org: orgOrThrow(), p_key: key, p_next: next });
  if (r.error) throw r.error;
  return r.data as { key: string; counter: number; next: number; changed: boolean };
}, { reload: false });
