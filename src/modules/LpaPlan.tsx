// LPA-Plan & Auswertung (AP B3): Soll je Layer, Ist aus den abgeschlossenen Audits, Ampel und häufigste Abweichungen.
import { useState } from 'react';
import { LuCalendarCheck, LuChartColumn, LuPlus, LuTarget } from 'react-icons/lu';
import { PersonField } from '../components/PersonField';
import { ToolFrame } from '../components/ToolFrame';
import { Ampel, Btn, Card, Empty, SelectField, TextField } from '../components/ui';
import { LAYERS, LAYER_LABEL } from '../lib/checklistLogic';
import { runItems } from '../lib/lpaLogic';
import { addDays, LPA_TARGET_MAX, overallLight, planHistory, planState, RHYTHM_LABEL, RHYTHMS, summarize, topFindings, type LpaLight, type PlanState } from '../lib/lpaPlanLogic';
import { actL, canPlanLpa, lpaVersionsOf, plansOf, reportOf, templatesOf, type Res } from '../lib/lpaStore';
import { useStore } from '../lib/store';
import { toast } from '../lib/toast';
import { cx, fmtDate } from '../lib/util';
import type { LpaLayer, LpaPlan, LpaReport, LpaRhythm, Status } from '../types';
import { LpaTabs } from './LpaTabs';

const STEPS: [string, string, string] = [
  'Festlegen, wie oft je Layer auditiert wird (Soll), und sehen, ob das eingehalten wird (Ist).',
  'Checkliste, Layer, Rhythmus und Soll wählen; Arbeitsplatz und Verantwortliche sind optional.',
  'Jedes abgeschlossene Audit zählt automatisch. Grün = Soll erfüllt, Gelb = noch offen, Rot = letzter Zeitraum verfehlt.',
];
const LIGHT: Record<Exclude<LpaLight, 'aus'>, { status: Status; label: string }> = {
  gruen: { status: 'freigegeben', label: 'Soll erfüllt' }, gelb: { status: 'in_arbeit', label: 'Noch offen' }, rot: { status: 'offen', label: 'Im Rückstand' },
};
const say = (r: Res) => { if (r.msg) toast(r.msg, r.ok ? 'ok' : 'warn'); return r; };

export function LpaPlanPage() {
  const plans = useStore((s) => plansOf(s));
  const report = useStore((s) => reportOf(s));
  const states = plans.map((p) => ({ p, s: planState(p, report.runs, report.today) }));
  const active = states.filter((x) => x.p.active);
  const inactive = states.filter((x) => !x.p.active);
  const overall = overallLight(active.map((x) => x.s));
  const count = (l: LpaLight) => active.filter((x) => x.s.light === l).length;

  return (
    <ToolFrame title="LPA-Plan & Auswertung" icon={<LuCalendarCheck />} steps={STEPS} subtitle="Soll und Ist je Layer" audit={{ type: 'lpa', id: '*' }}
      status={overall === 'aus' ? undefined : LIGHT[overall].status} statusLabel={overall === 'aus' ? undefined : LIGHT[overall].label} onExport={() => window.print()}>
      <LpaTabs active="plan" />
      <Card title="Soll / Ist je Layer" icon={<LuTarget />}>
        {!active.length ? <Empty>Noch kein Plan.{canPlanLpa() ? ' Unten den ersten anlegen.' : ' Anlegen ab „Bearbeiten & Freigeben“.'}</Empty> : (
          <>
            <p className="mb-3 text-sm text-slate-600" data-testid="lpa-plan-counts">{count('gruen')} erfüllt · {count('gelb')} offen · {count('rot')} im Rückstand</p>
            {LAYERS.filter((l) => active.some((x) => x.p.layer === l)).map((l) => (
              <section key={l} className="mb-4 last:mb-0">
                <h3 className="mb-1 text-sm font-bold text-slate-800">{LAYER_LABEL[l]}</h3>
                <ul className="space-y-2">{active.filter((x) => x.p.layer === l).map((x) => <PlanRow key={x.p.id} p={x.p} s={x.s} report={report} />)}</ul>
              </section>
            ))}
          </>
        )}
      </Card>
      {canPlanLpa() && <NewPlan today={report.today} />}
      <Evaluation report={report} />
      {!!inactive.length && (
        <Card title={`Deaktivierte Pläne (${inactive.length})`}>
          <ul className="space-y-2">{inactive.map((x) => <PlanRow key={x.p.id} p={x.p} s={x.s} report={report} />)}</ul>
        </Card>
      )}
    </ToolFrame>
  );
}

