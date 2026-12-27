// Karte oder Gruppe aus dem Workshop in einen Arbeitsbereich übernehmen (4c-2): Maßnahme oder Ursache (D4) eines offenen 8D.
// Der Text ist ein Entwurf und wird erst mit „Prüfen & übernehmen“ verbindlich.
import { useState } from 'react';
import { LuCheck } from 'react-icons/lu';
import type { LiveCard } from '../types';
import type { Takeover } from '../lib/db/sitzungen';
import { useStore } from '../lib/store';
import { addDays } from '../lib/util';
import { Btn, Dialog } from './ui';

const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';

export function TakeoverDialog({ card, nr, busy, onClose, onSubmit }: { card: LiveCard; nr: string; busy: boolean; onClose: () => void; onSubmit: (t: Takeover) => void }) {
  const reports = useStore((x) => x.reports).filter((r) => r.status === 'offen' || r.status === 'in_arbeit');
  const [target, setTarget] = useState<Takeover['target']>('massnahme');
  const [text, setText] = useState(() => [card.text, ...(card.members ?? []).map((m) => m.text)].join(' / ').slice(0, 400));
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState(() => addDays(14));
  const [reportId, setReportId] = useState('');
  const ready = text.trim().length >= 2 && (target === 'massnahme' || !!reportId);
  return (
    <Dialog label="Übernehmen" onClose={onClose}>
      <h2 className="text-lg font-semibold">Aus {nr} übernehmen</h2>
      <div className="mt-3 space-y-3">
        <label className="block"><span className={lbl}>Ziel</span>
          <select value={target} onChange={(e) => setTarget(e.target.value as Takeover['target'])} className={inp} data-testid="take-target">
            <option value="massnahme">Maßnahme (Maßnahmen-Cockpit)</option><option value="8d">Ursache in offenem 8D (D4)</option>
          </select></label>
        <label className="block"><span className={lbl}>Text *</span><textarea value={text} maxLength={400} rows={3} onChange={(e) => setText(e.target.value)} className={inp} data-testid="take-text" /></label>
        {target === 'massnahme' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className={lbl}>Verantwortlich</span><input value={owner} maxLength={200} onChange={(e) => setOwner(e.target.value)} className={inp} data-testid="take-owner" /></label>
            <label><span className={lbl}>Frist</span><input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inp} /></label>
          </div>
        ) : (
          <label className="block"><span className={lbl}>8D-Report *</span>
            <select value={reportId} onChange={(e) => setReportId(e.target.value)} className={inp} data-testid="take-report">
              <option value="">– bitte wählen –</option>{reports.map((r) => <option key={r.id} value={r.id}>{r.nr} · {r.title || r.d2Problem.slice(0, 60)}</option>)}
            </select>
            {!reports.length && <span className="mt-1 block text-xs text-slate-600">Kein offener 8D-Report vorhanden.</span>}</label>
        )}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Btn variant="secondary" onClick={onClose}>Abbrechen</Btn>
        <Btn variant="success" icon={<LuCheck />} disabled={busy || !ready} onClick={() => onSubmit({ target, text: text.trim(), owner: owner.trim(), due, reportId })} data-testid="take-submit">Prüfen &amp; übernehmen</Btn>
      </div>
    </Dialog>
  );
}
