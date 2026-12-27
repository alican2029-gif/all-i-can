// Verwaltung → „Erscheinungsbild“ (7b): nur noch das Firmenlogo (die Akzentfarbe ist entfallen). Sichtbar erst nach der Anmeldung (Kopfzeile, Navigation, Ausdrucke/PDF);
// die Anmeldeseite bleibt neutral, anon darf nichts abfragen. Ändern nur Host und Administratoren (Server prüft verbindlich: 200 KB,
// echte PNG-/JPEG-Signatur; Audit ohne Bildtext), lesen alle Mitglieder.
import { useRef, useState } from 'react';
import { LuImage, LuPalette, LuTrash2, LuUpload } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { cloudEnabled } from '../lib/db/env';
import { dbMessage } from '../lib/db/client';
import { saveBrandingCloud, type BrandingChange } from '../lib/db/branding';
import { EMPTY_BRANDING, logoSrc, type LogoMime } from '../lib/brandingLogic';
import { prepareLogo } from '../lib/brandingImage';
import { Btn, Card, Notice } from '../components/ui';
import { Logo } from '../components/Logo';
import { toast } from '../lib/toast';
import { fmtDateTime } from '../lib/util';

interface Draft { mime: LogoMime; data: string; bytes: number; width: number; height: number }
const kb = (n: number) => `${(n / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} KB`;