/** Nummer und Titel der Checkliste, Name des Arbeitsplatzes */
function useNames() {
  const templates = useStore((s) => templatesOf(s));
  const versions = useStore((s) => lpaVersionsOf(s));
  const checklists = useStore((s) => s.checklists) ?? [];
  const workplaces = useStore((s) => s.workplaces) ?? [];
  return {
    checklist: (id: string) => {
      const t = templates.find((x) => x.checklistId === id);
      const nr = t?.nr ?? checklists.find((c) => c.id === id)?.nr ?? '';
      const title = versions.find((v) => (t ? v.id === t.versionId : v.checklistId === id))?.title ?? '';
      return [nr, title].filter(Boolean).join(' · ') || 'Checkliste';
    },
    place: (id: string | null) => (id ? workplaces.find((w) => w.id === id)?.name ?? 'Arbeitsplatz' : 'alle Arbeitsplätze'),
  };
}

function PlanRow({ p, s, report }: { p: LpaPlan; s: PlanState; report: LpaReport }) {
  const names = useNames();
  const [busy, setBusy] = useState(false);
  const history = planHistory(p, report.runs, report.today);
  const toggle = async () => { setBusy(true); say(await actL.updatePlan(p.id, p.owner, !p.active)); setBusy(false); };
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-3" data-plan={p.id}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold text-slate-900">{names.checklist(p.checklistId)}</div>
          <div className="text-xs text-slate-600">{names.place(p.workplaceId)} · {p.target} × je {RHYTHM_LABEL[p.rhythm]} · ab {fmtDate(p.validFrom)}{p.owner ? ` · ${p.owner}` : ''}</div>
        </div>
        {s.light === 'aus' ? <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-700">{s.text}</span>
          : <Ampel status={LIGHT[s.light].status} label={s.text} />}
      </div>
      {p.active && s.light !== 'aus' && (
        <div className="mt-2 text-sm">{s.current.label}: <b data-testid="lpa-plan-ist">{s.current.done} von {s.current.target}</b></div>
      )}
      {!!history.length && (
        <ol className="mt-2 flex flex-wrap gap-1.5" aria-label="Verlauf Ist von Soll">
          {history.map((h, i) => {
            const running = i === history.length - 1;
            return (
              <li key={h.start} className={cx('rounded-lg border px-2 py-1 text-center text-xs', h.target === 0 ? 'border-slate-200 bg-slate-50 text-slate-600'
                : h.met ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : running || h.start < p.validFrom ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-red-300 bg-red-50 text-red-900')}>
                <span className="block">{h.label}</span><b>{h.done}/{h.target}</b>
              </li>
            );
          })}
        </ol>
      )}
      {canPlanLpa() && <div className="no-print mt-2"><Btn small variant="secondary" disabled={busy} onClick={toggle}>{p.active ? 'Deaktivieren' : 'Aktivieren'}</Btn></div>}
    </li>
  );
}

function NewPlan({ today }: { today: string }) {
  const templates = useStore((s) => templatesOf(s));
  const versions = useStore((s) => lpaVersionsOf(s));
  const workplaces = useStore((s) => s.workplaces) ?? [];
  const names = useNames();
  const [checklist, setChecklist] = useState('');
  const [layer, setLayer] = useState<LpaLayer>(1);
  const [place, setPlace] = useState('');
  const [rhythm, setRhythm] = useState<LpaRhythm>('woche');
  const [target, setTarget] = useState('1');
  const [owner, setOwner] = useState('');
  const [from, setFrom] = useState(today);
  const [busy, setBusy] = useState(false);
  const t = templates.find((x) => x.checklistId === checklist) ?? (templates.length === 1 ? templates[0] : undefined);
  const v = t && versions.find((x) => x.id === t.versionId);
  const layers = v ? LAYERS.filter((l) => runItems(v.items, l).length) : [];
  const useLayer = layers.includes(layer) ? layer : layers[0];
  const n = Number(target);
  const valid = !!t && !!useLayer && Number.isInteger(n) && n >= 1 && n <= LPA_TARGET_MAX && !!from;
  const save = async () => {
    if (!t || !useLayer) return;
    setBusy(true);
    say(await actL.createPlan({ checklistId: t.checklistId, workplaceId: place || null, layer: useLayer, rhythm, target: n, owner, validFrom: from }));
    setBusy(false);
  };
  return (
    <Card title="Neuer Plan" icon={<LuPlus />}>
      {!templates.length ? <Empty>Noch keine freigegebene LPA-Checkliste.</Empty> : (
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Checkliste" required value={t?.checklistId ?? ''} onChange={setChecklist} options={templates.map((x) => ({ value: x.checklistId, label: names.checklist(x.checklistId) }))} />
          <SelectField label="Layer" required value={useLayer ? String(useLayer) : ''} onChange={(x) => setLayer(Number(x) as LpaLayer)} options={layers.map((l) => ({ value: String(l), label: LAYER_LABEL[l] }))} />
          <SelectField label="Arbeitsplatz" value={place} onChange={setPlace} placeholder="alle Arbeitsplätze"
            options={workplaces.filter((w) => w.active).map((w) => ({ value: w.id, label: `${w.team} · ${w.name}` }))} />
          <SelectField label="Rhythmus" required value={rhythm} onChange={(x) => setRhythm(x as LpaRhythm)} options={RHYTHMS.map((r) => ({ value: r, label: `je ${RHYTHM_LABEL[r]}` }))} />
          <TextField label="Soll (Anzahl Audits)" required type="number" min="1" max={String(LPA_TARGET_MAX)} value={target} onChange={setTarget} name="lpa-target" />
          <TextField label="Gültig ab" required type="date" value={from} onChange={setFrom} name="lpa-from" />
          <PersonField label="Verantwortlich" value={owner} onChange={setOwner} />
          <div className="self-end"><Btn icon={<LuPlus />} disabled={busy || !valid} onClick={save} className="min-h-[44px] w-full justify-center" data-testid="lpa-plan-save">Plan anlegen</Btn></div>
          <p className="text-xs text-slate-500 sm:col-span-2">Soll, Rhythmus, Layer und Arbeitsplatz bleiben fest. Bei Änderungen den Plan deaktivieren und neu anlegen.</p>
        </div>
      )}
    </Card>
  );
}

function Evaluation({ report }: { report: LpaReport }) {
  const [days, setDays] = useState(90);
  const names = useNames();
  const from = addDays(report.today, 1 - days);
  const total = summarize(report.runs, from);
  const layers = LAYERS.map((l) => ({ l, s: summarize(report.runs, from, l) })).filter((x) => x.s.audits);
  const top = topFindings(report.findings, from);
  const pct = (r: number | null) => (r === null ? '–' : `${r} %`);
  return (
    <Card title="Auswertung" icon={<LuChartColumn />}>
      <div className="no-print mb-3 max-w-xs">
        <SelectField label="Zeitraum" value={String(days)} onChange={(x) => setDays(Number(x))}
          options={[{ value: '30', label: 'letzte 30 Tage' }, { value: '90', label: 'letzte 90 Tage' }, { value: '365', label: 'letzte 12 Monate' }]} />
      </div>
      {!total.audits ? <Empty>In diesem Zeitraum wurde kein Audit abgeschlossen.</Empty> : (
        <>
          <p className="mb-2 text-sm" data-testid="lpa-rate">Erfüllungsgrad <b className="text-lg">{pct(total.rate)}</b> aus {total.audits === 1 ? '1 Audit' : `${total.audits} Audits`} ({total.ok} i. O., {total.nok} n. i. O.)</p>
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500"><tr><th className="py-1">Layer</th><th>Audits</th><th>n. i. O.</th><th>Erfüllungsgrad</th></tr></thead>
            <tbody>
              {layers.map(({ l, s }) => (
                <tr key={l} className="border-t border-slate-100"><td className="py-1.5">{LAYER_LABEL[l]}</td><td>{s.audits}</td><td>{s.nok}</td>
                  <td><span className="flex items-center gap-2"><span className="h-2 w-24 overflow-hidden rounded bg-slate-200" aria-hidden><span className="block h-full bg-emerald-600" style={{ width: `${s.rate ?? 0}%` }} /></span>{pct(s.rate)}</span></td></tr>
              ))}
            </tbody>
          </table>
          <h3 className="mb-1 mt-4 text-sm font-bold text-slate-800">Häufigste Abweichungen</h3>
          {!top.length ? <p className="text-sm text-slate-600">Keine Abweichungen.</p> : (
            <ol className="space-y-1.5" data-testid="lpa-top">
              {top.map((f) => (
                <li key={`${f.checklistId}|${f.itemId}`} className="flex items-start justify-between gap-3 border-t border-slate-100 pt-1.5 text-sm">
                  <span>{f.text}<span className="block text-xs text-slate-500">{names.checklist(f.checklistId)} · zuletzt {fmtDate(f.last)}</span></span>
                  <span className="whitespace-nowrap rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">{f.count} ×</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </Card>
  );
}
