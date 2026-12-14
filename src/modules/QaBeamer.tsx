// Beamer-Ansicht der Q&A (4e-1): eigener Tab ohne Navigation, ohne Moderations-Schaltflächen und ohne Prüfliste.
// Zeigt nur freigegebene Fragen; wartende und ausgeblendete Texte sind in diesen Daten gar nicht enthalten.
import { useEffect } from 'react';
import { LuCheck, LuChevronUp } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { answeredQuestions, openQuestions, votesText } from '../lib/liveQaLogic';
import { formatCode, joinUrl, normalizeCode, sessionState } from '../lib/liveSessionLogic';
import { normBase } from '../lib/assetLogic';
import { LogoMark } from '../components/Logo';
import { QrSvg } from './AnlagenEtiketten';

const decode = (v: string | undefined) => { try { return decodeURIComponent(v ?? ''); } catch { return ''; } };

export function QaBeamerPage({ id, code, base }: { id?: string; code?: string; base?: string }) {
  const session = useStore((s) => (s.liveSessions ?? []).find((x) => x.id === id && x.kind === 'qa'));
  const qa = useStore((s) => (s.liveQa ?? []).find((x) => x.sessionId === id));
  const labelBase = useStore((s) => s.settings.labelBaseUrl);
  const running = !!session && sessionState(session) === 'offen';
  const c = normalizeCode(code ?? '');
  const url = normBase(decode(base) || labelBase || `${location.origin}${location.pathname}`) ?? `${location.origin}/`;
  useEffect(() => { document.title = 'Fragerunde – ALL I CAN'; }, []);

  if (!session || !qa) return <main className="flex min-h-screen items-center justify-center p-8 text-xl text-slate-700">Keine Fragerunde geladen.</main>;
  const open = openQuestions(qa.questions);
  const done = answeredQuestions(qa.questions);
  return (
    <main className="min-h-screen bg-white px-6 py-6" data-testid="qa-beamer-view">
      <header className="mb-6 flex items-center gap-3"><LogoMark size={40} /><h1 className="text-3xl font-bold text-slate-900">{session.title}</h1></header>
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <section className="space-y-4">
          {!open.length && <p className="text-2xl text-slate-600">{running ? 'Noch keine offene Frage.' : 'Die Fragerunde ist beendet.'}</p>}
          <ul className="space-y-3" data-testid="beamer-open">
            {open.map((q) => (
              <li key={q.id} className="flex items-start gap-4 rounded-3xl border border-slate-200 p-4">
                <span className="inline-flex min-w-20 flex-col items-center rounded-2xl bg-slate-100 px-3 py-2 text-slate-900" aria-label={votesText(q.votes)}><LuChevronUp aria-hidden size={24} /><span className="text-3xl font-bold">{q.votes}</span></span>
                <p className="min-w-0 flex-1 break-words text-2xl leading-snug text-slate-900">{q.text}</p>
              </li>
            ))}
          </ul>
          {!!done.length && (
            <div>
              <h2 className="mb-2 flex items-center gap-2 text-xl font-bold text-emerald-800"><LuCheck aria-hidden /> Beantwortet</h2>
              <ul className="space-y-2" data-testid="beamer-done">{done.map((q) => <li key={q.id} className="break-words rounded-2xl bg-slate-50 px-4 py-3 text-lg text-slate-700">{q.text}</li>)}</ul>
            </div>
          )}
        </section>
        <aside className="text-center">
          {running && c ? (
            <>
              <p className="mb-2 text-xl font-semibold text-slate-900">Mitfragen – anonym</p>
              <QrSvg text={joinUrl(url, c)} ecc="M" title="QR-Code zum Beitreten" className="mx-auto w-full max-w-[20rem]" />
              <p className="mt-2 font-mono text-4xl font-bold tracking-widest text-slate-900" data-testid="beamer-code">{formatCode(c)}</p>
              <p className="mt-1 break-all text-sm text-slate-600">{url}#/mitmachen</p>
            </>
          ) : running && <p className="text-base text-slate-600">Kein Code in dieser Ansicht. In der Moderation „Neuer Code“ wählen und die Beamer-Ansicht erneut öffnen.</p>}
        </aside>
      </div>
    </main>
  );
}
