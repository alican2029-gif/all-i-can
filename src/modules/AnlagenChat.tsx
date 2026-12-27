'use client';
// Anlagen-KI am Tablet (D8d): Frage zur Anlage, Antwort nur aus dem freigegebenen Handbuch-Auszug.
// Bei Sperre oder fehlender Freigabe: fester Sperrbalken, Eingabe aus, nie ein KI-Aufruf. Keine Regel-Antworten: Ohne KI gibt es feste Meldung plus Bildanleitung/Handbuch.
// Datenschutz: keine Angaben zur Person im Aufruf, keine Namen im Chat, nur die letzte Frage/Antwort im Speicher; beim Schließen und bei Abmeldung/Inaktivität wird alles verworfen und die Sprache auf Deutsch gesetzt.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LuBot, LuExternalLink, LuLock, LuSend, LuTriangleAlert, LuX } from 'react-icons/lu';
import type { Asset } from '../types';
import { useStore } from '../lib/store';
import { Link } from '../lib/router';
import { cx } from '../lib/util';
import { Btn, Dialog } from '../components/ui';
import { openStored } from '../lib/assetStore';
import { shopfloorGuides } from '../lib/pkLogic';
import { aiMode } from '../lib/aiBackend';
import { isDeviceMode, openWorkerLogin, useWorker } from '../lib/db/worker';
import { DEFAULT_LANG, LANGS, UNVERIFIED_NOTE, langInfo, t, type ReplyBlock } from '../lib/assetChatLogic';
import { ui } from '../lib/assetChatUiTexts';
import { CHAT_MAX, chatFallbackOutcome, chatGate, type ChatGate } from '../lib/assetChatUiLogic';
import { AssetChatRefused, assetChatAsk, assetChatStatus, type AssetChatReply, type AssetChatStatus } from '../lib/assetChatClient';

const TONE = {
  red: 'border-red-400 bg-red-50 text-red-900',
  yellow: 'border-amber-400 bg-amber-50 text-amber-900',
  grey: 'border-slate-300 bg-slate-100 text-slate-800',
} as const;

/** Große Schaltfläche in der Anlagen-Ansicht (nur Maschinen) */
export function AssetChatButton({ a }: { a: Asset }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} data-testid="asset-chat-open"
        className="no-print flex min-h-[64px] w-full items-center justify-center gap-3 rounded-3xl bg-brand-700 px-6 py-4 text-xl font-black text-white shadow-lg ring-2 ring-brand-900/10 hover:bg-brand-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-300">
        <LuBot className="text-3xl" aria-hidden /> Frage zur Anlage (KI)
      </button>
      {open && <ChatPanel a={a} onClose={() => setOpen(false)} />}
    </>
  );
}

