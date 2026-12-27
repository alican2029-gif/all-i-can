// Betreiber-Seite (AP 1b, #/betreiber): neue Firma anlegen und erste Host-Person einladen, Firmen im Überblick.
// Nur für Benutzer-IDs in OPERATOR_USER_IDS – das prüft die Server-Route; diese Seite zeigt sonst nur einen Hinweis.
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { LuArrowLeft, LuBuilding2, LuCheck, LuLoaderCircle, LuRefreshCw, LuServerCog } from 'react-icons/lu';
import { INDUSTRY_TEMPLATES, type IndustryKey } from '../lib/industryTemplates';
import { api, cloudState, operatorOrgs, operatorSetOrgStatus, refreshOrgs, signOut, type OperatorOrg } from '../lib/db/cloudAuth';
import { reasonError } from '../lib/deactivationLogic';
import { DEMO_NAME_BASE, createSlugKeeper, demoFormError, demoName, hostNamesFromEmail } from '../lib/demoOrgLogic';
import { demoPayload, orgSetupPayload } from '../lib/db/orgSetup';
import { appUrl } from '../lib/db/env';
import { go } from '../lib/router';
import { cx, fmtDateTime } from '../lib/util';
import { Btn, Card, Empty, Notice, SelectField, TextField } from '../components/ui';
import { LogoMark, Wordmark } from '../components/Logo';

const slugify = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
const TIMEZONES = ['Europe/Vienna', 'Europe/Berlin', 'Europe/Zurich', 'Europe/Rome', 'Europe/Prague', 'Europe/Budapest', 'Europe/Warsaw', 'Europe/Istanbul', 'Europe/London'];
const SLUG_RE = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/;
const MAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function Page({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#f5f5f7]">
      <header className="flex items-center gap-3 border-b border-black/5 bg-white/80 px-5 py-3"><LogoMark size={30} /><Wordmark className="text-base" /><span className="ml-2 rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-bold text-orange-800">Betreiber</span>
        <span className="flex-1" /><span className="hidden text-xs text-slate-500 sm:inline">{cloudState().email}</span>
        <Btn small variant="secondary" icon={<LuArrowLeft />} onClick={async () => { await refreshOrgs().catch(() => undefined); go('/start'); }}>Zur App</Btn><Btn small variant="secondary" onClick={() => void signOut()}>Abmelden</Btn></header>
      <main className="mx-auto max-w-5xl space-y-4 px-4 py-6">{children}</main>
    </div>
  );
}

export function BetreiberPage() {
  const [orgs, setOrgs] = useState<OperatorOrg[] | null>(null);
  const [denied, setDenied] = useState('');
  const [openOrg, setOpenOrg] = useState<string | null>(null);
  const load = () => operatorOrgs().then((r) => { setOrgs(r.orgs); setDenied(''); }).catch((e: Error) => setDenied(e.message));
  useEffect(() => { void load(); }, []);
  if (denied) return <Page><Notice kind="warn">{denied}</Notice><p className="text-sm text-slate-600">Deine Benutzer-ID: <code className="rounded bg-white px-1.5">{cloudState().userId}</code> – sie gehört in <code>OPERATOR_USER_IDS</code> in <code>.env.local</code> (danach Server neu starten).</p></Page>;
  return (
    <Page>
      <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Firmen verwalten</h1>
      <DemoOrg orgs={orgs ?? []} onDone={load} />
      <NewOrg onDone={load} />
      <Card title="Firmen" icon={<LuBuilding2 />} right={<Btn small variant="secondary" icon={<LuRefreshCw />} onClick={() => void load()}>Aktualisieren</Btn>}>
        {orgs === null ? <p className="flex items-center gap-2 text-sm text-slate-500"><LuLoaderCircle className="animate-spin" /> Lädt …</p> : !orgs.length ? <Empty>Noch keine Firma angelegt.</Empty> : (
          <table className="w-full text-left text-sm" data-testid="operator-orgs">
            <thead><tr className="border-b text-[11px] uppercase text-slate-500"><th className="py-1.5 pr-2">Firma</th><th className="pr-2">Kürzel</th><th className="pr-2">Host</th><th className="pr-2">Mitglieder</th><th className="pr-2">Branche</th><th className="pr-2">Einrichtung</th><th>Status</th></tr></thead>
            <tbody>{orgs.map((o) => (
              <Fragment key={o.id}>
              <tr className={cx('border-b border-slate-100', !o.active && 'text-slate-400')} data-testid={`org-row-${o.slug}`}>
                <td className="py-1.5 pr-2 font-semibold">{o.name}{!o.active && ' (deaktiviert)'}</td><td className="pr-2 font-mono text-xs">{o.slug}</td><td className="pr-2">{o.host}</td><td className="pr-2">{o.members}</td>
                <td className="pr-2">{INDUSTRY_TEMPLATES.find((t) => t.key === o.industry)?.label ?? '–'}{o.demoData ? ' · Demo' : ''}</td>
                <td className="text-xs">{o.setupAt ? <span className="text-emerald-700">✓ {fmtDateTime(o.setupAt)}</span> : <span className="font-semibold text-amber-700">unvollständig – mit gleichem Kürzel erneut anlegen</span>}</td>
                <td className="py-1 text-xs"><Btn small variant="secondary" onClick={() => setOpenOrg(openOrg === o.id ? null : o.id)} data-testid={`org-status-${o.slug}`}>{o.active ? 'Deaktivieren …' : 'Reaktivieren …'}</Btn></td>
              </tr>
              {openOrg === o.id && <tr><td colSpan={7} className="pb-3"><OrgStatusForm org={o} onDone={() => { setOpenOrg(null); void load(); }} /></td></tr>}
              </Fragment>
            ))}</tbody>
          </table>
        )}
      </Card>
    </Page>
  );
}

