// Verwaltung → Benachrichtigungen (AP 5j): Erinnerungsfrist für nicht übernommene Schichtübergaben je Firma, Empfänger, Mail ja/nein,
// Anleitung für den n8n-Ablauf (eigener SMTP). Ändern ab Administrator; gespeichert in org_settings.notify bzw. lokal im Store.
import { useState } from 'react';
import { LuBell, LuMail, LuRefreshCw, LuSave } from 'react-icons/lu';
import { LEVEL_LABEL } from '../types';
import { useCurrentUser, fullName } from '../lib/auth';
import { fmtRemind, handoverRecipients, notifyOf } from '../lib/notifyLogic';
import { actN } from '../lib/notifyStore';
import { useStore } from '../lib/store';
import { toast } from '../lib/toast';
import { cloudEnabled } from '../lib/db/env';
import { backendOf } from '../lib/db/adapter';
import { Btn, Card, Notice } from '../components/ui';

const MINUTES = [15, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720];

export function NotifyTab() {
  const me = useCurrentUser();
  const saved = notifyOf(useStore((s) => s.notify));
  const users = useStore((s) => s.users);
  const [p, setP] = useState(saved);
  const [busy, setBusy] = useState(false);
  const admin = me?.level === 'host' || me?.level === 'admin';
  const people = users.filter((u) => u.active && (u.kind ?? 'person') === 'person' && (!u.areas || u.areas.includes('uebergabe')))
    .sort((a, b) => a.lastName.localeCompare(b.lastName, 'de'));
  const to = handoverRecipients(users.map((u) => ({ id: u.id, level: u.level, active: u.active, kind: u.kind, areas: u.areas })), p);
  const dirty = JSON.stringify(p) !== JSON.stringify(saved);
  const server = cloudEnabled && backendOf('benachrichtigungen') === 'supabase';
  const save = async () => { setBusy(true); const r = await actN.saveSettings(p); setBusy(false); toast(r.msg, r.ok ? 'ok' : 'err'); };
  const toggle = (id: string) => setP({ ...p, handoverTo: p.handoverTo.includes(id) ? p.handoverTo.filter((x) => x !== id) : [...p.handoverTo, id] });
  const url = `${(process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/+$/, '') || 'https://<eure-app>'}/api/notify`;
  return (
    <>
      <Card title="Erinnerung bei offener Übernahme" icon={<LuBell />} right={admin && <Btn small icon={<LuSave />} disabled={!dirty || busy} onClick={save} data-testid="notify-save">Speichern</Btn>}>
        {!admin && <Notice kind="info">Einstellen dürfen Host und Administratoren.</Notice>}
        <div className="grid gap-4 md:grid-cols-2">
          <label className="block text-sm font-semibold text-slate-700">Erinnern, wenn eine Übergabe nicht übernommen wurde nach
            <select value={p.handoverRemindMin} disabled={!admin} onChange={(e) => setP({ ...p, handoverRemindMin: Number(e.target.value) })} data-testid="notify-min"
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal">
              {MINUTES.map((m) => <option key={m} value={m}>{fmtRemind(m)}{m === 120 ? ' (Standard)' : ''}</option>)}
            </select>
            <span className="mt-1 block text-xs font-normal text-slate-500">Gezählt ab der Übergabe. Wird die Übergabe übernommen, ist die Erinnerung erledigt (eine noch nicht verschickte Mail entfällt). Übergaben älter als 7 Tage erinnern nicht mehr.</span>
          </label>
          <label className="flex items-start gap-2 pt-6 text-sm text-slate-700">
            <input type="checkbox" checked={p.mail} disabled={!admin} onChange={(e) => setP({ ...p, mail: e.target.checked })} className="mt-0.5" data-testid="notify-mail" />
            <span><b>Zusätzlich per Mail</b> (über n8n mit eurem eigenen SMTP-Server). In der App erscheint die Erinnerung immer an der Glocke.</span>
          </label>
        </div>
        <div className="mt-4">
          <div className="text-sm font-semibold text-slate-700">Empfänger (Schichtführung / zuständige Personen)</div>
          <p className="text-xs text-slate-500">Keine Auswahl = alle aktiven Personen ab „{LEVEL_LABEL.freigabe}“, die die Schichtübergabe öffnen dürfen. Tablets erhalten nie Benachrichtigungen.</p>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3" data-testid="notify-people">
            {people.map((u) => (
              <li key={u.id}><label className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm">
                <input type="checkbox" disabled={!admin} checked={p.handoverTo.includes(u.id)} onChange={() => toggle(u.id)} />
                <span className="min-w-0 flex-1 truncate">{fullName(u)}</span><span className="text-[11px] text-slate-500">{LEVEL_LABEL[u.level]}</span>
              </label></li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-600" data-testid="notify-to">Benachrichtigt werden: <b>{to.length ? users.filter((u) => to.includes(u.id)).map(fullName).join(', ') : 'niemand – bitte Empfänger auswählen'}</b></p>
        </div>
        <div className="mt-3"><Btn small variant="secondary" icon={<LuRefreshCw />} onClick={async () => { await actN.check(); toast('Fällige Erinnerungen geprüft.'); }}>Jetzt prüfen</Btn></div>
      </Card>

      <Card title="Mail über n8n (eigener SMTP)" icon={<LuMail />}>
        {!server ? <Notice kind="info">Mails verschickt der Server-Lauf aus der Datenbank – erst mit Supabase (Bereiche „uebergabe“ und „benachrichtigungen“ auf supabase). Im Prototyp gibt es nur die Glocke.</Notice> : (
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
            <li>In <code>.env.local</code> des App-Servers ein langes Zufallswort als <code>CRON_SECRET</code> eintragen (mind. 24 Zeichen, z. B. <code>openssl rand -hex 32</code>) – <code>SUPABASE_URL</code> und <code>SUPABASE_SERVICE_ROLE_KEY</code> sind schon gesetzt.</li>
            <li>In n8n den Ablauf <code>n8n/ALL-I-CAN_Benachrichtigungen_n8n.json</code> importieren.</li>
            <li>Zugangsdaten in n8n anlegen: „Header Auth“ mit Name <code>Authorization</code> und Wert <code>Bearer &lt;CRON_SECRET&gt;</code>, dazu euren SMTP-Server („SMTP“-Zugang, Absender z. B. <code>qm@eure-firma.at</code>).</li>
            <li>In n8n die Variable <code>ALLICAN_URL</code> auf die Adresse der App setzen. Aufgerufen wird <code>{url}</code> – alle 15 Minuten: Erinnerungen anlegen, offene Mails holen, verschicken, Ergebnis zurückmelden.</li>
            <li>Ablauf aktivieren. Fehlversuche wiederholt n8n beim nächsten Lauf (nach 5 Fehlern: „Mail fehlgeschlagen“ an der Glocke).</li>
          </ol>
        )}
        <p className="mt-2 text-xs text-slate-500">Keine weiteren Cloud-Dienste: kein SMS-Versand, keine externen Mail-Anbieter. API-Schlüssel und SMTP-Zugang liegen nur auf dem Server bzw. in n8n.</p>
      </Card>
    </>
  );
}
