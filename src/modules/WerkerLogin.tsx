// Tablet am Shopfloor (AP 5h, nur mit Supabase): Koppeln, Werker-Leiste und PIN-Anmeldung.
//   · PairPage: Tablet mit dem Code aus „Verwaltung → Tablets & PIN“ koppeln (#/geraet/koppeln?c=CODE, auch per QR-Code)
//   · WerkerBar: schwebende Leiste auf allen Seiten des Tablets – „Nur lesen · Anmelden“ bzw. Werker, PIN ändern, Abmelden
//   · Anmelde-Dialog mit großem Ziffernblock: Personalnummer → PIN → bei Start-PIN sofort eigene PIN festlegen
import { LiveBadge } from '../components/LiveBadge';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { LuArrowLeft, LuDelete, LuKeyRound, LuLogIn, LuLogOut, LuTabletSmartphone, LuUserRound, LuX } from 'react-icons/lu';
import { Frame } from './Login';
import { BRAND } from '../components/Logo';
import { pairDevice } from '../lib/db/cloudAuth';
import { changePin, openWorkerLogin, useWorker, workerLogin, workerLogout, workerState } from '../lib/db/worker';
import { idleLeft, normCode, pinProblems } from '../lib/pinLogic';
import { cx } from '../lib/util';

const autoTried = new Set<string>();
const grad = { background: `linear-gradient(135deg, ${BRAND.tealLight}, ${BRAND.teal})` };

// =====================================================================================================
export function PairPage() {
  const initial = (() => { const m = /[?&]c=([^&]+)/.exec(window.location.hash); return m ? decodeURIComponent(m[1]) : ''; })();
  const [code, setCode] = useState(initial);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault(); setErr('');
    const c = normCode(code);
    if (!c) { setErr('Der Code hat 8 Zeichen (Buchstaben und Ziffern, z. B. ABCD-EFGH).'); return; }
    setBusy(true);
    const r = await pairDevice(c);
    setBusy(false);
    if (r) setErr(r);
  };
  useEffect(() => {
    // Link aus dem QR-Code koppelt sofort – nur einmal je Code (der Code ist nach dem ersten Einlösen verbraucht)
    const c = normCode(initial);
    if (c && !autoTried.has(c)) { autoTried.add(c); void submit(); }
  }, []);
  return (
    <Frame>
      <h2 className="flex items-center gap-2 text-3xl font-extrabold tracking-tight text-slate-900"><LuTabletSmartphone /> Tablet koppeln</h2>
      <p className="mt-1.5 text-[15px] text-slate-500">Den Code zeigt die Verwaltung unter „Tablets &amp; PIN“ (15 Minuten gültig). Danach melden sich Werker hier mit Personalnummer und PIN an.</p>
      <form onSubmit={submit} className="mt-8 space-y-4" data-testid="pair-form" noValidate>
        <label className="block text-sm font-semibold text-slate-700" htmlFor="pair-code">Koppel-Code</label>
        <input id="pair-code" value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setErr(''); }} autoComplete="off" autoCapitalize="characters" placeholder="ABCD-EFGH"
          className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3.5 text-center font-mono text-3xl font-bold tracking-[0.3em]" data-testid="pair-code" />
        {err && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{err}</p>}
        <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-[15px] font-bold text-white disabled:opacity-70" style={grad} data-testid="pair-submit">
          {busy ? 'Bitte warten …' : 'Tablet koppeln'}
        </button>
        <a href="#/" className="block text-center text-sm font-semibold text-slate-500 hover:text-slate-800">Zur normalen Anmeldung</a>
      </form>
    </Frame>
  );
}