export function BrandingTab() {
  const perm = usePerm();
  const b = useStore((s) => s.branding) ?? EMPTY_BRANDING;
  const company = useStore((s) => s.company);
  const edit = perm.editSettings && cloudEnabled;
  const [logo, setLogo] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const shownLogo = logo ? `data:${logo.mime};base64,${logo.data}` : logoSrc(b);
  const dirty = !!logo;

  const pick = async (f: File | undefined) => {
    setErr('');
    if (!f) return;
    try { setLogo(await prepareLogo(f)); } catch (e) { setLogo(null); setErr((e as Error).message); }
    if (file.current) file.current.value = '';
  };
  const save = async (change: BrandingChange, ok: string) => {
    setBusy(true); setErr('');
    try { await saveBrandingCloud(change); setLogo(null); toast(ok); }
    catch (e) { setErr(dbMessage(e)); }
    setBusy(false);
  };
  const saveAll = () => {
    const c: BrandingChange = {};
    if (logo) c.logo = { mime: logo.mime, data: logo.data };
    void save(c, 'Erscheinungsbild gespeichert – gilt nach der Anmeldung für alle Personen der Firma.');
  };

  return (
    <div className="space-y-4" data-testid="branding-tab">
      <Card title="Erscheinungsbild" icon={<LuPalette />}>
        <p className="mb-3 text-sm text-slate-600">Das Firmenlogo erscheint zusammen mit dem Firmennamen erst nach der Anmeldung (Kopfzeile, Navigation, Ausdrucke und PDF). Farben und Marke von ALL I CAN sind für alle Firmen gleich. Die Anmeldeseite und die Gäste-Seiten bleiben neutral. Der Firmenname kommt aus den Firmendaten.</p>
        {!cloudEnabled && <Notice kind="info">Lokaler Prototyp-Modus: Das Erscheinungsbild lässt sich nur mit Datenbank (Supabase) einstellen.</Notice>}
        {cloudEnabled && !perm.editSettings && <Notice kind="info">Nur lesen – das Erscheinungsbild ändern Host und Administratoren.</Notice>}
        {err && <Notice kind="err"><span role="alert" data-testid="branding-error">{err}</span></Notice>}
        <div className="mt-3 grid gap-6 lg:grid-cols-2">
          <div className="space-y-5">
            <fieldset>
              <legend className="text-sm font-semibold text-slate-900">Firmenlogo</legend>
              <p className="mt-1 text-xs text-slate-600">PNG oder JPEG, höchstens 200 KB. Das Bild wird auf höchstens 512 Bildpunkte verkleinert, Metadaten (Ort, Kamera) fallen dabei weg. Transparente PNG sind möglich.</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input ref={file} type="file" accept="image/png,image/jpeg" className="sr-only" id="branding-file" data-testid="branding-file" disabled={!edit || busy} onChange={(e) => void pick(e.target.files?.[0])} />
                <label htmlFor="branding-file" className={`inline-flex min-h-12 items-center gap-2 rounded-md bg-brand-600 px-4 py-2.5 xl:min-h-10 text-sm font-semibold text-white ${!edit || busy ? 'pointer-events-none opacity-50' : 'cursor-pointer hover:bg-brand-700'}`}><LuUpload /> Logo wählen</label>
                <Btn small variant="secondary" icon={<LuTrash2 />} disabled={!edit || busy || !b.logo} onClick={() => void save({ logo: null }, 'Logo entfernt.')} data-testid="branding-logo-remove">Logo entfernen</Btn>
              </div>
              {logo && <p className="mt-2 text-xs font-semibold text-amber-800" data-testid="branding-draft">Neues Logo bereit: {logo.width} × {logo.height} Bildpunkte, {kb(logo.bytes)} – wird erst mit „Speichern“ übernommen.</p>}
              {!logo && b.logo && <p className="mt-2 text-xs text-slate-600" data-testid="branding-current">Aktuell: {b.logoMime === 'image/png' ? 'PNG' : 'JPEG'}, {kb(b.logoBytes ?? 0)}{b.updatedBy ? `, gesetzt von ${b.updatedBy}` : ''}{b.updatedAt ? ` am ${fmtDateTime(b.updatedAt)}` : ''}.</p>}
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <Btn disabled={!edit || busy || !dirty} onClick={saveAll} data-testid="branding-save">Speichern</Btn>
              <Btn variant="secondary" disabled={busy || !logo} onClick={() => { setLogo(null); setErr(''); }} data-testid="branding-discard">Verwerfen</Btn>
            </div>
          </div>
          <div className="space-y-3" aria-label="Vorschau" data-testid="branding-preview">
            <div className="text-sm font-semibold text-slate-900">Vorschau</div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center gap-3">
                {shownLogo ? <img src={shownLogo} alt="Logo-Vorschau" style={{ height: 40, maxWidth: 128 }} className="object-contain" data-testid="branding-preview-logo" /> : <Logo size={40} sub={null} />}
                <div className="min-w-0 leading-tight"><div className="truncate text-[15px] font-extrabold text-slate-900">{company?.name || 'Muster Fertigung GmbH'}</div><div className="text-[10.5px] text-slate-500">ALL I CAN · QM &amp; QS Suite</div></div>
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4" aria-label="Vorschau Ausdruck">
              <div className="mb-2 flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b-[3px] pb-2" style={{ borderColor: '#18181b' }}>
                <div className="flex min-w-0 items-center gap-2">{shownLogo ? <img src={shownLogo} alt="" style={{ height: 32, maxWidth: 100 }} className="object-contain" /> : <Logo size={32} sub={null} />}<span className="text-[10px] font-semibold text-slate-700">{company?.name || 'Muster Fertigung GmbH'}</span></div>
                <div className="min-w-0 text-right"><div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Dokument</div><div className="text-[14px] font-extrabold text-slate-900">Arbeitsanweisung</div></div>
              </div>
              <div className="grid grid-cols-2 gap-px text-[10px]"><span className="bg-slate-800 px-2 py-1 font-semibold text-white">Dokument-Nr.</span><span className="border border-slate-300 px-2 py-1">AA-2026-001</span></div>
              <p className="mt-2 text-[10px] text-slate-500">So erscheinen Logo und Firmenname im Kopf von Ausdrucken und PDF.</p>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500"><LuImage /> Ohne Logo erscheint die Marke von ALL I CAN.</div>
          </div>
        </div>
      </Card>
    </div>
  );
}
