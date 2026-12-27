import { useState } from 'react';
import { Btn, Dialog, TextField } from './ui';

/** Kurze Bestätigung mit Pflicht-Begründung für Aktionen, die einen Status zurückdrehen (Rückgabe, Freigabe aufheben) */
export function ReasonDialog({ title, hint, confirmLabel, minLength = 5, optional, onConfirm, onClose }: { title: string; hint?: string; confirmLabel: string; minLength?: number; optional?: boolean; onConfirm: (reason: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const ok = reason.trim().length >= minLength;
  return (
    <Dialog label={title} onClose={onClose}>
      <h2 className="pr-8 text-lg font-semibold text-slate-900">{title}</h2>
      {hint && <p className="mt-1 text-sm text-slate-600">{hint}</p>}
      <div className="mt-3"><TextField label={optional ? 'Begründung (freiwillig)' : 'Grund'} required={!optional} value={reason} onChange={setReason} hint={optional ? 'Steht im Audit-Trail.' : `Mindestens ${minLength} Zeichen – steht im Audit-Trail.`} /></div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Btn variant="secondary" onClick={onClose}>Abbrechen</Btn>
        <Btn variant="warn" disabled={!ok} onClick={() => onConfirm(reason.trim())} data-testid="reason-confirm">{confirmLabel}</Btn>
      </div>
    </Dialog>
  );
}
