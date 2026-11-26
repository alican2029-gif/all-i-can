// Kleine Diagramme als SVG (Recharts ist im Projekt nicht installiert, Netz für npm gesperrt) – barrierearm: jede Grafik hat
// eine Textbeschreibung (aria-label) und die Zahlen stehen zusätzlich als Text daneben.

export function BarList({ items, color = '#0e7490', max, testId }: { items: { name: string; n: number }[]; color?: string; max?: number; testId?: string }) {
  const m = max ?? Math.max(1, ...items.map((x) => x.n));
  if (!items.length) return <p className="text-sm text-slate-600">Keine Einträge im Zeitraum.</p>;
  return (
    <ul className="space-y-1.5" data-testid={testId} aria-label={items.map((x) => `${x.name}: ${x.n}`).join(', ')}>
      {items.map((x) => (
        <li key={x.name} className="text-xs">
          <div className="flex justify-between gap-2"><span className="truncate text-slate-800" title={x.name}>{x.name}</span><b className="tabular-nums text-slate-900">{x.n}</b></div>
          <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="mt-0.5 block h-2 w-full" aria-hidden><rect width="100" height="6" rx="3" fill="#e2e8f0" /><rect width={Math.max(2, (x.n / m) * 100)} height="6" rx="3" fill={color} /></svg>
        </li>
      ))}
    </ul>
  );
}

/** Ring-Diagramm: Segmente in Reihenfolge, Mitte = Haupt-Kennzahl */
export function Donut({ parts, center, sub, size = 120, testId }: { parts: { label: string; n: number; color: string }[]; center: string; sub?: string; size?: number; testId?: string }) {
  const total = parts.reduce((a, p) => a + p.n, 0);
  const r = 42, c = 2 * Math.PI * r;
  let off = 0;
  return (
    <div className="flex items-center gap-3" data-testid={testId}>
      <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={`${center}${sub ? ' ' + sub : ''}: ${parts.map((p) => `${p.label} ${p.n}`).join(', ')}`} className="shrink-0">
        <circle cx="50" cy="50" r={r} fill="none" stroke="#e2e8f0" strokeWidth="14" />
        {total > 0 && parts.map((p) => { const len = (p.n / total) * c; const el = <circle key={p.label} cx="50" cy="50" r={r} fill="none" stroke={p.color} strokeWidth="14" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off} transform="rotate(-90 50 50)" />; off += len; return el; })}
        <text x="50" y={sub ? 50 : 55} textAnchor="middle" fontSize="17" fontWeight="800" fill="#0f172a">{center}</text>
        {sub && <text x="50" y="64" textAnchor="middle" fontSize="9" fill="#475569">{sub}</text>}
      </svg>
      <ul className="space-y-1 text-xs" aria-hidden>
        {parts.map((p) => <li key={p.label} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} /><span className="text-slate-800">{p.label}</span><b className="ml-auto pl-2 tabular-nums">{p.n}</b></li>)}
      </ul>
    </div>
  );
}

/** Gestapelte Leiste (z. B. Risiken nach Band) */
export function StackBar({ parts, testId }: { parts: { label: string; n: number; color: string }[]; testId?: string }) {
  const total = parts.reduce((a, p) => a + p.n, 0);
  let x = 0;
  return (
    <div data-testid={testId}>
      <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="block h-4 w-full overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${p.label} ${p.n}`).join(', ')}>
        <rect width="100" height="10" fill="#e2e8f0" />
        {total > 0 && parts.map((p) => { const w = (p.n / total) * 100; const el = <rect key={p.label} x={x} width={w} height="10" fill={p.color} />; x += w; return el; })}
      </svg>
      <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-hidden>
        {parts.map((p) => <li key={p.label} className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />{p.label} <b className="tabular-nums">{p.n}</b></li>)}
      </ul>
    </div>
  );
}