// =====================================================================================================
/** Schwebende Leiste auf jeder Seite des Tablets */
export function WerkerBar() {
  const w = useWorker();
  if (!w.device) return null;
  const left = w.worker ? idleLeft(w.lastActivity, w.rules.workerIdleMin) : 0;
  return (
    <>
      <div className="no-print fixed bottom-3 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-neutral-900/95 py-1.5 pl-3 pr-1.5 text-sm text-white shadow-2xl ring-1 ring-white/15" data-testid="werker-bar">
        <LuTabletSmartphone aria-hidden className="text-neutral-400" />
        <span className="max-w-[10rem] truncate text-neutral-400" title={`Tablet ${w.device.name}`}>{w.device.name}</span>
        <LiveBadge dark />
        {w.worker ? (
          <>
            <span className="ml-1 inline-flex items-center gap-1 font-bold" data-testid="werker-name"><LuUserRound aria-hidden />{w.worker.name}</span>
            {left < 120 && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-neutral-950">Abmeldung in {Math.max(0, left)} s</span>}
            <button type="button" onClick={() => openWorkerLogin()} className="ml-1 rounded-full bg-white/10 p-2 hover:bg-white/20" aria-label="PIN ändern" title="PIN ändern"><LuKeyRound /></button>
            <button type="button" onClick={() => void workerLogout()} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-2 font-bold text-neutral-950" data-testid="werker-logout"><LuLogOut aria-hidden />Abmelden</button>
          </>
        ) : (
          <>
            <span className="ml-1 rounded-full bg-white/10 px-2 py-0.5 text-xs font-semibold text-neutral-300" data-testid="werker-readonly">Nur lesen</span>
            <button type="button" onClick={() => openWorkerLogin()} className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 font-bold text-neutral-950" style={{ background: '#FFD400' }} data-testid="werker-login"><LuLogIn aria-hidden />Anmelden</button>
          </>
        )}
      </div>
      {w.dialog && <WorkerDialog />}
    </>
  );
}

// =====================================================================================================
type Step = 'nr' | 'pin' | 'new' | 'repeat' | 'change-old';
function WorkerDialog() {
  const w = useWorker();
  const len = w.rules.pinLen;
  const [step, setStep] = useState<Step>(w.worker ? (w.worker.must_change ? 'new' : 'change-old') : 'nr');
  const [nr, setNr] = useState('');
  const [pin, setPin] = useState('');
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [msg, setMsg] = useState(w.worker?.must_change ? 'Bitte jetzt eine eigene PIN festlegen.' : '');
  const [busy, setBusy] = useState(false);
  const close = () => openWorkerLogin(false);
  const val = step === 'nr' ? nr : pin;
  const setVal = (v: string) => (step === 'nr' ? setNr(v) : setPin(v));
  const max = step === 'nr' ? 30 : step === 'pin' || step === 'change-old' ? 8 : len;

  const next = async () => {
    setMsg('');
    if (step === 'nr') { if (!nr.trim()) { setMsg('Bitte die Personalnummer eingeben.'); return; } setStep('pin'); setPin(''); return; }
    if (step === 'pin') {
      if (pin.length < 4) { setMsg('Bitte die PIN eingeben.'); return; }
      setBusy(true); const r = await workerLogin(nr, pin); setBusy(false);
      if (!r.ok) { setMsg(r.msg); setPin(''); return; }
      if (r.mustChange) { setOldPin(pin); setPin(''); setStep('new'); setMsg('Erste Anmeldung: Bitte jetzt eine eigene PIN festlegen.'); return; }
      close(); return;
    }
    if (step === 'change-old') { if (pin.length < 4) { setMsg('Bitte die bisherige PIN eingeben.'); return; } setOldPin(pin); setPin(''); setStep('new'); return; }
    if (step === 'new') {
      const p = pinProblems(pin, len, '', oldPin);
      if (p.length) { setMsg(p[0]); setPin(''); return; }
      setNewPin(pin); setPin(''); setStep('repeat'); return;
    }
    if (step === 'repeat') {
      if (pin !== newPin) { setMsg('Die beiden Eingaben stimmen nicht überein – bitte neu festlegen.'); setPin(''); setNewPin(''); setStep('new'); return; }
      if (!oldPin) { setMsg('Bitte zuerst die bisherige PIN eingeben.'); setStep('change-old'); return; }
      setBusy(true); const e = await changePin(oldPin, newPin); setBusy(false);
      if (e) { setMsg(e); setPin(''); setNewPin(''); setStep(workerState().worker ? 'new' : 'nr'); if (!workerState().worker) close(); return; }
      close();
    }
  };
  // Ziffern auch über eine angeschlossene Tastatur
  useEffect(() => {
    if (step === 'nr') return;
    const k = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) setPin((v) => (v.length < max ? v + e.key : v));
      else if (e.key === 'Backspace') setPin((v) => v.slice(0, -1));
      else if (e.key === 'Enter') { e.preventDefault(); void next(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  const title = { nr: 'Personalnummer', pin: 'PIN', new: `Neue PIN (${len} Ziffern)`, repeat: 'Neue PIN wiederholen', 'change-old': 'Bisherige PIN' }[step];
  const masked = step !== 'nr';
  const mustChange = !!w.worker?.must_change;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="Werker-Anmeldung" data-testid="werker-dialog">
      <div className="w-full max-w-md rounded-3xl bg-neutral-900 p-6 text-white shadow-2xl ring-1 ring-white/10">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <p className="text-sm font-medium uppercase tracking-widest text-neutral-400">{w.worker ? 'PIN ändern' : `Anmelden am Tablet ${w.device?.name ?? ''}`}</p>
            <h2 className="mt-1 text-2xl font-black">{title}</h2>
          </div>
          {!mustChange && <button type="button" onClick={close} className="rounded-full bg-white/10 p-3" aria-label="Schließen"><LuX /></button>}
        </div>
        {step === 'nr' ? (
          <input autoFocus value={nr} onChange={(e) => { setNr(e.target.value.slice(0, 30)); setMsg(''); }} onKeyDown={(e) => { if (e.key === 'Enter') void next(); }}
            inputMode="numeric" autoComplete="off" placeholder="z. B. 2101" aria-label="Personalnummer"
            className="mt-5 min-h-16 w-full rounded-2xl bg-neutral-950 px-4 text-center font-mono text-4xl font-bold tracking-[0.2em] text-white placeholder:font-sans placeholder:text-base placeholder:tracking-normal placeholder:text-neutral-600" data-testid="werker-nr" />
        ) : (
          <div className="mt-5 flex min-h-16 items-center justify-center rounded-2xl bg-neutral-950 px-4 font-mono text-4xl font-bold tracking-[0.3em]" data-testid="werker-input" aria-live="polite">
            {val ? (masked ? '•'.repeat(val.length) : val) : <span className="text-base font-sans tracking-normal text-neutral-600">······</span>}
          </div>
        )}
        {msg && <p role="alert" className={cx('mt-3 rounded-xl px-3 py-2 text-sm font-semibold', /falsch|gesperrt|Fehlversuche|stimmen nicht|einfach|genau|unterscheiden/.test(msg) ? 'bg-red-500/15 text-red-300' : 'bg-amber-400/15 text-amber-200')} data-testid="werker-msg">{msg}</p>}
        <div className="mt-4 grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <Key key={d} onClick={() => val.length < max && setVal(val + d)}>{d}</Key>)}
          <Key onClick={() => setVal(val.slice(0, -1))} label="Löschen"><LuDelete /></Key>
          <Key onClick={() => val.length < max && setVal(val + '0')}>0</Key>
          <button type="button" disabled={busy} onClick={() => void next()} className="flex min-h-16 items-center justify-center rounded-2xl text-lg font-black text-neutral-950 disabled:opacity-60" style={{ background: '#FFD400' }} data-testid="werker-next">
            {busy ? '…' : step === 'pin' ? 'Anmelden' : step === 'repeat' ? 'Speichern' : 'Weiter'}
          </button>
        </div>
        <div className="mt-4 flex items-center justify-between text-sm text-neutral-400">
          {step === 'pin' ? <button type="button" onClick={() => { setStep('nr'); setPin(''); setMsg(''); }} className="inline-flex items-center gap-1 font-semibold hover:text-white"><LuArrowLeft /> Andere Personalnummer</button> : <span />}
          {mustChange && <button type="button" onClick={() => void workerLogout()} className="font-semibold hover:text-white">Abbrechen und abmelden</button>}
        </div>
      </div>
    </div>
  );
}
const Key = ({ children, onClick, label }: { children: ReactNode; onClick: () => void; label?: string }) => (
  <button type="button" onClick={onClick} aria-label={label} className="flex min-h-16 items-center justify-center rounded-2xl bg-neutral-800 text-3xl font-bold hover:bg-neutral-700 active:bg-neutral-600">{children}</button>
);
