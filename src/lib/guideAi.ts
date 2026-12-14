// Bildanleitung aus vorhandenem Text (AP 5d): angebundene KI (n8n / Ollama, Aktion guide_build) oder ohne KI bzw. bei Fehler die
// eingebauten Regeln (ruleGuideSteps). Ergebnis ist immer ein Entwurf – verbindlich erst nach „Prüfen & Übernehmen“ im Editor.
import { AI_SHORT, aiMode, remoteAi, type AiMode } from './aiBackend';
import { GUIDE_PICTOS, PICTO_KEYS, checkGuideDraft, ruleGuideSteps, type GuideDraftStep } from './guideLogic';

export interface GuideAiResult { steps: GuideDraftStep[]; mode: AiMode; note?: string }
const pause = () => new Promise((r) => setTimeout(r, 300));

export async function aiGuideSteps(text: string): Promise<GuideAiResult> {
  const t = text.trim().slice(0, 6000);
  const rules = (note?: string): GuideAiResult => ({ steps: ruleGuideSteps(t), mode: 'sim', note });
  const mode = aiMode();
  if (mode === 'sim') { await pause(); return rules(); }
  try {
    const data = await remoteAi({ app: 'ALL I CAN – QM & QS Suite', version: 1, action: 'guide_build', language: 'de',
      context: { text: t, piktogramme: PICTO_KEYS.map((k) => ({ key: k, bedeutung: GUIDE_PICTOS[k].label })) } }, mode === 'ollama' ? 150000 : 100000);
    const steps = checkGuideDraft(data);
    if (!steps.length) throw new Error('keine verwertbaren Schritte');
    return { steps, mode, note: `Vorschlag von ${AI_SHORT[mode]} – jeden Schritt prüfen.` };
  } catch (e) {
    return rules(`${mode === 'ollama' ? 'Lokale KI (Ollama)' : 'n8n-Webhook'} lieferte kein brauchbares Ergebnis (${(e as Error).message}). Es wurden die eingebauten Regeln verwendet.`);
  }
}
