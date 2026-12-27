// Puls-Verlauf in der Managementbewertung: Trendreihen je Vorlagen-Frage und Bereich, nur aus Runden und Fragen mit n >= 3.
// Zeigt ausschließlich Aggregate (Mittelwert, n) – keine Namen, keine Einzelantworten.
import { useMemo, useState } from 'react';
import { LuActivity, LuPlus, LuTriangleAlert } from 'react-icons/lu';
import type { TrendRound } from '../lib/pulseTrendLogic';
import { decisionDraftText, deltaText, flagText, NO_DEPT, pointText, pulseDepts, pulseOverview, type PulseSeries } from '../lib/pulseTrendLogic';
import { PULSE_MIN_N } from '../lib/livePulseLogic';
import { fmtDate } from '../lib/util';
import { Btn, Card, Empty, Notice } from './ui';

const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';

/** Kleine Verlaufslinie auf der Skala 1–5; die Werte stehen immer auch als Text darunter */
function Spark({ s }: { s: PulseSeries }) {
  const W = 160, H = 44, pad = 6;
  const x = (i: number) => (s.points.length === 1 ? W / 2 : pad + (i * (W - 2 * pad)) / (s.points.length - 1));
  const y = (m: number) => H - pad - ((m - 1) / 4) * (H - 2 * pad);
  const line = s.points.map((p, i) => `${x(i)},${y(p.mean)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-11 w-40 shrink-0" role="img" aria-label={`Verlauf von ${s.points.length} Messungen, zuletzt ${s.last.mean}`}>
      <line x1={pad} x2={W - pad} y1={y(3)} y2={y(3)} stroke="#cbd5e1" strokeDasharray="3 3" />
      {s.points.length > 1 && <polyline points={line} fill="none" stroke="#27272a" strokeWidth="2" />}
      {s.points.map((p, i) => <circle key={p.sessionId} cx={x(i)} cy={y(p.mean)} r="3.5" fill={i === s.points.length - 1 && s.flags.length ? '#b45309' : '#27272a'}><title>{`${fmtDate(p.closedAt.slice(0, 10))}: ${pointText(p)}`}</title></circle>)}
    </svg>
  );
}

export function PulseTrend({ rounds, period, frozen, onDraft }: {
  rounds: readonly TrendRound[]; period: { from: string; to: string }; frozen: boolean; onDraft?: (text: string) => void;
}) {
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);
  const [dept, setDept] = useState('all');
  const [open, setOpen] = useState(false);
  const depts = useMemo(() => pulseDepts(rounds), [rounds]);
  const o = useMemo(() => pulseOverview(rounds, { from, to, dept }), [rounds, from, to, dept]);
  const lowRounds = o.excluded.filter((x) => x.reason === 'runde');
  const lowQ = o.excluded.filter((x) => x.reason === 'frage');
  const free = o.excluded.filter((x) => x.reason === 'frei');
  return (
    <Card title="Puls-Check: Stimmung im Team (Verlauf)" icon={<LuActivity />} id="mr-pulse">
      <div className="space-y-3" data-testid="mr-pulse">
        <p className="text-xs text-slate-700">Anonyme Stimmungsabfragen aus „Live-Sitzungen“, Skala 1 (trifft gar nicht zu) bis 5 (trifft voll zu), höher = besser. Verglichen werden nur Vorlagen-Fragen mit gleichem Wortlaut und nur innerhalb desselben Bereichs. Es zählen nur Runden mit mindestens {PULSE_MIN_N} Teilnehmenden und Fragen mit mindestens {PULSE_MIN_N} Antworten.{frozen && ' Stand zur Freigabe eingefroren.'}</p>
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label><span className={lbl}>Bereich</span>
            <select value={dept} onChange={(e) => setDept(e.target.value)} className={inp} data-testid="mr-pulse-dept">
              <option value="all">Alle Bereiche (getrennt ausgewiesen)</option>
              {depts.map((d) => <option key={d.code || 'none'} value={d.code}>{d.code ? d.name : `${NO_DEPT} (ganze Firma)`}</option>)}
            </select></label>
          <label><span className={lbl}>Zeitraum von</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inp} data-testid="mr-pulse-from" /></label>
          <label><span className={lbl}>bis</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inp} data-testid="mr-pulse-to" /></label>
          {(from !== period.from || to !== period.to) && <Btn small variant="secondary" onClick={() => { setFrom(period.from); setTo(period.to); }}>Zeitraum der Bewertung</Btn>}
        </div>
        {!o.rounds ? <Empty>Keine ausgewerteten Puls-Check-Runden in diesem Zeitraum{dept !== 'all' ? ' und Bereich' : ''}.</Empty> : (
          <p className="text-sm text-slate-800" data-testid="mr-pulse-summary">{o.rounds} {o.rounds === 1 ? 'Runde' : 'Runden'} im Zeitraum, davon {o.usable} mit mindestens {PULSE_MIN_N} Teilnehmenden{lowRounds.length > 0 && <> · <b className="text-amber-800">{lowRounds.length} mit zu wenig Beteiligung</b></>}.</p>
        )}
        {o.series.length > 0 && (
          <ul className="space-y-2" data-testid="mr-pulse-series">
            {o.series.map((s) => (
              <li key={`${s.key}|${s.deptCode}`} className="rounded-2xl border border-slate-200 p-3" data-testid="mr-pulse-row">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-900">{s.text}</p>
                    <p className="text-xs text-slate-700">Bereich: <b>{s.deptCode ? s.department : `${NO_DEPT} (ganze Firma)`}</b> · zuletzt {fmtDate(s.last.closedAt.slice(0, 10))}: <b data-testid="mr-pulse-last">{pointText(s.last)}</b> · {deltaText(s.delta)}</p>
                    {s.flags.length > 0 && <p className="mt-1 flex flex-wrap gap-1.5">{s.flags.map((f) => <span key={f} className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900" data-testid="mr-pulse-flag"><LuTriangleAlert aria-hidden />{flagText(f)}</span>)}</p>}
                  </div>
                  <Spark s={s} />
                  {onDraft && s.flags.length > 0 && <Btn small variant="soft" icon={<LuPlus />} onClick={() => onDraft(decisionDraftText(s))} data-testid="mr-pulse-draft">Als Beschluss vormerken</Btn>}
                </div>
                <ol className="mt-2 flex flex-wrap gap-1.5 text-xs text-slate-800">
                  {s.points.map((p) => <li key={p.sessionId} className="rounded-lg bg-slate-100 px-2 py-1" data-testid="mr-pulse-point">{fmtDate(p.closedAt.slice(0, 10))} · {p.nr} · {pointText(p)}</li>)}
                </ol>
              </li>
            ))}
          </ul>
        )}
        {o.rounds > 0 && o.series.length === 0 && <Notice kind="warn">Keine vergleichbaren Werte: Runden unter {PULSE_MIN_N} Teilnehmenden, Fragen unter {PULSE_MIN_N} Antworten und freie Fragen fließen nie in Trends ein.</Notice>}
        {o.excluded.length > 0 && (
          <div>
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="text-sm font-semibold text-brand-700 hover:underline" data-testid="mr-pulse-excl-toggle">
              {open ? 'Ausgeschlossene ausblenden' : `Nicht in Trends berücksichtigt (${lowRounds.length} Runden, ${lowQ.length} Fragen, ${free.length} freie Fragen)`}
            </button>
            {open && (
              <ul className="mt-2 space-y-1 text-xs text-slate-800" data-testid="mr-pulse-excl">
                {lowRounds.map((x) => <li key={x.sessionId}><b className="text-amber-800">zu wenig Beteiligung</b> · {x.nr} {x.title} · {fmtDate(x.closedAt.slice(0, 10))} · {x.department} · {x.participants} {x.participants === 1 ? 'Teilnehmende:r' : 'Teilnehmende'}</li>)}
                {lowQ.map((x) => <li key={`${x.sessionId}-${x.text}`}><b className="text-amber-800">zu wenig Antworten</b> · {x.nr} · {x.department} · „{x.text}“{x.n !== null && x.n !== undefined ? ` (n = ${x.n})` : ''}</li>)}
                {free.map((x) => <li key={`${x.sessionId}-f-${x.text}`}><b>freie Frage, nicht vergleichbar</b> · {x.nr} · {x.department} · „{x.text}“</li>)}
              </ul>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
