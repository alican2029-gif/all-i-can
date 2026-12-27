// Unterschrift am Tablet (B4): Die Schulungsleitung öffnet den Termin, die Teilnehmenden unterschreiben nacheinander.
//   · SignPage (#/schulungen/unterschrift/<Termin>): Vollbild ohne Navigation. Eine bestätigte Zeile ist sofort gesperrt;
//     Zeichenfläche und PIN werden verworfen, bevor das Tablet weitergereicht wird.
//   · SignProtocol (#/schulungen/protokoll/<Termin>): Schulungsprotokoll zum Drucken/als PDF, mit den Unterschriften.
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { LuArrowLeft, LuCheck, LuEraser, LuLock, LuPenLine } from 'react-icons/lu';
import { DocSection, PrintDoc } from '../components/PrintDoc';
import { Btn, Notice } from '../components/ui';
import { reloadTrainings, sign, signAvailable, signaturesOf, signList } from '../lib/db/unterschriften';
import { Link } from '../lib/router';
import { canSignSession, inkLength, METHOD_LABEL, MIN_INK, pinOk, signProgress, type SignRow, type Signature } from '../lib/signLogic';
import { useStore } from '../lib/store';
import { cx, fmtDate, fmtDateTime, todayISO } from '../lib/util';
import { useQuizOverview } from '../components/QuizEvidence';
import { QuizProtocol } from '../components/QuizProtocol';

const W = 600;
const H = 200;
const TD = 'border border-slate-300 px-2 py-1 align-middle';
const TH = 'border border-slate-300 bg-slate-100 px-2 py-1 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-600';

function useSession(id: string) {
  const session = useStore((s) => (s.trainingSessions ?? []).find((x) => x.id === id));
  const skill = useStore((s) => (s.skills ?? []).find((k) => k.id === session?.skillId));
  return { session, skill };
}

