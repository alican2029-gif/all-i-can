// Abschluss-Feedback an 8D-Report und Projekt: vier Fragen (1–5), zwei Freitexte, Mittelwerte. Namentlich, je Person einmal.
import { useState } from 'react';
import { LuMessageSquare, LuSend } from 'react-icons/lu';
import type { ClosureRef } from '../types';
import { useStore } from '../lib/store';
import { CLOSURE_QUESTIONS, CLOSURE_TEXT_MAX, closureAverages, closureError, feedbackFor, levelOf, SCALE_LABEL, type ClosureInput } from '../lib/closureLogic';
import { actF, canGiveClosure, ownClosure } from '../lib/closureStore';
import { toast } from '../lib/toast';
import { cx, fmtDate } from '../lib/util';
import { Btn, Card, Notice } from './ui';

const TONE = { gruen: 'bg-emerald-100 text-emerald-900', gelb: 'bg-amber-100 text-amber-900', rot: 'bg-red-100 text-red-800' };
const WORD = { gruen: 'gut', gelb: 'mittel', rot: 'kritisch' };
const EMPTY: ClosureInput = { goal: 0, teamwork: 0, effort: 0, knowledge: 0, wentWell: '', improve: '' };

export function ClosureCard({ refType, id, nr, closed }: { refType: ClosureRef; id: string; nr: string; closed: boolean }) {
  const all = useStore((s) => s.closureFeedback);
  const list = feedbackFor(all ?? [], refType, id);
  const own = ownClosure(all ?? [], refType, id);
  const may = canGiveClosure(refType);
  const [x, setX] = useState<ClosureInput>(EMPTY);
  const [busy, setBusy] = useState(false);
  const avg = closureAverages(list);
  if (!closed && !list.length) return null;

  const send = async () => {
    setBusy(true);
    const r = await actF.submit(refType, { id, nr }, x);
    setBusy(false);
    if (r.msg) toast(r.msg, r.ok ? undefined : 'warn');
    if (r.ok) setX(EMPTY);
  };

  return (
    <Card title="Abschluss-Feedback" icon={<LuMessageSquare />} className="no-print" right={<span className="text-xs font-semibold text-slate-600">{list.length} {list.length === 1 ? 'Rückmeldung' : 'Rückmeldungen'}</span>}>
      <div data-testid="closure-card">
        {avg && (
          <ul className="mb-3 grid gap-2 sm:grid-cols-4" data-testid="closure-avg">
            {CLOSURE_QUESTIONS.map((q) => (
              <li key={q.key} className={cx('rounded-xl p-2.5', TONE[levelOf(avg[q.key])])}>
                <span className="block text-[11px] font-semibold">{q.label}</span>
                <span className="text-2xl font-black tabular-nums">{avg[q.key].toLocaleString('de-DE')}</span>
                <span className="ml-1 text-xs">von 5 · {WORD[levelOf(avg[q.key])]}</span>
              </li>
            ))}
          </ul>
        )}

        {closed && may && !own && (
          <div className="space-y-3 rounded-xl border border-slate-200 p-3">
            <p className="text-sm text-slate-700">Zwei Minuten für das nächste Mal. Deine Antworten stehen mit deinem Namen beim Vorgang und sind danach nicht änderbar.</p>
            {CLOSURE_QUESTIONS.map((q) => (
              <fieldset key={q.key} className="flex flex-wrap items-center justify-between gap-2">
                <legend className="float-left mr-3 text-sm font-semibold text-slate-900">{q.label}</legend>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" aria-pressed={x[q.key] === n} aria-label={`${q.label}: ${n} – ${SCALE_LABEL[n]}`} title={SCALE_LABEL[n]} data-testid={`closure-${q.key}-${n}`}
                      onClick={() => setX((v) => ({ ...v, [q.key]: n }))}
                      className={cx('h-11 w-11 rounded-xl border text-base font-bold', x[q.key] === n ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50')}>{n}</button>
                  ))}
                </div>
              </fieldset>
            ))}
            <p className="text-xs text-slate-600">1 = {SCALE_LABEL[1]}, 5 = {SCALE_LABEL[5]}</p>
            {([['wentWell', 'Was lief gut?'], ['improve', 'Was machen wir anders?']] as const).map(([k, label]) => (
              <label key={k} className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">{label}</span>
                <textarea value={x[k]} rows={2} maxLength={CLOSURE_TEXT_MAX} onChange={(e) => setX((v) => ({ ...v, [k]: e.target.value }))} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" data-testid={`closure-${k}`} />
              </label>
            ))}
            <Btn icon={<LuSend />} disabled={busy || !!closureError(x)} onClick={send} data-testid="closure-send">Feedback abgeben</Btn>
          </div>
        )}
        {closed && own && <Notice kind="ok">Du hast am {fmtDate(own.createdAt)} Feedback gegeben. Danke.</Notice>}
        {closed && !may && !own && <p className="text-sm text-slate-600">Feedback geben ab der Stufe „Bearbeiten“.</p>}

        {list.some((f) => f.wentWell || f.improve) && (
          <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
            {list.filter((f) => f.wentWell || f.improve).map((f) => (
              <li key={f.id} className="px-3 py-2">
                <span className="text-xs font-semibold text-slate-600">{f.byName} · {fmtDate(f.createdAt)}</span>
                {f.wentWell && <p className="break-words"><b>Gut:</b> {f.wentWell}</p>}
                {f.improve && <p className="break-words"><b>Anders:</b> {f.improve}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
