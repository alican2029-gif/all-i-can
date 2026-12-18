// Paket 2.1: Fehlerart-Auswahl (vier feste Arten) und Mehrfachquellen an einer Fehlerkette (Schritt 4).
import { useMemo, useState } from 'react';
import { LuExternalLink, LuLink, LuLock, LuUnlink } from 'react-icons/lu';
import type { FmeaRow, FmeaRowSource, FmeaSourceType } from '../../types';
import { act, useStore } from '../../lib/store';
import { Link } from '../../lib/router';
import { cx } from '../../lib/util';
import { Btn, Collapsible } from '../../components/ui';
import { FAILURE_KINDS, SOURCE_TYPES, failureKindInfo, legacySourceOf, removedSourcesOfRow, sourceCandidates, sourceInfo, sourceTypeLabel, sourcesOfRow } from '../../lib/fmeaSourceLogic';

/** Kompakter Chip im Kopf der Fehlerkette */
export function FailureKindChip({ kind }: { kind: FmeaRow['failureKind'] }) {
  const k = failureKindInfo(kind);
  return k ? <span data-testid="failure-kind-chip" title={`${k.label} – ${k.hint}`} className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">{k.short}</span> : null;
}

/** Eine von vier Fehlerarten wählen; leer bleibt erlaubt (Altbestand) */
export function FailureKindPicker({ f, locked }: { f: FmeaRow; locked: boolean }) {
  const cur = failureKindInfo(f.failureKind);
  return (
    <div data-testid="failure-kind" role="radiogroup" aria-label="Art des Fehlers">
      <span className="mb-1 block text-xs font-semibold text-slate-700">Art des Fehlers <span className="font-normal text-slate-500">(optional – hilft dem Gedächtnis, Gleiches zu finden)</span></span>
      <div className="flex flex-wrap gap-2">
        {FAILURE_KINDS.map((k) => {
          const on = cur?.value === k.value;
          return (
            <button key={k.value} type="button" role="radio" aria-checked={on} aria-label={k.label} disabled={locked} title={k.hint} data-kind={k.value}
              onClick={() => act.updateFmea(f.id, { failureKind: on ? null : k.value })}
              className={cx('rounded-full border px-3 py-1.5 text-xs font-semibold transition active:scale-[.98] disabled:cursor-not-allowed', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}>
              {k.label}
            </button>
          );
        })}
      </div>
      {cur && <p className="mt-1 text-[11px] text-slate-600">{cur.hint}{!locked && ' Noch einmal antippen, um die Auswahl zu löschen.'}</p>}
    </div>
  );
}

function SourceRow({ s, locked, link }: { s: FmeaRowSource; locked: boolean; link: string | null }) {
  const [note, setNote] = useState(s.note);
  const frozen = !!s.frozenRev;
  return (
    <li data-testid="row-source" className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs">
      <span className="rounded-full bg-brand-50 px-2 py-0.5 font-semibold text-brand-700">{sourceTypeLabel(s.type)}</span>
      {link ? <Link to={link} className="inline-flex items-center gap-1 font-semibold text-brand-800 hover:underline">{s.label || s.sourceId}<LuExternalLink aria-hidden /></Link> : <span className="font-semibold text-slate-800">{s.label || s.sourceId}</span>}
      {frozen && <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600" title={`Stand der Quelle bei Freigabe Rev. ${s.frozenRev} festgehalten`}><LuLock aria-hidden />Rev. {s.frozenRev} eingefroren</span>}
      {(locked || frozen) ? (s.note && <span className="text-slate-600">{s.note}</span>) : (
        <input aria-label={`Notiz zu ${s.label}`} value={note} maxLength={500} placeholder="Kurze Notiz (optional)" onChange={(e) => setNote(e.target.value)} onBlur={() => act.setFmeaSourceNote(s.id, note)}
          className="min-w-[140px] flex-1 rounded-lg border border-slate-200 px-2 py-1 text-xs" />
      )}
      {!locked && <button type="button" aria-label={`Quelle ${s.label} entfernen`} onClick={() => act.removeFmeaSource(s.id)} className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-1 font-semibold text-slate-600 hover:bg-red-50 hover:text-red-700"><LuUnlink aria-hidden />Entfernen</button>}
    </li>
  );
}

/** Mehrfachquellen je Fehlerkette: ansehen, verknüpfen, entfernen (Soft-Unlink); in freigegebenen FMEA gesperrt */
export function RowSources({ f, locked }: { f: FmeaRow; locked: boolean }) {
  const all = useStore((s) => s.fmeaSources);
  const pool = useStore((s) => s);
  const active = sourcesOfRow(all, f.id);
  const removed = removedSourcesOfRow(all, f.id);
  const legacy = legacySourceOf(f, all);
  const [type, setType] = useState<FmeaSourceType>('8d');
  const [pick, setPick] = useState('');
  const [note, setNote] = useState('');
  const options = useMemo(() => {
    const taken = new Set(sourcesOfRow(all, f.id).filter((x) => x.type === type).map((x) => x.sourceId));
    return sourceCandidates(pool, type).filter((c) => !taken.has(c.sourceId));
  }, [pool, type, all, f.id]);
  const to = (s: Pick<FmeaRowSource, 'type' | 'sourceId'>) => sourceInfo(pool, s.type, s.sourceId)?.to ?? null;
  const count = active.length + (legacy ? 1 : 0);
  return (
    <div className="mt-3" data-testid={`sources-${f.nr}`}>
      <Collapsible title={<span>Quellen ({count})</span>} icon={<LuLink aria-hidden />}>
        <p className="mb-2 text-xs text-slate-600">Woher kommt dieser Fehler? Mehrere feste Verweise auf 8D, Fehlermeldungen, Audits, Maßprotokolle/Wareneingang oder Dokumente. Beim Freigeben wird der Stand der Quellen festgehalten.</p>
        {count === 0 && <p className="mb-2 text-xs text-slate-500">Noch keine Quelle verknüpft.</p>}
        <ul className="space-y-2">
          {legacy && (
            <li data-testid="row-source-legacy" className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs">
              <span className="rounded-full bg-brand-50 px-2 py-0.5 font-semibold text-brand-700">8D</span>
              {to(legacy) ? <Link to={to(legacy)!} className="inline-flex items-center gap-1 font-semibold text-brand-800 hover:underline">{sourceInfo(pool, '8d', legacy.sourceId)?.label}<LuExternalLink aria-hidden /></Link> : <span className="font-semibold text-slate-800">8D (nicht mehr auffindbar)</span>}
              <span className="text-slate-500">ursprüngliche Verknüpfung (aus 8D übertragen)</span>
            </li>
          )}
          {active.map((s) => <SourceRow key={s.id} s={s} locked={locked} link={to(s)} />)}
        </ul>
        {!locked && (
          <div className="mt-3 grid gap-2 md:grid-cols-[170px_1fr_1fr_auto]">
            <label className="block text-[11px] font-semibold text-slate-600">Art der Quelle
              <select aria-label="Art der Quelle" value={type} onChange={(e) => { setType(e.target.value as FmeaSourceType); setPick(''); }} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-sm">
                {SOURCE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </label>
            <label className="block text-[11px] font-semibold text-slate-600">Quelle
              <select aria-label="Quelle wählen" value={pick} onChange={(e) => setPick(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-sm">
                <option value="">{options.length ? '– wählen –' : 'nichts zu verknüpfen'}</option>
                {options.map((o) => <option key={o.sourceId} value={o.sourceId}>{o.label}</option>)}
              </select>
            </label>
            <label className="block text-[11px] font-semibold text-slate-600">Notiz (optional)
              <input aria-label="Notiz zur neuen Quelle" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-sm" />
            </label>
            <div className="flex items-end"><Btn small icon={<LuLink />} disabled={!pick} data-testid="link-source" onClick={() => { if (act.addFmeaSource(f.id, type, pick, note)) { setPick(''); setNote(''); } }}>Verknüpfen</Btn></div>
          </div>
        )}
        {removed.length > 0 && (
          <details className="mt-3 text-xs text-slate-600">
            <summary className="cursor-pointer font-semibold">Früher entfernt ({removed.length}) – bleibt in früheren Revisionen sichtbar</summary>
            <ul className="mt-2 space-y-1">{removed.map((s) => <li key={s.id}>{sourceTypeLabel(s.type)} {s.label} · entfernt in Revision {s.removedInRev}{s.removedBy ? ` von ${s.removedBy}` : ''}</li>)}</ul>
          </details>
        )}
      </Collapsible>
    </div>
  );
}
