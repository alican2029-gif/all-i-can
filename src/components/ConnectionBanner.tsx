// Verbindungswarnung (AP 1b, Stufe A): keine Verbindung, nicht gespeichert, Sitzung abgelaufen. Nur mit Supabase sichtbar.
// Wartende Änderungen (Ausgang) zeigen „Erneut senden“ und „Verwerfen“ – die eingegebenen Werte bleiben bis dahin sichtbar.
import { useState } from 'react';
import { LuCloudOff, LuLoaderCircle, LuLogIn, LuRefreshCw, LuSend, LuTriangleAlert } from 'react-icons/lu';
import { cloudEnabled } from '../lib/db/env';
import { clearConnection, discardHeld, getActiveOrg, loadAreas, outbox, resendArea, useConnection, useOutbox } from '../lib/db/adapter';
import type { DataArea } from '../lib/db/backends';
import { heldText } from '../lib/db/outboxLogic';
import { logout } from '../lib/auth';

export function ConnectionBanner() {
  const c = useConnection();
  const held = useOutbox();
  const [busy, setBusy] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  if (!cloudEnabled) return null;
  if (held.length === 0 && c.state === 'ok') {
    return c.pending > 0 ? <div className="no-print fixed bottom-20 right-4 z-50 flex items-center gap-1.5 rounded-full bg-slate-900/85 px-3 py-1.5 text-xs font-semibold text-white md:bottom-4" role="status"><LuLoaderCircle className="animate-spin" /> Speichert …</div> : null;
  }
  const retry = async () => { const org = getActiveOrg(); if (!org) return; try { await loadAreas(org); clearConnection(); } catch { /* Hinweis bleibt */ } };
  const resend = async () => {
    setBusy(true);
    try {
      // Bereiche können aufeinander warten (Verweise): bis zu drei Durchgänge, solange noch etwas hinausgeht
      for (let pass = 0; pass < 3; pass++) {
        let sent = 0;
        for (const a of new Set(outbox.snapshot().map((j) => j.area))) sent += (await resendArea(a as DataArea)).sent;
        if (!sent || !outbox.count()) break;
      }
    } finally { setBusy(false); }
  };
  const discard = async () => { setBusy(true); try { await discardHeld(); } finally { setBusy(false); setAskDiscard(false); } };
  const offline = c.state === 'offline';
  const text = held.length > 0
    ? `${heldText(held.length)}${offline ? ' (Gerät ist offline)' : ''}`
    : c.text || 'Keine Verbindung zum Server.';
  return (
    <div role="alert" data-testid="connection-banner" className="no-print sticky top-0 z-40 flex flex-wrap items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-800">
      {offline ? <LuCloudOff aria-hidden /> : <LuTriangleAlert aria-hidden />}
      <span className="min-w-[200px] flex-1" data-testid="connection-text">{text}</span>
      {held.length > 0 && c.state !== 'expired' && (askDiscard ? (
        <>
          <span className="text-xs">Eingaben gehen verloren – wirklich?</span>
          <button type="button" onClick={discard} disabled={busy} data-testid="held-discard-yes" className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-red-700 px-3 py-1 text-xs text-white">Ja, verwerfen</button>
          <button type="button" onClick={() => setAskDiscard(false)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-red-300 bg-white px-3 py-1 text-xs">Zurück</button>
        </>
      ) : (
        <>
          <button type="button" onClick={resend} disabled={busy} data-testid="held-resend" className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-red-700 px-3 py-1 text-xs text-white disabled:opacity-60">{busy ? <LuLoaderCircle className="animate-spin" /> : <LuSend />} Erneut senden</button>
          <button type="button" onClick={() => setAskDiscard(true)} disabled={busy} data-testid="held-discard" className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-red-300 bg-white px-3 py-1 text-xs">Verwerfen</button>
        </>
      ))}
      {c.state === 'expired'
        ? <button type="button" onClick={() => logout('Sitzung abgelaufen')} className="inline-flex items-center gap-1 rounded-lg bg-red-700 px-2.5 py-1 text-xs text-white"><LuLogIn /> Neu anmelden</button>
        : held.length === 0 && <button type="button" onClick={retry} className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs"><LuRefreshCw /> Erneut laden</button>}
    </div>
  );
}
