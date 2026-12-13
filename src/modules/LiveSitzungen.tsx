// Live-Sitzungen (Phase C, 4b): Sitzung starten, QR zeigen, Warteraum moderieren. Beitritt ohne Konto: modules/Mitmachen.
import { useEffect, useState } from 'react';
import { LuCheck, LuClock, LuRadio, LuRefreshCw, LuSparkles, LuSquare, LuUserMinus, LuUsers } from 'react-icons/lu';
import type { AppState, LiveSession } from '../types';
import { useStore } from '../lib/store';
import { normBase, isLocalOnly } from '../lib/assetLogic';
import { backendOf } from '../lib/db/adapter';
import { createSession, endSession, extendSession, newSessionCode, removeParticipant } from '../lib/db/sitzungen';
import { DURATIONS, EXTEND_MINUTES, formatCode, joinUrl, remainingText, sessionState } from '../lib/liveSessionLogic';
import { toast } from '../lib/toast';
import { fmtDateTime, todayISO } from '../lib/util';
import { ToolFrame } from '../components/ToolFrame';
import { Ampel, Btn, Card, Dialog, Empty } from '../components/ui';
import { QrSvg } from './AnlagenEtiketten';

const STEPS: [string, string, string] = [
  'Eine Sitzung starten, damit ein Team mit dem eigenen Handy teilnimmt – ohne Konto, ohne App.',
  'QR-Code zeigen oder den Code ansagen. Die Beigetretenen erscheinen sofort im Warteraum.',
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
  const [base, setBase] = useState(() => s.settings.labelBaseUrl || normBase(`${location.origin}${location.pathname}`) || '');
  const [, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 15000); return () => clearInterval(t); }, []);

  const sessions = s.liveSessions ?? [];
  const open = sessions.filter((x) => x.status === 'offen');
  const ended = sessions.filter((x) => x.status === 'beendet').slice(0, 10);
  const url = normBase(base);
  const suggestions = ideas(s);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast(ok); }
    catch (e) { toast((e as { message?: string }).message ?? 'Nicht gespeichert.', 'warn'); }
    setBusy(false);
  };
  const start = () => run(async () => {
    const r = await createSession(title.trim(), minutes);
    codes.set(r.id, r.code); setTitle('');
  }, 'Live-Sitzung gestartet.');

  if (backendOf('sitzungen') !== 'supabase') return <ToolFrame title="Live-Sitzungen" icon={<LuRadio />} steps={STEPS}><Empty>Live-Sitzungen brauchen die Anmeldung über den Server (Supabase).</Empty></ToolFrame>;

  return (
    <ToolFrame title="Live-Sitzungen" icon={<LuRadio />} subtitle="Mitmachen per QR-Code, ohne Konto" steps={STEPS} audit={{ type: 'live', id: '*' }}
      ai={
        <Card tone="ai" title="KI-Assistent: Vorschläge" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
          {suggestions.length ? (
            <ul className="space-y-2 text-xs">
              {suggestions.map((x) => (
                <li key={x.key} className="rounded-lg border border-slate-200 bg-white p-2">
                  <span className="font-semibold text-slate-600">{x.why}</span><p className="text-slate-900">{x.title}</p>
                  <Btn small variant="success" className="mt-1" icon={<LuCheck />} onClick={() => setTitle(x.title.slice(0, 120))}>Prüfen &amp; übernehmen</Btn>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-slate-600">Noch keine Vorschläge: Sie entstehen aus Schulungen, die heute geplant sind.</p>}
        </Card>
      }>
      <Card title="Neue Sitzung" icon={<LuRadio />} className="no-print">
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
          <label><span className={lbl}>Titel *</span><input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className={inp} data-testid="live-title" /></label>
          <label><span className={lbl}>Läuft ab nach</span><select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={inp} data-testid="live-minutes">{DURATIONS.map((d) => <option key={d.minutes} value={d.minutes}>{d.label}</option>)}</select></label>
          <Btn icon={<LuRadio />} disabled={busy || title.trim().length < 3} onClick={start} data-testid="live-start">Starten</Btn>
        </div>
      </Card>

      {!open.length && <Empty>Keine offene Sitzung.</Empty>}
      {open.map((x) => {
        const code = codes.get(x.id);
        const state = sessionState(x);
        const all = (s.liveParticipants ?? []).filter((p) => p.sessionId === x.id);
        const people = all.filter((p) => !p.removedAt && !p.leftAt);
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
                <p className="text-sm font-semibold text-slate-800" data-testid="live-count">{people.length} im Warteraum</p>
                <ul className="flex flex-wrap gap-2">
                  {people.map((p) => (
                    <li key={p.id} className="flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 py-1 pl-3 pr-1 text-sm">
                      <span>{p.nickname || `Teilnehmer ${p.no}`}</span>
                      <button type="button" disabled={busy} onClick={() => run(() => removeParticipant(p.id), 'Entfernt.')} className="rounded-full p-1.5 text-slate-600 hover:bg-red-50 hover:text-red-700" aria-label={`${p.nickname || `Teilnehmer ${p.no}`} entfernen`} data-testid="live-remove"><LuUserMinus aria-hidden /></button>
                    </li>
                  ))}
                </ul>
                <div className="no-print flex flex-wrap gap-2">
                  <Btn small variant="ghost" icon={<LuRefreshCw />} disabled={busy} onClick={() => run(async () => { const r = await newSessionCode(x.id); codes.set(r.id, r.code); }, 'Neuer Code erzeugt.')} data-testid="live-newcode">Neuer Code</Btn>
                  <Btn small variant="ghost" icon={<LuClock />} disabled={busy} onClick={() => run(() => extendSession(x.id, EXTEND_MINUTES), 'Verlängert.')}>+{EXTEND_MINUTES} min</Btn>
                  <Btn small variant="danger" icon={<LuSquare />} disabled={busy} onClick={() => setEnd(x)} data-testid="live-end">Beenden</Btn>
                </div>
                <p className="text-xs text-slate-500">Gestartet {fmtDateTime(x.createdAt)} von {x.createdBy}. Höchstens {x.maxParticipants} Teilnehmende.</p>
              </div>
            </div>
          </Card>
        );
      })}

      {!!ended.length && (
        <Card title="Beendet" icon={<LuSquare />}>
          <ul className="space-y-1 text-sm text-slate-700">
            {ended.map((x) => <li key={x.id}>{x.nr} · {x.title} <span className="text-slate-500">– beendet {x.endedAt ? fmtDateTime(x.endedAt) : ''} von {x.endedBy}</span></li>)}
          </ul>
        </Card>
      )}

      {end && (
        <Dialog label="Sitzung beenden" onClose={() => setEnd(null)}>
          <h2 className="text-lg font-semibold">Sitzung beenden?</h2>
          <p className="mt-1 text-sm text-slate-700">„{end.title}“: Der Code wird sofort ungültig, alle Handys zeigen das Ende an. Die Sitzung lässt sich nicht wieder öffnen.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setEnd(null)}>Abbrechen</Btn>
            <Btn variant="danger" disabled={busy} data-testid="live-end-confirm" onClick={() => { const id = end.id; setEnd(null); codes.delete(id); void run(() => endSession(id), 'Sitzung beendet.'); }}>Beenden</Btn>
          </div>
        </Dialog>
      )}
    </ToolFrame>
  );
}
