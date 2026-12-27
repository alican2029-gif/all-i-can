// Live-Sitzungen (Phase C, 4b–4e-2): Sitzung starten, QR zeigen, Warteraum, Workshop-Board, Quiz, Q&A und Puls-Check moderieren. Beitritt ohne Konto: modules/Mitmachen.
import { useEffect, useState } from 'react';
import { LuCheck, LuClock, LuLock, LuLockOpen, LuPlus, LuRadio, LuRefreshCw, LuSparkles, LuSquare, LuUserMinus, LuUsers, LuX } from 'react-icons/lu';
import type { AppState, BoardPhase, BoardView, LiveCard, LiveSession, QuizView } from '../types';
import { useStore } from '../lib/store';
import { normBase, isLocalOnly } from '../lib/assetLogic';
import { backendOf } from '../lib/db/adapter';
import { advanceBoard, createBoard, createPulse, createQa, createSession, closeQuestion, createQuiz, endSession, fetchQuizTemplate, finishQuiz, openQuestion, startQuiz, extendSession, fetchBoard, groupCards, newSessionCode, removeParticipant, setCardHidden, setJoinLock, setQuadrant, takeoverCard, ungroupCard, type Takeover } from '../lib/db/sitzungen';
import { BOARD_TEMPLATES, COLUMN_MAX, columnsError, DEFAULT_POINTS, MAX_COLUMNS, MAX_POINTS, MIN_COLUMNS, nextPhase, phaseInfo, suggestGroups } from '../lib/liveBoardLogic';
import { LiveBoard } from '../components/LiveBoard';
import { LiveAiGroups } from '../components/LiveAiGroups';
import { QaPanel } from '../components/QaPanel';
import { PulseEditor } from '../components/PulseEditor';
import { PulseHistory, PulsePanel } from '../components/PulsePanel';
import { cleanPulseQuestions, emptyPulseQuestion, LOW_ROUND_TEXT, PULSE_MIN_N, pulseError } from '../lib/livePulseLogic';
import { QuizPanel } from '../components/QuizPanel';
import { QuizFromGuide, QuizSourceNote, type GuideOrigin } from '../components/QuizFromGuide';
import { QuizEditor } from '../components/QuizEditor';
import { cleanQuestions, DEFAULT_THRESHOLD, emptyQuestion, MAX_THRESHOLD, MIN_THRESHOLD, quizError, resultLine, thresholdOk } from '../lib/liveQuizLogic';
import { TakeoverDialog } from '../components/TakeoverDialog';
import { DURATIONS, EXTEND_MINUTES, formatCode, joinUrl, remainingText, sessionState } from '../lib/liveSessionLogic';
import { toast } from '../lib/toast';
import { fmtDateTime, todayISO } from '../lib/util';
import { fmtD } from '../lib/skillLogic';
import { ToolFrame } from '../components/ToolFrame';
import { Ampel, Btn, Card, Dialog, Empty } from '../components/ui';
import { QrSvg } from './AnlagenEtiketten';

const STEPS: [string, string, string] = [
  'Eine Sitzung starten, damit ein Team mit dem eigenen Handy teilnimmt – ohne Konto, ohne App.',
  'Warteraum, Workshop-Board, Quiz, Fragerunde oder Puls-Check wählen, dann QR-Code zeigen. Board, Fragen und Puls-Check sind ohne Namen. Quiz und Puls-Ergebnis: ab 3 Teilnehmenden. Fragerunde: für den Beamer die eigene Beamer-Ansicht nutzen.',
  '„Beenden“ sperrt den Zugang sofort. Spätestens nach der gewählten Zeit läuft die Sitzung von selbst ab.',
];
const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';
// Codes liegen nur im Arbeitsspeicher dieses Fensters: die Datenbank kennt nur ihren Hash
const codes = new Map<string, string>();

/** Regelbasierte Titelvorschläge aus heute geplanten Schulungen – nur Entwurf */
const ideas = (s: AppState) => (s.trainingSessions ?? []).filter((x) => x.status === 'geplant' && x.date === todayISO())
  .map((x) => ({ key: x.id, why: `Schulung heute ${x.time}`, title: (s.skills ?? []).find((k) => k.id === x.skillId)?.name ?? '' }))
  .filter((x) => x.title.length >= 3).slice(0, 4);

