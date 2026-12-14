// Reine Regeln für die Server-Route /api/process-event (AP D3b): welche Ereignisse es gibt und was an den
// Betreiber-Webhook weitergegeben wird.
import { aiConfig, type AiConfig } from './aiProxyLogic.ts';

export const PROCESS_EVENTS = [
  'pruefauftrag.angelegt', 'pruefauftrag.eingegangen', 'pruefauftrag.angefordert', 'pruefauftrag.an_pruefstelle',
  'pruefauftrag.in_pruefung', 'pruefauftrag.abgeschlossen', 'pruefauftrag.skiplot', 'pruefauftrag.umgebucht',
] as const;
export type ProcessEvent = (typeof PROCESS_EVENTS)[number];
export const isProcessEvent = (e: string): e is ProcessEvent => (PROCESS_EVENTS as readonly string[]).includes(e);

export const PROCESS_MAX_BYTES = 20_000;

/** Nur diese Felder eines Prüfauftrags verlassen die App */
const FIELDS = [
  'id', 'nr', 'createdAt', 'source', 'cat', 'orderNo', 'articleNo', 'article', 'supplier', 'qty', 'unit', 'expected', 'lagerort', 'requester', 'note',
  'reportId', 'stage', 'stageAt', 'due', 'bookedPlace', 'request', 'handoverQty', 'result', 'resultNote', 'protocolId', 'defectId', 'finalPlace',
  'skipLot', 'receivedAt', 'onTime',
];

export function processForwardBody(event: ProcessEvent, orgId: string, by: string, order: Record<string, unknown>, now = new Date()) {
  const auftrag: Record<string, unknown> = {};
  for (const k of FIELDS) if (order[k] !== undefined) auftrag[k] = order[k];
  return { app: 'ALL I CAN', event, ts: now.toISOString(), orgId, by, auftrag };
}

/** Ziel und Geheimnis nur aus der Server-Umgebung (gleiche Regeln wie beim KI-Zugang); unvollständig = nicht eingerichtet */
export const processConfig = (env: Record<string, string | undefined>): AiConfig | null =>
  aiConfig({ N8N_AI_WEBHOOK_URL: env.PROCESS_WEBHOOK_URL, N8N_AI_WEBHOOK_SECRET: env.PROCESS_WEBHOOK_SECRET });
