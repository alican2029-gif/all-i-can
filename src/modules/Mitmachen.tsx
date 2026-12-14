// Beitritt zu einer Live-Sitzung ohne Konto (Phase C, 4b) – für das eigene Handy. Spricht nur mit /api/live/*.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LuCircleCheck, LuLogOut, LuUsers } from 'react-icons/lu';
import { formatCode, GUEST_END_TEXT, NICKNAME_MAX, normalizeCode, POLL_MS, type GuestState } from '../lib/liveSessionLogic';
import { go } from '../lib/router';
import { LogoMark } from '../components/Logo';
import { GuestBoard } from '../components/GuestBoard';
import { GuestQuiz } from '../components/GuestQuiz';
import { GuestQa } from '../components/GuestQa';
import { GuestPulse } from '../components/GuestPulse';
import { LegalFooter } from './Legal';

const KEY = 'allican.live.guest';
interface Stored { token: string; code: string }
const read = (): Stored | null => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null') as Stored | null; return v?.token ? v : null; } catch { return null; } };
const write = (v: Stored | null) => { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* privater Modus: gilt bis zum Neuladen */ } };

async function post<T>(path: string, body: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit' }); }
  catch { throw new Error('Keine Verbindung zum Server.'); }
  const d = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(d.error ?? 'Gerade nicht erreichbar – bitte erneut versuchen.');
  return d as T;
}

const inp = 'h-14 w-full rounded-2xl border border-slate-300 bg-white px-4 text-lg';
const big = 'flex h-14 w-full items-center justify-center gap-2 rounded-full text-lg font-semibold';

