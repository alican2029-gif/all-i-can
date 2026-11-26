import { useId } from 'react';

/**
 * ALL I CAN – Bildmarke „Der Sprung-Haken“
 * Ein einziger, kräftiger Haken (geprüft, erledigt) – und ein orangefarbener Punkt, der vom langen Strich
 * abspringt. Zusammen gelesen ist es ein schräges „i“: Ich kann. Der Punkt steht für den nächsten Schritt
 * (kontinuierliche Verbesserung). Funktioniert einfarbig, als Favicon und in 16 px.
 */
export const BRAND = { teal: '#00616d', tealLight: '#14a3b0', orange: '#ff7a1a', ink: '#0b1f24' };
const CHECK = 'M16 34 L27.5 45.5 L45 22.5';

export function LogoMark({ size = 36, className, animate = false, plain = false }: { size?: number; className?: string; animate?: boolean; plain?: boolean }) {
  const id = useId();
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} role="img" aria-label="ALL I CAN">
      {!plain && <>
        <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={BRAND.tealLight} /><stop offset="1" stopColor={BRAND.teal} /></linearGradient></defs>
        <rect width="64" height="64" rx="16" fill={`url(#${id})`} />
      </>}
      <path d={CHECK} fill="none" stroke={plain ? BRAND.teal : '#fff'} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"
        style={animate ? { strokeDasharray: 60, strokeDashoffset: 60, animation: 'aic-draw .7s .15s cubic-bezier(.65,0,.35,1) forwards' } : undefined} />
      <circle cx="52" cy="13.2" r="5.2" fill={BRAND.orange}
        style={animate ? { transformOrigin: '52px 13.2px', transform: 'scale(0)', animation: 'aic-pop .45s .8s cubic-bezier(.34,1.56,.64,1) forwards' } : undefined} />
      {animate && <style>{'@keyframes aic-draw{to{stroke-dashoffset:0}}@keyframes aic-pop{to{transform:scale(1)}}@media (prefers-reduced-motion:reduce){path,circle{animation:none!important;stroke-dashoffset:0!important;transform:none!important}}'}</style>}
    </svg>
  );
}

/** Wortmarke: das „I“ trägt den Sprung-Punkt in Orange */
export function Wordmark({ className = '', dark = false }: { className?: string; dark?: boolean }) {
  return (
    <span className={`font-extrabold tracking-tight ${dark ? 'text-white' : 'text-slate-900'} ${className}`}>
      ALL{' '}<span className="relative inline-block px-[0.04em]">I<span className="absolute left-1/2 top-[-0.2em] h-[0.24em] w-[0.24em] -translate-x-1/2 rounded-full" style={{ background: BRAND.orange }} /></span>{' '}CAN
    </span>
  );
}

export function Logo({ size = 36, sub = 'QM & QS Suite', dark = false }: { size?: number; sub?: string | null; dark?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <LogoMark size={size} className="shrink-0 drop-shadow-[0_4px_10px_rgba(0,97,109,.35)]" />
      <div className="leading-none">
        <Wordmark className="text-[17px]" dark={dark} />
        {sub && <div className="mt-1 text-[11px] font-medium text-slate-500">{sub}</div>}
      </div>
    </div>
  );
}
