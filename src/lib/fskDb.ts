// Supabase-Anbindung der Fehlersammelkarte (vorbereitet, im Prototyp nicht aktiv – dort kommen die Zeilen aus rowsFromDefects).
// Die Datenbank gruppiert (supabase/pending/fehlersammelkarte.sql, Funktion fsk_counts), das Frontend rechnet nur noch Matrix, Trend und Warnungen.
//
// Beispiel beim Umstieg (supabase-js, nur anon/publishable Key im Frontend):
//   const from = addDaysISO(todayISO(), -36);                 // 7 Tage + 30 Tage Basis für die Trend-Warnungen
//   const { data, error } = await supabase.rpc('fsk_counts', { p_org: orgId, p_from: from, p_to: todayISO(), p_origin: 'alle' });
//   if (error) throw error;
//   const rows = (data as FskCountRow[]).map(fromDb);       // → buildMatrix(rows, …), anomalies(rows, …)
import type { FskOrigin, FskRow, FskShift } from './fskLogic';

/** Eine Zeile aus public.fsk_counts(p_org, p_from, p_to, p_origin) */
export interface FskCountRow { day: string; type: string; location: string; shift: FskShift; origin: FskOrigin; n: number; qty: number }
export interface FskCountArgs { p_org: string; p_from: string; p_to: string; p_origin?: 'alle' | FskOrigin }

/** Ausschnitt für den Datenbank-Typ (`supabase gen types typescript`) */
export interface FskDatabase {
  public: {
    Views: { fsk_source: { Row: { org_id: string; created_at: string; error_type: string; location: string; qty: number; origin: FskOrigin }; Relationships: [] } };
    Functions: { fsk_counts: { Args: FskCountArgs; Returns: FskCountRow[] } };
  };
}

/** Datenbank-Zeile → Auswertungs-Zeile (Zahlen absichern, Datum als YYYY-MM-DD) */
export const fromDb = (r: FskCountRow): FskRow => ({
  day: String(r.day).slice(0, 10), type: r.type, location: r.location || '–', shift: r.shift, origin: r.origin,
  n: Number(r.n) || 0, qty: Number(r.qty) || 0,
});
