// Anmeldeseiten mit Supabase Auth (AP 1b): Anmelden, Passwort vergessen, Passwort festlegen (Einladung / Link),
// Firmenwahl, „keine Firma“. Gestaltung wie im lokalen Prototyp (Frame, Field aus Login.tsx).
import { useEffect, useState, type FormEvent } from 'react';
import { LuArrowLeft, LuArrowRight, LuBuilding2, LuLoaderCircle, LuLock, LuMail, LuShieldCheck } from 'react-icons/lu';
import { LEVEL_LABEL } from '../types';
import { BRAND } from '../components/Logo';
import { Frame, Field, Strength } from './Login';
import { cloudState, leaveBlockedOrg, operatorOrgs, requestPasswordReset, selectOrg, setInitialPassword, signIn, signOut, useCloud } from '../lib/db/cloudAuth';
import { blockedText, blockedToShow, switchTargets } from '../lib/deactivationLogic';
import { dbMessage } from '../lib/db/client';
import { go } from '../lib/router';

const primary = 'group flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-[15px] font-bold text-white shadow-lg shadow-brand-700/25 transition hover:brightness-110 disabled:opacity-70';
const grad = { background: `linear-gradient(135deg, ${BRAND.tealLight}, ${BRAND.teal})` };
const Err = ({ text }: { text: string }) => (text ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700" data-testid="login-error">{text}</p> : null);
const Info = ({ text }: { text: string }) => (text ? <p role="status" className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm font-medium text-brand-800">{text}</p> : null);

export function CloudLoading() {
  return <Frame><div className="flex items-center gap-3 text-slate-600" role="status"><LuLoaderCircle className="animate-spin text-2xl" /> Verbindung wird hergestellt …</div></Frame>;
}

export function CloudLoginPage() {
  const cs = useCloud();
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [email, setEmail] = useState(''); const [pw, setPw] = useState('');
  const [err, setErr] = useState(''); const [info, setInfo] = useState(cs.notice);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setInfo('');
    if (mode === 'reset') {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { setErr('Bitte die E-Mail-Adresse deines Kontos eingeben.'); return; }
      setBusy(true); setInfo(await requestPasswordReset(email)); setBusy(false); return;
    }
    if (!email.trim() || !pw) { setErr('Bitte E-Mail und Passwort eingeben.'); return; }
    setBusy(true);
    const r = await signIn(email, pw);
    setBusy(false);
    if (r) { setErr(r); setPw(''); }
  };
  return (
    <Frame>
      <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">{mode === 'login' ? 'Willkommen zurück.' : 'Passwort vergessen?'}</h2>
      <p className="mt-1.5 text-[15px] text-slate-500">{mode === 'login' ? 'Melde dich mit deiner E-Mail-Adresse an.' : 'Wir schicken dir einen Link, mit dem du ein neues Passwort festlegst.'}</p>
      <form onSubmit={submit} className="mt-8 space-y-4" data-testid="login-form" noValidate>
        <Field id="login-mail" label="E-Mail" type="email" icon={<LuMail />} value={email} onChange={(v) => { setEmail(v); setErr(''); }} autoComplete="username" placeholder="name@firma.at" />
        {mode === 'login' && <Field id="login-pw" label="Passwort" type="password" icon={<LuLock />} value={pw} onChange={(v) => { setPw(v); setErr(''); }} autoComplete="current-password" />}
        <div className="flex items-center justify-end text-sm">
          {mode === 'login'
            ? <button type="button" onClick={() => { setMode('reset'); setErr(''); setInfo(''); }} className="font-semibold text-brand-700 hover:underline" data-testid="forgot">Passwort vergessen?</button>
            : <button type="button" onClick={() => { setMode('login'); setErr(''); setInfo(''); }} className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:underline"><LuArrowLeft /> Zur Anmeldung</button>}
        </div>
        <Err text={err} /><Info text={info} />
        <button type="submit" disabled={busy} data-testid="login-submit" className={primary} style={grad}>
          {busy ? 'Bitte warten …' : mode === 'login' ? <>Anmelden <LuArrowRight className="transition group-hover:translate-x-0.5" /></> : 'Link schicken'}
        </button>
      </form>
      <p className="mt-10 flex items-start gap-2 text-xs leading-relaxed text-slate-500"><LuShieldCheck className="mt-0.5 shrink-0" />Konten legt die Verwaltung deiner Firma per Einladung an. Jede Anmeldung und jede Änderung wird mit Name und Zeitstempel im unveränderbaren Audit-Trail protokolliert (ISO 9001).</p>
    </Frame>
  );
}

export function SetPasswordPage() {
  const cs = useCloud();
  const [a, setA] = useState(''); const [b, setB] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (a !== b) { setErr('Die Passwörter stimmen nicht überein.'); return; }
    setBusy(true); const r = await setInitialPassword(a); setBusy(false);
    if (r) setErr(r);
  };
  return (
    <Frame>
      <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">{cs.pwMode === 'invite' ? 'Willkommen bei ALL I CAN.' : 'Neues Passwort festlegen.'}</h2>
      <p className="mt-1.5 text-[15px] text-slate-500">{cs.pwMode === 'invite' ? 'Du wurdest eingeladen. Lege jetzt dein Passwort fest' : 'Lege ein neues Passwort fest'} für <b>{cs.email}</b>.</p>
      <form onSubmit={save} className="mt-6 space-y-3.5" data-testid="setpw-form" noValidate>
        <div><Field id="sp-a" label="Neues Passwort" type="password" icon={<LuLock />} value={a} onChange={(v) => { setA(v); setErr(''); }} autoComplete="new-password" /><Strength pw={a} /></div>
        <Field id="sp-b" label="Passwort wiederholen" type="password" icon={<LuLock />} value={b} onChange={(v) => { setB(v); setErr(''); }} autoComplete="new-password" />
        <p className="text-xs text-slate-500">Mindestens 8 Zeichen mit Groß- und Kleinbuchstaben und einer Ziffer – deine Firma kann strengere Regeln vorgeben.</p>
        <Err text={err} />
        <button type="submit" disabled={busy || !a} className={primary} style={grad}>{busy ? 'Speichert …' : <>Speichern &amp; anmelden <LuArrowRight /></>}</button>
        <button type="button" onClick={() => void signOut()} className="w-full text-sm font-semibold text-slate-500 hover:text-slate-800">Abbrechen</button>
      </form>
    </Frame>
  );
}

export function ChooseOrgPage() {
  const cs = useCloud();
  const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  const pick = async (id: string) => { setBusy(id); setErr(''); try { await selectOrg(id, true); } catch (e) { setErr(dbMessage(e)); } setBusy(''); };
  return (
    <Frame>
      <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">Firma wählen.</h2>
      <p className="mt-1.5 text-[15px] text-slate-500">Dein Konto ({cs.email}) gehört zu mehreren Firmen.</p>
      <ul className="mt-6 space-y-2" data-testid="org-choice">
        {cs.orgs.map((o) => (
          <li key={o.id}><button type="button" disabled={!!busy} onClick={() => pick(o.id)} className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-brand-500 disabled:opacity-60">
            <LuBuilding2 className="text-xl text-brand-700" /><span className="flex-1"><b className="block text-slate-900">{o.name}</b><span className="text-xs text-slate-500">{LEVEL_LABEL[o.level]}</span></span>
            {busy === o.id ? <LuLoaderCircle className="animate-spin" /> : <LuArrowRight />}
          </button></li>
        ))}
      </ul>
      <div className="mt-4"><Err text={err} /></div>
      <button type="button" onClick={() => void signOut()} className="mt-4 w-full text-sm font-semibold text-slate-500 hover:text-slate-800">Abmelden</button>
    </Frame>
  );
}

export function NoOrgPage() {
  const cs = useCloud();
  const [op, setOp] = useState(false);
  useEffect(() => { operatorOrgs().then(() => setOp(true)).catch(() => setOp(false)); }, []);
  return (
    <Frame>
      <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">Keine Firma zugeordnet.</h2>
      <p className="mt-1.5 text-[15px] text-slate-500">{cs.notice || `Dein Konto (${cs.email}) ist derzeit keiner aktiven Firma zugeordnet. Bitte an die Verwaltung deiner Firma wenden.`}</p>
      {op && <button type="button" onClick={() => go('/betreiber')} className={`${primary} mt-6`} style={grad} data-testid="to-operator">Zur Betreiber-Seite <LuArrowRight /></button>}
      <button type="button" onClick={() => void signOut()} className="mt-4 w-full text-sm font-semibold text-slate-500 hover:text-slate-800">Abmelden</button>
      <p className="mt-6 text-xs text-slate-400">Benutzer-ID: <code>{cloudState().userId}</code></p>
    </Frame>
  );
}

/** Firma vom Betreiber stillgelegt (7d): Hinweis statt leerer Seite; „Firma wechseln“ nur mit einer weiteren aktiven Firma, Betreiber-Seite nur für den Betreiber */
export function BlockedOrgPage() {
  const cs = useCloud();
  const [op, setOp] = useState(false);
  const [busy, setBusy] = useState(false);
  let last: string | null = null;
  try { last = localStorage.getItem('allican.org'); } catch { /* privat */ }
  const b = blockedToShow(cs.blocked, last);
  const targets = switchTargets(cs.orgs, cs.blocked);
  useEffect(() => { operatorOrgs().then(() => setOp(true)).catch(() => setOp(false)); }, []);
  return (
    <Frame>
      <h2 className="text-3xl font-extrabold tracking-tight text-slate-900" data-testid="org-blocked">Firma stillgelegt.</h2>
      <p className="mt-1.5 text-[15px] text-slate-500">{b ? blockedText(b) : 'Die Firma ist stillgelegt. Bitte wende dich an den Betreiber von ALL I CAN.'}</p>
      {!!targets.length && <button type="button" disabled={busy} onClick={() => { setBusy(true); void leaveBlockedOrg().finally(() => setBusy(false)); }} className={`${primary} mt-6`} style={grad} data-testid="blocked-switch">Firma wechseln <LuArrowRight /></button>}
      {op && <button type="button" onClick={() => go('/betreiber')} className={`${targets.length ? 'mt-3 w-full text-sm font-semibold text-brand-700 hover:underline' : `${primary} mt-6`}`} style={targets.length ? undefined : grad} data-testid="to-operator">Zur Betreiber-Seite{!targets.length && <LuArrowRight />}</button>}
      <button type="button" onClick={() => void signOut()} className="mt-4 w-full text-sm font-semibold text-slate-500 hover:text-slate-800">Abmelden</button>
    </Frame>
  );
}