function NewOrg({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ name: '', slug: '', siteName: 'Hauptstandort', timezone: 'Europe/Vienna', industry: 'metall' as IndustryKey, email: '', firstName: '', lastName: '', demo: false });
  const [slugTouched, setSlugTouched] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v, ...(k === 'name' && !slugTouched ? { slug: slugify(String(v)) } : {}) }));
  const errs = { name: !f.name.trim() && 'Pflicht', slug: !SLUG_RE.test(f.slug) && 'Kleinbuchstaben, Ziffern, Bindestrich', email: !MAIL_RE.test(f.email.trim()) && 'E-Mail ungültig', host: (!f.firstName.trim() || !f.lastName.trim()) && 'Vor- und Nachname' };
  const submit = async () => {
    setTried(true); setMsg(null);
    if (Object.values(errs).some(Boolean)) return;
    setBusy(true);
    try {
      const r = await api<{ host: 'invited' | 'added' }>('/api/operator/orgs', {
        name: f.name.trim(), slug: f.slug, siteName: f.siteName.trim(), timezone: f.timezone, industry: f.industry, demo: f.demo, redirectTo: appUrl(),
        host: { email: f.email.trim(), firstName: f.firstName.trim(), lastName: f.lastName.trim() },
        setup: orgSetupPayload(f.industry), ...(f.demo ? { demoData: demoPayload() } : {}),
      });
      setMsg({ kind: 'ok', text: `${f.name.trim()} ist eingerichtet. ${r.host === 'invited' ? `Einladung an ${f.email.trim()} verschickt – der Link gilt 24 Stunden.` : `${f.firstName.trim()} ${f.lastName.trim()} hat schon ein Konto und ist jetzt Host.`}` });
      setF((x) => ({ ...x, name: '', slug: '', email: '', firstName: '', lastName: '' })); setSlugTouched(false); setTried(false);
      onDone();
    } catch (e) { setMsg({ kind: 'err', text: (e as Error).message }); onDone(); }
    setBusy(false);
  };
  return (
    <Card title="Neue Firma anlegen" icon={<LuServerCog />}>
      <div className="grid gap-3 sm:grid-cols-3" data-testid="new-org">
        <TextField label="Firmenname" required value={f.name} onChange={(v) => set('name', v)} error={tried && errs.name} placeholder="z. B. Muster Fertigung GmbH" />
        <TextField label="Kürzel (fest)" required value={f.slug} onChange={(v) => { setSlugTouched(true); set('slug', v.toLowerCase()); }} error={tried && errs.slug} hint="eindeutig, später nicht änderbar" />
        <TextField label="Hauptstandort" value={f.siteName} onChange={(v) => set('siteName', v)} />
        <SelectField label="Branche (Auswahllisten & Schichten)" value={f.industry} options={INDUSTRY_TEMPLATES.map((t) => ({ value: t.key, label: t.label }))} onChange={(v) => set('industry', v as IndustryKey)} />
        <SelectField label="Zeitzone" value={f.timezone} options={TIMEZONES.map((t) => ({ value: t, label: t }))} onChange={(v) => set('timezone', v)} />
        <label className="flex items-end gap-2 pb-2 text-sm font-semibold text-slate-700"><input type="checkbox" checked={f.demo} onChange={(e) => set('demo', e.target.checked)} data-testid="org-demo" /> Demo-Daten (Muster Fertigung GmbH)</label>
      </div>
      <h3 className="mb-2 mt-4 text-sm font-bold text-slate-800">Erste Host-Person</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="E-Mail" type="email" required value={f.email} onChange={(v) => set('email', v)} error={tried && errs.email} hint="bekommt die Einladung" />
        <TextField label="Vorname" required value={f.firstName} onChange={(v) => set('firstName', v)} error={tried && errs.host} />
        <TextField label="Nachname" required value={f.lastName} onChange={(v) => set('lastName', v)} />
      </div>
      {msg && <div className="mt-3"><Notice kind={msg.kind === 'ok' ? 'ok' : 'err'}>{msg.text}</Notice></div>}
      <Btn className="mt-3" icon={busy ? <LuLoaderCircle className="animate-spin" /> : <LuCheck />} disabled={busy} onClick={submit} data-testid="org-create">{busy ? 'Richte ein …' : 'Anlegen & Host einladen'}</Btn>
      <p className="mt-2 text-xs text-slate-500">Legt die Firma mit Hauptstandort an, spielt Abteilungen, Lagerorte, Auswahllisten und die gewählte Branchen-Vorlage ein und lädt die Host-Person ein. Mit „Demo-Daten“ startet die Firma vollständig befüllt (fiktive Muster Fertigung GmbH): Artikelstamm, Organisation, Prozesslandkarte, Schulungen, Anlagen, Risiken, Fehlermeldungen mit Analyse und 8D, Shopfloor, Prüfen, FMEA, Pareto, Audits, Projekte, Dokumente sowie Lieferanten mit Lieferantenaudit, Fehlerkosten und Einsparungen, Unterweisung, Bildanleitung, Schichtübergaben und eine Erinnerung in der Glocke (ohne Mailversand). Ohne Haken startet sie leer.</p>
    </Card>
  );
}

