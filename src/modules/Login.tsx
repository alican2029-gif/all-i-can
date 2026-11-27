import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { LuArrowRight, LuEye, LuEyeOff, LuKeyRound, LuLock, LuShieldCheck, LuUserRound } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { DEMO_PW, actU, currentUser, login, logout, pwProblems, pwStrength, setupHost } from '../lib/auth';
import { INDUSTRY_TEMPLATES, TEMPLATE_LISTS, planTemplate, templateOf, type IndustryKey } from '../lib/industryTemplates';
import { getState } from '../lib/store';
import { LogoMark, Wordmark, BRAND } from '../components/Logo';
import { cx } from '../lib/util';
import { LegalFooter } from './Legal';

const LINES = ['Alles im Blick.', 'Alles geprüft.', 'Alles verbessert.'];

/** Markenfläche links: animierter Sprung-Haken, wechselnde Botschaft */
function Brand() {
  const company = useStore((s) => s.company);
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((x) => (x + 1) % LINES.length), 2600); return () => clearInterval(t); }, []);
  return (
    <div className="relative hidden overflow-hidden lg:flex lg:w-[46%] lg:flex-col lg:justify-between lg:p-12" style={{ background: `radial-gradient(120% 90% at 0% 0%, ${BRAND.tealLight} 0%, ${BRAND.teal} 45%, #00343b 100%)` }}>
      <svg className="pointer-events-none absolute -bottom-24 -right-24 h-[34rem] w-[34rem] opacity-[0.07]" viewBox="0 0 64 64" aria-hidden><path d="M16 34 L27.5 45.5 L45 22.5" fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" /><circle cx="52" cy="13.2" r="5.2" fill="#fff" /></svg>
      <div className="flex items-center gap-3"><LogoMark size={44} /><Wordmark dark className="text-xl" /></div>
      <div>
        <LogoMark size={128} animate className="mb-8 drop-shadow-[0_18px_40px_rgba(0,0,0,.35)]" />
        <h1 className="text-5xl font-extrabold leading-[1.05] tracking-tight text-white">Ich kann<span style={{ color: BRAND.orange }}>.</span></h1>
        <p className="mt-4 h-8 text-2xl font-semibold text-teal-100" aria-live="polite"><span key={i} className="inline-block animate-[aicfade_.5s_ease]">{LINES[i]}</span></p>
        <p className="mt-6 max-w-md text-[15px] leading-relaxed text-teal-50/80">Qualitätsmanagement, das jeder im Betrieb versteht – von der Fehlermeldung in der Halle bis zum Auditbericht.</p>
      </div>
      <div className="text-xs text-teal-100/70">{company?.name ? `${company.name}${company.site ? ' · ' + company.site : ''}` : 'ALL I CAN · QM & QS Suite'}</div>
      <style>{'@keyframes aicfade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}'}</style>
    </div>
  );
}

export function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen bg-[#f5f5f7]">
      <Brand />
      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden"><LogoMark size={48} animate /><div><Wordmark className="text-2xl" /><div className="text-xs font-medium text-slate-500">Ich kann. Alles geprüft.</div></div></div>
          {children}
          <LegalFooter className="mt-10 justify-center" />
        </div>
      </main>
    </div>
  );
}

