// KI-Anbindung zentral: eingebaute Simulation, lokale KI (Ollama auf diesem Rechner) oder n8n (über /api/ai).
// HAFTUNG: Was hier zurückkommt, ist immer nur ein Entwurf – übernommen wird erst nach „Prüfen & übernehmen“.
import { REVIEW_SYSTEM, cleanSummary } from './reviewPrompt';
import { getState } from './store';
import { OLLAMA_TIMEOUT_MS, ORG_HEADER, isOwnOllamaProxy } from './aiProxyLogic';
import type { Settings } from '../types';

export type AiMode = 'sim' | 'n8n' | 'ollama';
/** Standard: über den App-Server (gleiche Adresse wie die App) – keine CORS-Probleme, funktioniert auch am Handy im WLAN.
 *  Alternativ direkt, z. B. http://localhost:11434 (dann muss Ollama den Browser-Zugriff erlauben). */
export const OLLAMA_DEFAULT_URL = '/api/ollama';
export const ollamaEndpoint = (base: string, name: 'tags' | 'chat') => {
  const b = (base || OLLAMA_DEFAULT_URL).trim().replace(/\/+$/, '');
  return /\/api\/ollama$/.test(b) ? `${b}/${name}` : `${b}/api/${name}`;
};
export const OLLAMA_DEFAULT_MODEL = 'qwen2.5:7b';

export function aiMode(s: Settings = getState().settings): AiMode {
  const p = s.aiProvider ?? 'sim';
  if (p === 'ollama' && !(s.ollamaModel ?? OLLAMA_DEFAULT_MODEL)) return 'sim';
  return p;
}
export const AI_LABEL: Record<AiMode, string> = { sim: 'Simulationsmodus', n8n: 'n8n über den App-Server', ollama: 'Lokale KI (Ollama)' };
export const AI_SHORT: Record<AiMode, string> = { sim: 'Simulation', n8n: 'n8n', ollama: 'Lokale KI' };

