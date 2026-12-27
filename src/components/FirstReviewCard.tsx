// Paket 5.3a – Entscheidung der Abteilungs-Erstprüfung auf der Meldung: freigeben oder begründet schließen (ab 15 Zeichen).
import { useState } from 'react';
import { LuCheck, LuClipboardCheck } from 'react-icons/lu';
import type { Defect } from '../types';
import { act } from '../lib/store';
import { REASON_MIN, canDecide, overdueDays } from '../lib/firstReviewLogic';
import { useReviewCtx } from '../lib/firstReviewStore';
import { deptLabel } from '../lib/masterData';
import { fmtDate } from '../lib/util';
import { toast } from '../lib/toast';
import { Btn, Card, Notice, TextField } from './ui';

const TAP = 'tap !min-h-12 sm:!min-h-10';

export function FirstReviewCard({ defect }: { defect: Defect }) {
  const { flagOn, viewer, today, cloud } = useReviewCtx();
  const [mode, setMode] = useState<'freigeben' | 'schliessen' | null>(null);
  const [reason, setReason] = useState('');
  const late = overdueDays(defect, today);
  const may = canDecide(defect, viewer, flagOn) || (cloud && flagOn && viewer.canEdit);   // mit Supabase entscheidet der Server (inkl. Vertretung)
  const dept = defect.reviewDept ? deptLabel(defect.reviewDept) || defect.reviewDept : '';
  const run = () => {
    if (!mode) return;
    act.decideReview(defect.id, mode, reason);
    toast(mode === 'freigeben' ? 'Erstprüfung freigegeben – die Meldung zählt jetzt normal.' : 'Meldung begründet geschlossen.');
    setMode(null); setReason('');
  };
  return (
    <Card title="Zur Erstprüfung" icon={<LuClipboardCheck />} className="no-print">
      <div data-testid="first-review" className="space-y-3">
        <p className="text-sm text-slate-700">{dept ? <>Interne Meldung für die Abteilung <b>{dept}</b>.</> : <>Interne Meldung einer Person ohne Abteilung – <b>QM-Klärung</b>.</>} Bis zur Entscheidung sehen sie nur Melder, die Abteilung und das QM; sie zählt noch nicht in Pareto und Kennzahlen.</p>
        <p className={late > 0 ? 'text-sm font-semibold text-red-700' : 'text-xs text-slate-600'} data-testid="first-review-due">
          Frist bis {defect.reviewDue ? fmtDate(defect.reviewDue) : '–'}{late > 0 ? ` · ${late} ${late === 1 ? 'Tag' : 'Tage'} überfällig, das QM ist informiert` : ''}
        </p>
        {!may && <Notice kind="info">{dept ? `Die Abteilung ${dept} oder das QM` : 'Das QM'} entscheidet, ob die Meldung weiterläuft.</Notice>}
        {may && !mode && (
          <div className="flex flex-wrap gap-2">
            <Btn icon={<LuCheck />} className={TAP} data-testid="review-release" onClick={() => setMode('freigeben')}>Freigeben</Btn>
            <Btn variant="soft" className={TAP} data-testid="review-close" onClick={() => setMode('schliessen')}>Begründet schließen</Btn>
          </div>
        )}
        {may && mode && (
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <TextField label={mode === 'freigeben' ? 'Anmerkung (optional)' : 'Begründung'} required={mode === 'schliessen'} multiline rows={2} value={reason} onChange={setReason}
              hint={mode === 'schliessen' ? `Mindestens ${REASON_MIN} Zeichen. Die Meldung bleibt gespeichert und im Protokoll nachvollziehbar.` : 'Danach läuft die Meldung normal weiter.'} />
            <div className="flex flex-wrap gap-2">
              <Btn icon={<LuCheck />} className={TAP} data-testid="review-confirm" disabled={mode === 'schliessen' && reason.trim().length < REASON_MIN} onClick={run}>{mode === 'freigeben' ? 'Freigeben' : 'Schließen'}</Btn>
              <Btn variant="secondary" className={TAP} onClick={() => { setMode(null); setReason(''); }}>Abbrechen</Btn>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