export function Field({ label, icon, value, onChange, type = 'text', autoComplete, id, placeholder, error }: { label: string; icon: ReactNode; value: string; onChange: (v: string) => void; type?: string; autoComplete?: string; id: string; placeholder?: string; error?: string | false }) {
  const [show, setShow] = useState(false);
  const pw = type === 'password';
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1.5 block text-sm font-semibold text-slate-700">{label}</span>
      <span className={cx('flex items-center gap-2 rounded-2xl border bg-white px-3.5 py-3 shadow-sm transition focus-within:border-brand-600 focus-within:ring-4 focus-within:ring-brand-600/40', error ? 'border-red-400' : 'border-slate-200')}>
        <span className="text-slate-500">{icon}</span>
        <input id={id} type={pw && show ? 'text' : type} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} placeholder={placeholder} className="min-w-0 flex-1 bg-transparent text-[15px] text-slate-900 outline-none placeholder:text-slate-500" />
        {pw && <button type="button" onClick={() => setShow(!show)} className="text-slate-500 hover:text-slate-700" aria-label={show ? 'Passwort verbergen' : 'Passwort anzeigen'}>{show ? <LuEyeOff /> : <LuEye />}</button>}
      </span>
      {error && <span className="mt-1 block text-xs font-medium text-red-600">{error}</span>}
    </label>
  );
}

export const Strength = ({ pw }: { pw: string }) => {
  const s = pwStrength(pw);
  return pw ? <div className="mt-1.5 flex items-center gap-2"><div className="flex flex-1 gap-1">{[0, 1, 2, 3].map((i) => <span key={i} className={cx('h-1.5 flex-1 rounded-full', i < s ? (s <= 1 ? 'bg-red-500' : s <= 2 ? 'bg-amber-500' : 'bg-emerald-500') : 'bg-slate-200')} />)}</div><span className="text-[11px] font-semibold text-slate-500">{['sehr schwach', 'schwach', 'mittel', 'gut', 'stark'][Math.max(0, s)]}</span></div> : null;
};