export function MitmachenPage({ code }: { code?: string }) {
  const linkCode = normalizeCode(code ?? '');
  const [guest, setGuest] = useState<Stored | null>(() => { const s = read(); return s && (!linkCode || s.code === linkCode) ? s : null; });
  const [state, setState] = useState<GuestState | null>(null);
  const [typed, setTyped] = useState(linkCode ? formatCode(linkCode) : '');
  const [nick, setNick] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [version, setVersion] = useState(0);   // nach eigener Eingabe sofort neu abfragen

  // Neuer QR-Code auf demselben Handy: alte Anmeldung gilt nur für ihren eigenen Code
  useEffect(() => {
    if (!linkCode) return;
    setTyped(formatCode(linkCode));
    setError('');
    setGuest((g) => (g && g.code !== linkCode ? null : g));
  }, [linkCode]);

  // Beigetreten: Code aus Adresszeile und Verlauf nehmen – Neuladen behält dann die Anmeldung
  useEffect(() => {
    if (guest && linkCode && guest.code === linkCode) window.location.replace('#/mitmachen');
  }, [guest, linkCode]);

  const done = !!state && state.state !== 'offen';
  useEffect(() => {
    if (!guest || done) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') {
        try {
          const next = await post<GuestState>('/api/live/state', { token: guest.token });
          if (stop) return;
          setState(next); setOffline(false);
          if (next.state !== 'offen') { write(null); return; }
        } catch { if (!stop) setOffline(true); }
      }
      if (!stop) timer = setTimeout(tick, POLL_MS);
    };
    const wake = () => { if (document.visibilityState === 'visible') void tick(); };
    document.addEventListener('visibilitychange', wake);
    void tick();
    return () => { stop = true; clearTimeout(timer); document.removeEventListener('visibilitychange', wake); };
  }, [guest, done, version]);

  const send = async (path: string, body: Record<string, unknown>) => {
    try { await post(path, { ...body, token: guest?.token }); }
    finally { setVersion((v) => v + 1); }
  };

  const join = async (e: FormEvent) => {
    e.preventDefault();
    const c = normalizeCode(typed);
    if (!c) { setError('Der Code hat 8 Zeichen, zum Beispiel ABCD-2345.'); return; }
    setBusy(true); setError('');
    try {
      const d = await post<{ token: string }>('/api/live/join', { code: c, nickname: nick });
      const g = { token: d.token, code: c };
      write(g); setState(null); setGuest(g);
    } catch (x) { setError(x instanceof Error ? x.message : 'Beitritt nicht möglich.'); }
    setBusy(false);
  };
  const reset = useCallback(() => { write(null); setGuest(null); setState(null); setTyped(''); setError(''); go('/mitmachen'); }, []);
  // Frühere Anmeldung auf diesem Handy (z. B. neuer QR-Code, während der Beitritt schon gesperrt ist)
  const resume = !guest ? read() : null;
  const leave = async () => {
    const quiz = state?.state === 'offen' ? state.quiz : undefined;
    if (quiz?.phase === 'laeuft' && !window.confirm('Das Quiz läuft. Nach dem Verlassen kannst du nicht zurück. Wirklich verlassen?')) return;
    if (guest) await post('/api/live/leave', { token: guest.token }).catch(() => undefined);
    reset();
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col gap-6 px-5 py-8">
      <header className="flex items-center gap-2.5"><LogoMark size={36} /><span className="text-lg font-bold">ALL I CAN · Mitmachen</span></header>
      <main className="flex-1" data-testid="join-main">
        {!guest ? (
          <form onSubmit={join} className="space-y-4">
            <h1 className="text-2xl font-semibold">Sitzung beitreten</h1>
            <label className="block"><span className="mb-1 block text-sm font-semibold text-slate-700">Code</span>
              <input value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase())} className={`${inp} font-mono tracking-widest`} autoCapitalize="characters" autoComplete="off" maxLength={11} data-testid="join-code" /></label>
            <label className="block"><span className="mb-1 block text-sm font-semibold text-slate-700">Spitzname (freiwillig)</span>
              <input value={nick} onChange={(e) => setNick(e.target.value)} className={inp} maxLength={NICKNAME_MAX} autoComplete="off" data-testid="join-nick" /></label>
            {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p>}
            <button type="submit" disabled={busy} className={`${big} bg-brand-700 text-white disabled:bg-slate-300`} data-testid="join-submit">{busy ? 'Einen Moment …' : 'Beitreten'}</button>
            {resume && <button type="button" onClick={() => { setError(''); setState(null); setGuest(resume); }} className={`${big} border border-slate-300 bg-white text-slate-800`} data-testid="join-resume">Zurück zu meiner Sitzung</button>}
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900" data-testid="join-no-personal">Bitte keine Namen oder persönlichen Angaben (z. B. zur Gesundheit) eintippen.</p>
            <div className="space-y-1 text-xs text-slate-600" data-testid="join-privacy">
              <p>Kein Konto nötig. Beim Beitritt gespeichert: dein Spitzname und der Zeitpunkt, danach deine Beiträge (Karten, Punkte, Antworten, Fragen, Stimmen). Keine IP- oder Gerätedaten, keine Cookies. Auf diesem Handy bleibt ein Anmelde-Token, bis du die Sitzung verlässt.</p>
              <p>Board, Quiz und Q&amp;A sind für die anderen anonym, in der Datenbank aber pseudonym (mit Spitzname). Der Puls-Check speichert nur deine Teilnahme und zählt Antworten ohne Zuordnung. <a href="#/datenschutz" target="_blank" rel="noreferrer noopener" className="underline">Datenschutzerklärung (Punkt 5a)</a></p>
            </div>
          </form>
        ) : state?.state === 'offen' ? (
          <div className="space-y-5 text-center" data-testid="join-waiting">
            {!state.board && !state.quiz && !state.qa && !state.pulse && <LuCircleCheck className="mx-auto text-emerald-600" size={64} aria-hidden />}
            {!state.board && !state.quiz && !state.qa && !state.pulse && <h1 className="text-2xl font-semibold">Du bist dabei</h1>}
            <p className="text-lg font-semibold text-slate-900">{state.title}</p>
            <p className="text-slate-700">Du bist Nummer {state.no}{state.nickname ? ` („${state.nickname}“)` : ''}. {state.board || state.quiz || state.qa || state.pulse ? '' : ' Warte, bis es losgeht.'}</p>
            <p className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-4 py-2 font-semibold text-slate-800"><LuUsers aria-hidden /> {state.count} im Raum</p>
            {offline && <p role="status" className="text-sm font-semibold text-amber-800">Verbindung unterbrochen – es wird weiter versucht.</p>}
            {state.board && <GuestBoard board={state.board} send={send} />}
            {state.quiz && <GuestQuiz key={state.quiz.current?.id ?? state.quiz.phase} quiz={state.quiz} send={send} />}
            {state.qa && <GuestQa qa={state.qa} send={send} />}
            {state.pulse && <GuestPulse pulse={state.pulse} send={send} />}
            <button type="button" onClick={leave} className={`${big} border border-slate-300 bg-white text-slate-800`} data-testid="join-leave"><LuLogOut aria-hidden /> Verlassen</button>
          </div>
        ) : state ? (
          <div className="space-y-5 text-center" data-testid="join-ended">
            <h1 className="text-2xl font-semibold">{GUEST_END_TEXT[state.state]}</h1>
            <button type="button" onClick={reset} className={`${big} border border-slate-300 bg-white text-slate-800`}>Neuen Code eingeben</button>
          </div>
        ) : (
          <p role="status" className="text-center text-slate-600">{offline ? 'Keine Verbindung – es wird weiter versucht.' : 'Verbinde …'}</p>
        )}
      </main>
      <LegalFooter />
    </div>
  );
}
