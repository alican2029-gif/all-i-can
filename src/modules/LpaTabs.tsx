// Umschalter zwischen LPA-Durchführung und Plan & Auswertung
import { Link } from '../lib/router';
import { cx } from '../lib/util';

export function LpaTabs({ active }: { active: 'audits' | 'plan' }) {
  const tab = (key: typeof active, to: string, label: string) => (
    <Link to={to} className={cx('flex min-h-[48px] flex-1 items-center justify-center rounded-xl border px-3 text-sm font-bold',
      active === key ? 'border-transparent bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-800')}>{label}</Link>
  );
  return <nav className="no-print flex gap-2" aria-label="LPA-Ansicht">{tab('audits', '/lpa', 'Audits')}{tab('plan', '/lpa/plan', 'Plan & Auswertung')}</nav>;
}