const M7 = ['Mensch', 'Maschine', 'Methode', 'Material', 'Mitwelt', 'Messung', 'Management'];
const SYSTEM = [
  'Du bist ein erfahrener Qualitätsmanager (ISO 9001, VDA, 8D, FMEA) in einem Produktionsbetrieb.',
  'Du schreibst Vorschläge für die App „ALL I CAN“. Ein Mensch prüft jeden Vorschlag, bevor er übernommen wird.',
  'Regeln: Schreibe auf Deutsch, sachlich, kurz, in der Sprache der Werkhalle. Erfinde keine Fakten, Messwerte, Namen oder Normnummern.',
  'Wo Angaben fehlen, setze „__“ als Lücke zum Ausfüllen. Antworte AUSSCHLIESSLICH mit einem gültigen JSON-Objekt nach dem vorgegebenen Schema.',
].join('\n');
const S = (shape: string) => `Antwort-Schema (JSON): ${shape}`;
const SUG = (extra = '') => `{"suggestions":[{"title":"kurzer Titel","text":"Vorschlagstext"${extra}}]}`;
const TASK: Record<string, [string, string]> = {
  defect_text: ['Formuliere 2 Varianten einer sachlichen Fehlerbeschreibung (Was, Wo, Wie viel, Soll/Ist).', S(SUG())],
  defect_sperre: ['Empfiehl, ob die betroffene Ware sofort gesperrt werden soll, mit kurzer Begründung. Genau 1 Vorschlag.', S(SUG(',"extra":{"value":true}')) + ' – "value" ist true (sperren) oder false.'],
  why_causes: ['Schlage 3 bis 5 mögliche technische Ursachen für die nächste Warum-Frage vor (je ein Satz).', S(SUG())],
  ishikawa_7m: [`Schlage 6 bis 10 mögliche Ursachen für ein Ishikawa-Diagramm vor, verteilt auf mindestens 4 verschiedene Kategorien (${M7.join(', ')}). Jede Ursache ein kurzer Satz.`, S(SUG(',"extra":{"category":"Maschine"}')) + ` – "category" genau einer von: ${M7.join(', ')}.`],
  d3_containment: ['Schlage Sofortmaßnahmen (D3) als einen Text vor und zusätzlich einen kurzen Entwurf einer Stellungnahme an den Kunden.', S('{"suggestions":[{"title":"D3 · Sofortmaßnahmen","text":"…","target":"d3Containment"},{"title":"D3 · Kunden-Stellungnahme (Entwurf)","text":"…","target":"d3Customer"}]}')],
  d5_actions: ['Schlage 3 dauerhafte Abstellmaßnahmen (D5) vor, die an der Ursache ansetzen, je eine Zeile.', S(SUG(',"extra":{"phase":"D5"}'))],
  d6_check: ['Beschreibe, wie die Wirksamkeit der Abstellmaßnahmen nachgewiesen wird (D6): Methode, Stichprobe, Zeitraum, Kriterium. Genau 1 Vorschlag.', S(SUG())],
  d7_prevention: ['Schlage Vorbeugung (D7) vor: 1 zusammenfassender Text (target "d7Text") und 2 konkrete Vorbeugemaßnahmen (target "measureDraft", extra.phase "D7").', S('{"suggestions":[{"title":"D7 · Vorbeugung (Text)","text":"…","target":"d7Text"},{"title":"D7 · Vorbeugemaßnahme","text":"…","target":"measureDraft","extra":{"phase":"D7"}}]}')],
  fmea_risks: ['Schlage 3 bis 5 FMEA-Zeilen (Prozess-FMEA) vor. Bewertung B, A, E jeweils ganze Zahl 1–10, realistisch, nicht schönrechnen.', S(SUG(',"extra":{"step":"Prozessschritt","effect":"Fehlerfolge","cause":"Fehlerursache","controls":"Entdeckungsmaßnahme","b":7,"a":4,"e":5}')) + ' – "text" fasst die Zeile in einem Satz zusammen.'],
  fmea_detection: ['Schlage 3 Entdeckungsmaßnahmen für die genannte FMEA-Zeile vor, die die Entdeckung (E) verbessern.', S(SUG(',"extra":{"rowId":"…"}')) + ' – "rowId" unverändert aus dem Kontext übernehmen.'],
  classify_fehlerbild: ['Ordne die Beschreibung genau einem Fehlerbild aus dem Katalog (Feld "catalog") zu. Wenn keines eindeutig passt, gib "" als name zurück.', S('{"name":"exakt ein Eintrag aus catalog oder leer","confidence":0.0,"reason":"ein Satz Begründung"}')],
  map_build: ['Erstelle aus der Unternehmensbeschreibung (Feld "beschreibung") eine Prozesslandkarte nach ISO 9001 und ein Organigramm: genau 3 Führungsprozesse, 4 bis 6 Kernprozesse in der Reihenfolge der Wertschöpfung (von der Kundenanfrage bis zur Lieferung), 3 bis 4 Unterstützungsprozesse. Rollen nur als Stellenbezeichnung, KEINE Personennamen. Jeder Prozess bekommt eine verantwortliche Rolle (owner = key einer Rolle). Fachbegriffe der Branche verwenden.', S('{"industry":"Branche","size":"klein | mittel | gross","units":[{"key":"gf","name":"Geschäftsführung","short":"GF","parent":null}],"roles":[{"key":"gf","title":"Geschäftsführung","unit":"gf","reportsTo":null,"staff":false}],"processes":[{"name":"Prozessname","type":"fuehrung | kern | unterstuetzung","owner":"key der Rolle","purpose":"Zweck in einem Satz","input":"","output":"","kpi":"Kennzahl"}],"notes":["kurzer Hinweis"]}')],
  lists_build: ['Schlage aus der Unternehmensbeschreibung (Feld "beschreibung") ZUSÄTZLICHE Einträge für die Auswahllisten vor (Feld "listen": erlaubte Listen mit Titel, vorhandenen Einträgen und erlaubten Merkmalen). Nur Einträge, die zur Beschreibung passen und noch fehlen – keine Umbenennungen, keine Wiederholungen vorhandener Einträge, höchstens 6 je Liste. Kurze Fachbegriffe der Werkhalle, keine Firmen- oder Personennamen. Wähle zusätzlich die passendste Vorlage aus "vorlagen".', S('{"industry":"Schlüssel aus vorlagen","suggestions":{"<listenschlüssel>":[{"label":"Eintrag","flags":["nur erlaubte Merkmale"],"reason":"ein kurzer Satz, warum"}]}}')],
  guide_build: ['Zerlege die Arbeitsanweisung (Feld "text") in eine Bildanleitung: höchstens 40 Schritte, je Schritt EINE Handlung als kurzer Titel im Befehlston (höchstens 60 Zeichen, besser unter 40), optional ein Hinweis (höchstens 160 Zeichen), Stufe "info", "achtung" oder "gefahr" (gefahr nur bei Verletzungsgefahr, dann Hinweis Pflicht) und 0 bis 3 Piktogramme aus "piktogramme". Nichts erfinden, was nicht im Text steht.', S('{"steps":[{"title":"Teil einlegen","hint":"","level":"info","pictos":["handschuhe"],"reason":"ein kurzer Satz, warum"}]}')],
  quiz_build: ['Erstelle aus der Bildanleitung (Feld "anleitung" mit titel, schutzausruestung, schritte) genau 5 Quizfragen für eine Unterweisung. Jede Frage hat genau eine richtige Antwort ("right") und drei eindeutig falsche, aber plausible Antworten ("wrong"). Frage nur ab, was in der Anleitung steht – vor allem Gefahren, Schutzausrüstung und Reihenfolge. Nichts erfinden. Frage höchstens 200 Zeichen, jede Antwort höchstens 100 Zeichen.', S('{"questions":[{"text":"Frage?","right":"richtige Antwort","wrong":["falsch 1","falsch 2","falsch 3"]}]}')],
  checklist_items: ['Schlage 4 bis 8 zusätzliche Prüfpunkte für die Checkliste (Feld "checklist" mit Titel, Art, Beschreibung und vorhandenen "items") vor, je eine kurze, mit Ja/Nein beantwortbare Frage in "text". Vorhandene Punkte nicht wiederholen.', S(SUG())],
  lpa_actions: ['Schlage zu jeder Abweichung (Feld "lpa.findings" mit itemId, question, note) genau eine Maßnahme vor, in "text" höchstens 150 Zeichen. "itemId" unverändert übernehmen.', S(SUG(',"extra":{"itemId":"…"}'))],
  review_summary: [REVIEW_SYSTEM + ' Die Kennzahlen stehen im Feld "kennzahlen".', S('{"text":"Absatz 1\\n\\nAbsatz 2\\n\\n1. Empfehlung\\n2. Empfehlung\\n3. Empfehlung"}')],
  proc_build: ["Erstelle aus den Stichworten (Feld \"stichworte\") einen Prozessablauf als Liste von Schritten in der richtigen Reihenfolge, höchstens 15. Eine Entscheidung bekommt type \"entscheidung\", als title eine Ja/Nein-Frage und in \"ja\" und \"nein\" jeweils den exakten title des Folgeschritts oder \"Ende\". Ein Schritt, der nur über einen Zweig erreicht wird und danach endet, bekommt \"danach\":\"Ende\". Erfinde keine Schritte, die nicht aus den Stichworten folgen.", S('{"steps":[{"title":"kurzer Titel","type":"schritt | entscheidung | dokument | daten | teilprozess","rolle":"ausführende Stelle","ja":"","nein":"","danach":""}]}')],
  proc_text: ["Schreibe für den Prozessschritt (Feld \"schritt\") eine Arbeitsanweisung in 2 bis 3 Sätzen: wer macht was, womit, und was ist das Ergebnis.", S('{"text":"2 bis 3 Sätze"}')],
  pareto_top5: ['Schlage für jeden der genannten Top-Fehler (Feld "items") eine Maßnahme, die erwartete Verbesserungsstufe und den wahrscheinlichen Verursacher vor.', S('{"suggestions":[{"key":"unverändert aus items","measure":"Maßnahme","improvement":50,"cause":"Verursacher (z. B. Lieferant, Montage, Konstruktion)","status":"offen"}]}') + ' – "improvement" genau einer von 0, 25, 50, 75, 100.'],
};

