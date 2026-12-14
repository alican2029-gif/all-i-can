// Abschnitt „Wirksamkeitsprüfung (Quiz)“ im Schulungsprotokoll (4d-2): Gesamtwerte, keine Spitznamen, keine Einzelantworten.
import type { TrainingQuizOverview } from '../types';
import { evidenceHints, finishedAttempts, optionLetter, percent, sourceLine } from '../lib/liveQuizLogic';
import { fmtDateTime } from '../lib/util';
import { DocSection } from './PrintDoc';

const TH = 'border border-slate-300 bg-slate-50 px-2 py-1 text-left font-bold';
const TD = 'border border-slate-300 px-2 py-1 align-top';
const PHASE = { bereit: 'vorbereitet, nicht gestartet', laeuft: 'läuft noch', abgebrochen: 'abgebrochen – kein Nachweis', ergebnis: 'ausgewertet' } as const;

export function QuizProtocol({ overview, attended, done }: { overview: TrainingQuizOverview; attended: number; done: boolean }) {
  const { attempts, confirmation: c } = overview;
  if (!attempts.length) return null;
  const finished = finishedAttempts(attempts);
  const used = finished.find((a) => a.sessionId === c?.quizSessionId);
  const r = used?.result;
  return (
    <DocSection title="Wirksamkeitsprüfung (Quiz)">
      <div data-testid="protocol-quiz" className="space-y-2">
        {r && c && used ? (
          <>
            <table className="w-full border-collapse text-[11px]"><tbody>
              <tr><th className={TH}>Maßgeblicher Versuch</th><td className={TD}>{used.nr} · Versuch {used.attempt}</td></tr>
              <tr><th className={TH}>Trefferquote / Ziel</th><td className={TD}><b>{percent(r.rate)}</b> bei Ziel {r.threshold} % – {r.passed ? 'erreicht' : 'verfehlt'} ({r.correct} von {r.possible} Antworten richtig)</td></tr>
              <tr><th className={TH}>Einzeln ≥ Ziel</th><td className={TD}>{r.personsPassed} von {r.participants}</td></tr>
              <tr><th className={TH}>Teilnahmen / Anwesende</th><td className={TD}>{r.participants} / {c.attended}</td></tr>
              {c.reason && <tr><th className={TH}>Begründung</th><td className={TD}>{c.reason}</td></tr>}
              <tr><th className={TH}>Wirksamkeit bestätigt</th><td className={TD}>{c.by} · {fmtDateTime(c.at)}</td></tr>
              <tr><th className={TH}>Prüfsumme</th><td className={`${TD} break-all font-mono text-[9px]`}>SHA-256 {used.resultHash} {used.intact ? '(geprüft)' : '(STIMMT NICHT)'}</td></tr>
            </tbody></table>
            {evidenceHints(r, c.attended).map((h) => <p key={h} className="font-bold text-amber-900">Hinweis: {h}</p>)}
            <table className="w-full border-collapse text-[11px]">
              <thead><tr><th className={TH}>Frage</th><th className={TH}>Antworten (Anzahl)</th></tr></thead>
              <tbody>{r.questions.map((q) => (
                <tr key={q.no} className="avoid-break">
                  <td className={TD}>{q.no}. {q.text}</td>
                  <td className={TD}>{q.options.map((o, i) => <div key={i} className={q.correct === i + 1 ? 'font-bold' : ''}>{optionLetter(i)} {o}: {q.counts[i]}{q.correct === i + 1 ? ' (richtig)' : ''}</div>)}{q.unanswered > 0 && <div>ohne Antwort: {q.unanswered}</div>}</td>
                </tr>
              ))}</tbody>
            </table>
          </>
        ) : (
          <p>{done ? `Die Wirksamkeit wurde ohne Bezug auf ein Quiz bestätigt (${attended} anwesend).` : 'Noch nicht bestätigt.'}</p>
        )}
        {attempts.filter((a) => a.source).map((a) => (
          <p key={a.sessionId} data-testid="protocol-quiz-source">{a.nr} · Versuch {a.attempt}: {sourceLine(a.source!)}</p>
        ))}
        <table className="w-full border-collapse text-[11px]">
          <thead><tr><th className={TH}>Alle Versuche</th><th className={TH}>Stand</th><th className={TH}>Quote / Ziel</th><th className={TH}>Teilnahmen</th></tr></thead>
          <tbody>{attempts.map((a) => (
            <tr key={a.sessionId} className="avoid-break">
              <td className={TD}>{a.nr} · Versuch {a.attempt}{a.sessionId === c?.quizSessionId ? ' (Nachweis)' : ''}</td>
              <td className={TD}>{PHASE[a.phase]}</td>
              <td className={TD}>{a.result ? `${percent(a.result.rate)} / ${a.threshold} %` : '–'}</td>
              <td className={TD}>{a.participants ?? '–'}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </DocSection>
  );
}
