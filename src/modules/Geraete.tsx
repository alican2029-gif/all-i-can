// Tablets & PIN (AP 5h, nur mit Supabase)
//   · DevicesTab (Verwaltung → „Tablets & PIN“, Host/Administrator): Tablets anlegen, Koppel-Code mit QR-Code, Einsatzort,
//     deaktivieren (mit Grund) bzw. wieder aktivieren. Tablets sind eigene Gerätekonten; Werker melden sich daran mit
//     Personalnummer + PIN an. Gelöscht wird nichts.
//   · PinCard (Mitarbeiter-Akte in „Schulungen“): Status der PIN, Start-PIN vergeben (einmalige Anzeige), entsperren.
import { useCallback, useEffect, useState } from 'react';
import { LuCheck, LuKeyRound, LuLockOpen, LuPencil, LuPlus, LuPower, LuQrCode, LuRefreshCw, LuTabletSmartphone, LuX } from 'react-icons/lu';
import type { Employee } from '../types';
import { Btn, Card, Dialog, Empty, Notice, SelectField, TextField } from '../components/ui';
import { appUrl, cloudEnabled } from '../lib/db/env';
import { api, cloudState } from '../lib/db/cloudAuth';
import { issuePin, listDevices, newDeviceCode, pinStatus, setDeviceActive, unlockPin, updateDevice, type DeviceRow, type PairCode, type PinStatus } from '../lib/db/worker';
import { useStore } from '../lib/store';
import { activeItems } from '../lib/picklists';
import { usePerm } from '../lib/perm';
import { makeQr, qrPath } from '../lib/qr';
import { toast } from '../lib/toast';
import { cx, fmtDateTime } from '../lib/util';

type Scope = DeviceRow['scope'];
const SCOPE_LABEL: Record<Scope, string> = { arbeitsplatz: 'Arbeitsplatz', bereich: 'Shopfloor-Bereich', frei: 'frei (Werker wählt den Arbeitsplatz)' };

