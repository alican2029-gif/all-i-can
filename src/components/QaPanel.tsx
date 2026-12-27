// Anonyme Q&A (4e-1), Moderation: offene und beantwortete Fragen. Ungeprüfte und ausgeblendete Texte werden erst nach
// einem Hinweis und nur auf Klick geladen – sie liegen nie im Store und nie in der Beamer-Ansicht.
import { useCallback, useEffect, useState } from 'react';
import { LuCheck, LuChevronUp, LuClipboardList, LuEraser, LuEye, LuEyeOff, LuListChecks, LuPresentation, LuTriangleAlert, LuUndo2, LuX } from 'react-icons/lu';
import type { LiveQa, QaAction, QaHidden, QaPending, QaQuestion } from '../types';
import { fetchHidden, fetchPending, redactQuestion, setQaAccepting, setQaModerated, setQuestion, takeoverQuestion } from '../lib/db/sitzungen';
import { answeredQuestions, openQuestions, PENDING_WARNING, takeoverDraft, votesText } from '../lib/liveQaLogic';
import { toast } from '../lib/toast';
import { addDays } from '../lib/util';
import { Btn, Dialog } from './ui';

const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';
const REASON: Record<QaHidden['reason'], string> = { abgelehnt: 'abgelehnt', ausgeblendet: 'ausgeblendet', zurueckgezogen: 'vom Absender zurückgezogen' };
type ListKind = 'pruefen' | 'aus';

interface Props {
  qa: LiveQa;
  /** Sitzung beendet: nur noch ablehnen, ausblenden, schwärzen, übernehmen */
  ended?: boolean;
  busy: boolean;
  run: (fn: () => Promise<unknown>, ok?: string) => Promise<void>;
  onBeamer?: () => void;
}

