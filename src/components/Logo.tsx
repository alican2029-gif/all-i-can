/**
 * ALL / I CAN. – Marke
 * Wortmarke in zwei Zeilen („ALL“ über „I CAN“), die linke Kante von A und I optisch bündig, am Ende ein quadratischer Punkt in Orange.
 * Das orangefarbene Quadrat ist das Logo-Zeichen und die einzige Orange-Fläche der Oberfläche (daneben nur der schmale Marker am aktiven
 * Menüpunkt und der Fokus-Ring). Schrift ist immer Fast-Schwarz bzw. Weiß – nie Weiß auf Orange.
 * Varianten: `mono` = einfarbig (Quadrat in Fast-Schwarz) für S/W-Laserdruck und Stempel, `dark` = weiße Schrift auf dunklem Grund.
 * Bildmarke (Kurzform, auch für Favicon/App-Icon): Fast-Schwarz-Kachel mit weißem „A“ und orangefarbenem Quadrat (siehe public/icon.svg).
 */
export const BRAND = { ink: '#18181b', orange: '#ff7a1a', white: '#ffffff' };

/** Fettes geometrisches „A“ (Außenform und Gegenraum, Füllregel even-odd), 64er-Raster */
export const A_PATH = 'M10 52 L28.4 10 H35.6 L54 52 H43.6 L40.4 44 H23.6 L20.4 52 Z M26.9 36 H37.1 L32 23.6 Z';

export function LogoMark({ size = 36, className, plain = false, mono = false }: { size?: number; className?: string; plain?: boolean; mono?: boolean }) {
  const fg = plain ? BRAND.ink : BRAND.white;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} role="img" aria-label="ALL I CAN">
      {!plain && <rect width="64" height="64" rx="6" fill={BRAND.ink} />}
      <path d={A_PATH} fill={fg} fillRule="evenodd" />
      <rect x="46" y="9" width="10" height="10" fill={mono ? (plain ? BRAND.ink : BRAND.white) : BRAND.orange} />
    </svg>
  );
}

/** Wortmarke: zwei kompakte Zeilen, „I“ steht unter dem „A“ (linke Kante), quadratischer Punkt am Ende */
export function Wordmark({ className = '', dark = false, mono = false }: { className?: string; dark?: boolean; mono?: boolean }) {
  return (
    <span className={`inline-block font-extrabold uppercase leading-[0.86] tracking-[-0.02em] ${dark ? 'text-white' : 'text-slate-900'} ${className}`} aria-label="ALL I CAN">
      <span className="block" aria-hidden>ALL</span>
      <span className="block -translate-x-[0.035em]" aria-hidden>I CAN<span className={`ml-[0.07em] inline-block h-[0.19em] w-[0.19em] ${mono ? (dark ? 'bg-white' : 'bg-slate-900') : 'bg-accent'}`} /></span>
    </span>
  );
}

/** Marke mit Bildmarke, Wortmarke und ruhigem Produktzusatz */
export function Logo({ size = 36, sub = 'QMS', dark = false, mono = false }: { size?: number; sub?: string | null; dark?: boolean; mono?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <LogoMark size={size} className="shrink-0" mono={mono} />
      <div className="leading-none">
        <Wordmark className="text-[17px]" dark={dark} mono={mono} />
        {sub && <div className={`mt-1.5 text-[10.5px] font-semibold tracking-[0.16em] ${dark ? 'text-white/70' : 'text-slate-500'}`}>{sub}</div>}
      </div>
    </div>
  );
}