// 7c: Demo-Firma in einem Klick – Firma + Branchen-Vorlage + alle Demo-Daten, Host = Betreiber-Konto (änderbar)
function DemoOrg({ orgs, onDone }: { orgs: OperatorOrg[]; onDone: () => Promise<unknown> | void }) {
  const mail = cloudState().email;
  const [f, setF] = useState(() => ({ extra: '', email: mail, ...hostNamesFromEmail(mail) }));
  const keeper = useRef(createSlugKeeper()).current;
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const err = demoFormError(f);
  const run = async () => {
    if (lock.current || err) return;   // Doppelklick: zweiter Klick läuft ins Leere, bevor React neu zeichnet
    lock.current = true;
    if (!window.confirm(`Demo-Firma „${demoName(f.extra)}“ jetzt anlegen und mit Demo-Daten befüllen?\nHost: ${f.email.trim()}`)) { lock.current = false; return; }
    setBusy(true); setMsg(null);
    const slug = keeper.get(orgs.map((o) => o.slug), new Date());
    try {
      const r = await api<{ host: 'invited' | 'added' }>('/api/operator/orgs', {
        kind: 'demo', name: demoName(f.extra), slug, siteName: 'Hauptstandort', timezone: 'Europe/Vienna', industry: 'metall', demo: true, redirectTo: appUrl(),
        host: { email: f.email.trim(), firstName: f.firstName.trim(), lastName: f.lastName.trim() },
        setup: orgSetupPayload('metall'), demoData: demoPayload(),
      });
      keeper.release();   // nächster Lauf → nächstes Kürzel (n+1)
      setMsg({ kind: 'ok', text: `${demoName(f.extra)} (Kürzel ${slug}) ist eingerichtet. ${r.host === 'invited' ? 'Einladung an den Host verschickt.' : 'Das Konto ist als Host eingetragen – über „Zur App“ und die Firmenauswahl öffnen.'}` });
      setF((x) => ({ ...x, extra: '' }));
    } catch (e) { setMsg({ kind: 'err', text: `${(e as Error).message} – erneuter Klick setzt ${slug} fort.` }); }
    await onDone();
    lock.current = false; setBusy(false);
  };
  return (
    <Card title="Demo-Firma in einem Klick" icon={<LuServerCog />}>
      <div className="grid gap-3 sm:grid-cols-4" data-testid="demo-org">
        <TextField label="Namenszusatz (optional)" value={f.extra} onChange={(v) => setF((x) => ({ ...x, extra: v }))} hint={`Name: ${demoName(f.extra)}`} />
        <TextField label="Host-E-Mail" type="email" value={f.email} onChange={(v) => setF((x) => ({ ...x, email: v }))} hint="Standard: dein Betreiber-Konto" />
        <TextField label="Vorname" value={f.firstName} onChange={(v) => setF((x) => ({ ...x, firstName: v }))} />
        <TextField label="Nachname" value={f.lastName} onChange={(v) => setF((x) => ({ ...x, lastName: v }))} />
      </div>
      {err && <p className="mt-2 text-xs font-semibold text-red-700">{err}</p>}
      {msg && <div className="mt-3"><Notice kind={msg.kind === 'ok' ? 'ok' : 'err'}>{msg.text}</Notice></div>}
      <Btn className="mt-3" icon={busy ? <LuLoaderCircle className="animate-spin" /> : <LuCheck />} disabled={busy || !!err} onClick={() => void run()} data-testid="demo-create">{busy ? 'Richte ein …' : 'Demo-Firma anlegen'}</Btn>
      <p className="mt-2 text-xs text-slate-500">Branche Metall, Name immer „{DEMO_NAME_BASE}“, Kürzel automatisch <code>demo-JJMMTT-n</code> (fortlaufend je Tag). Fiktive Beispieldaten, keine Daten von außen. Ein Doppelklick legt nur eine Firma an; bricht ein Lauf ab, setzt der nächste Klick dieselbe Firma fort.</p>
    </Card>
  );
}

