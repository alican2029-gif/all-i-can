// Persönliche Einstellung „Darstellung & Navigation“ (Paket 0.3): für alle angemeldeten Rollen, nur lokal im Browser (je Nutzer-ID).
import { LuPanelLeft } from 'react-icons/lu';
import { useCurrentUser } from '../lib/auth';
import { OPACITY_MAX, OPACITY_MIN, OPACITY_STEP, glassBlur, type NavStyle } from '../lib/navPrefsLogic';
import { useNavPrefs } from '../lib/navPrefsStore';
import { cx } from '../lib/util';
import { Card } from './ui';

const STYLES: { id: NavStyle; label: string; hint: string }[] = [
  { id: 'glass', label: 'Glas-Sidebar', hint: 'Schmale, einklappbare Leiste mit Suche, Gruppen und Benachrichtigungen (ab Tablet).' },
  { id: 'classic', label: 'Klassisch', hint: 'Die bisherige feste Seitenleiste mit Kopfleiste.' },
];

export function NavPrefsCard() {
  const u = useCurrentUser();
  const [prefs, set] = useNavPrefs(u?.id);
  const glass = prefs.style === 'glass';
  return (
    <Card title="Darstellung & Navigation" icon={<LuPanelLeft />} id="darstellung">
      <div className="space-y-4" data-testid="nav-prefs">
        <fieldset>
          <legend className="mb-1 text-sm font-semibold text-slate-700">Navigationsstil</legend>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Navigationsstil">
            {STYLES.map((o) => (
              <label key={o.id} className={cx('flex cursor-pointer items-start gap-3 rounded-2xl border px-4 py-3', prefs.style === o.id ? 'border-brand-600 bg-brand-50' : 'border-slate-200 bg-white hover:border-slate-300')}>
                <input type="radio" name="nav-style" value={o.id} checked={prefs.style === o.id} onChange={() => set({ style: o.id })} className="mt-1" data-testid={`nav-style-${o.id}`} />
                <span><span className="block text-sm font-semibold text-slate-900">{o.label}</span><span className="block text-xs text-slate-600">{o.hint}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className={cx(!glass && 'opacity-60')}>
          <label htmlFor="nav-opacity" className="mb-1 flex items-center justify-between text-sm font-semibold text-slate-700">
            <span>Transparenz der Glas-Sidebar</span>
            <span className="tabular-nums text-slate-900" data-testid="nav-opacity-value">{prefs.opacity} % deckend</span>
          </label>
          <input id="nav-opacity" type="range" min={OPACITY_MIN} max={OPACITY_MAX} step={OPACITY_STEP} value={prefs.opacity} disabled={!glass}
            onChange={(e) => set({ opacity: Number(e.target.value) })} aria-valuetext={`${prefs.opacity} Prozent deckend`} className="w-full accent-brand-600" data-testid="nav-opacity" />
          <div className="flex justify-between text-[11px] text-slate-600"><span>{OPACITY_MIN} % (mehr Glas)</span><span>{OPACITY_MAX} % (voll deckend)</span></div>
          {!glass && <p className="mt-1 text-xs text-slate-600">Der Regler wirkt, sobald „Glas-Sidebar“ gewählt ist.</p>}
          <div className="relative mt-3 h-20 overflow-hidden rounded-2xl" aria-hidden style={{ background: 'linear-gradient(110deg,#d6eef1 0%,#b3dde2 35%,#e2e8f0 60%,#94a3b8 100%)' }}>
            <div className="absolute inset-y-2 left-3 flex w-40 items-center rounded-2xl px-3 text-xs font-semibold text-slate-800"
              style={{ background: `rgb(255 255 255 / ${prefs.opacity / 100})`, backdropFilter: `blur(${glassBlur(prefs.opacity)}px)`, WebkitBackdropFilter: `blur(${glassBlur(prefs.opacity)}px)`, border: '1px solid rgb(255 255 255 / .7)' }}>Vorschau</div>
          </div>
        </div>
        <p className="text-xs text-slate-600">Gilt nur für dich und nur in diesem Browser. Auf dem Handy bleibt immer die Leiste unten mit „Mehr“.</p>
      </div>
    </Card>
  );
}
