// Live-Anzeige (Phase C, 4a) in der Kopfleiste: grün = Änderungen anderer erscheinen von selbst. Nur mit Supabase sichtbar.
import { useLive } from '../lib/db/live';
import { cx } from '../lib/util';

/** dark: kompakt für die dunkle Leiste am Tablet */
export function LiveBadge({ dark }: { dark?: boolean }) {
  const s = useLive();
  if (s === 'off') return null;
  const text = s === 'live' ? 'Live' : s === 'connecting' ? 'Verbindet …' : 'Nicht live';
  const hint = s === 'live' ? 'Änderungen anderer erscheinen von selbst.' : 'Änderungen anderer erscheinen erst nach dem Neuladen.';
  return (
    <span role="status" title={hint} data-testid="live-badge" data-state={s}
      className={cx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold',
        dark ? 'border-white/15 bg-white/10 text-neutral-200'
          : s === 'live' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : s === 'down' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 bg-white text-slate-600')}>
      <span aria-hidden className={cx('h-2 w-2 rounded-full', s === 'live' ? (dark ? 'bg-emerald-400' : 'bg-emerald-600') : s === 'down' ? (dark ? 'bg-amber-400' : 'bg-amber-600') : 'bg-slate-400')} />
      {text}
    </span>
  );
}
