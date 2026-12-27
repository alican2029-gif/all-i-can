// NFC-Tag beschreiben bzw. lesen (AP B11) – gleicher Link wie auf dem QR-Etikett.
import { useEffect, useRef, useState } from 'react';
import { LuCopy, LuNfc } from 'react-icons/lu';
import { isLocalOnly } from '../lib/assetLogic';
import { nfcSupported, scanTags, writeTag } from '../lib/nfc';
import { toast } from '../lib/toast';
import { Btn } from './ui';

const write = async (url: string) => {
  toast('Jetzt das NFC-Tag an das Gerät halten …');
  try { await writeTag(url); toast('NFC-Tag beschrieben.', 'ok'); }
  catch { toast('Tag nicht beschrieben – NFC einschalten, Zugriff erlauben und erneut versuchen.', 'warn'); }
};

export function NfcWrite({ url, label }: { url: string; label: string }) {
  const local = isLocalOnly(url);
  return (
    <div className="mt-3 border-t border-slate-200 pt-3" data-testid="nfc-write">
      <p className="text-sm font-semibold text-slate-900">{label}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <code className="max-w-full truncate rounded-lg bg-slate-100 px-2 py-1 text-xs">{url}</code>
        <Btn small variant="secondary" icon={<LuCopy />} onClick={() => { void navigator.clipboard?.writeText(url).then(() => toast('Link kopiert.', 'ok')).catch(() => toast('Kopieren nicht möglich – Link bitte markieren.', 'warn')); }}>Link kopieren</Btn>
        {nfcSupported() && !local && <Btn small icon={<LuNfc />} onClick={() => void write(url)} data-testid="nfc-write-btn">NFC-Tag beschreiben</Btn>}
      </div>
      <p className="mt-1 text-xs text-slate-600">{local
        ? 'Diese Adresse gilt nur auf diesem Rechner – vor dem Beschreiben die Adresse der App bei den QR-Etiketten eintragen.'
        : nfcSupported() ? 'Das Handy öffnet diese Seite, sobald es an das Tag gehalten wird (iPhone und Android; iPads haben kein NFC).'
          : 'Beschreiben geht direkt in Chrome auf Android, sonst den kopierten Link mit einer NFC-App als Adresse (URL) auf das Tag speichern.'}</p>
    </div>
  );
}

/** Knopf „NFC-Tag lesen“ – nur sichtbar, wo der Browser Tags lesen kann */
export function NfcRead({ onText, className }: { onText: (text: string) => void; className?: string }) {
  const [on, setOn] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const cb = useRef(onText);
  cb.current = onText;
  useEffect(() => () => stop.current?.abort(), []);
  if (!nfcSupported()) return null;
  const start = async () => {
    stop.current?.abort();
    stop.current = new AbortController();
    try { await scanTags((t) => cb.current(t), stop.current.signal); setOn(true); }
    catch { toast('NFC nicht verfügbar – bitte einschalten und den Zugriff erlauben.', 'warn'); }
  };
  return <button type="button" onClick={() => void start()} aria-pressed={on} className={className} data-testid="nfc-read"><LuNfc size={22} aria-hidden />{on ? 'Tag an das Gerät halten …' : 'NFC-Tag lesen'}</button>;
}
