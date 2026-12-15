// Reine Regeln für die Server-Route /api/ai (AP D3a): welche Aktionen erlaubt sind, wer sie auslösen darf,
// wie groß eine Anfrage sein darf und was an n8n weitergegeben wird.

/** Aktionen, die auch „Begrenzt bearbeiten“ und angemeldete Werker am Tablet nutzen (Fehler erfassen, LPA, Anlagen-KI) */
const REPORT_ACTIONS = ['defect_text', 'defect_sperre', 'classify_fehlerbild', 'lpa_actions', 'asset_chat'] as const;
const EDIT_ACTIONS = [
  'why_causes', 'ishikawa_7m', 'd3_containment', 'd5_actions', 'd6_check', 'd7_prevention', 'fmea_risks', 'fmea_detection',
  'checklist_items', 'import_checklist', 'import_process', 'import_scan', 'map_build', 'lists_build', 'guide_build', 'quiz_build', 'live_group', 'review_summary', 'proc_build', 'proc_text', 'pareto_top5', 'drawing_dimensions',
] as const;
/** Verbindungstest in der Verwaltung */
const ADMIN_ACTIONS = ['ping'] as const;

export type AiRight = 'can_report' | 'can_edit' | 'can_admin';

export const AI_ACTIONS: readonly string[] = [...REPORT_ACTIONS, ...EDIT_ACTIONS, ...ADMIN_ACTIONS];

/** Datenbank-Funktion, die für diese Aktion „wahr“ liefern muss; null = unbekannte Aktion */
export function aiRight(action: string): AiRight | null {
  if ((REPORT_ACTIONS as readonly string[]).includes(action)) return 'can_report';
  if ((EDIT_ACTIONS as readonly string[]).includes(action)) return 'can_edit';
  if ((ADMIN_ACTIONS as readonly string[]).includes(action)) return 'can_admin';
  return null;
}

/** Größte Anfrage in Bytes. Zeichnungen kommen als Base64-Datei mit. */
export const aiMaxBytes = (action: string) => (action === 'drawing_dimensions' ? 15_000_000 : action === 'import_scan' ? SCAN_MAX_BODY_BYTES : 100_000);
/** Aktionen mit langem Text bzw. Datei: längere Wartezeit, die lokale KI bekommt den Text ungekürzt */
export const LONG_ACTIONS: readonly string[] = ['import_checklist', 'import_process', 'guide_build', 'asset_chat'];
/** Wartezeit auf n8n. Zeichnungen: das Bildmodell liest die ganze Datei, deshalb länger. */
export const aiTimeoutMs = (action: string) => (action === 'drawing_dimensions' || action === 'import_scan' || LONG_ACTIONS.includes(action) ? 90_000 : 45_000);

/** Feste Zeichengrenze für den Datei-Import (6a-1) – gilt in der App und in beiden Server-Routen */
export const IMPORT_MAX_CHARS = 12_000;
/** Bildanleitung (guide_build) nimmt weniger */
export const IMPORT_GUIDE_MAX_CHARS = 6_000;
export function importTooLong(action: string, body: Record<string, unknown>): boolean {
  if (!action.startsWith('import_') || action === 'import_scan') return false;
  const text = (body.context as { text?: unknown } | undefined)?.text;
  return typeof text !== 'string' || text.length > IMPORT_MAX_CHARS;
}

// ---------- Foto und Scan (D7b): Bilder gehen als JPEG in Base64, nie als Datei ----------
/** Höchstens so viele Seiten bzw. Bilder je Auswertung */
export const SCAN_MAX_PAGES = 5;
/** Gesamtgröße aller Bilder (Base64-Zeichen); darunter bleibt die ganze Anfrage unter SCAN_MAX_BODY_BYTES */
export const SCAN_MAX_CHARS = 6_500_000;
/** Größte Anfrage für import_scan – gilt in /api/ai und /api/ollama (5 Seiten à 1.600 px liegen bei 1–3 MB) */
export const SCAN_MAX_BODY_BYTES = 8_000_000;
/** Zeichengrenze des abgelesenen Textes (wie beim Datei-Import) */
export const SCAN_TEXT_MAX = 12_000;
const JPEG_B64 = /^\/9j\/[A-Za-z0-9+/]+={0,2}$/;
/** true = die Bilder der Anfrage sind unzulässig (keine, zu viele, zu groß, kein JPEG) – nur für import_scan */
export function scanInvalid(action: string, body: Record<string, unknown>): boolean {
  if (action !== 'import_scan') return false;
  const imgs = body.images;
  if (!Array.isArray(imgs) || !imgs.length || imgs.length > SCAN_MAX_PAGES) return true;
  let total = 0;
  for (const i of imgs) {
    if (typeof i !== 'string' || !JPEG_B64.test(i)) return true;
    total += i.length;
  }
  return total > SCAN_MAX_CHARS;
}