const TARGET: Record<string, string> = { defect_text: 'description', defect_sperre: 'blocked', why_causes: 'why', ishikawa_7m: 'ishikawa', d3_containment: 'd3Containment', d5_actions: 'measureDraft', d6_check: 'd6Method', d7_prevention: 'd7Text', fmea_risks: 'fmeaRow', fmea_detection: 'fmeaControls', checklist_items: 'checklistItem', lpa_actions: 'lpaMeasure' };
const ALLOWED: Record<string, string[]> = { d3_containment: ['d3Containment', 'd3Customer'], d7_prevention: ['d7Text', 'measureDraft'] };
const int10 = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 10 ? n : null; };
type Obj = Record<string, unknown>;

/** Antwort eines Modells in das Format bringen, das die App erwartet (wie der n8n-Workflow). Ungültiges wird verworfen. */
/** Kleine Modelle weichen gern vom Schema ab: Liste ohne Hülle, andere Schlüssel (vorschlaege, items, beschreibung …) */
function unwrap(data: unknown): Obj {
  if (Array.isArray(data)) return { suggestions: data };
  const d = (data ?? {}) as Obj;
  if (Array.isArray(d.suggestions)) return d;
  const arr = Object.values(d).find((v) => Array.isArray(v) && v.length && typeof v[0] === 'object');
  return arr ? { ...d, suggestions: arr } : d;
}
const txt = (s: Obj) => s.text ?? s.content ?? s.beschreibung ?? s.vorschlag ?? s.massnahme ?? s.maßnahme ?? s.measure ?? s.description;

