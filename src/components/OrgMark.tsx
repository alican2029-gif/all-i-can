import { useEffect } from 'react';
import { useStore } from '../lib/store';
import { logoSrc } from '../lib/brandingLogic';
import { applyBrandTheme, clearBrandTheme } from '../lib/brandingApply';
import { Logo, LogoMark, Wordmark } from './Logo';

/** Wendet die Akzentfarbe der Firma an, solange die angemeldete Oberfläche steht; beim Abmelden zurück auf den Standard (7b) */
export function useBrandTheme() {
  const accent = useStore((s) => s.branding?.accent ?? null);
  useEffect(() => { applyBrandTheme(accent); return () => clearBrandTheme(); }, [accent]);
}

/** Firmenlogo (7b) oder, ohne Logo, die Bildmarke von ALL I CAN */
export function OrgMark({ size = 36, className }: { size?: number; className?: string }) {
  const src = logoSrc(useStore((s) => s.branding));
  const name = useStore((s) => s.company?.name) || '';
  if (!src) return <LogoMark size={size} className={className} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={name ? `Logo ${name}` : 'Firmenlogo'} height={size} style={{ height: size, maxWidth: size * 2.6 }} className={`shrink-0 object-contain ${className ?? ''}`} data-testid="org-logo" />;
}

/** Kopf der Seitenleiste: mit Logo Firmenlogo + Firmenname (ALL I CAN klein darunter), sonst die Marke von ALL I CAN */
export function OrgLogo({ size = 40, sub = 'QM & QS Suite' }: { size?: number; sub?: string }) {
  const hasLogo = !!useStore((s) => s.branding?.logo);
  const name = useStore((s) => s.company?.name) || '';
  if (!hasLogo) return <Logo size={size} sub={sub} />;
  return (
    <div className="flex min-w-0 items-center gap-3">
      <OrgMark size={size} />
      <div className="min-w-0 leading-tight">
        {name && <div className="truncate text-[15px] font-extrabold tracking-tight text-slate-900" data-testid="org-name">{name}</div>}
        <div className="mt-0.5 text-[10.5px] font-medium text-slate-500" title={`ALL I CAN · ${sub}`}><Wordmark className="text-[10.5px] !font-bold" /></div>
      </div>
    </div>
  );
}

/** Kopf in der schmalen Leiste (Handy) */
export function OrgMini() {
  const hasLogo = !!useStore((s) => s.branding?.logo);
  const name = useStore((s) => s.company?.name) || '';
  return <div className="flex shrink-0 items-center gap-2 md:hidden"><OrgMark size={28} />{hasLogo ? (name && <span className="hidden max-w-[9rem] truncate text-sm font-extrabold text-slate-900 sm:inline">{name}</span>) : <Wordmark className="hidden text-sm sm:inline" />}</div>;
}