function ChatPanel({ a, onClose }: { a: Asset; onClose: () => void }) {
  const s = useStore((x) => x);
  const { worker } = useWorker();
  const device = isDeviceMode();
  const [lang, setLang] = useState(DEFAULT_LANG);
  const [status, setStatus] = useState<AssetChatStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [reply, setReply] = useState<AssetChatReply | null>(null);
  const [refused, setRefused] = useState('');
  const run = useRef(0);
  const info = langInfo(lang);
  const sim = aiMode() === 'sim';

  // Abmeldung (auch durch Inaktivität) am Tablet: alles verwerfen und Chat schließen
  const hadWorker = useRef(!!worker);
  useEffect(() => { if (hadWorker.current && !worker) onClose(); hadWorker.current = !!worker; }, [worker, onClose]);
  // Beim Schließen: laufende Antwort verwerfen
  useEffect(() => () => { run.current++; }, []);

  const loadStatus = useCallback(async () => {
    const st = await assetChatStatus(a.id);
    setStatus(st);
    return st;
  }, [a.id]);
  useEffect(() => { let alive = true; setLoading(true); void loadStatus().then(() => { if (alive) setLoading(false); }); return () => { alive = false; }; }, [loadStatus]);

  const gate: ChatGate = useMemo(() => chatGate(status, { sim, device }), [status, sim, device]);
  const wp = (s.workplaces ?? []).find((w) => w.id === a.workplaceId);
  const guides = wp ? shopfloorGuides(s).filter(({ g }) => g.workplaceId === wp.id || g.machine.trim().toLowerCase() === wp.name.trim().toLowerCase()) : [];
  const manuals = (s.assetDocs ?? []).filter((d) => d.assetId === a.id && d.kind === 'anleitung' && d.active);

  const ask = async () => {
    const q = question.trim();
    if (!q || busy) return;
    const my = ++run.current;
    setBusy(true); setSlow(false); setReply(null); setRefused('');
    const timer = setTimeout(() => { if (run.current === my) setSlow(true); }, 4000);
    try {
      // Status vor JEDER Frage neu holen: Sperre und Freigabe können sich seit dem Öffnen geändert haben
      const st = await loadStatus();
      if (run.current !== my) return;
      const g = chatGate(st, { sim, device });
      if (g.mode !== 'ask') return;
      const r = await assetChatAsk(a.id, q, lang, { qual: st.qual, ampel: st.ampel });
      if (run.current === my) setReply(r);
    } catch (e) {
      if (run.current === my) setRefused(e instanceof AssetChatRefused ? e.message : t(lang, 'unavailable'));
    } finally { clearTimeout(timer); if (run.current === my) { setBusy(false); setSlow(false); } }
  };
  const cancel = () => { run.current++; setBusy(false); setSlow(false); };
  const close = () => { run.current++; setQuestion(''); setReply(null); setRefused(''); setLang(DEFAULT_LANG); onClose(); };

  const showFallback = gate.mode === 'fallback' || (!!reply && chatFallbackOutcome(reply.outcome)) || !!refused;
  const fallbackText = refused || (gate.mode === 'fallback' && gate.fallback ? (gate.fallback.src === 'ui' ? ui(lang, gate.fallback.key) : t(lang, gate.fallback.key)) : '');
  const rtl = info.rtl ? 'rtl' : 'ltr';

  return (
    <Dialog label={`${ui(lang, 'title')} – ${a.nr}`} onClose={close} wide>
      <div className="space-y-4 p-1" data-testid="asset-chat">
        <div className="flex items-start justify-between gap-3">
          <div dir={rtl} lang={lang}>
            <h2 className="flex items-center gap-2 text-2xl font-black text-slate-900"><LuBot aria-hidden /> {ui(lang, 'title')}</h2>
            <p className="text-base text-slate-700"><span className="font-mono font-bold">{a.nr}</span> · {a.name}</p>
          </div>
          <button type="button" onClick={close} data-testid="asset-chat-close" aria-label={ui(lang, 'close')}
            className="inline-flex min-h-[56px] min-w-[56px] items-center justify-center gap-2 rounded-2xl border-2 border-slate-300 bg-white px-4 text-base font-bold text-slate-800 hover:bg-slate-50">
            <LuX aria-hidden /> <span dir={rtl}>{ui(lang, 'close')}</span>
          </button>
        </div>

        {/* Sprache */}
        <div role="group" aria-label="Sprache / Language" data-testid="asset-chat-langs">
          <div className="mb-1 text-sm font-bold text-slate-700">{ui(lang, 'languageLabel')}{lang === DEFAULT_LANG ? '' : ' / Sprache'}</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {LANGS.map((l) => (
              <button key={l.code} type="button" aria-pressed={lang === l.code} onClick={() => { run.current++; setBusy(false); setReply(null); setRefused(''); setLang(l.code); }}
                data-testid={`asset-chat-lang-${l.code}`} lang={l.code} dir={l.rtl ? 'rtl' : 'ltr'}
                className={cx('min-h-[56px] rounded-2xl border-2 px-3 py-2 text-lg font-bold', lang === l.code ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50')}>
                {l.nameNative}{l.unverified ? ' *' : ''}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-600">* {UNVERIFIED_NOTE.de}</p>
        </div>
        {info.unverified && (
          <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900" data-testid="asset-chat-unverified" role="note">
            {UNVERIFIED_NOTE.de}<br /><span lang="en">{UNVERIFIED_NOTE.en}</span>
          </div>
        )}

        {/* Statusbalken */}
        {loading ? <div className="rounded-2xl border border-slate-300 bg-slate-100 px-4 py-3 text-slate-700" aria-live="polite">…</div>
          : gate.bar && (
            <div role={gate.mode === 'blocked' ? 'alert' : 'status'} dir={rtl} lang={lang} data-testid={gate.mode === 'blocked' ? 'asset-chat-blockbar' : 'asset-chat-bar'} data-tone={gate.bar.tone}
              className={cx('flex items-start gap-3 rounded-2xl border-4 px-4 py-4 text-xl font-black', TONE[gate.bar.tone])}>
              {gate.mode === 'blocked' ? <LuLock className="mt-1 shrink-0 text-3xl" aria-hidden /> : <LuTriangleAlert className="mt-1 shrink-0 text-2xl" aria-hidden />}
              <span>{t(lang, gate.bar.key)}</span>
            </div>
          )}

        {/* Eingabe */}
        {!loading && gate.mode !== 'fallback' && (
          <div dir={rtl} lang={lang}>
            <label htmlFor="asset-chat-q" className="mb-1 block text-sm font-bold text-slate-800">{ui(lang, 'inputHint')}</label>
            <textarea id="asset-chat-q" value={question} onChange={(e) => setQuestion(e.target.value.slice(0, CHAT_MAX))} maxLength={CHAT_MAX} rows={3}
              disabled={gate.mode === 'blocked' || busy} data-testid="asset-chat-input" autoComplete="off"
              className="w-full rounded-2xl border-2 border-slate-300 px-4 py-3 text-lg disabled:bg-slate-100" />
            <div className="mt-1 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-600" data-testid="asset-chat-count">{question.length}/{CHAT_MAX}</span>
              <div className="flex gap-2">
                {busy && <Btn variant="secondary" className="min-h-[56px] px-5 text-base" onClick={cancel} data-testid="asset-chat-cancel">{ui(lang, 'cancel')}</Btn>}
                <Btn icon={<LuSend />} className="min-h-[56px] px-6 text-lg" disabled={gate.mode === 'blocked' || busy || !question.trim()} onClick={() => void ask()} data-testid="asset-chat-send">{ui(lang, 'askButton')}</Btn>
              </div>
            </div>
          </div>
        )}
        {busy && (
          <div className="rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-base font-semibold text-slate-800" dir={rtl} lang={lang} aria-live="polite" data-testid="asset-chat-busy">
            {slow ? ui(lang, 'startingWait') : ui(lang, 'sending')}
          </div>
        )}

        {/* Antwort: feste Bausteine aus composeReply, Zitat im Original */}
        {reply && !busy && (
          <div className="space-y-2" dir={rtl} lang={lang} data-testid="asset-chat-reply" data-outcome={reply.outcome}>
            {reply.blocks.map((b, i) => <ReplyBlockView key={i} b={b} />)}
          </div>
        )}
        {refused && <div className="rounded-2xl border-4 border-red-400 bg-red-50 px-4 py-3 text-lg font-bold text-red-900" role="alert" data-testid="asset-chat-refused">{refused}</div>}

        {/* Rückfall ohne KI */}
        {showFallback && !loading && (
          <div className="space-y-3 rounded-2xl border-2 border-slate-300 bg-white p-4" data-testid="asset-chat-fallback">
            {fallbackText && <p className="text-lg font-bold text-slate-900" dir={rtl} lang={lang} data-testid="asset-chat-fallback-text">{fallbackText}</p>}
            {gate.login && <Btn className="min-h-[56px] px-6 text-lg" onClick={() => { close(); openWorkerLogin(); }} data-testid="asset-chat-login">PIN</Btn>}
            <div className="flex flex-wrap gap-2" dir={rtl} lang={lang}>
              {guides.map(({ d }) => (
                <Link key={d.id} to={`/karten/${encodeURIComponent(wp!.name)}/anleitung/${d.id}`} data-testid="asset-chat-guide"
                  className="inline-flex min-h-[56px] items-center gap-2 rounded-2xl border-2 border-brand-700 bg-brand-50 px-5 text-lg font-bold text-brand-900"><LuExternalLink aria-hidden /> {ui(lang, 'openGuide')}: {d.nr} · {d.title}</Link>
              ))}
              {manuals.map((d) => (
                <button key={d.id} type="button" onClick={() => void openStored(d.file)} data-testid="asset-chat-manual"
                  className="inline-flex min-h-[56px] items-center gap-2 rounded-2xl border-2 border-brand-700 bg-brand-50 px-5 text-lg font-bold text-brand-900"><LuExternalLink aria-hidden /> {ui(lang, 'openManual')}: {d.title}</button>
              ))}
              {!guides.length && !manuals.length && <p className="text-base text-slate-700" data-testid="asset-chat-nomaterial">{ui(lang, 'noMaterial')}</p>}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function ReplyBlockView({ b }: { b: ReplyBlock }) {
  if (b.kind === 'answer') return <p className="rounded-2xl border-4 border-emerald-500 bg-emerald-50 px-4 py-4 text-xl font-bold text-emerald-950" data-testid="asset-chat-answer">{b.text}</p>;
  if (b.kind === 'quote') return (
    <blockquote className="rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-800" data-testid="asset-chat-quote">
      <div className="text-xs font-bold uppercase tracking-wide text-slate-600">{b.label}</div>
      <div className="italic">{b.text}</div>
    </blockquote>
  );
  if (b.kind === 'footer') return <p className="text-sm text-slate-700" data-testid="asset-chat-footer">{b.text}</p>;
  const tone = TONE[b.tone ?? 'yellow'];
  return <div className={cx('rounded-2xl border-4 px-4 py-3 text-lg font-bold', tone)} role={b.tone === 'red' ? 'alert' : 'status'} data-testid={`asset-chat-${b.kind}`} data-tone={b.tone}>{b.text}</div>;
}