export function shapeAnswer(action: string, raw: Obj): Obj {
  if (action === 'review_summary') return { text: cleanSummary(raw) };
  // Struktur-Vorlage: unverändert weiterreichen – geprüft wird in mapLogic.checkTemplate (gleiche Regeln wie die eingebaute Vorlage)
  if (action === 'map_build') { const r = (raw ?? {}) as Obj; return r.processes ? r : ((r.data as Obj) ?? r); }
  // Listen-Vorschläge (Paket 4b): unverändert weiterreichen – geprüft wird in industryAi.checkListSuggestions
  // Bildanleitung (AP 5d): unverändert weiterreichen – geprüft wird in guideLogic.checkGuideDraft
  if (action === 'guide_build') { const r = (raw ?? {}) as Obj; return r.steps ? r : ((r.data as Obj) ?? r); }
  // Quiz aus Bildanleitung (D4): unverändert weiterreichen – geprüft wird in quizAiLogic.checkQuizDraft
  if (action === 'quiz_build') { const r = (raw ?? {}) as Obj; return r.questions ? r : ((r.data as Obj) ?? r); }
  if (action === 'lists_build') { const r = (raw ?? {}) as Obj; return r.suggestions ? r : ((r.data as Obj) ?? r); }
  const data = unwrap(raw);
  if (action === 'proc_build') {
    const list = (data.steps ?? data.schritte ?? data.suggestions ?? []) as Obj[];
    const str = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 200) : '');
    return { steps: (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object' && str(x.title ?? x.titel)).slice(0, 30).map((x) => ({ title: str(x.title ?? x.titel), type: str(x.type ?? x.typ ?? x.art), rolle: str(x.rolle ?? x.role ?? x.wer), text: str(x.text), ja: str(x.ja ?? x.yes), nein: str(x.nein ?? x.no), danach: str(x.danach ?? x.next) })) };
  }
  if (action === 'proc_text') { const first = Array.isArray(data.suggestions) ? txt((data.suggestions as Obj[])[0] ?? {}) : undefined; return { text: String(data.text ?? data.anweisung ?? first ?? '').trim().slice(0, 900) }; }
  if (action === 'classify_fehlerbild') return { name: String(data.name ?? ''), confidence: Math.max(0, Math.min(1, Number(data.confidence) || 0)), reason: String(data.reason ?? 'Zuordnung durch KI (Entwurf).') };
  if (action === 'pareto_top5') {
    const ok = [0, 25, 50, 75, 100];
    const imp = (v: unknown) => { const n = parseInt(String(v ?? ''), 10); return ok.reduce((b, x) => (Math.abs(x - n) < Math.abs(b - n) ? x : b), 50); };
    return { suggestions: ((data.suggestions as Obj[]) ?? []).filter((x) => x && x.key && (x.measure ?? txt(x)) && !isNaN(parseInt(String(x.improvement ?? ''), 10))).map((x) => ({ key: String(x.key), measure: String(x.measure ?? txt(x)), improvement: imp(x.improvement), cause: String(x.cause ?? ''), status: 'offen' })) };
  }
  const out = ((data.suggestions as Obj[]) ?? []).map((s) => {
    if (!s || typeof s !== 'object') return null;
    const text = txt(s);
    if (!text || !String(text).trim()) return null;
    let target = String(s.target ?? TARGET[action]);
    if (!(ALLOWED[action] ?? [TARGET[action]]).includes(target)) target = TARGET[action];
    const extra: Obj = { ...((s.extra as Obj) ?? {}) };
    // Felder, die das Modell statt in „extra“ direkt in den Vorschlag schreibt
    for (const k of ['value', 'category', 'kategorie', 'phase', 'rowId', 'itemId', 'step', 'effect', 'cause', 'controls', 'b', 'a', 'e']) if (extra[k] === undefined && s[k] !== undefined) extra[k] = s[k];
    if (extra.category === undefined && extra.kategorie !== undefined) extra.category = extra.kategorie;
    if (typeof extra.category === 'string') { const c = M7.find((m) => m.toLowerCase() === String(extra.category).trim().toLowerCase()); if (c) extra.category = c; }
    if (action === 'defect_sperre') extra.value = extra.value === true || extra.value === 'true';
    if (action === 'ishikawa_7m' && !M7.includes(String(extra.category))) return null;
    if (action === 'd5_actions') extra.phase = 'D5';
    if (action === 'lpa_actions' && !extra.itemId) return null;   // ohne Bezug nicht zuordenbar
    if (target === 'measureDraft' && action === 'd7_prevention') extra.phase = 'D7';
    if (action === 'fmea_risks') {
      for (const k of ['b', 'a', 'e']) { extra[k] = int10(extra[k]); if (!extra[k]) return null; }
      for (const k of ['step', 'effect', 'cause', 'controls']) extra[k] = String(extra[k] ?? '__');
    }
    return { title: String(s.title ?? s.titel ?? 'KI-Vorschlag'), text: String(text).trim(), target, extra };
  }).filter(Boolean);
  return { suggestions: out };
}