export function LiveSitzungenPage() {
  const s = useStore((x) => x);
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState(120);
  const [busy, setBusy] = useState(false);
  const [end, setEnd] = useState<LiveSession | null>(null);
  const [kind, setKind] = useState<LiveSession['kind']>('warteraum');
  const [moderated, setModerated] = useState(true);
  const [pastQa, setPastQa] = useState('');
  const [pulse, setPulse] = useState(() => [emptyPulseQuestion()]);
  const [dept, setDept] = useState('');
  const [columns, setColumns] = useState<string[]>([...BOARD_TEMPLATES[0].columns]);
  const [points, setPoints] = useState(DEFAULT_POINTS);
  const [advance, setAdvance] = useState<{ id: string; to: BoardPhase } | null>(null);
  const [past, setPast] = useState<{ session: LiveSession; board: BoardView } | null>(null);
  const [take, setTake] = useState<{ sessionId: string; nr: string; card: LiveCard } | null>(null);
  const colError = kind === 'board' ? columnsError(columns) : '';
  const [questions, setQuestions] = useState(() => [emptyQuestion()]);
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD);
  const [training, setTraining] = useState('');
  const [source, setSource] = useState<GuideOrigin | null>(null);
  const [pastQuiz, setPastQuiz] = useState<{ session: LiveSession; quiz: QuizView } | null>(null);
  const pError = kind === 'puls' ? pulseError(pulse) : '';
  const qError = kind !== 'quiz' ? '' : !thresholdOk(threshold) ? `Zielquote: ${MIN_THRESHOLD} bis ${MAX_THRESHOLD} %.` : quizError(questions);
  const [base, setBase] = useState(() => s.settings.labelBaseUrl || normBase(`${location.origin}${location.pathname}`) || '');
  const [, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 15000); return () => clearInterval(t); }, []);

  const sessions = s.liveSessions ?? [];
  const open = sessions.filter((x) => x.status === 'offen');
  const ended = sessions.filter((x) => x.status === 'beendet').slice(0, 10);
  const url = normBase(base);
  const qaOf = (id: string) => (s.liveQa ?? []).find((q) => q.sessionId === id);
  const openBeamer = (id: string) => {
    const code = codes.get(id);
    window.open(`${location.pathname}#/live/beamer/${id}${code ? `/${code}/${encodeURIComponent(url ?? '')}` : ''}`, `allican-beamer-${id}`);
  };
  const pulseOf = (id: string) => (s.livePulses ?? []).find((q) => q.sessionId === id);
  const quizOf = (id: string) => (s.liveQuizzes ?? []).find((q) => q.sessionId === id);
  const planned = (s.trainingSessions ?? []).filter((t) => t.status === 'geplant').slice().sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
  const trainingLabel = (id: string) => {
    const t = (s.trainingSessions ?? []).find((x) => x.id === id);
    return t ? `${fmtD(t.date)} ${t.time} · ${(s.skills ?? []).find((k) => k.id === t.skillId)?.name ?? ''} · ${t.location}` : '';
  };
  const templates = sessions.filter((x) => x.kind === 'quiz' && x.status === 'beendet');
  const suggestions = ideas(s);
  // Vorschläge für Doppelte – dieselbe Schnittstelle nutzt später die KI
  const groupIdeas = open.flatMap((x) => {
    const b = (s.liveBoards ?? []).find((y) => y.sessionId === x.id);
    return !b || b.phase === 'sammeln' ? [] : suggestGroups(b.cards).map((g) => ({ ...g, session: x, texts: g.cards.map((id) => b.cards.find((c) => c.id === id)?.text ?? '') }));
  });
  const submitTakeover = async (t: Takeover) => {
    if (!take) return;
    const { sessionId, card } = take;
    await run(async () => {
      await takeoverCard(card.id, t);
      setTake(null);
      if (past?.session.id === sessionId) setPast({ session: past.session, board: await fetchBoard(sessionId) });
    }, t.target === '8d' ? 'Als Ursache in den 8D-Report übernommen.' : 'Maßnahme angelegt.');
  };

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast(ok); }
    catch (e) { toast((e as { message?: string }).message ?? 'Nicht gespeichert.', 'warn'); }
    setBusy(false);
  };
  const start = () => run(async () => {
    const r = kind === 'board' ? await createBoard(title.trim(), minutes, columns, points)
      : kind === 'qa' ? await createQa(title.trim(), minutes, moderated)
      : kind === 'puls' ? await createPulse(title.trim(), minutes, cleanPulseQuestions(pulse), dept)
      : kind === 'quiz' ? await createQuiz(title.trim(), minutes, cleanQuestions(questions), threshold, training, source)
        : await createSession(title.trim(), minutes);
    codes.set(r.id, r.code); setTitle('');
    if (kind === 'quiz') { setQuestions([emptyQuestion()]); setTraining(''); setSource(null); }
    if (kind === 'puls') { setPulse([emptyPulseQuestion()]); setDept(''); }
  }, 'Live-Sitzung gestartet.');

  if (backendOf('sitzungen') !== 'supabase') return <ToolFrame title="Live-Sitzungen" icon={<LuRadio />} steps={STEPS}><Empty>Live-Sitzungen brauchen die Anmeldung über den Server (Supabase).</Empty></ToolFrame>;

  return (
    <ToolFrame title="Live-Sitzungen" icon={<LuRadio />} subtitle="Mitmachen per QR-Code, ohne Konto" steps={STEPS} audit={{ type: 'live', id: '*' }}
      ai={
        <Card tone="ai" title="KI-Assistent: Vorschläge" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
          {groupIdeas.length > 0 && (
            <ul className="mb-3 space-y-2 text-xs" data-testid="group-ideas">
              {groupIdeas.map((g) => (
                <li key={g.cards.join()} className="rounded-lg border border-slate-200 bg-white p-2">
                  <span className="font-semibold text-slate-600">Doppelt? {g.reason}</span>
                  <ul className="my-1 list-disc pl-4 text-slate-900">{g.texts.map((t, i) => <li key={g.cards[i]} className="break-words">{t}</li>)}</ul>
                  <Btn small variant="success" disabled={busy} icon={<LuCheck />} onClick={() => run(() => groupCards(g.session.id, g.cards, g.source), 'Zusammengelegt.')} data-testid="group-accept">Prüfen &amp; übernehmen</Btn>
                </li>
              ))}
            </ul>
          )}
          {suggestions.length ? (
            <ul className="space-y-2 text-xs">
              {suggestions.map((x) => (
                <li key={x.key} className="rounded-lg border border-slate-200 bg-white p-2">
                  <span className="font-semibold text-slate-600">{x.why}</span><p className="text-slate-900">{x.title}</p>
                  <Btn small variant="success" className="mt-1" icon={<LuCheck />} onClick={() => setTitle(x.title.slice(0, 120))}>Prüfen &amp; übernehmen</Btn>
                </li>
              ))}
            </ul>
          ) : !groupIdeas.length && <p className="text-xs text-slate-600">Noch keine Vorschläge: Titel entstehen aus Schulungen von heute, Gruppen aus ähnlichen Karten eines aufgedeckten Boards.</p>}
        </Card>
      }>
      <Card title="Neue Sitzung" icon={<LuRadio />} className="no-print">
        <div className="grid gap-3 sm:grid-cols-[12rem_1fr_10rem_auto] sm:items-end">
          <label><span className={lbl}>Art</span><select value={kind} onChange={(e) => setKind(e.target.value as LiveSession['kind'])} className={inp} data-testid="live-kind"><option value="warteraum">Warteraum</option><option value="board">Workshop-Board</option><option value="quiz">Quiz</option><option value="qa">Fragerunde (Q&amp;A)</option><option value="puls">Puls-Check</option></select></label>
          <label><span className={lbl}>Titel *</span><input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className={inp} data-testid="live-title" /></label>
          <label><span className={lbl}>Läuft ab nach</span><select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={inp} data-testid="live-minutes">{DURATIONS.map((d) => <option key={d.minutes} value={d.minutes}>{d.label}</option>)}</select></label>
          <Btn icon={<LuRadio />} disabled={busy || title.trim().length < 3 || !!colError || !!qError || !!pError} onClick={start} data-testid="live-start">Starten</Btn>
        </div>
        {kind === 'board' && (
          <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
              <label><span className={lbl}>Vorlage</span><select value="" onChange={(e) => { const t = BOARD_TEMPLATES.find((x) => x.key === e.target.value); if (t) setColumns([...t.columns]); }} className={inp} data-testid="board-template"><option value="">Vorlage übernehmen …</option>{BOARD_TEMPLATES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></label>
              <label><span className={lbl}>Punkte je Person</span><select value={points} onChange={(e) => setPoints(Number(e.target.value))} className={inp} data-testid="board-points">{Array.from({ length: MAX_POINTS }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {columns.map((c, i) => (
                <div key={i} className="flex items-end gap-1">
                  <label className="min-w-0 flex-1"><span className={lbl}>Spalte {i + 1}</span><input value={c} maxLength={COLUMN_MAX} onChange={(e) => setColumns(columns.map((x, j) => (j === i ? e.target.value : x)))} className={inp} data-testid="board-col-title" /></label>
                  {columns.length > MIN_COLUMNS && <button type="button" onClick={() => setColumns(columns.filter((_, j) => j !== i))} className="rounded-full p-2 text-slate-600 hover:bg-red-50 hover:text-red-700" aria-label={`Spalte ${i + 1} entfernen`}><LuX aria-hidden /></button>}
                </div>
              ))}
            </div>
            {columns.length < MAX_COLUMNS && <Btn small variant="secondary" icon={<LuPlus />} onClick={() => setColumns([...columns, ''])}>Spalte</Btn>}
            {colError && <p className="text-xs font-semibold text-amber-800">{colError}</p>}
          </div>
        )}
        {kind === 'qa' && (
          <div className="mt-3 border-t border-slate-200 pt-3">
            <label className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-slate-800"><input type="checkbox" checked={moderated} onChange={(e) => setModerated(e.target.checked)} data-testid="qa-new-moderated" /> Freigabe-Modus: Fragen erst prüfen, bevor sie am Beamer und für Gäste erscheinen</label>
            <p className="text-xs text-slate-600">Je Person 5 Fragen (10 Sekunden Abstand), höchstens 100 je Sitzung, je 350 Zeichen.</p>
          </div>
        )}
        {kind === 'puls' && (
          <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
            <label className="block sm:max-w-xs"><span className={lbl}>Bereich / Abteilung (freiwillig)</span><select value={dept} onChange={(e) => setDept(e.target.value)} className={inp} data-testid="pulse-dept"><option value="">ohne Bezug</option>{(s.departments ?? []).filter((d) => d.active).map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}</select></label>
            {!(s.departments ?? []).some((d) => d.active) && <p className="text-xs text-slate-600">Noch keine Abteilung angelegt (Verwaltung → Abteilungen &amp; Stammdaten).</p>}
            <PulseEditor questions={pulse} onChange={setPulse} />
            <p className="text-xs text-slate-600">Antworten werden nur gezählt, ohne Bezug zur Person. Ergebnis erst nach dem Beenden und je Frage ab {PULSE_MIN_N} Antworten.</p>
            {pError && <p className="text-xs font-semibold text-amber-800" data-testid="pulse-error">{pError}</p>}
          </div>
        )}
        {kind === 'quiz' && (
          <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_9rem_1fr]">
              <label><span className={lbl}>Schulungstermin (freiwillig)</span><select value={training} onChange={(e) => { setTraining(e.target.value); if (!title.trim() && e.target.value) setTitle(trainingLabel(e.target.value).split(' · ')[1]?.slice(0, 120) ?? ''); }} className={inp} data-testid="quiz-training"><option value="">ohne Termin</option>{planned.map((t) => <option key={t.id} value={t.id}>{trainingLabel(t.id)}</option>)}</select></label>
              <label><span className={lbl}>Zielquote in %</span><input type="number" min={MIN_THRESHOLD} max={MAX_THRESHOLD} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className={inp} data-testid="quiz-threshold" /></label>
              <label><span className={lbl}>Fragen übernehmen aus</span><select value="" disabled={busy || !templates.length} onChange={(e) => { const id = e.target.value; if (id) void run(async () => { setQuestions(await fetchQuizTemplate(id)); setSource(null); }, 'Fragen übernommen – bitte prüfen.'); }} className={inp} data-testid="quiz-template"><option value="">{templates.length ? 'früherem Quiz …' : 'noch kein beendetes Quiz'}</option>{templates.map((x) => <option key={x.id} value={x.id}>{x.nr} · {x.title}</option>)}</select></label>
            </div>
            <QuizFromGuide source={source} onUnlink={() => setSource(null)} onApply={(q, src) => { setQuestions(q); setSource(src); if (!title.trim()) setTitle(src.title.slice(0, 120)); }} />
            <QuizEditor questions={questions} onChange={setQuestions} />
            {qError && <p className="text-xs font-semibold text-amber-800" data-testid="quiz-error">{qError}</p>}
          </div>
        )}
      </Card>

      {!open.length && <Empty>Keine offene Sitzung.</Empty>}
      {open.map((x) => {
        const code = codes.get(x.id);
        const state = sessionState(x);
        const all = (s.liveParticipants ?? []).filter((p) => p.sessionId === x.id);
        const people = all.filter((p) => !p.removedAt && !p.leftAt);
        const board = (s.liveBoards ?? []).find((b) => b.sessionId === x.id);
        const next = board && nextPhase(board.phase);
        const quiz = quizOf(x.id);
        const qa = qaOf(x.id);
        const pulseView = pulseOf(x.id);
        const started = !!quiz && quiz.phase !== 'bereit';
        return (
          <Card key={x.id} title={`${x.nr} · ${x.title}`} icon={<LuUsers />} right={<Ampel status={state === 'offen' ? 'freigegeben' : 'in_arbeit'} label={state === 'offen' ? remainingText(x.expiresAt) : 'abgelaufen'} />}>
            <div className="grid gap-5 lg:grid-cols-[minmax(0,18rem)_1fr]" data-testid="live-session">
              <div className="space-y-2 text-center">
                {code && url ? (
                  <>
                    <QrSvg text={joinUrl(url, code)} ecc="M" title="QR-Code zum Beitreten" className="mx-auto w-full max-w-[18rem]" />
                    <p className="font-mono text-2xl font-bold tracking-widest" data-testid="live-code">{formatCode(code)}</p>
                    <p className="break-all text-[11px] text-slate-600" data-testid="live-url">{joinUrl(url, code)}</p>
                  </>
                ) : <p className="rounded-2xl border border-dashed border-slate-300 p-4 text-sm text-slate-600">Der Code ist nur direkt nach dem Erzeugen sichtbar. Für einen neuen QR-Code „Neuer Code“ wählen; der alte wird ungültig, Beigetretene bleiben.</p>}
                <label className="no-print block text-left"><span className={lbl}>Adresse der App für Handys</span><input value={base} onChange={(e) => setBase(e.target.value)} className={inp} data-testid="live-base" /></label>
                {url && isLocalOnly(url) && <p className="text-left text-xs font-semibold text-amber-800">Diese Adresse gilt nur auf diesem Rechner. Für Handys die Adresse im WLAN oder die öffentliche Adresse eintragen.</p>}
              </div>
              <div className="space-y-3">
                {quiz?.trainingSessionId && <p className="text-sm text-slate-700">Schulung: {trainingLabel(quiz.trainingSessionId)} · Versuch {quiz.attempt}</p>}
                {quiz && <QuizSourceNote sessionId={x.id} canUnlink={quiz.phase === 'bereit' || quiz.phase === 'laeuft'} />}
                <p className="text-sm font-semibold text-slate-800" data-testid="live-count">{people.length} {started || qa || pulseView ? 'verbunden' : 'im Warteraum'}</p>
                <ul className="flex flex-wrap gap-2">
                  {people.map((p) => (
                    <li key={p.id} className="flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 py-1 pl-3 pr-1 text-sm">
                      <span>{p.nickname || `Teilnehmer ${p.no}`}</span>
                      {!started && <button type="button" disabled={busy} onClick={() => run(() => removeParticipant(p.id), 'Entfernt.')} className="rounded-full p-1.5 text-slate-600 hover:bg-red-50 hover:text-red-700" aria-label={`${p.nickname || `Teilnehmer ${p.no}`} entfernen`} data-testid="live-remove"><LuUserMinus aria-hidden /></button>}
                    </li>
                  ))}
                </ul>
                <div className="no-print flex flex-wrap gap-2">
                  {!started && <><Btn small variant="secondary" icon={<LuRefreshCw />} disabled={busy} onClick={() => run(async () => { const r = await newSessionCode(x.id); codes.set(r.id, r.code); }, 'Neuer Code erzeugt.')} data-testid="live-newcode">Neuer Code</Btn>
                  <Btn small variant={x.joinLocked ? 'warn' : 'secondary'} icon={x.joinLocked ? <LuLock /> : <LuLockOpen />} disabled={busy} aria-pressed={x.joinLocked} onClick={() => run(() => setJoinLock(x.id, !x.joinLocked), x.joinLocked ? 'Beitritt wieder offen.' : 'Beitritt gesperrt.')} data-testid="live-lock">{x.joinLocked ? 'Beitritt gesperrt' : 'Beitritt sperren'}</Btn></>}
                  <Btn small variant="secondary" icon={<LuClock />} disabled={busy} onClick={() => run(() => extendSession(x.id, EXTEND_MINUTES), 'Verlängert.')}>+{EXTEND_MINUTES} min</Btn>
                  <Btn small variant="danger" icon={<LuSquare />} disabled={busy} onClick={() => setEnd(x)} data-testid="live-end">Beenden</Btn>
                </div>
                <p className="text-xs text-slate-500">Gestartet {fmtDateTime(x.createdAt)} von {x.createdBy}. Höchstens {x.maxParticipants} Teilnehmende.</p>
              </div>
            </div>
            {board && <div className="mt-4"><LiveBoard board={board} busy={busy} onAdvance={next ? () => setAdvance({ id: x.id, to: next }) : undefined} onHide={(id, hidden) => void run(() => setCardHidden(id, hidden))}
              onGroup={(ids) => void run(() => groupCards(x.id, ids, 'manuell'), 'Zusammengelegt.')} onUngroup={(id) => void run(() => ungroupCard(id), 'Getrennt.')}
              onQuadrant={(id, q) => void run(() => setQuadrant(id, q))} onTakeover={(card) => setTake({ sessionId: x.id, nr: x.nr, card })} />
              <LiveAiGroups sessionId={x.id} nr={x.nr} board={board} /></div>}
            {quiz && <div className="mt-4 border-t border-slate-200 pt-4"><QuizPanel quiz={quiz} busy={busy} waiting={people.length}
              onStart={() => void run(() => startQuiz(x.id), 'Quiz gestartet.')} onOpen={(no) => void run(() => openQuestion(x.id, no))}
              onClose={(no) => void run(() => closeQuestion(x.id, no))} onFinish={() => void run(() => finishQuiz(x.id), 'Ausgewertet.')} /></div>}
            {qa && <div className="mt-4 border-t border-slate-200 pt-4"><QaPanel qa={qa} busy={busy} run={run} onBeamer={() => openBeamer(x.id)} /></div>}
            {pulseView && <div className="mt-4 border-t border-slate-200 pt-4"><PulsePanel pulse={pulseView} /></div>}
          </Card>
        );
      })}

      {!!ended.length && (
        <Card title="Beendet" icon={<LuSquare />}>
          <ul className="space-y-1 text-sm text-slate-700">
            {ended.map((x) => <li key={x.id}>{x.nr} · {x.title} <span className="text-slate-500">– beendet {x.endedAt ? fmtDateTime(x.endedAt) : ''} von {x.endedBy}</span>{x.kind === 'board' && <button type="button" className="ml-2 text-sm font-semibold text-brand-700 hover:underline" onClick={() => run(async () => setPast({ session: x, board: await fetchBoard(x.id) }))} data-testid="board-past">Board ansehen</button>}
              {x.kind === 'quiz' && (() => { const q = quizOf(x.id); return q ? <> · {q.trainingSessionId ? `Versuch ${q.attempt}: ` : ''}{q.result ? resultLine(q.result) : 'abgebrochen'}<button type="button" className="ml-2 text-sm font-semibold text-brand-700 hover:underline" onClick={() => setPastQuiz({ session: x, quiz: q })} data-testid="quiz-past">Quiz ansehen</button></> : null; })()}
              {x.kind === 'qa' && qaOf(x.id) && <button type="button" className="ml-2 text-sm font-semibold text-brand-700 hover:underline" onClick={() => setPastQa(x.id)} data-testid="qa-past">Fragen ansehen</button>}</li>)}
          </ul>
        </Card>
      )}

      <PulseHistory rounds={s.pulseRounds ?? []} />

      {past && (
        <Card title={`${past.session.nr} · ${past.session.title}`} icon={<LuUsers />} right={<Btn small variant="secondary" onClick={() => setPast(null)}>Schließen</Btn>}>
          <LiveBoard board={past.board} busy={busy} onTakeover={(card) => setTake({ sessionId: past.session.id, nr: past.session.nr, card })} />
        </Card>
      )}

      {pastQuiz && (
        <Card title={`${pastQuiz.session.nr} · ${pastQuiz.session.title}`} icon={<LuUsers />} right={<Btn small variant="secondary" onClick={() => setPastQuiz(null)}>Schließen</Btn>}>
          <QuizPanel quiz={pastQuiz.quiz} />
        </Card>
      )}

      {qaOf(pastQa) && (() => { const x = sessions.find((y) => y.id === pastQa); return (
        <Card title={`${x?.nr} · ${x?.title}`} icon={<LuUsers />} right={<Btn small variant="secondary" onClick={() => setPastQa('')}>Schließen</Btn>}>
          <QaPanel key={pastQa} qa={qaOf(pastQa)!} ended busy={busy} run={run} />
        </Card>
      ); })()}

      {take && <TakeoverDialog key={take.card.id} card={take.card} nr={take.nr} busy={busy} onClose={() => setTake(null)} onSubmit={submitTakeover} />}

      {advance && (
        <Dialog label={phaseInfo(advance.to).action} onClose={() => setAdvance(null)}>
          <h2 className="text-lg font-semibold">{phaseInfo(advance.to).action}?</h2>
          <p className="mt-1 text-sm text-slate-700">{phaseInfo(advance.to).hint} Zurück zur vorherigen Phase geht es nicht.</p>
          {advance.to === 'punkte' && !sessions.find((x) => x.id === advance.id)?.joinLocked && <p className="mt-2 text-sm font-semibold text-amber-800">Tipp: „Beitritt sperren“, damit niemand neu beitritt und wieder Punkte bekommt.</p>}
          <div className="mt-4 flex justify-end gap-2">
            <Btn variant="secondary" onClick={() => setAdvance(null)}>Abbrechen</Btn>
            <Btn disabled={busy} data-testid="board-next-confirm" onClick={() => { const a = advance; setAdvance(null); void run(() => advanceBoard(a.id, a.to)); }}>{phaseInfo(advance.to).action}</Btn>
          </div>
        </Dialog>
      )}

      {end && (
        <Dialog label="Sitzung beenden" onClose={() => setEnd(null)}>
          <h2 className="text-lg font-semibold">Sitzung beenden?</h2>
          <p className="mt-1 text-sm text-slate-700">„{end.title}“: Der Code wird sofort ungültig, alle Handys zeigen das Ende an. Die Sitzung lässt sich nicht wieder öffnen.</p>
          {pulseOf(end.id) && <p className="mt-2 text-sm font-semibold text-amber-800" data-testid="pulse-end-hint">Der Puls-Check wird jetzt ausgewertet ({pulseOf(end.id)!.voted} von {pulseOf(end.id)!.total} haben abgestimmt).{Number(pulseOf(end.id)!.voted) < PULSE_MIN_N ? ` ${LOW_ROUND_TEXT} Es werden keine Zahlenwerte angezeigt.` : ''}</p>}
          {['bereit', 'laeuft'].includes(quizOf(end.id)?.phase ?? '') && <p className="mt-2 text-sm font-semibold text-amber-800">Das Quiz ist noch nicht ausgewertet: Es wird als „abgebrochen“ festgehalten.</p>}
          <div className="mt-4 flex justify-end gap-2">
            <Btn variant="secondary" onClick={() => setEnd(null)}>Abbrechen</Btn>
            <Btn variant="danger" disabled={busy} data-testid="live-end-confirm" onClick={() => { const id = end.id; setEnd(null); codes.delete(id); void run(() => endSession(id), 'Sitzung beendet.'); }}>Beenden</Btn>
          </div>
        </Dialog>
      )}
    </ToolFrame>
  );
}
