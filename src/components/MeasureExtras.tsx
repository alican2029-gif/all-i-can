// Maßnahmentyp, Änderungs-Block (ISO 9001 6.3 / 8.5.6) und zeitversetzte Wirksamkeitsprüfung – eingeklappt an jeder Maßnahme des Cockpits.
// Regeln: src/lib/measureVerifyLogic.ts (gleich wie in der Datenbank). Person und Zeitpunkt von Freigabe und Ergebnis setzt der Server.
import { useState } from 'react';
import { LuCheck, LuChevronDown, LuChevronUp, LuCircleAlert, LuShieldCheck } from 'react-icons/lu';
import { act } from '../lib/store';
import type { Measure, MeasureKind } from '../types';
import {
  CHANGE_FIELDS, KIND_HELP, KIND_LABEL, NOT_EFFECTIVE_HINT, VERIFY_LABEL, addWeeks, approveError, changeLocked, changeOf, kindOf, quickBase, supportsExtras,
  verifyClosed, verifyDaysLate, verifyState, type VerifyState,
} from '../lib/measureVerifyLogic';
import { cx, fmtDate, fmtDateTime, todayISO } from '../lib/util';
import { Btn, Notice } from './ui';

const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const KINDS: MeasureKind[] = ['korrektur', 'vorbeugung', 'aenderung'];
const TONE: Record<VerifyState, string> = {
  keine: 'bg-slate-100 text-slate-700', geplant: 'bg-brand-50 text-brand-800', faellig: 'bg-amber-100 text-amber-900',
  ueberfaellig: 'bg-red-100 text-red-800', wirksam: 'bg-emerald-100 text-emerald-900', nicht_wirksam: 'bg-red-100 text-red-800',
};

/** Kleine Kennzeichen für die Zeile: Typ (außer Korrektur) und Stand der Nachprüfung */
export function MeasureBadges({ m }: { m: Measure }) {
  if (!supportsExtras(m)) return null;
  const k = kindOf(m); const st = verifyState({ verifyDue: m.verifyDue, verifyResult: m.verifyResult, done: m.done }, todayISO());
  return (
    <>
      {k !== 'korrektur' && <span data-testid="kind-badge" className="rounded bg-brand-50 px-1.5 py-0.5 font-bold text-brand-800">{KIND_LABEL[k]}{k === 'aenderung' ? (changeOf(m).approved ? ' · freigegeben' : ' · Freigabe offen') : ''}</span>}
      {st !== 'keine' && <span data-testid="verify-badge" className={cx('rounded px-1.5 py-0.5 font-bold', TONE[st])}>
        {st === 'ueberfaellig' ? `Nachprüfung ÜBERFÄLLIG ${verifyDaysLate(m.verifyDue ?? '', todayISO())} T` : st === 'geplant' || st === 'faellig' ? `${VERIFY_LABEL[st]} ${fmtDate(m.verifyDue)}` : VERIFY_LABEL[st]}
      </span>}
    </>
  );
}