export const parseJson = (raw: string): Obj => {
  try { return JSON.parse(raw) as Obj; } catch { /* weiter */ }
  const m = raw.replace(/```json|```/g, '').match(/\{[\s\S]*\}/);
  try { return m ? (JSON.parse(m[0]) as Obj) : {}; } catch { return {}; }
};

/** Anfrage an Ollama (/api/chat) für eine App-Aktion bauen */
export function buildOllamaRequest(body: Obj, model: string) {
  const action = String(body.action ?? '');
  const t = TASK[action];
  if (!t) throw new Error(`Die lokale KI kann „${action}“ nicht`);
  const kontext = JSON.stringify(body, null, 1).slice(0, 8000);
  return { model, stream: false, format: 'json', keep_alive: '30m', options: { temperature: 0.3 },
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: `Aufgabe: ${t[0]}\n${t[1]}\n\nKontext aus der App:\n${kontext}` }] };
}

/** Anmeldung und Firma für die eigene Ollama-Weiterleitung; bei direkter Ollama-Adresse bleibt beides im Browser */
async function ollamaHeaders(url: string): Promise<Record<string, string>> {
  if (!isOwnOllamaProxy(url, window.location.origin)) return {};
  const { accessToken, cloudState } = await import('./db/cloudAuth');
  const orgId = cloudState().orgId;
  if (!orgId) throw new Error('Die lokale KI braucht die Anmeldung mit Datenbank');
  return { Authorization: `Bearer ${await accessToken()}`, [ORG_HEADER]: orgId };
}

