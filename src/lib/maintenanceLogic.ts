// Täglicher Wartungslauf (AP H4, POST /api/maintenance): Aufbewahrungsfrist des Anlagen-KI-Protokolls und abgelaufene Live-Sitzungen.
// Reine Regeln, damit Route und Tests dieselben Werte nutzen.

/** Aufbewahrungsfrist des Chat-Protokolls der Anlagen-KI in Tagen (Entscheidung 16.12.2026) */
export const AI_LOG_RETENTION_DAYS = 90;
/** Untergrenze der Datenbank-Funktion `asset_ai_log_expire` */
export const AI_LOG_MIN_DAYS = 30;

/** Frist in Tagen: Standard 90; eine gesetzte Variable `AI_LOG_RETENTION_DAYS` darf sie ändern, nie unter 30, ungültige Werte = Standard */
export function retentionDays(raw?: string): number {
  const n = Number((raw ?? '').trim());
  if (!raw || !Number.isInteger(n)) return AI_LOG_RETENTION_DAYS;
  return Math.min(Math.max(n, AI_LOG_MIN_DAYS), 3650);
}

/** Stichtag: alles, was vor diesem Zeitpunkt gefragt wurde, wird geschwärzt */
export const retentionCutoff = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

/** Das Ergebnis nach außen: nur Zähler, nie Namen, IDs oder Texte */
export interface MaintenanceTotals { firmen: number; geschwaerzt: number; live_geschlossen: number; fehler: number }
export const emptyTotals = (): MaintenanceTotals => ({ firmen: 0, geschwaerzt: 0, live_geschlossen: 0, fehler: 0 });