/** Nur diese Felder gehen an n8n – alles andere aus dem Browser (auch Firmen-ID oder Adressen) wird verworfen */
const FIELDS = ['app', 'version', 'language', 'context', 'file', 'images', 'norms', 'group', 'article', 'description', 'catalog', 'year', 'items'];
export function aiForwardBody(action: string, body: Record<string, unknown>): Record<string, unknown> {
  if (action === 'ping') return { app: 'ALL I CAN', ping: true };
  const out: Record<string, unknown> = { action };
  for (const k of FIELDS) if (body[k] !== undefined && (k !== 'file' || action === 'drawing_dimensions') && (k !== 'images' || action === 'import_scan')) out[k] = body[k];
  return out;
}

export interface AiConfig { url: string; secret: string }
export const AI_SECRET_MIN = 24;
/** Ziel und Geheimnis kommen nur aus der Server-Umgebung; unvollständig = nicht eingerichtet */
export function aiConfig(env: Record<string, string | undefined>): AiConfig | null {
  const url = (env.N8N_AI_WEBHOOK_URL ?? '').trim(), secret = (env.N8N_AI_WEBHOOK_SECRET ?? '').trim();
  return /^https?:\/\/\S+$/.test(url) && secret.length >= AI_SECRET_MIN ? { url, secret } : null;
}
export const AI_SECRET_HEADER = 'x-allican-secret';

/** Meldungen an den Browser – bewusst ohne Adressen, Schlüssel oder Antworttexte des Ziels */
export const AI_ERROR = {
  off: 'n8n ist auf dem Server nicht eingerichtet.',
  action: 'Unbekannte KI-Aktion.',
  right: 'Für diese KI-Funktion fehlt das Recht.',
  size: 'Die Anfrage ist zu groß.',
  scan: 'Die Bilder sind unzulässig oder zu groß (höchstens 5 Seiten als JPEG).',
  invalid: 'Ungültige Anfrage.',
  down: 'KI-Dienst nicht erreichbar.',
  timeout: 'KI-Dienst: Zeitüberschreitung.',
} as const;

// Weiterleitung an die lokale KI (/api/ollama, AP D4b): Anmeldung, Firma und Recht je Aktion wie bei /api/ai (aiRight).
/** Modell-Liste (Verbindungstest, ohne Aktion) */
export const OLLAMA_TAGS_RIGHT: AiRight = 'can_edit';
/** Der erste Lauf nach dem Modellstart dauerte bis ca. 150 s */
export const OLLAMA_TIMEOUT_MS = 180_000;
export const OLLAMA_MAX_BYTES = 100_000;
/** Größte Anfrage je Aktion an die lokale KI (Bilder brauchen mehr) */
export const ollamaMaxBytes = (action: string) => (action === 'import_scan' ? SCAN_MAX_BODY_BYTES : OLLAMA_MAX_BYTES);
/** Meldung, wenn das lokale Modell keine Bilder lesen kann */
export const OLLAMA_NO_VISION = (model: string) => `Das lokale Modell „${model}“ kann keine Bilder lesen. Für Fotos und Scans bitte n8n (Claude) oder ein Vision-Modell (z. B. qwen2.5vl:7b) einstellen – oder die Datei von Hand anlegen.`;
export const ORG_HEADER = 'x-allican-org';
/** Anmeldung und Firma gehen nur an die eigene Weiterleitung – nie an eine eingetragene fremde Adresse */
export function isOwnOllamaProxy(url: string, origin: string): boolean {
  try {
    const u = new URL(url, origin);
    return u.origin === new URL(origin).origin && u.pathname.startsWith('/api/ollama/');
  } catch { return false; }
}

// ---------- KI-Einstellung je Firma (D5b) ----------
/** Erlaubte Modellnamen (wie der Constraint org_settings_ai_check) – keine Adressen, keine Leerzeichen */
export const AI_MODEL_RE = /^[a-zA-Z0-9._:-]{1,80}$/;
/** Anbieter und Modell der Firma gehen den Geräte-Einstellungen vor; die Ollama-Adresse bleibt je Gerät */
export function effectiveAiSettings<T extends object>(device: T, firm?: { provider: 'sim' | 'n8n' | 'ollama'; model: string }) {
  return firm ? { ...device, aiProvider: firm.provider, ollamaModel: firm.model } : device;
}
