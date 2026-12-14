// Datei-Import (Phase D, 6a-1): angebundene KI (Ollama / n8n) oder die eingebauten Regeln. Das Ergebnis ist immer ein
// Entwurf – verbindlich wird nichts, angelegt erst nach „Prüfen & übernehmen“.
import type { ChecklistKind, ProcFlow, ProcRole } from '../types';
import { AI_SHORT, aiMode, remoteAi, type AiMode } from './aiBackend';
import { checkImportItems, checkImportSteps, cleanImportText, ruleImportItems, ruleImportSteps, type ImportItem } from './importLogic';
import { checkFlow, flowFromSteps } from './procLogic';

export interface ImportResult<T> { value: T; mode: AiMode; note?: string }
const APP = { app: 'ALL I CAN – QM & QS Suite', version: 1, language: 'de' };
const why = (mode: AiMode, e: unknown) => `${mode === 'ollama' ? 'Lokale KI (Ollama)' : 'n8n-Webhook'} lieferte kein brauchbares Ergebnis (${(e as Error).message}). Es wurden die eingebauten Regeln verwendet.`;
const pause = () => new Promise((r) => setTimeout(r, 300));
const timeout = (mode: AiMode) => (mode === 'ollama' ? 150000 : 100000);

export async function aiImportChecklist(text: string, kind: ChecklistKind): Promise<ImportResult<ImportItem[]>> {
  const t = cleanImportText(text);
  const rules = (note?: string): ImportResult<ImportItem[]> => ({ value: ruleImportItems(t), mode: 'sim', note });
  const mode = aiMode();
  if (mode === 'sim') { await pause(); return rules(); }
  try {
    const data = await remoteAi({ ...APP, action: 'import_checklist', context: { art: kind, text: t } }, timeout(mode));
    const value = checkImportItems(data);
    if (!value.length) throw new Error('keine verwertbaren Prüfpunkte');
    return { value, mode, note: `Vorschlag von ${AI_SHORT[mode]} – jeden Punkt prüfen.` };
  } catch (e) { return rules(why(mode, e)); }
}

export async function aiImportProcess(text: string, baseRoles: ProcRole[] = []): Promise<ImportResult<ProcFlow>> {
  const t = cleanImportText(text);
  const rules = (note?: string): ImportResult<ProcFlow> => ({ value: flowFromSteps(ruleImportSteps(t), baseRoles), mode: 'sim', note });
  const mode = aiMode();
  if (mode === 'sim') { await pause(); return rules(); }
  try {
    const data = await remoteAi({ ...APP, action: 'import_process', context: { text: t } }, timeout(mode));
    const steps = checkImportSteps(data);
    if (steps.length < 2) throw new Error('keine Schrittliste');
    const flow = flowFromSteps(steps, baseRoles);
    // Struktur-Fehler nicht durchlassen – RACI-Lücken füllt der Mensch
    const structural = checkFlow(flow).filter((i) => i.level === 'err' && !/R\)|1-A-Regel/.test(i.text));
    if (structural.length) throw new Error(`Ablauf unvollständig: ${structural[0].text}`);
    return { value: flow, mode, note: `Vorschlag von ${AI_SHORT[mode]} – jeden Schritt prüfen.` };
  } catch (e) { return rules(why(mode, e)); }
}
