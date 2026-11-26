// KI-Helfer des Prozess-Generators: angebundene KI (Ollama / n8n), sonst die eingebauten Regeln. Ergebnis ist immer ein Entwurf.
import type { ProcFlow, ProcNode, ProcRole } from '../types';
import { AI_SHORT, aiMode, remoteAi, type AiMode } from './aiBackend';
import { checkFlow, flowFromSteps, hasR, instructionFor, isActivity, rolesWith, stepsFromKeywords, type AiStep } from './procLogic';

export interface ProcAiResult<T> { value: T; mode: AiMode; note?: string }
const why = (mode: AiMode, e: unknown) => `${mode === 'ollama' ? 'Lokale KI (Ollama)' : 'n8n-Webhook'} lieferte kein brauchbares Ergebnis (${(e as Error).message}). Es wurden die eingebauten Regeln verwendet.`;
const pause = () => new Promise((r) => setTimeout(r, 350));

/** Stichworte → Prozess-Gerüst. Die Antwort einer KI wird wie jede Eingabe geprüft; ist sie methodisch falsch, greifen die Regeln. */
export async function aiBuild(keywords: string, baseRoles: ProcRole[]): Promise<ProcAiResult<ProcFlow>> {
  const local = () => flowFromSteps(stepsFromKeywords(keywords), baseRoles);
  const mode = aiMode();
  if (mode === 'sim') { await pause(); return { value: local(), mode }; }
  try {
    const data = await remoteAi({ app: 'ALL I CAN – QM & QS Suite', version: 1, action: 'proc_build', language: 'de', context: { stichworte: keywords.slice(0, 2000), rollen: baseRoles.map((r) => r.name) } }, mode === 'ollama' ? 120000 : 30000);
    const steps = (data.steps as AiStep[]) ?? [];
    if (!Array.isArray(steps) || steps.length < 2) throw new Error('keine Schrittliste');
    const flow = flowFromSteps(steps, baseRoles);
    // Struktur-Fehler (Sackgasse, fehlender Ausgang, Schleife ohne Ende) nicht durchlassen – RACI-Lücken füllt der Mensch
    const structural = checkFlow(flow).filter((i) => i.level === 'err' && !/R\)|1-A-Regel/.test(i.text));
    if (structural.length) throw new Error(`Ablauf unvollständig: ${structural[0].text}`);
    return { value: flow, mode };
  } catch (e) { return { value: local(), mode: 'sim', note: why(mode, e) }; }
}

/** Arbeitsanweisung in 2–3 Sätzen zu einem Schritt */
export async function aiText(flow: ProcFlow, node: ProcNode, docTitle: string): Promise<ProcAiResult<string>> {
  const local = () => instructionFor(flow, node);
  const mode = aiMode();
  if (mode === 'sim') { await pause(); return { value: local(), mode }; }
  try {
    const data = await remoteAi({ app: 'ALL I CAN – QM & QS Suite', version: 1, action: 'proc_text', language: 'de', context: {
      prozess: docTitle, schritt: { titel: node.title, art: node.kind, ausfuehrend: rolesWith(flow, node, hasR).map((r) => r.name), input: node.input, output: node.output },
      ablauf: flow.nodes.filter((n) => isActivity(n.kind)).map((n) => n.title).slice(0, 20),
    } }, mode === 'ollama' ? 120000 : 30000);
    const text = String(data.text ?? '').trim();
    if (text.length < 25) throw new Error('Text zu kurz');
    return { value: text, mode };
  } catch (e) { return { value: local(), mode: 'sim', note: why(mode, e) }; }
}

export const aiSourceLabel = (m: AiMode) => (m === 'sim' ? 'Eingebaute Regeln' : AI_SHORT[m]);