export function QaPanel({ qa, ended, busy, run, onBeamer }: Props) {
  const [show, setShow] = useState<ListKind | null>(null);
  const [warn, setWarn] = useState<ListKind | null>(null);
  const [pending, setPending] = useState<QaPending[]>([]);
  const [hidden, setHidden] = useState<QaHidden[]>([]);
  const [redact, setRedact] = useState<QaHidden | null>(null);
  const [take, setTake] = useState<QaQuestion | null>(null);
  const id = qa.sessionId;

  const load = useCallback(async () => {
    try {
      if (show === 'pruefen') setPending(await fetchPending(id));
      if (show === 'aus') setHidden(await fetchHidden(id));
    } catch (e) { toast((e as { message?: string }).message ?? 'Nicht geladen.', 'warn'); }
  }, [show, id]);
  // qa ändert sich mit jedem Live-Signal: die offene Liste dann mit nachladen
  useEffect(() => { void load(); }, [load, qa]);

  const act = (questionId: string, action: QaAction, ok: string) => void run(() => setQuestion(questionId, action), ok);
  const open = openQuestions(qa.questions);
  const done = answeredQuestions(qa.questions);

  const row = (q: QaQuestion) => (
    <li key={q.id} className="rounded-2xl border border-slate-200 bg-white p-3" data-testid="qa-question">
      <div className="flex items-start gap-3">
        <span className="inline-flex min-w-14 flex-col items-center rounded-xl bg-slate-100 px-2 py-1 text-slate-900" aria-label={votesText(q.votes)}><LuChevronUp aria-hidden /><span className="text-base font-bold">{q.votes}</span></span>
        <div className="min-w-0 flex-1">
          <p className="break-words text-slate-900">{q.text}</p>
          <p className="mt-0.5 text-xs text-slate-600">Frage {q.no}{q.link && <span className="ml-2 font-semibold text-emerald-800" data-testid="qa-link"> · Maßnahme {q.link.code}{q.link.label === null ? ' (entfernt)' : ''}</span>}</p>
          <div className="no-print mt-2 flex flex-wrap gap-2">
            {!ended && (q.status === 'offen'
              ? <Btn small variant="success" icon={<LuCheck />} disabled={busy} onClick={() => act(q.id, 'beantwortet', 'Als beantwortet markiert.')} data-testid="qa-answered">Beantwortet</Btn>
              : <Btn small variant="secondary" icon={<LuUndo2 />} disabled={busy} onClick={() => act(q.id, 'oeffnen', 'Wieder offen.')} data-testid="qa-reopen">Wieder öffnen</Btn>)}
            {!q.link && <Btn small variant="secondary" icon={<LuClipboardList />} disabled={busy} onClick={() => setTake(q)} data-testid="qa-take">Als Maßnahme</Btn>}
            <Btn small variant="secondary" icon={<LuEyeOff />} disabled={busy} onClick={() => act(q.id, 'ausblenden', 'Ausgeblendet.')} data-testid="qa-hide">Ausblenden</Btn>
          </div>
        </div>
      </div>
    </li>
  );

  return (
    <div className="space-y-3" data-testid="qa-panel">
      <div className="no-print flex flex-wrap items-center gap-2">
        {!ended && (
          <>
            <label className="inline-flex min-h-10 items-center gap-2 rounded-full border border-slate-300 px-3 text-sm font-semibold text-slate-800"><input type="checkbox" checked={qa.moderated} disabled={busy} onChange={(e) => void run(() => setQaModerated(id, e.target.checked), e.target.checked ? 'Freigabe-Modus an.' : 'Freigabe-Modus aus. Wartende Fragen bleiben in der Prüfliste.')} data-testid="qa-moderated" /> Fragen erst prüfen</label>
            <label className="inline-flex min-h-10 items-center gap-2 rounded-full border border-slate-300 px-3 text-sm font-semibold text-slate-800"><input type="checkbox" checked={qa.accepting} disabled={busy} onChange={(e) => void run(() => setQaAccepting(id, e.target.checked), e.target.checked ? 'Annahme geöffnet.' : 'Annahme geschlossen.')} data-testid="qa-accepting" /> Neue Fragen annehmen</label>
          </>
        )}
        {onBeamer && <Btn small icon={<LuPresentation />} onClick={onBeamer} data-testid="qa-beamer">Beamer-Ansicht (neuer Tab)</Btn>}
        <Btn small variant={qa.waiting ? 'warn' : 'secondary'} icon={<LuListChecks />} aria-pressed={show === 'pruefen'} onClick={() => (show === 'pruefen' ? setShow(null) : setWarn('pruefen'))} data-testid="qa-pending-open">{show === 'pruefen' ? 'Prüfliste schließen' : `Prüfliste (${qa.waiting ?? 0})`}</Btn>
        <Btn small variant="secondary" icon={<LuEye />} aria-pressed={show === 'aus'} onClick={() => (show === 'aus' ? setShow(null) : setWarn('aus'))} data-testid="qa-hidden-open">{show === 'aus' ? 'Ausgeblendete schließen' : `Ausgeblendete (${qa.hidden ?? 0})`}</Btn>
      </div>

      {show === 'pruefen' && (
        <section className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-3" data-testid="qa-pending">
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-900"><LuTriangleAlert aria-hidden /> Prüfliste – {PENDING_WARNING}</p>
          {!pending.length && <p className="text-sm text-slate-700">Keine Frage wartet.</p>}
          <ul className="space-y-2">
            {pending.map((q) => (
              <li key={q.id} className="rounded-xl border border-slate-200 bg-white p-3" data-testid="qa-pending-item">
                <p className="break-words text-slate-900">{q.text}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {!ended && <Btn small variant="success" icon={<LuCheck />} disabled={busy} onClick={() => act(q.id, 'freigeben', 'Freigegeben.')} data-testid="qa-release">Freigeben</Btn>}
                  <Btn small variant="danger" icon={<LuX />} disabled={busy} onClick={() => act(q.id, 'ablehnen', 'Abgelehnt.')} data-testid="qa-reject">Ablehnen</Btn>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {show === 'aus' && (
        <section className="rounded-2xl border border-slate-300 bg-slate-50 p-3" data-testid="qa-hidden">
          {!hidden.length && <p className="text-sm text-slate-700">Nichts ausgeblendet.</p>}
          <ul className="space-y-2">
            {hidden.map((q) => (
              <li key={q.id} className="rounded-xl border border-slate-200 bg-white p-3" data-testid="qa-hidden-item">
                <p className={`break-words ${q.redacted ? 'italic text-slate-600' : 'text-slate-900'}`}>{q.text}</p>
                <p className="mt-0.5 text-xs text-slate-600">Frage {q.no} · {REASON[q.reason]}{q.redacted ? ' · geschwärzt' : ''}</p>
                {!q.redacted && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {!ended && q.reason !== 'zurueckgezogen' && <Btn small variant="secondary" icon={<LuEye />} disabled={busy} onClick={() => act(q.id, 'einblenden', 'Wieder eingeblendet.')} data-testid="qa-unhide">Einblenden</Btn>}
                    <Btn small variant="danger" icon={<LuEraser />} disabled={busy} onClick={() => setRedact(q)} data-testid="qa-redact">Text schwärzen</Btn>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {!qa.questions.length && <p className="text-sm text-slate-600">Noch keine sichtbare Frage.</p>}
      {!!open.length && <ul className="space-y-2" data-testid="qa-open">{open.map(row)}</ul>}
      {!!done.length && (
        <section>
          <h3 className="mb-1 text-sm font-bold text-slate-900">Beantwortet</h3>
          <ul className="space-y-2" data-testid="qa-done">{done.map(row)}</ul>
        </section>
      )}

      {warn && (
        <Dialog label="Ungeprüfte Texte" onClose={() => setWarn(null)}>
          <h2 className="flex items-center gap-2 text-lg font-semibold"><LuTriangleAlert className="text-amber-600" aria-hidden /> {warn === 'pruefen' ? 'Prüfliste öffnen?' : 'Ausgeblendete anzeigen?'}</h2>
          <p className="mt-2 text-sm font-semibold text-slate-800">{PENDING_WARNING}</p>
          <div className="mt-4 flex justify-end gap-2">
            <Btn variant="secondary" onClick={() => setWarn(null)}>Abbrechen</Btn>
            <Btn variant="warn" onClick={() => { setShow(warn); setWarn(null); }} data-testid="qa-warn-confirm">Nur für mich sichtbar – öffnen</Btn>
          </div>
        </Dialog>
      )}

      {redact && (
        <Dialog label="Text schwärzen" onClose={() => setRedact(null)}>
          <h2 className="text-lg font-semibold">Text von Frage {redact.no} endgültig schwärzen?</h2>
          <p className="mt-1 text-sm text-slate-700">Der Text wird durch einen festen Platzhalter ersetzt und lässt sich nicht wiederherstellen. Die Frage bleibt gezählt, lässt sich danach aber nicht mehr einblenden.</p>
          <p className="mt-1 text-sm text-slate-700">Eine schon angelegte Maßnahme behält ihren eigenen Text.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Btn variant="secondary" onClick={() => setRedact(null)}>Abbrechen</Btn>
            <Btn variant="danger" disabled={busy} onClick={() => { const q = redact; setRedact(null); void run(() => redactQuestion(q.id), 'Text geschwärzt.'); }} data-testid="qa-redact-confirm">Endgültig schwärzen</Btn>
          </div>
        </Dialog>
      )}

      {take && <QaTakeover key={take.id} q={take} busy={busy} onClose={() => setTake(null)}
        onSubmit={(text, owner, due) => void run(async () => { await takeoverQuestion(take.id, text, owner, due); setTake(null); }, 'Maßnahme angelegt.')} />}
    </div>
  );
}

function QaTakeover({ q, busy, onClose, onSubmit }: { q: QaQuestion; busy: boolean; onClose: () => void; onSubmit: (text: string, owner: string, due: string) => void }) {
  const [text, setText] = useState(() => takeoverDraft(q.text));
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState(() => addDays(14));
  return (
    <Dialog label="Als Maßnahme übernehmen" onClose={onClose}>
      <h2 className="text-lg font-semibold">Frage {q.no} als Maßnahme</h2>
      <p className="mt-1 text-xs text-slate-600">Entwurf ohne Absender. Vor dem Übernehmen prüfen: keine Namen oder persönlichen Angaben.</p>
      <div className="mt-3 space-y-3">
        <label className="block"><span className={lbl}>Text *</span><textarea value={text} maxLength={400} rows={4} onChange={(e) => setText(e.target.value)} className={inp} data-testid="qa-take-text" /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label><span className={lbl}>Verantwortlich</span><input value={owner} maxLength={200} onChange={(e) => setOwner(e.target.value)} className={inp} data-testid="qa-take-owner" /></label>
          <label><span className={lbl}>Frist</span><input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inp} /></label>
        </div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Btn variant="secondary" onClick={onClose}>Abbrechen</Btn>
        <Btn variant="success" icon={<LuCheck />} disabled={busy || text.trim().length < 2} onClick={() => onSubmit(text.trim(), owner.trim(), due)} data-testid="qa-take-submit">Prüfen &amp; übernehmen</Btn>
      </div>
    </Dialog>
  );
}