/** Aufruf von /api/ai mit Anmeldung und gewählter Firma */
async function serverAi<T>(body: Obj, signal: AbortSignal): Promise<T> {
  const { api, cloudState } = await import('./db/cloudAuth');
  const orgId = cloudState().orgId;
  if (!orgId) throw new Error('n8n braucht die Anmeldung mit Datenbank');
  return api<T>('/api/ai', { ...body, orgId }, 'POST', signal);
}

/** Verbindungstest n8n (Verwaltung) */
export async function pingN8n(): Promise<{ ok: boolean; msg: string }> {
  try {
    const r = await serverAi<{ ok?: boolean }>({ action: 'ping' }, AbortSignal.timeout(50000));
    return r.ok ? { ok: true, msg: 'Verbindung zu n8n steht.' } : { ok: false, msg: 'n8n antwortet, aber nicht wie der ALL-I-CAN-Workflow.' };
  } catch (e) {
    return { ok: false, msg: (e as Error).message };
  }
}

/** Eine KI-Anfrage an das eingestellte Ziel. Liefert die Antwort im n8n-Format oder wirft einen Fehler. */
export async function remoteAi(body: Obj, timeoutMs = 120000): Promise<Obj> {
  const s = getState().settings;
  const mode = aiMode(s);
  const ctl = new AbortController();
  // Lokal rechnen dauert, beim ersten Lauf nach dem Modellstart besonders (etwas länger als der Server wartet)
  const to = setTimeout(() => ctl.abort(), mode === 'ollama' ? Math.max(timeoutMs, OLLAMA_TIMEOUT_MS + 10_000) : timeoutMs);
  try {
    // n8n nur über den App-Server: Adresse und Geheimnis kennt der Browser nicht
    if (mode === 'n8n') return await serverAi<Obj>(body, ctl.signal);
    if (mode === 'ollama') {
      const action = String(body.action ?? '');
      const url = ollamaEndpoint(s.ollamaUrl ?? OLLAMA_DEFAULT_URL, 'chat');
      const res = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(await ollamaHeaders(url)) }, signal: ctl.signal,
        body: JSON.stringify(buildOllamaRequest(body, s.ollamaModel || OLLAMA_DEFAULT_MODEL)),
      });
      const j = (await res.json().catch(() => ({}))) as { message?: { content?: string }; error?: string };
      if (!res.ok || j.error) throw new Error(j.error || `Ollama antwortet mit HTTP ${res.status}`);
      return shapeAnswer(action, parseJson(j.message?.content ?? ''));
    }
    throw new Error('Keine KI eingestellt');
  } finally { clearTimeout(to); }
}

/** Lokale KI prüfen: läuft Ollama, welche Modelle gibt es? */
export async function pingOllama(url: string): Promise<{ ok: boolean; msg: string; models: string[] }> {
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 12000);
    const target = ollamaEndpoint(url, 'tags');
    const r = await fetch(target, { headers: await ollamaHeaders(target), signal: ctl.signal });
    clearTimeout(to);
    const j = (await r.json().catch(() => ({}))) as { models?: { name: string }[]; error?: string };
    if (r.status === 401 || r.status === 403) return { ok: false, msg: j.error || 'Keine Berechtigung für die lokale KI.', models: [] };
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    const models = (j.models ?? []).map((m) => m.name);
    return { ok: r.ok && models.length > 0, msg: models.length ? `Ollama läuft – ${models.length} Modell(e) gefunden.` : 'Ollama läuft, aber es ist kein Modell installiert (Terminal: ollama pull qwen2.5:7b).', models };
  } catch (e) {
    return { ok: false, msg: `Keine Verbindung zu Ollama: ${(e as Error).message}. Bitte prüfen: Läuft die Ollama-App (Symbol in der Menüleiste)? Ist ALL I CAN mit „npm run dev“ bzw. dem Start-Symbol gestartet (die Testseite allein reicht nicht)?`, models: [] };
  }
}