// =====================================================================================================
export function LoginPage() {
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [remember, setRemember] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!id.trim() || !pw) { setErr('Bitte Personalnummer bzw. E-Mail und Passwort eingeben.'); return; }
    setBusy(true);
    setTimeout(() => { const r = login(id, pw, remember); setBusy(false); if (!r.ok) { setErr(r.msg ?? 'Anmeldung fehlgeschlagen.'); setPw(''); } }, 250);
  };
  return (
    <Frame>
      <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">Willkommen zurück.</h2>
      <p className="mt-1.5 text-[15px] text-slate-500">Melde dich mit deiner Personalnummer oder E-Mail an.</p>
      <form onSubmit={submit} className="mt-8 space-y-4" data-testid="login-form" noValidate>
        <Field id="login-id" label="Personalnummer oder E-Mail" icon={<LuUserRound />} value={id} onChange={(v) => { setId(v); setErr(''); }} autoComplete="username" placeholder="z. B. 1001" />
        <Field id="login-pw" label="Passwort" type="password" icon={<LuLock />} value={pw} onChange={(v) => { setPw(v); setErr(''); }} autoComplete="current-password" />
        <div className="flex items-center justify-between text-sm">
          <label className="flex items-center gap-2 text-slate-600"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 accent-[#00616d]" /> Angemeldet bleiben</label>
          <span className="text-xs text-slate-500" title="Die Verwaltung vergibt ein Einmal-Passwort.">Passwort vergessen? → Verwaltung</span>
        </div>
        {err && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700" data-testid="login-error">{err}</p>}
        <button type="submit" disabled={busy} data-testid="login-submit" className="group flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-[15px] font-bold text-white shadow-lg shadow-brand-700/25 transition hover:brightness-110 disabled:opacity-70" style={{ background: `linear-gradient(135deg, ${BRAND.tealLight}, ${BRAND.teal})` }}>
          {busy ? 'Prüfe …' : <>Anmelden <LuArrowRight className="transition group-hover:translate-x-0.5" /></>}
        </button>
      </form>
      <p className="mt-10 flex items-start gap-2 text-xs leading-relaxed text-slate-500"><LuShieldCheck className="mt-0.5 shrink-0" />Jede Anmeldung und jede Änderung wird mit Name und Zeitstempel im unveränderbaren Audit-Trail protokolliert (ISO 9001).</p>
    </Frame>
  );
}

// =====================================================================================================
export function SetupPage() {
  const [f, setF] = useState({ firstName: '', lastName: '', personalNr: '', email: '', position: 'QM-Leitung', company: '', site: '', pw: '', pw2: '', demo: true, industry: 'metall' as IndustryKey });
  const [tried, setTried] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const pr = pwProblems(f.pw, { minPw: 8, sessionMin: 60, maxFailed: 5, lockMin: 15, requireMixed: true });
  const err = {
    name: tried && (!f.firstName.trim() || !f.lastName.trim()) && 'Vor- und Nachname',
    nr: tried && !/^[A-Za-z0-9-]{2,12}$/.test(f.personalNr.trim()) && '2–12 Zeichen, Buchstaben/Ziffern',
    pw: tried && pr.length > 0 && 'Braucht ' + pr.join(', '),
    pw2: tried && f.pw !== f.pw2 && 'Passwörter stimmen nicht überein',
  };
  const go = (e: FormEvent) => {
    e.preventDefault(); setTried(true);
    if (err.name || err.nr || err.pw || err.pw2 || !f.firstName.trim() || !f.lastName.trim() || pr.length || f.pw !== f.pw2 || !/^[A-Za-z0-9-]{2,12}$/.test(f.personalNr.trim())) return;
    setupHost({ firstName: f.firstName, lastName: f.lastName, personalNr: f.personalNr, email: f.email, phone: '', dept: 'QS', position: f.position, site: f.site }, f.pw, { name: f.company.trim(), site: f.site.trim(), address: '', claim: 'Alles im Blick. Alles geprüft. Alles verbessert.' }, f.demo, f.industry);
  };
  return (
    <Frame>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-100 px-3 py-1 text-xs font-bold text-orange-800"><LuKeyRound /> Ersteinrichtung</span>
      <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900">Dein Host-Konto.</h2>
      <p className="mt-1.5 text-[15px] text-slate-500">Du bist der Inhaber dieser Installation und hast alle Rechte. Weitere Benutzer und Administratoren legst du danach in der Verwaltung an.</p>
      <form onSubmit={go} className="mt-6 space-y-3.5" data-testid="setup-form" noValidate>
        <div className="grid grid-cols-2 gap-3"><Field id="s-fn" label="Vorname" icon={<LuUserRound />} value={f.firstName} onChange={(v) => set('firstName', v)} error={err.name} /><Field id="s-ln" label="Nachname" icon={<LuUserRound />} value={f.lastName} onChange={(v) => set('lastName', v)} /></div>
        <div className="grid grid-cols-2 gap-3"><Field id="s-nr" label="Personalnummer (Login)" icon={<LuKeyRound />} value={f.personalNr} onChange={(v) => set('personalNr', v)} placeholder="z. B. 1001" error={err.nr} /><Field id="s-pos" label="Funktion" icon={<LuShieldCheck />} value={f.position} onChange={(v) => set('position', v)} /></div>
        <Field id="s-mail" label="E-Mail (optional, auch als Login)" icon={<LuUserRound />} value={f.email} onChange={(v) => set('email', v)} type="email" />
        <div className="grid grid-cols-2 gap-3"><Field id="s-co" label="Unternehmen" icon={<LuShieldCheck />} value={f.company} onChange={(v) => set('company', v)} placeholder="z. B. Muster Fertigung GmbH" /><Field id="s-site" label="Standort" icon={<LuShieldCheck />} value={f.site} onChange={(v) => set('site', v)} /></div>
        <div><Field id="s-pw" label="Passwort" type="password" icon={<LuLock />} value={f.pw} onChange={(v) => set('pw', v)} autoComplete="new-password" error={err.pw} /><Strength pw={f.pw} /></div>
        <Field id="s-pw2" label="Passwort wiederholen" type="password" icon={<LuLock />} value={f.pw2} onChange={(v) => set('pw2', v)} autoComplete="new-password" error={err.pw2} />
        <IndustryPick value={f.industry} onChange={(v) => set('industry', v)} />
        <label className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 text-sm text-slate-700"><input type="checkbox" checked={f.demo} onChange={(e) => set('demo', e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#00616d]" data-testid="setup-demo" /><span><b>Beispiel-Team zum Testen anlegen</b><span className="block text-xs text-slate-500">7 Benutzer mit allen Rechte-Stufen (Personalnr. 1002–1007, 9001), Passwort <code className="rounded bg-slate-100 px-1">{DEMO_PW}</code>. Später in der Verwaltung deaktivieren.</span></span></label>
        <button type="submit" data-testid="setup-submit" className="flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-[15px] font-bold text-white shadow-lg shadow-brand-700/25 hover:brightness-110" style={{ background: `linear-gradient(135deg, ${BRAND.tealLight}, ${BRAND.teal})` }}>Konto anlegen &amp; starten <LuArrowRight /></button>
      </form>
    </Frame>
  );
}

// =====================================================================================================
export function ForceChangePage() {
  const u = currentUser();
  const [a, setA] = useState(''); const [b, setB] = useState(''); const [c, setC] = useState('');
  const [err, setErr] = useState('');
  const save = (e: FormEvent) => { e.preventDefault(); if (b !== c) return setErr('Die neuen Passwörter stimmen nicht überein.'); const r = actU.changePassword(a, b); if (r) setErr(r); };
  return (
    <Frame>
      <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">Neues Passwort festlegen.</h2>
      <p className="mt-1.5 text-[15px] text-slate-500">Hallo {u?.firstName} – du hast ein Einmal-Passwort bekommen. Bitte vergib jetzt dein eigenes.</p>
      <form onSubmit={save} className="mt-6 space-y-3.5" data-testid="force-form" noValidate>
        <Field id="f-a" label="Einmal-Passwort" type="password" icon={<LuKeyRound />} value={a} onChange={setA} autoComplete="current-password" />
        <div><Field id="f-b" label="Neues Passwort" type="password" icon={<LuLock />} value={b} onChange={setB} autoComplete="new-password" /><Strength pw={b} /></div>
        <Field id="f-c" label="Neues Passwort wiederholen" type="password" icon={<LuLock />} value={c} onChange={setC} autoComplete="new-password" />
        {err && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{err}</p>}
        <button type="submit" className="w-full rounded-2xl px-5 py-3.5 text-[15px] font-bold text-white" style={{ background: `linear-gradient(135deg, ${BRAND.tealLight}, ${BRAND.teal})` }}>Speichern &amp; weiter</button>
        <button type="button" onClick={() => logout()} className="w-full text-sm font-semibold text-slate-500 hover:text-slate-800">Abmelden</button>
      </form>
    </Frame>
  );
}

/** Ersteinrichtung: Branche wählen (Paket 4a) – mit kurzer Vorschau, was angelegt wird */
function IndustryPick({ value, onChange }: { value: IndustryKey; onChange: (v: IndustryKey) => void }) {
  const tpl = templateOf(value);
  const plan = planTemplate(getState(), value, 'angleichen');
  const added = plan.lists.reduce((n, l) => n + l.add.length, 0);
  const sample = tpl.lists.fehlerarten.slice(0, 4).map((x) => x.label).join(', ');
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3" data-testid="setup-industry">
      <label htmlFor="s-ind" className="text-sm font-bold text-slate-800">Branche</label>
      <select id="s-ind" value={value} onChange={(e) => onChange(e.target.value as IndustryKey)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
        {INDUSTRY_TEMPLATES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
      </select>
      <p className="mt-1.5 text-xs text-slate-500">{tpl.hint} Füllt {TEMPLATE_LISTS.length} Auswahllisten und das Schichtmodell, z. B. Fehlerarten {sample} …{value !== 'metall' && added ? ` (${added} neue Einträge)` : ''} Später änderbar unter Auswahllisten → Branchen-Vorlage.</p>
    </div>
  );
}