export function MeasureExtras({ m, canEdit, canApprove }: { m: Measure; canEdit: boolean; canApprove: boolean }) {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  if (!supportsExtras(m)) return null;
  const k = kindOf(m); const today = todayISO();
  const st = verifyState({ verifyDue: m.verifyDue, verifyResult: m.verifyResult, done: m.done }, today);
  const run = (r: string | null) => setErr(r ?? '');
  return (
    <div className="basis-full">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="extras-toggle"
        className="inline-flex items-center gap-1 text-xs font-bold text-brand-700 underline">
        {open ? <LuChevronUp /> : <LuChevronDown />} Typ, Änderung &amp; Wirksamkeit
      </button>
      {open && (
        <div className="mt-2 space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-sm" data-testid="extras-panel">
          <div>
            <div className="text-[11px] font-semibold uppercase text-slate-600">Maßnahmentyp</div>
            <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="Maßnahmentyp">
              {KINDS.map((x) => (
                <button key={x} type="button" disabled={!canEdit || changeLocked(m) || verifyClosed(m)} aria-pressed={k === x} onClick={() => run(act.setMeasureKind(m.id, x))}
                  className={cx('rounded-full border px-3 py-1.5 text-xs font-bold disabled:opacity-60', k === x ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700')}>{KIND_LABEL[x]}</button>
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-600">{KIND_HELP[k]}</p>
          </div>

          {k === 'aenderung' && <ChangeBlock m={m} canEdit={canEdit} canApprove={canApprove} onErr={run} />}

          <div data-testid="verify-block">
            <div className="text-[11px] font-semibold uppercase text-slate-600">Wirksamkeitsprüfung (Nachprüfung)</div>
            {st === 'keine' && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-slate-600">Termin wählen:</span>
                <Btn small variant="soft" disabled={!canEdit} onClick={() => run(act.setMeasureVerifyDue(m.id, addWeeks(quickBase(m, today), 4)))} data-testid="verify-4w">+4 Wochen</Btn>
                <Btn small variant="soft" disabled={!canEdit} onClick={() => run(act.setMeasureVerifyDue(m.id, addWeeks(quickBase(m, today), 8)))} data-testid="verify-8w">+8 Wochen</Btn>
                <DateField disabled={!canEdit} onPick={(d) => run(act.setMeasureVerifyDue(m.id, d))} label="eigenes Datum" />
              </div>
            )}
            {(st === 'geplant' || st === 'faellig' || st === 'ueberfaellig') && (
              <div className="mt-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cx('rounded px-1.5 py-0.5 text-xs font-bold', TONE[st])}>{VERIFY_LABEL[st]}: {fmtDate(m.verifyDue)}</span>
                  <DateField disabled={!canEdit} value={m.verifyDue} onPick={(d) => run(act.setMeasureVerifyDue(m.id, d))} label="Termin ändern" />
                  <Btn small variant="secondary" disabled={!canEdit} onClick={() => run(act.setMeasureVerifyDue(m.id, null))}>Termin entfernen</Btn>
                </div>
                {!m.done && <p className="text-xs text-slate-600">Das Ergebnis lässt sich eintragen, sobald die Maßnahme erledigt ist.</p>}
                {m.done && <CloseVerify m={m} canEdit={canEdit} onErr={run} />}
              </div>
            )}
            {verifyClosed(m) && (
              <div className="mt-1 space-y-1.5" data-testid="verify-result">
                <span className={cx('rounded px-1.5 py-0.5 text-xs font-bold', TONE[st])}>{VERIFY_LABEL[st]}</span>
                <span className="ml-2 text-xs text-slate-600">geprüft von {m.verifyBy || '–'}{m.verifyAt ? ` am ${fmtDateTime(m.verifyAt)}` : ''} · Termin war {fmtDate(m.verifyDue)}</span>
                {m.verifyNote && <p className="text-sm">{m.verifyNote}</p>}
                {m.verifyResult === 'nicht_wirksam' && <Notice kind="warn">{NOT_EFFECTIVE_HINT}</Notice>}
              </div>
            )}
          </div>
          {err && <div role="alert" data-testid="extras-error" className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800"><LuCircleAlert className="mt-0.5 shrink-0" />{err}</div>}
        </div>
      )}
    </div>
  );
}

function DateField({ value, onPick, disabled, label }: { value?: string; onPick: (d: string) => void; disabled: boolean; label: string }) {
  return <label className="inline-flex items-center gap-1 text-xs text-slate-700">{label}
    <input type="date" disabled={disabled} defaultValue={value || ''} min="2000-01-01" aria-label={label}
      onChange={(e) => { if (e.target.value) onPick(e.target.value); }} className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs" /></label>;
}

function CloseVerify({ m, canEdit, onErr }: { m: Measure; canEdit: boolean; onErr: (e: string | null) => void }) {
  const [note, setNote] = useState('');
  return (
    <div className="space-y-1.5" data-testid="verify-close">
      <label className="block text-xs font-semibold text-slate-700">Bemerkung (bei „nicht wirksam“ Pflicht: Begründung und Nachbesserung)
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} className={cx(inp, 'mt-1')} disabled={!canEdit} data-testid="verify-note" />
      </label>
      <div className="flex flex-wrap gap-2">
        <Btn small variant="success" icon={<LuCheck />} disabled={!canEdit} onClick={() => onErr(act.closeMeasureVerify(m.id, 'wirksam', note))} data-testid="verify-wirksam">Wirksam</Btn>
        <Btn small variant="danger" disabled={!canEdit} onClick={() => onErr(act.closeMeasureVerify(m.id, 'nicht_wirksam', note))} data-testid="verify-nicht">Nicht wirksam</Btn>
      </div>
      <p className="text-[11px] text-slate-600">Mit dem Ergebnis ist die Prüfung abgeschlossen und unveränderlich; Person und Zeitpunkt werden protokolliert.</p>
    </div>
  );
}

function ChangeBlock({ m, canEdit, canApprove, onErr }: { m: Measure; canEdit: boolean; canApprove: boolean; onErr: (e: string | null) => void }) {
  const c = changeOf(m); const locked = changeLocked(m);
  const [v, setV] = useState({ purpose: c.purpose, consequences: c.consequences, resources: c.resources });
  const dirty = v.purpose !== c.purpose || v.consequences !== c.consequences || v.resources !== c.resources;
  const err = approveError({ kind: m.kind, change: { ...c, ...v } });
  return (
    <div className="space-y-2 rounded-xl border border-brand-200 bg-white p-3" data-testid="change-block">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase text-brand-800"><LuShieldCheck /> Änderung prüfen und freigeben (ISO 9001 6.3 / 8.5.6)</div>
      {CHANGE_FIELDS.map((f) => (
        <label key={f.key} className="block text-xs font-semibold text-slate-700">{f.label}
          <span className="ml-1 font-normal text-slate-600">– {f.hint}</span>
          <textarea value={v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} rows={2} maxLength={1000} disabled={locked || !canEdit}
            className={cx(inp, 'mt-1')} data-testid={`change-${f.key}`} />
        </label>
      ))}
      {locked ? (
        <Notice kind="ok">Freigegeben von {c.approvedBy || '–'}{c.approvedAt ? ` am ${fmtDateTime(c.approvedAt)}` : ''}. Der Block ist unveränderlich; die Änderung kann jetzt umgesetzt (erledigt) werden.</Notice>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Btn small variant="secondary" disabled={!canEdit || !dirty} onClick={() => onErr(act.saveMeasureChange(m.id, v))} data-testid="change-save">Block speichern</Btn>
          <Btn small variant="success" icon={<LuShieldCheck />} disabled={!canApprove || dirty || !!err} onClick={() => onErr(act.approveMeasureChange(m.id))} data-testid="change-approve"
            title={!canApprove ? 'Freigeben dürfen nur Personen ab der Stufe „Freigeben“.' : dirty ? 'Zuerst den Block speichern.' : err ?? 'Änderung freigeben'}>Änderung freigeben</Btn>
          <span className="text-[11px] text-slate-600">{!canApprove ? 'Freigabe: ab Stufe „Freigeben“. ' : ''}Erledigt wird eine Änderung erst nach der Freigabe.</span>
        </div>
      )}
    </div>
  );
}
