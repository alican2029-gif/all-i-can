// Quiz-Entwurf aus einer Bildanleitung (D4): angebundene KI (n8n / Ollama, Aktion quiz_build), sonst bzw. bei Fehler die
// Regeln aus quizAiLogic. Verbindlich erst nach „Prüfen & übernehmen“ und dem Start durch die Moderation.
import { AI_SHORT, aiMode, remoteAi, type AiMode } from './aiBackend';
import { DRAFT_QUESTIONS, checkQuizDraft, ruleQuiz, type GuideQuizContext, type QuizDraft } from './quizAiLogic';

export interface QuizAiResult extends QuizDraft { origin: AiMode; note?: string }

export async function aiQuizFromGuide(c: GuideQuizContext): Promise<QuizAiResult> {
  const rules = (note?: string): QuizAiResult => ({ ...ruleQuiz(c), origin: 'sim', note });
  const mode = aiMode();
  if (mode === 'sim') return rules();
  try {
    const data = await remoteAi({ app: 'ALL I CAN – QM & QS Suite', version: 1, action: 'quiz_build', language: 'de', context: { anleitung: c, anzahl: DRAFT_QUESTIONS } }, mode === 'ollama' ? 180000 : 45000);
    const draft = checkQuizDraft(data);
    if (!draft.questions.length) throw new Error('keine verwertbaren Fragen');
    return { ...draft, origin: mode };
  } catch (e) {
    return rules(`${AI_SHORT[mode]} lieferte kein brauchbares Ergebnis (${(e as Error).message}). Es wurden die eingebauten Regeln verwendet.`);
  }
}