// =====================================================================================================
export function DevicesTab() {
  const orgId = cloudState().orgId;
  const [rows, setRows] = useState<DeviceRow[] | null>(null);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState<DeviceRow | 'new' | null>(null);
  const [code, setCode] = useState<{ name: string } & PairCode | null>(null);
  const [off, setOff] = useState<DeviceRow | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const load = useCallback(async () => { if (!orgId) return; try { setRows(await listDevices(orgId)); setErr(''); } catch (e) { setErr((e as Error).message); } }, [orgId]);
  useEffect(() => { void load(); }, [load]);
  if (!cloudEnabled) return <Card title="Tablets & PIN" icon={<LuTabletSmartphone />}><Notice kind="info">Tablets mit PIN-Anmeldung gibt es nur mit der Datenbank (Supabase) – im lokalen Prototyp meldet sich jede Person mit ihrem Konto an.</Notice></Card>;
  const list = (rows ?? []).filter((d) => showInactive || d.active);
  const newCode = async (d: DeviceRow) => { try { setCode({ name: d.name, ...(await newDeviceCode(d.id)) }); void load(); } catch (e) { toast((e as Error).message, 'warn'); } };
  return (
    <>
      <Card title="Tablets am Shopfloor" icon={<LuTabletSmartphone />} right={<Btn small icon={<LuPlus />} onClick={() => setEdit('new')} data-testid="device-new">Tablet anlegen</Btn>}>
        <p className="mb-3 text-sm text-slate-600">Ein Tablet hat ein eigenes Gerätekonto. Ohne angemeldeten Werker zeigt es Prüfkarten und Anleitungen nur an; speichern und bestätigen geht erst nach der Anmeldung mit <b>Personalnummer + PIN</b>. Im Audit-Trail steht dann „Werker · Tablet“.</p>
        <label className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-600"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Deaktivierte zeigen</label>
        {err && <Notice kind="err">{err}</Notice>}
        {rows === null ? <Empty>Lade …</Empty> : !list.length ? <Empty>Noch kein Tablet angelegt.</Empty> : (
          <ul className="space-y-2" data-testid="device-list">
            {list.map((d) => (
              <li key={d.id} data-device={d.name} className={cx('flex flex-wrap items-center gap-3 rounded-2xl border p-3', d.active ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-70')}>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-white"><LuTabletSmartphone aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-slate-900">{d.name}{!d.active && <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-xs text-slate-700">deaktiviert</span>}</p>
                  <p className="text-xs text-slate-600">{d.scope === 'frei' ? SCOPE_LABEL.frei : `${SCOPE_LABEL[d.scope]}: ${d.place_name}`} · {d.paired_at ? `gekoppelt ${fmtDateTime(d.paired_at)}` : <b className="text-amber-700">noch nicht gekoppelt</b>}{d.last_seen_at ? ` · zuletzt aktiv ${fmtDateTime(d.last_seen_at)}` : ''}{d.pair_expires_at && new Date(d.pair_expires_at) > new Date() ? ' · Code offen' : ''}</p>
                </div>
                {d.active && <>
                  <Btn small variant="soft" icon={<LuQrCode />} onClick={() => void newCode(d)} data-testid="device-code">{d.paired_at ? 'Neu koppeln' : 'Koppel-Code'}</Btn>
                  <Btn small variant="secondary" icon={<LuPencil />} onClick={() => setEdit(d)}>Ändern</Btn>
                  <Btn small variant="secondary" icon={<LuPower />} onClick={() => setOff(d)} data-testid="device-off">Deaktivieren</Btn>
                </>}
                {!d.active && <Btn small variant="soft" icon={<LuPower />} onClick={async () => { try { await setDeviceActive(d.id, true); toast('Tablet wieder aktiv.'); void load(); } catch (e) { toast((e as Error).message, 'warn'); } }}>Aktivieren</Btn>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <PinRulesCard />
      {edit && <DeviceDialog d={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onCode={(c) => { setCode(c); void load(); }} onSaved={() => void load()} />}
      {code && <CodeDialog c={code} onClose={() => setCode(null)} />}
      {off && <OffDialog d={off} onClose={() => setOff(null)} onDone={() => void load()} />}
    </>
  );
}

function DeviceDialog({ d, onClose, onCode, onSaved }: { d: DeviceRow | null; onClose: () => void; onCode: (c: { name: string } & PairCode) => void; onSaved: () => void }) {
  const s = useStore((x) => x);
  const [name, setName] = useState(d?.name ?? '');
  const [scope, setScope] = useState<Scope>(d?.scope ?? 'arbeitsplatz');
  const [wp, setWp] = useState(d?.workplace_id ?? '');
  const [area, setArea] = useState(d?.area_key ?? '');
  const [busy, setBusy] = useState(false);
  const workplaces = (s.workplaces ?? []).filter((w) => w.active);
  const areas = activeItems('sfmBereiche', s);
  const ok = name.trim().length >= 2 && (scope === 'frei' || (scope === 'arbeitsplatz' ? !!wp : !!area));
  const save = async () => {
    setBusy(true);
    try {
      if (d) { await updateDevice(d.id, name.trim(), scope, scope === 'arbeitsplatz' ? wp : null, scope === 'bereich' ? area : null); toast('Tablet gespeichert.'); onSaved(); onClose(); }
      else {
        const r = await api<PairCode>('/api/devices', { orgId: cloudState().orgId, name: name.trim(), scope, workplaceId: scope === 'arbeitsplatz' ? wp : null, areaKey: scope === 'bereich' ? area : null });
        onClose(); onCode({ name: name.trim(), ...r });
      }
    } catch (e) { toast((e as Error).message, 'warn'); }
    setBusy(false);
  };
  return (
    <Dialog label={d ? 'Tablet ändern' : 'Tablet anlegen'} onClose={onClose}>
      <h2 className="text-lg font-bold">{d ? 'Tablet ändern' : 'Tablet anlegen'}</h2>
      <div className="mt-3 space-y-3" data-testid="device-form">
        <TextField label="Name (z. B. „Tablet Stanzpresse P3“)" value={name} onChange={setName} required />
        <SelectField label="Einsatzort" value={scope} onChange={(v) => setScope(v as Scope)} options={(['arbeitsplatz', 'bereich', 'frei'] as Scope[]).map((k) => ({ value: k, label: SCOPE_LABEL[k] }))} />
        {scope === 'arbeitsplatz' && <SelectField label="Arbeitsplatz (aus den Prüfkarten-Stammdaten)" value={wp} onChange={setWp} options={workplaces.map((w) => ({ value: w.id, label: `${w.name} (${w.team})` }))} hint={workplaces.length ? undefined : 'Noch keine Arbeitsplätze – diese entstehen unter Dokumente → Prüfkarten.'} />}
        {scope === 'bereich' && <SelectField label="Shopfloor-Bereich" value={area} onChange={setArea} options={areas.map((a) => ({ value: a.id, label: a.label }))} />}
        <p className="text-xs text-slate-500">Das Tablet startet nach dem Koppeln direkt in der Werker-Ansicht dieses Ortes.</p>
      </div>
      <div className="mt-4 flex justify-end gap-2"><Btn variant="secondary" onClick={onClose}>Abbrechen</Btn><Btn icon={<LuCheck />} disabled={!ok || busy} onClick={() => void save()} data-testid="device-save">{d ? 'Speichern' : 'Anlegen und Code zeigen'}</Btn></div>
    </Dialog>
  );
}

function CodeDialog({ c, onClose }: { c: { name: string } & PairCode; onClose: () => void }) {
  const link = `${appUrl()}#/geraet/koppeln?c=${encodeURIComponent(c.code)}`;
  const q = makeQr(link, 'M');
  const n = q.size + 4;
  return (
    <Dialog label="Koppel-Code" onClose={onClose}>
      <h2 className="text-lg font-bold">Tablet „{c.name}“ koppeln</h2>
      <p className="mt-1 text-sm text-slate-600">Am Tablet den QR-Code scannen oder die App öffnen und unter <b>#/geraet/koppeln</b> den Code eingeben. Gültig bis {fmtDateTime(c.expires_at)} – nur einmal verwendbar und danach nicht mehr anzeigbar.</p>
      <div className="mt-4 flex flex-wrap items-center gap-5">
        <svg viewBox={`0 0 ${n} ${n}`} width={180} height={180} role="img" aria-label="QR-Code zum Koppeln" data-testid="device-qr"><rect width={n} height={n} fill="#fff" /><path d={qrPath(q, 2)} fill="#000" /></svg>
        <p className="font-mono text-4xl font-black tracking-[0.2em] text-slate-900" data-testid="device-pair-code">{c.code}</p>
      </div>
      <div className="mt-4 flex justify-end"><Btn onClick={onClose} icon={<LuX />}>Schließen</Btn></div>
    </Dialog>
  );
}

function OffDialog({ d, onClose, onDone }: { d: DeviceRow; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog label="Tablet deaktivieren" onClose={onClose}>
      <h2 className="text-lg font-bold">Tablet „{d.name}“ deaktivieren</h2>
      <p className="mt-1 text-sm text-slate-600">Das Tablet verliert sofort den Zugriff; eine laufende Werker-Sitzung endet. Nichts wird gelöscht – du kannst es später wieder aktivieren und neu koppeln.</p>
      <div className="mt-3"><TextField label="Grund (z. B. „Tablet defekt“, „verloren“)" value={reason} onChange={setReason} required /></div>
      <div className="mt-4 flex justify-end gap-2"><Btn variant="secondary" onClick={onClose}>Abbrechen</Btn>
        <Btn variant="warn" disabled={reason.trim().length < 5 || busy} onClick={async () => { setBusy(true); try { await setDeviceActive(d.id, false, reason.trim()); toast('Tablet deaktiviert.'); onDone(); onClose(); } catch (e) { toast((e as Error).message, 'warn'); } setBusy(false); }} data-testid="device-off-confirm">Deaktivieren</Btn></div>
    </Dialog>
  );
}

function PinRulesCard() {
  const sec = useStore((s) => s.security);
  return (
    <Card title="Regeln für PIN und Werker-Sitzung" icon={<LuKeyRound />}>
      <ul className="grid gap-1 text-sm text-slate-700 sm:grid-cols-2">
        <li>PIN-Länge: <b>{sec.pinLen ?? 6} Ziffern</b></li>
        <li>Sperre nach <b>{sec.pinMaxFailed ?? 5} Fehlversuchen</b> für <b>{sec.pinLockMin ?? 15} Minuten</b></li>
        <li>Abmelden nach <b>{sec.workerIdleMin ?? 10} Minuten</b> ohne Bedienung</li>
        <li>Höchstdauer einer Werker-Sitzung: <b>{sec.workerMaxH ?? 12} Stunden</b></li>
      </ul>
      <p className="mt-2 text-xs text-slate-500">Ändern: Verwaltung → Sicherheit (nur Host). Start-PINs vergibt die QM-Leitung in „Schulungen“ bei der Person (Mitarbeiter-Akte); bei der ersten Anmeldung legt der Werker eine eigene PIN fest. Je Tablet gilt zusätzlich: nach 10 Fehlversuchen in 10 Minuten 5 Minuten Pause.</p>
    </Card>
  );
}

// =====================================================================================================
/** PIN einer/eines Mitarbeitenden in der Akte (Status ab Bearbeiter; vergeben/entsperren ab Bearbeiten & Freigeben) */
export function PinCard({ e }: { e: Employee }) {
  const perm = usePerm();
  const orgId = cloudState().orgId;
  const [st, setSt] = useState<PinStatus | null | undefined>(undefined);
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canSee = cloudEnabled && !!orgId && (perm.role === 'bearbeiter' || perm.role === 'leitung');
  const canSet = canSee && (perm.level === 'freigabe' || perm.level === 'admin' || perm.level === 'host');
  const load = useCallback(async () => { if (!canSee || !orgId) return; try { setSt((await pinStatus(orgId)).get(e.id) ?? null); } catch { setSt(null); } }, [canSee, orgId, e.id]);
  useEffect(() => { void load(); }, [load]);
  if (!canSee || !e.active) return null;
  const locked = !!st?.locked_until;
  const issue = async () => { setBusy(true); try { setShown(await issuePin(e.id)); void load(); } catch (x) { toast((x as Error).message, 'warn'); } setBusy(false); };
  return (
    <section aria-label="PIN am Tablet" data-testid="pin-card" className="rounded-2xl border border-slate-200 p-4">
      <h3 className="flex items-center gap-2 text-base font-bold text-slate-900"><LuKeyRound /> PIN-Anmeldung am Tablet</h3>
      {st === undefined ? <p className="mt-1 text-sm text-slate-500">Lade …</p> : (
        <p className="mt-1 text-sm text-slate-700" data-testid="pin-state">
          {!e.personalNr.trim() ? 'Ohne Personalnummer ist keine PIN-Anmeldung möglich.'
            : !st ? 'Noch keine PIN vergeben.'
            : locked ? <b className="text-red-700">Gesperrt bis {fmtDateTime(st.locked_until!)} (zu viele Fehlversuche)</b>
            : st.must_change ? <>Start-PIN vergeben am {fmtDateTime(st.set_at)} von {st.set_by} – <b>noch nicht selbst geändert</b></>
            : <>Eigene PIN aktiv (geändert {fmtDateTime(st.changed_at ?? st.set_at)}){st.failed ? ` · ${st.failed} Fehlversuch(e)` : ''}</>}
        </p>
      )}
      {shown && (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3" role="status" data-testid="pin-shown">
          <p className="text-sm font-semibold text-amber-900">Start-PIN für {e.firstName} {e.lastName} – nur jetzt sichtbar, bitte persönlich weitergeben:</p>
          <p className="mt-1 font-mono text-3xl font-black tracking-[0.3em] text-slate-900" data-testid="pin-value">{shown}</p>
          <p className="mt-1 text-xs text-amber-900">Bei der ersten Anmeldung am Tablet muss eine eigene PIN festgelegt werden.</p>
          <Btn small className="mt-2" variant="soft" onClick={() => setShown(null)}>Verstanden, ausblenden</Btn>
        </div>
      )}
      {canSet && e.personalNr.trim() && !shown && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn small icon={st ? <LuRefreshCw /> : <LuPlus />} disabled={busy} onClick={() => void issue()} data-testid="pin-issue">{st ? 'PIN zurücksetzen (neue Start-PIN)' : 'Start-PIN vergeben'}</Btn>
          {locked && <Btn small variant="soft" icon={<LuLockOpen />} disabled={busy} onClick={async () => { setBusy(true); try { await unlockPin(e.id); toast('PIN entsperrt.'); void load(); } catch (x) { toast((x as Error).message, 'warn'); } setBusy(false); }} data-testid="pin-unlock">Entsperren</Btn>}
        </div>
      )}
      {!canSet && <p className="mt-2 text-xs text-slate-500">PINs vergeben und entsperren: QM-Leitung (Bearbeiten &amp; Freigeben), Administration, Host.</p>}
    </section>
  );
}