// 7d: Firma stilllegen oder wieder öffnen – nie löschen; Grund Pflicht, kommt in den Audit-Trail der Firma
function OrgStatusForm({ org, onDone }: { org: OperatorOrg; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const off = org.active;
  const bad = reasonError(reason);
  const run = async () => {
    if (bad || busy) return;
    setBusy(true); setErr('');
    try { await operatorSetOrgStatus(org.id, off ? 'deactivate' : 'reactivate', reason.trim()); onDone(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-800" data-testid="org-status-form">
      <p className="text-sm font-semibold">{off ? `„${org.name}“ stilllegen?` : `„${org.name}“ wieder öffnen?`}</p>
      <p className="mt-0.5 text-xs text-slate-600">{off
        ? 'Anmeldung und Zugriff aller Mitglieder, Tablets und Live-Gäste sind sofort gesperrt (eingeloggte Personen beim nächsten Abruf, spätestens nach 30 Sekunden). Nichts wird gelöscht; du kannst die Firma jederzeit wieder öffnen.'
        : `Stillgelegt seit ${org.deactivatedAt ? fmtDateTime(org.deactivatedAt) : '–'}: ${org.deactivatedReason ?? ''}`}</p>
      <div className="mt-2 max-w-xl"><TextField label={off ? 'Grund (Pflicht, im Audit-Trail)' : 'Grund für das Wiederöffnen (Pflicht)'} value={reason} onChange={setReason} error={reason && bad ? bad : undefined} /></div>
      {err && <div className="mt-2"><Notice kind="err">{err}</Notice></div>}
      <div className="mt-2 flex gap-2">
        <Btn small icon={busy ? <LuLoaderCircle className="animate-spin" /> : <LuCheck />} disabled={busy || !!bad} onClick={() => void run()} data-testid="org-status-confirm">{off ? 'Jetzt stilllegen' : 'Jetzt wieder öffnen'}</Btn>
        <Btn small variant="secondary" onClick={onDone}>Abbrechen</Btn>
      </div>
    </div>
  );
}