function Pad({ name, needsPin, busy, error, onCancel, onConfirm }: { name: string; needsPin: boolean; busy: boolean; error: string; onCancel: () => void; onConfirm: (image: string, pin: string | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<{ x: number; y: number }[][]>([]);
  const drawing = useRef(false);
  const [ink, setInk] = useState(0);
  const [pin, setPin] = useState('');
  const paint = () => {
    const c = canvas.current?.getContext('2d'); if (!c) return;
    c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
    c.strokeStyle = '#0f172a'; c.lineWidth = 3; c.lineCap = 'round'; c.lineJoin = 'round';
    for (const s of strokes.current) { c.beginPath(); s.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.stroke(); }
  };
  useEffect(paint, []);
  const at = (e: PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(); return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height }; };
  const down = (e: PointerEvent<HTMLCanvasElement>) => { e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true; strokes.current.push([at(e)]); };
  const move = (e: PointerEvent<HTMLCanvasElement>) => { if (!drawing.current) return; strokes.current[strokes.current.length - 1].push(at(e)); paint(); };
  const up = () => { drawing.current = false; setInk(inkLength(strokes.current)); };
  const clear = () => { strokes.current = []; setInk(0); paint(); };
  const ready = ink >= MIN_INK && (!needsPin || pinOk(pin)) && !busy;
  return (
    <form className="rounded-3xl border-2 border-brand-700 bg-white p-4" data-testid="sign-pad" onSubmit={(e) => { e.preventDefault(); if (ready) { onConfirm(canvas.current!.toDataURL('image/png'), needsPin ? pin : null); setPin(''); } }}>
      <h2 className="mb-2 text-xl font-bold text-slate-900">{name}, bitte hier unterschreiben</h2>
      <canvas ref={canvas} width={W} height={H} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        className="w-full touch-none rounded-2xl border-2 border-dashed border-slate-400 bg-white" aria-label={`Unterschriftsfeld für ${name}`} data-testid="sign-canvas" />
      {needsPin ? (
        <label className="mt-3 block text-sm font-semibold text-slate-800">Eigene PIN
          <input type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            className="mt-1 block w-56 rounded-xl border border-slate-300 px-4 py-3 text-2xl tracking-[0.4em]" data-testid="sign-pin" />
        </label>
      ) : <p className="mt-3 text-sm text-slate-700">Keine eigene PIN vergeben: Die Unterschrift wird als <b>{METHOD_LABEL.bezeugt}</b> gekennzeichnet.</p>}
      {error && <p className="mt-2 text-sm font-semibold text-red-800" role="alert" data-testid="sign-error">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Btn type="submit" variant="success" icon={<LuCheck />} disabled={!ready} data-testid="sign-confirm">{needsPin ? 'Mit PIN bestätigen' : 'Als Schulungsleitung bezeugen'}</Btn>
        <Btn variant="secondary" icon={<LuEraser />} onClick={clear}>Neu zeichnen</Btn>
        <Btn variant="secondary" onClick={onCancel}>Abbrechen</Btn>
      </div>
    </form>
  );
}

export function SignPage({ id }: { id: string }) {
  const { session, skill } = useSession(id);
  const [rows, setRows] = useState<SignRow[] | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => { try { setRows(await signList(id)); } catch (e) { setError((e as Error).message); } }, [id]);
  const open = !!session && canSignSession(session, todayISO());
  useEffect(() => { if (signAvailable() && open) void load(); }, [load, open]);
  useEffect(() => () => { void reloadTrainings(); }, []);
  const back = <Link to="/schulungen/planer" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"><LuArrowLeft /> Zurück zum Planer (Schulungsleitung)</Link>;
  if (!signAvailable()) return <main className="mx-auto max-w-2xl p-4">{back}<Notice kind="info">Unterschriften gibt es nur mit der Datenbank (Supabase).</Notice></main>;
  if (!session || !open) return <main className="mx-auto max-w-2xl p-4">{back}<p className="mt-4 text-slate-700">{session ? 'Unterschreiben geht ab dem Schulungstag, nicht bei abgesagten Terminen.' : 'Termin wird geladen …'}</p></main>;
  const current = rows?.find((r) => r.employeeId === active && !r.signedAt);
  const confirm = async (image: string, pin: string | null) => {
    setBusy(true); setError('');
    try {
      const r = await sign(id, active!, image, pin);
      if (!r.ok) setError(r.msg ?? 'Nicht gespeichert.');
      else {
        // Zeile sofort sperren, noch bevor die Liste neu geladen ist
        setRows((list) => list!.map((x) => (x.employeeId === active ? { ...x, signedAt: new Date().toISOString(), method: x.hasPin ? 'pin' : 'bezeugt' } : x)));
        setActive(null);
        void load();
      }
    } catch (e) { setError((e as Error).message); void load(); }
    setBusy(false);
  };
  const p = signProgress(rows ?? []);
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4" data-testid="sign-page">
      {back}
      <header>
        <h1 className="text-2xl font-extrabold text-slate-900">Unterschriften: {skill?.name}</h1>
        <p className="text-sm text-slate-700">{fmtDate(session.date)} · {session.time} Uhr · {session.location} · Trainer {session.trainer}</p>
        {rows && <p className="mt-1 text-sm font-semibold text-slate-800" data-testid="sign-progress">{p.done} von {p.total} unterschrieben</p>}
      </header>
      {current ? (
        <Pad key={current.employeeId} name={current.name} needsPin={current.hasPin} busy={busy} error={error} onCancel={() => { setActive(null); setError(''); }} onConfirm={(img, pin) => void confirm(img, pin)} />
      ) : (
        <ul className="space-y-2" data-testid="sign-list">
          {(rows ?? []).map((r) => (
            <li key={r.employeeId}>
              <button type="button" disabled={!!r.signedAt} onClick={() => { setActive(r.employeeId); setError(''); }} data-testid="sign-row"
                className={cx('flex w-full items-center gap-3 rounded-2xl border-2 px-4 py-4 text-left', r.signedAt ? 'cursor-not-allowed border-emerald-300 bg-emerald-50' : 'border-slate-300 bg-white hover:border-brand-700')}>
                <span aria-hidden className={cx('text-2xl', r.signedAt ? 'text-emerald-700' : 'text-slate-500')}>{r.signedAt ? <LuLock /> : <LuPenLine />}</span>
                <span className="min-w-0 flex-1"><b className="block text-lg text-slate-900">{r.name}</b>
                  <span className="text-sm text-slate-700">{r.signedAt ? `Unterschrieben · ${METHOD_LABEL[r.method!]} · gesperrt` : r.hasPin ? 'Antippen und unterschreiben (mit PIN)' : 'Antippen und unterschreiben (ohne PIN)'}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!current && error && <p className="text-sm font-semibold text-red-800" role="alert">{error}</p>}
    </main>
  );
}

export function SignProtocol({ id }: { id: string }) {
  const { session, skill } = useSession(id);
  const employees = useStore((s) => s.employees) ?? [];
  const records = useStore((s) => s.trainingRecords) ?? [];
  const [sigs, setSigs] = useState<Signature[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!signAvailable()) { setSigs([]); return; }
    signaturesOf(id).then(setSigs).catch(() => setFailed(true));
  }, [id]);
  const quiz = useQuizOverview(id, true);
  if (!session || quiz.loading || (!sigs && !failed)) return <p className="p-6 text-slate-700">Protokoll wird geladen …</p>;
  if (failed) return <p className="p-6 font-semibold text-red-800" role="alert">Die Unterschriften konnten nicht geladen werden – bitte Seite neu laden.</p>;
  const people = session.participants.map((pid) => {
    const e = employees.find((x) => x.id === pid);
    const sig = sigs!.find((x) => x.employeeId === pid);
    const rec = records.find((r) => r.sessionId === session.id && r.employeeId === pid);
    return { id: pid, name: sig?.name ?? (e ? `${e.firstName} ${e.lastName}` : '–'), sig, state: rec?.status === 'geschult' ? 'teilgenommen' : rec?.status === 'abgesagt' ? 'nicht teilgenommen' : 'geplant' };
  }).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const done = session.status === 'durchgefuehrt';
  return (
    <div className="mx-auto max-w-4xl p-4">
      <PrintDoc docType="Schulungsprotokoll" docNo={`SP-${session.date}-${session.id.slice(0, 4).toUpperCase()}`} title={skill?.name ?? 'Schulung'} subtitle={`${fmtDate(session.date)} · ${session.time} Uhr`}
        status={done ? 'freigegeben' : 'entwurf'} created={{ by: session.createdBy, at: session.createdAt }} released={done ? { by: session.trainer, at: session.doneAt } : null}
        back={{ to: '/schulungen/planer', label: 'Zurück zum Planer' }} entity={{ type: 'schulung', id: session.id }} auditAppendix
        meta={[['Ort', session.location], ['Trainer', session.trainer], ['Dauer', `${session.durationMin} min`], ['Status', done ? 'durchgeführt' : session.status], ['Hinweis', session.note]]}
        signatures={[{ role: 'Schulungsleitung', name: session.trainer, at: session.doneAt }, { role: 'Verantwortlich', name: null, at: null }]}>
        <DocSection title="Teilnahme und Unterschriften">
          <table className="w-full border-collapse text-[11px]" data-testid="protocol-table">
            <thead><tr><th className={TH}>Person</th><th className={TH}>Teilnahme</th><th className={TH}>Unterschrift</th><th className={TH}>Bestätigung</th></tr></thead>
            <tbody>{people.map((x) => (
              <tr key={x.id} className="avoid-break">
                <td className={TD}><b>{x.name}</b></td>
                <td className={TD}>{x.state}</td>
                <td className={TD}>{x.sig ? <img src={x.sig.image} alt={`Unterschrift ${x.name}`} className="h-12 w-36 object-contain" /> : '–'}</td>
                <td className={cx(TD, 'text-[10px]')}>{x.sig ? <>{METHOD_LABEL[x.sig.method]}<br />{fmtDateTime(x.sig.signedAt)} · {x.sig.witness}<br />
                  <span className={cx('break-all font-mono text-[8.5px]', !x.sig.intact && 'font-bold text-red-800')}>SHA-256 {x.sig.hash.slice(0, 24)}… {x.sig.intact ? '(geprüft)' : '(STIMMT NICHT)'}</span></> : 'nicht unterschrieben'}</td>
              </tr>
            ))}</tbody>
          </table>
        </DocSection>
        {quiz.error && <p role="alert" className="font-semibold text-red-800">Die Quiz-Ergebnisse konnten nicht geladen werden – bitte Seite neu laden.</p>}
        <QuizProtocol overview={quiz.data} attended={people.filter((x) => x.state === 'teilgenommen').length} done={done} />
      </PrintDoc>
    </div>
  );
}
