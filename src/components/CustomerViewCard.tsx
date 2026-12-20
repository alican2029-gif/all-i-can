// Block „Außenwirkung“ im 8D (Paket 5.1a): Kundenfassung als eigener, geprüfter Text für den Kunden – nie die interne D1–D8-Fassung.
// Eine Hauptaktion („Für Kunden freigeben“), Rest als Text-Aktionen; Freigaben sind nummeriert und unveränderlich.
import { useEffect, useState } from 'react';
import { LuArrowRight, LuFileText, LuStamp } from 'react-icons/lu';
import type { Report8D } from '../types';
import { useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { go } from '../lib/router';
import { fmtDateTime } from '../lib/util';
import { toast } from '../lib/toast';
import { Btn, Collapsible, Notice, SelectField, TextField } from './ui';
import { KIND_LABEL, SECTIONS, releaseBlockers, scanLabel, shortHash, sourceTextFor, type CvKind } from '../lib/customerViewLogic';
import { cvCloudActive, loadCustomerViews, releaseView, saveDraft, scanDraft, startDraft, takeSource, useCustomerViews, viewsOfReport } from '../lib/customerViewStore';

export function CustomerViewCard({ r }: { r: Report8D }) {
  const perm = usePerm();
  const { views, loaded, error } = useCustomerViews();
  const measures = useStore((s) => s.measures);
  const [kind, setKind] = useState<CvKind>('zwischen');
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void loadCustomerViews(); }, []);
  const mine = viewsOfReport(views, r.id);
  const draft = mine.find((v) => v.status === 'entwurf');
  const released = mine.filter((v) => v.status === 'freigegeben');
  const hits = draft ? scanDraft(draft) : [];
  const blockers = draft ? releaseBlockers(draft, kind) : [];
  const canEdit = perm.edit8D && !!draft;
  const run = async (f: () => Promise<{ ok: boolean; msg: string }>, okMsg?: string) => {
    setBusy(true);
    const res = await f().finally(() => setBusy(false));
    if (!res.ok) toast(res.msg, 'warn'); else if (okMsg) toast(okMsg);
  };
  return (
    <Collapsible title={<>Kundenfassung (Außen-PDF){released.length ? <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">{released.length} freigegeben</span> : null}</>} icon={<LuFileText />} defaultOpen={!!draft}>
      <div className="space-y-4 p-3" data-testid="customer-view">
        <p className="text-sm text-slate-700">Das Kunden-PDF zeigt <b>nur</b> diesen eigenen Text – nie die internen D1–D8-Felder, Kosten, Lieferanten oder die Teamliste. Freigaben sind nummeriert und unveränderlich.</p>
        {error && <Notice kind="err">{error}</Notice>}
        {!loaded && <p className="text-xs text-slate-600">Wird geladen …</p>}

        {released.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white" data-testid="cv-released">
            {released.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <span className="font-bold text-slate-900">Stand {v.version} · {KIND_LABEL[v.kind]}</span>
                <span className="text-xs text-slate-600">{v.releasedAt ? fmtDateTime(v.releasedAt) : ''} · {v.releasedBy}{v.selfReleased ? ' · Selbstfreigabe' : ''} · SHA-256 {shortHash(v.hash)}</span>
                <button type="button" className="ml-auto min-h-12 px-2 text-sm sm:min-h-9 font-semibold text-brand-700 underline" onClick={() => go(`/8d/${r.id}/kunde/druck/${v.version}`)}>PDF öffnen</button>
              </li>
            ))}
          </ul>
        )}

        {!draft && perm.edit8D && (
          <Btn className="!min-h-12" variant={released.length ? 'soft' : 'primary'} icon={<LuFileText />} disabled={busy} data-testid="cv-start" onClick={() => void run(() => startDraft(r))}>
            {released.length ? 'Neuen Stand beginnen' : 'Kundenfassung beginnen'}
          </Btn>
        )}
        {!draft && !perm.edit8D && released.length === 0 && <p className="text-xs text-slate-600">Noch keine Kundenfassung.</p>}

        {draft && (
          <div className="space-y-4" data-testid="cv-draft">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Funktion der Ansprechstelle" value={draft.contactFunction} disabled={!canEdit} maxLength={200} onCommit={(x) => void run(() => saveDraft(draft.id, { contactFunction: x }))} hint="Standard: Funktion statt Name." />
              <TextField label="Ansprechperson (optional)" value={draft.contactPerson} disabled={!canEdit} maxLength={200} onCommit={(x) => void run(() => saveDraft(draft.id, { contactPerson: x }))} hint="Eine einzelne Person – nie die interne Teamliste." />
            </div>
            {SECTIONS.map((s) => {
              const src = sourceTextFor(s.key, r, measures);
              return (
                <div key={s.key}>
                  <TextField label={s.label} multiline rows={3} value={draft.sections[s.key]} disabled={!canEdit} maxLength={4000} hint={s.hint} onCommit={(x) => void run(() => saveDraft(draft.id, { sections: { [s.key]: x } }))} />
                  {canEdit && src.trim() && <button type="button" className="mt-1 min-h-12 text-sm font-semibold text-brand-700 underline sm:min-h-9" data-testid={`cv-take-${s.key}`} onClick={() => void run(() => takeSource(draft, s.key, src))}>Internen Text zu {s.key.toUpperCase()} übernehmen (danach für den Kunden anpassen)</button>}
                </div>
              );
            })}
            <SelectField label="Art des Berichts" value={kind} placeholder="" options={[{ value: 'zwischen', label: 'Zwischenbericht (D2 und D3 genügen)' }, { value: 'abschluss', label: 'Abschlussbericht (zusätzlich D4, D5, D8)' }]} onChange={(x) => setKind(x as CvKind)} />
            {hits.length > 0 && (
              <Notice kind="warn">
                <div data-testid="cv-scan">
                  <b>Warn-Scan: {hits.length} Hinweis{hits.length === 1 ? '' : 'e'}</b> – nur ein Hilfsmittel, keine Garantie:
                  <ul className="mt-1 list-disc pl-5">{hits.map((h) => <li key={h.kind + h.term}>{scanLabel(h)}</li>)}</ul>
                  <label className="mt-2 flex min-h-12 cursor-pointer items-center gap-2 font-semibold"><input type="checkbox" className="h-5 w-5" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="cv-ack" /> Ich habe die Hinweise geprüft.</label>
                </div>
              </Notice>
            )}
            {blockers.length > 0 && <p className="text-xs text-slate-700" data-testid="cv-blockers">Noch offen: {blockers.join(' ')}</p>}
            <div className="flex flex-wrap items-center gap-3">
              {perm.approve
                ? <Btn className="!min-h-12" icon={<LuStamp />} disabled={busy || blockers.length > 0 || (hits.length > 0 && !ack)} data-testid="cv-release" onClick={() => void run(() => releaseView(draft.id, kind, ack), 'Kundenfassung freigegeben.')}>Für Kunden freigeben</Btn>
                : <p className="text-xs text-slate-700">Freigeben darf nur, wer das Freigabe-Recht hat.</p>}
              <button type="button" className="inline-flex min-h-12 items-center gap-1 px-2 text-sm sm:min-h-9 font-semibold text-brand-700 underline" data-testid="cv-preview" onClick={() => go(`/8d/${r.id}/kunde/druck`)}>Vorschau (Entwurf) <LuArrowRight /></button>
            </div>
            {cvCloudActive() && <p className="text-[11px] text-slate-500">Kopfdaten, Stand und Siegel setzt der Server.</p>}
          </div>
        )}
      </div>
    </Collapsible>
  );
}
