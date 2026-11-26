// KI-Vorlagen-Generator für Prozesslandkarte & Organigramm: angebundene KI (Ollama / n8n) oder die eingebauten Branchen-Regeln.
// Jede Antwort geht durch checkTemplate – eine KI kann also nur liefern, was auch die Regeln akzeptieren. Ergebnis ist immer ein Entwurf.
import { AI_SHORT, aiMode, remoteAi, type AiMode } from './aiBackend';
import { checkTemplate, templateFor, type MapTemplate } from './mapLogic';

export interface MapAiResult { value: MapTemplate; mode: AiMode; note?: string }
const pause = () => new Promise((r) => setTimeout(r, 450));

export async function aiMapTemplate(description: string): Promise<MapAiResult> {
  const local = () => templateFor(description);
  const mode = aiMode();
  if (mode === 'sim') { await pause(); return { value: local(), mode }; }
  try {
    const data = await remoteAi({ app: 'ALL I CAN – QM & QS Suite', version: 1, action: 'map_build', language: 'de', context: { beschreibung: description.slice(0, 1500) } }, mode === 'ollama' ? 150000 : 45000);
    const t = checkTemplate(data);
    if (!t) throw new Error('keine gültige Struktur mit Kernprozessen');
    const counts = { f: t.processes.filter((p) => p.type === 'fuehrung').length, u: t.processes.filter((p) => p.type === 'unterstuetzung').length };
    if (!counts.f || !counts.u) throw new Error('Führungs- oder Unterstützungsprozesse fehlen');
    return { value: { ...t, notes: [`Vorschlag von ${AI_SHORT[mode]} – alle Angaben prüfen.`, ...t.notes] }, mode };
  } catch (e) {
    return { value: local(), mode: 'sim', note: `${mode === 'ollama' ? 'Lokale KI (Ollama)' : 'n8n-Webhook'} lieferte kein brauchbares Ergebnis (${(e as Error).message}). Es wurden die eingebauten Branchen-Vorlagen verwendet.` };
  }
}
