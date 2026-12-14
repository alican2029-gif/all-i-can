// Quizfragen aus einer freigegebenen Bildanleitung (Phase D, D4): reine Logik – was an die KI geht, Prüfung und
// Mischen der Antwort und der Regel-Fallback ohne KI. Ergebnis ist immer ein Entwurf.
import type { Bildanleitung, QuizQuestionDraft } from '../types';
import { cleanText } from './liveBoardLogic.ts';
import { GUIDE_PICTOS, PSA_KEYS } from './guideLogic.ts';
import { MAX_OPTIONS, OPTION_MAX, QUESTION_MAX, QUESTION_MIN } from './liveQuizLogic.ts';

/** So viele Fragen werden vorgeschlagen */
export const DRAFT_QUESTIONS = 5;

export interface GuideQuizContext {
  titel: string;
  schutzausruestung: string[];
  schritte: { nr: number; titel: string; hinweis: string; stufe: string }[];
}
/** Nur Text der Anleitung – keine Fotos, Videos, Artikel, Namen oder Nachweise */
export function guideQuizContext(title: string, g: Pick<Bildanleitung, 'psa' | 'steps'>): GuideQuizContext {
  const psa = PSA_KEYS.filter((k) => g.psa.includes(k) || g.steps.some((s) => s.pictos.includes(k)));
  return {
    titel: cleanText(title),
    schutzausruestung: psa.map((k) => GUIDE_PICTOS[k].label),
    schritte: g.steps.map((s, i) => ({ nr: i + 1, titel: cleanText(s.title), hinweis: cleanText(s.hint), stufe: s.level })),
  };
}

type Obj = Record<string, unknown>;
type Rand = () => number;
export interface QuizDraft { questions: QuizQuestionDraft[]; dropped: number }

const key = (t: string) => t.toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]+/gu, '');
function shuffle<T>(list: readonly T[], random: Rand): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** Eine Frage aus richtiger und falschen Antworten: Doppelte raus, Reihenfolge gemischt; null = unbrauchbar */
function question(text: string, right: string, wrong: string[], random: Rand): QuizQuestionDraft | null {
  const t = cleanText(text), r = cleanText(right);
  if (t.length < QUESTION_MIN || t.length > QUESTION_MAX || !key(r) || r.length > OPTION_MAX) return null;
  const seen = new Set([key(r)]);
  const rest: string[] = [];
  for (const w of wrong.map(cleanText)) {
    if (!key(w) || w.length > OPTION_MAX || seen.has(key(w))) continue;
    seen.add(key(w)); rest.push(w);
  }
  if (!rest.length) return null;
  const options = shuffle([r, ...rest.slice(0, MAX_OPTIONS - 1)], random);
  return { text: t, options, correct: options.indexOf(r) + 1 };
}

/** Antwort der KI prüfen. Erwartet { questions: [{ text, right, wrong[] }] }; auch options + correct (ab 1) wird angenommen. */
export function checkQuizDraft(data: unknown, random: Rand = Math.random): QuizDraft {
  const d = (data ?? {}) as Obj;
  const list = Array.isArray(data) ? data : Array.isArray(d.questions) ? d.questions : Array.isArray(d.fragen) ? d.fragen : [];
  const questions: QuizQuestionDraft[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const raw of list as Obj[]) {
    const x = (raw && typeof raw === 'object' ? raw : {}) as Obj;
    const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
    const strs = (v: unknown) => (Array.isArray(v) ? v.map(str) : []);
    let right = str(x.right ?? x.richtig);
    let wrong = strs(x.wrong ?? x.falsch);
    if (!right && Array.isArray(x.options)) {
      const i = Number(x.correct) - 1;
      const options = strs(x.options);
      if (Number.isInteger(i) && options[i] !== undefined) { right = options[i]; wrong = options.filter((_, j) => j !== i); }
    }
    const q = question(str(x.text ?? x.question ?? x.frage), right, wrong, random);
    if (!q || seen.has(key(q.text)) || questions.length >= DRAFT_QUESTIONS) { dropped++; continue; }
    seen.add(key(q.text));
    questions.push(q);
  }
  return { questions, dropped };
}

/** Ohne KI: Fragen zu Schutzausrüstung, Gefahren-/Achtung-Hinweisen und Reihenfolge – nur aus der Anleitung selbst */
export function ruleQuiz(c: GuideQuizContext, random: Rand = Math.random): QuizDraft {
  const out: (QuizQuestionDraft | null)[] = [];
  if (c.schutzausruestung.length) {
    const others = PSA_KEYS.map((k) => GUIDE_PICTOS[k].label).filter((l) => !c.schutzausruestung.includes(l));
    out.push(question(`Welche Schutzausrüstung gehört zur Anleitung „${c.titel.slice(0, 120)}“?`, c.schutzausruestung.join(', '), shuffle(others, random), random));
  }
  const hinted = c.schritte.filter((s) => s.hinweis);
  for (const s of hinted.filter((x) => x.stufe !== 'info')) {
    out.push(question(`Worauf ist beim Schritt „${s.titel}“ besonders zu achten?`, s.hinweis,
      shuffle(hinted.filter((x) => x.nr !== s.nr).map((x) => x.hinweis), random), random));
  }
  for (const [i, s] of c.schritte.slice(0, -1).entries()) {
    const next = c.schritte[i + 1];
    out.push(question(`Was folgt direkt nach dem Schritt „${s.titel}“?`, next.titel,
      shuffle(c.schritte.filter((x) => x.nr !== next.nr && x.nr !== s.nr).map((x) => x.titel), random), random));
  }
  const seen = new Set<string>();
  const questions = out.filter((q): q is QuizQuestionDraft => !!q && !seen.has(key(q.text)) && !!seen.add(key(q.text))).slice(0, DRAFT_QUESTIONS);
  return { questions, dropped: 0 };
}
