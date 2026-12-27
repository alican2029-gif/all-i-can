// Quizfragen aus einer freigegebenen Bildanleitung (D4): Entwurf erzeugen, Herkunft des Entwurfs zeigen (KI oder Regeln),
// erst „Prüfen & übernehmen“ füllt den Editor. QuizSourceNote zeigt die gespeicherte Herkunft an der Sitzung.
import { useEffect, useState } from 'react';
import { LuCheck, LuSparkles, LuUnlink } from 'react-icons/lu';
import type { QuizQuestionDraft, QuizSource } from '../types';
import { act, useStore } from '../lib/store';
import { fetchQuizSource, unlinkQuizSource } from '../lib/db/sitzungen';
import { optionLetter, sourceLine } from '../lib/liveQuizLogic';
import { aiQuizFromGuide, type QuizAiResult } from '../lib/quizAi';
import { guideQuizContext } from '../lib/quizAiLogic';
import { toast } from '../lib/toast';
import { Btn, Notice } from './ui';

export interface GuideOrigin { documentId: string; nr: string; title: string; revision: number; origin: string }

const ORIGIN = { ollama: 'KI-Entwurf (Lokale KI / Ollama)', n8n: 'KI-Entwurf (n8n)', sim: 'Regel-Entwurf ohne KI' } as const;

export function QuizFromGuide({ source, onApply, onUnlink }: { source: GuideOrigin | null; onApply: (q: QuizQuestionDraft[], s: GuideOrigin) => void; onUnlink: () => void }) {
  const documents = useStore((s) => s.dokumente);
  const guides = (documents ?? []).flatMap((d) => {
    const r = d.mode === 'anleitung' && !d.withdrawnAt ? d.revisions.find((x) => x.status === 'gueltig') : undefined;
    return r?.guide ? [{ id: d.id, nr: d.nr, title: d.title, rev: r.rev, guide: r.guide }] : [];
  });
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ result: QuizAiResult; from: GuideOrigin } | null>(null);
  const [none, setNone] = useState('');

  const generate = async () => {
    const g = guides.find((x) => x.id === pick);
    if (!g) return;
    setBusy(true); setDraft(null); setNone('');
    const result = await aiQuizFromGuide(guideQuizContext(g.title, g.guide));
    if (result.questions.length) setDraft({ result, from: { documentId: g.id, nr: g.nr, title: g.title, revision: g.rev, origin: ORIGIN[result.origin] } });
    else setNone(result.note ?? 'Aus dieser Anleitung lassen sich ohne KI keine Fragen bilden.');
    setBusy(false);
  };
  const apply = () => {
    if (!draft) return;
    const { result, from } = draft;
    if (result.origin !== 'sim') act.logAI('dok', from.documentId, from.nr, `Quiz-Entwurf mit ${result.questions.length} Fragen aus Rev. ${from.revision} (${from.origin}${result.dropped ? `, ${result.dropped} verworfen` : ''})`);
    onApply(result.questions, from);
    setDraft(null);
  };

  return (
    <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3" data-testid="quiz-from-guide">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1"><span className="mb-1 block text-xs font-semibold text-slate-700">Aus freigegebener Bildanleitung</span>
          <select value={pick} disabled={busy || !guides.length} onChange={(e) => setPick(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" data-testid="quiz-guide">
            <option value="">{guides.length ? 'Anleitung wählen …' : 'keine freigegebene Bildanleitung'}</option>
            {guides.map((g) => <option key={g.id} value={g.id}>{g.nr} · {g.title} (Rev. {g.rev})</option>)}
          </select></label>
        <Btn variant="secondary" icon={<LuSparkles />} disabled={busy || !pick} onClick={generate} data-testid="quiz-guide-run">{busy ? 'Entwurf entsteht …' : 'Fragen vorschlagen'}</Btn>
      </div>
      {none && <Notice kind="info">{none}</Notice>}
      {draft && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3" data-testid="quiz-draft">
          <p className="text-sm font-bold text-slate-900" data-testid="quiz-draft-origin">{draft.from.origin} – ungeprüft</p>
          {draft.result.note && <p className="text-xs font-semibold text-amber-800">{draft.result.note}</p>}
          {!!draft.result.dropped && <p className="text-xs text-slate-600">{draft.result.dropped} doppelte oder unbrauchbare Frage(n) verworfen.</p>}
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-900">
            {draft.result.questions.map((q) => (
              <li key={q.text}>{q.text}
                <ul className="text-xs text-slate-700">{q.options.map((o, i) => <li key={o} className={q.correct === i + 1 ? 'font-bold' : ''}>{optionLetter(i)} {o}{q.correct === i + 1 ? ' (richtig)' : ''}</li>)}</ul>
              </li>
            ))}
          </ol>
          <p className="text-xs text-slate-600">Übernehmen ersetzt die Fragen im Editor. Diese Liste zeigt die Lösungen – vor dem Beamen prüfen.</p>
          <div className="flex flex-wrap gap-2">
            <Btn small variant="success" icon={<LuCheck />} onClick={apply} data-testid="quiz-draft-apply">Prüfen &amp; übernehmen</Btn>
            <Btn small variant="secondary" onClick={() => setDraft(null)}>Verwerfen</Btn>
          </div>
        </div>
      )}
      {source && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-800" data-testid="quiz-source">
          <span>{sourceLine(source)} · {source.origin}</span>
          <Btn small variant="secondary" icon={<LuUnlink />} onClick={onUnlink} data-testid="quiz-source-unlink">Verknüpfung lösen</Btn>
        </div>
      )}
    </div>
  );
}

export function QuizSourceNote({ sessionId, canUnlink }: { sessionId: string; canUnlink: boolean }) {
  const [source, setSource] = useState<QuizSource | null>(null);
  useEffect(() => {
    let stop = false;
    fetchQuizSource(sessionId).then((s) => { if (!stop) setSource(s); }, () => undefined);
    return () => { stop = true; };
  }, [sessionId]);
  if (!source) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700" data-testid="session-quiz-source">
      <span>{sourceLine(source)}</span>
      {canUnlink && <Btn small variant="secondary" icon={<LuUnlink />} onClick={async () => {
        try { await unlinkQuizSource(sessionId); setSource(null); toast('Verknüpfung gelöst.'); }
        catch (e) { toast((e as { message?: string }).message ?? 'Nicht gespeichert.', 'warn'); }
      }}>Verknüpfung lösen</Btn>}
    </div>
  );
}
