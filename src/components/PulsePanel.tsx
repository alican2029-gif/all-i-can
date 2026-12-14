// Stimmungsbild / Puls-Check (4e-2), Moderation: während der Runde nur „x von y“, danach Verlauf mit Verteilung und Mittelwert.
import { useState } from 'react';
import { LuActivity, LuTriangleAlert, LuUsers } from 'react-icons/lu';
import type { PulseResult, PulseRound, PulseView } from '../types';
import { LOW_ROUND_TEXT, PULSE_MIN_N, resultText, SCALE, votedText } from '../lib/livePulseLogic';
import { fmtDateTime } from '../lib/util';
import { Card } from './ui';

export function PulsePanel({ pulse }: { pulse: PulseView }) {
  const voted = Number(pulse.voted ?? 0);
  return (
    <div className="space-y-3" data-testid="pulse-panel">
      <p className="flex items-center gap-2 text-lg font-bold text-slate-900" role="status" data-testid="pulse-voted"><LuUsers aria-hidden /> {votedText(voted, pulse.total ?? 0)}</p>
      {pulse.department && <p className="text-sm text-slate-700">Bereich: {pulse.department}</p>}
      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-900">
        {pulse.questions.map((q) => <li key={q.id}>{q.text} <span className="text-slate-600">(1 = {q.low}, 5 = {q.high})</span></li>)}
      </ol>
      <p className="text-xs text-slate-600">Ergebnisse gibt es erst nach „Beenden“, je Frage ab {PULSE_MIN_N} Antworten.</p>
    </div>
  );
}

/** Verteilung als Balken mit Zahlen – Werte stehen immer als Text daneben */
function Result({ r }: { r: PulseResult }) {
  const max = Math.max(1, ...(r.counts ?? []));
  return (
    <li className="rounded-2xl border border-slate-200 bg-white p-3" data-testid="pulse-result">
      <p className="font-semibold text-slate-900">{r.no}. {r.text}</p>
      <p className={`text-sm font-bold ${r.shown ? 'text-slate-900' : 'text-amber-800'}`} data-testid="pulse-mean">{resultText(r)}</p>
      {r.counts && (
        <ul className="mt-1 space-y-0.5 text-xs text-slate-700">
          {SCALE.map((v) => (
            <li key={v} className="grid grid-cols-[9rem_1fr_2rem] items-center gap-2">
              <span className="truncate">{v}{v === 1 ? ` · ${r.low}` : v === 5 ? ` · ${r.high}` : ''}</span>
              <span className="h-2.5 rounded-full bg-slate-100"><span className="block h-full rounded-full bg-brand-700" style={{ width: `${(r.counts![v - 1] / max) * 100}%` }} /></span>
              <span className="text-right font-semibold">{r.counts![v - 1]}</span>
            </li>
          ))}
        </ul>
      )}
      <p className={`mt-1 break-all font-mono text-[10px] ${r.intact ? 'text-slate-500' : 'font-bold text-red-700'}`}>{r.intact ? 'SHA-256' : 'Prüfsumme stimmt nicht!'} {r.hash}</p>
    </li>
  );
}

export function PulseHistory({ rounds }: { rounds: PulseRound[] }) {
  const [open, setOpen] = useState('');
  if (!rounds.length) return null;
  return (
    <Card title="Puls-Check: Verlauf" icon={<LuActivity />}>
      <ul className="space-y-2" data-testid="pulse-history">
        {rounds.map((r) => (
          <li key={r.sessionId} className="rounded-2xl border border-slate-200 p-3" data-testid="pulse-round">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold text-slate-900">{r.nr} · {r.title}</p>
              <button type="button" aria-expanded={open === r.sessionId} onClick={() => setOpen(open === r.sessionId ? '' : r.sessionId)} className="text-sm font-semibold text-brand-700 hover:underline" data-testid="pulse-open">{open === r.sessionId ? 'Schließen' : 'Ergebnis ansehen'}</button>
            </div>
            <p className="text-xs text-slate-600">{fmtDateTime(r.closedAt)} · {r.department || 'ohne Bereich'} · {r.participants} Teilnehmende · beendet von {r.closedBy}</p>
            {!r.comparable && <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-amber-800" data-testid="pulse-low"><LuTriangleAlert aria-hidden /> {LOW_ROUND_TEXT}</p>}
            {open === r.sessionId && <ul className="mt-2 space-y-2">{r.results.map((x) => <Result key={x.no} r={x} />)}</ul>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
