// Verbindungswarnung (AP 1b): keine Verbindung, nicht gespeichert, Sitzung abgelaufen. Nur mit Supabase sichtbar.
import { LuCloudOff, LuLoaderCircle, LuLogIn, LuRefreshCw, LuTriangleAlert } from 'react-icons/lu';
import { cloudEnabled } from '../lib/db/env';
import { clearConnection, getActiveOrg, loadAreas, useConnection } from '../lib/db/adapter';
import { logout } from '../lib/auth';

export function ConnectionBanner() {
  const c = useConnection();
  if (!cloudEnabled) return null;
  if (c.state === 'ok') {
    return c.pending > 0 ? <div className="no-print fixed bottom-20 right-4 z-50 flex items-center gap-1.5 rounded-full bg-slate-900/85 px-3 py-1.5 text-xs font-semibold text-white md:bottom-4" role="status"><LuLoaderCircle className="animate-spin" /> Speichert …</div> : null;
  }
  const retry = async () => { const org = getActiveOrg(); if (!org) return; try { await loadAreas(org); clearConnection(); } catch { /* Hinweis bleibt */ } };
  return (
    <div role="alert" data-testid="connection-banner" className="no-print sticky top-0 z-40 flex flex-wrap items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-800">
      {c.state === 'offline' ? <LuCloudOff aria-hidden /> : <LuTriangleAlert aria-hidden />}
      <span className="flex-1">{c.text || 'Keine Verbindung zum Server.'}</span>
      {c.state === 'expired'
        ? <button type="button" onClick={() => logout('Sitzung abgelaufen')} className="inline-flex items-center gap-1 rounded-lg bg-red-700 px-2.5 py-1 text-xs text-white"><LuLogIn /> Neu anmelden</button>
        : <button type="button" onClick={retry} className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs"><LuRefreshCw /> Erneut laden</button>}
    </div>
  );
}
