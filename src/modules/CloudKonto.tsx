// Verwaltung & Profil mit Supabase (AP 1b): Benutzer per Einladung, Unternehmen, Sicherheit, eigenes Profil.
// Gleiche Oberfläche wie im lokalen Prototyp; gespeichert wird über cloudAuth.ts in der Datenbank (Audit-Trail serverseitig).
import { NavPrefsCard } from '../components/NavPrefsCard';
import { useEffect, useState } from 'react';
import { LuBuilding2, LuCheck, LuCloud, LuKeyRound, LuLock, LuMail, LuPencil, LuPlus, LuShieldCheck, LuUserCheck, LuUserRound, LuUserX, LuX } from 'react-icons/lu';
import { LEVEL_HINT, LEVEL_LABEL, LEVEL_ROLE, type AccessLevel, type Dept, type SecurityPolicy, type User } from '../types';
import { allDepartments, deptLabel, departments } from '../lib/masterData';
import { useStore } from '../lib/store';
import { AREA_LABEL, areasForRole, usePerm, type Area } from '../lib/perm';
import { Link } from '../lib/router';
import { displayName, fullName, initials, useCurrentUser } from '../lib/auth';
import { cx, fmtDateTime } from '../lib/util';
import { toast } from '../lib/toast';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty, LockBanner, Notice, SelectField, Stat, TextField } from '../components/ui';
import { changeEmail, changePassword, cloudState, inviteMember, myLogins, saveCompany, saveSecurity, sendPasswordLink, setMemberActive, transferHost, updateMember, updateProfile, type LoginEntry, type MemberInput } from '../lib/db/cloudAuth';
import { backendOverview } from '../lib/db/adapter';
import { setSpeechConsent, speechConsent } from '../lib/legal';
import { LevelBadge } from './Verwaltung';
import { PIN_LIMITS, PIN_RULES_DEFAULT, type PinRules } from '../lib/pinLogic';

const LEVELS: AccessLevel[] = ['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'];
const COLORS = ['#0e7490', '#7c3aed', '#c2410c', '#15803d', '#be185d', '#1d4ed8', '#a16207', '#0f766e'];
const Avatar = ({ u, size = 36 }: { u: Pick<User, 'firstName' | 'lastName' | 'color' | 'short'>; size?: number }) => <span className="flex shrink-0 items-center justify-center rounded-full font-extrabold text-white" style={{ background: u.color, width: size, height: size, fontSize: size * 0.34 }}>{initials(u)}</span>;
const MAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SHORT_RE = /^[A-ZÄÖÜ0-9]{0,4}$/;

// =====================================================================================================
export function CloudUsers() {
  const users = useStore((s) => s.users).filter((u) => u.kind !== 'device');   // Tablets: Verwaltung → Tablets & PIN
  const me = useCurrentUser()!;
  const [q, setQ] = useState('');
  const [lvl, setLvl] = useState<AccessLevel | ''>('');
  const [showInactive, setShowInactive] = useState(false);
  const [edit, setEdit] = useState<User | 'new' | null>(null);
  const [busy, setBusy] = useState('');
  const list = users.filter((u) => (showInactive || u.active) && (!lvl || u.level === lvl) && (!q.trim() || `${fullName(u)} ${u.personalNr} ${u.email} ${u.position}`.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.lastName.localeCompare(b.lastName, 'de'));
  const canTouch = (u: User) => u.id !== me.id && u.level !== 'host' && (me.level === 'host' || u.level !== 'admin');
  const run = async (id: string, f: () => Promise<unknown>, ok: string) => { setBusy(id); try { await f(); toast(ok); } catch { /* Hinweis kommt aus runQueued */ } setBusy(''); };
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Aktive Benutzer" value={users.filter((u) => u.active).length} sub={`${users.length} Konten gesamt`} />
        <Stat label="Administratoren" value={users.filter((u) => u.active && (u.level === 'admin' || u.level === 'host')).length} sub="inkl. Host" />
        <Stat label="Einladung offen" value={users.filter((u) => u.active && !u.lastLogin).length} tone="amber" sub="noch nie angemeldet" />
        <Stat label="Deaktiviert" value={users.filter((u) => !u.active).length} />
      </div>
      {edit && <CloudUserEditor key={edit === 'new' ? 'new' : edit.id} u={edit === 'new' ? null : edit} onDone={() => setEdit(null)} />}
      <Card>
        <div className="no-print mb-3 flex flex-wrap items-center gap-2">
          <Btn icon={<LuPlus />} onClick={() => setEdit('new')} data-testid="user-new">Person einladen</Btn>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, Personalnr., E-Mail …" aria-label="Benutzer suchen" className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm sm:max-w-xs" />
          <select value={lvl} onChange={(e) => setLvl(e.target.value as AccessLevel | '')} aria-label="Stufe" className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"><option value="">Alle Stufen</option>{LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select>
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Deaktivierte zeigen</label>
        </div>
        {list.length === 0 ? <Empty>Keine Benutzer in dieser Ansicht.</Empty> : (
          <ul className="space-y-2" data-testid="user-list">
            {list.map((u) => (
              <li key={u.id} data-user={u.email} className={cx('flex flex-wrap items-center gap-3 rounded-2xl border p-3', !u.active ? 'border-slate-200 bg-slate-50 opacity-70' : 'border-slate-200 bg-white')}>
                <Avatar u={u} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-slate-900">{fullName(u)}</span><LevelBadge l={u.level} />{u.id === me.id && <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-white">DU</span>}{!u.active && <span className="rounded-full bg-slate-300 px-2 py-0.5 text-[10px] font-bold text-slate-700">DEAKTIVIERT</span>}{u.active && !u.lastLogin && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">Einladung offen</span>}</div>
                  <div className="text-xs text-slate-500">{u.email || '–'}{u.personalNr ? ` · Personalnr. ${u.personalNr}` : ''}{u.position ? ` · ${u.position}` : ''}{u.dept && deptLabel(u.dept) !== u.position ? ` · ${deptLabel(u.dept)}` : ''}</div>
                  <div className="text-[11px] text-slate-500">{u.areas ? `Bereiche: ${u.areas.map((a) => AREA_LABEL[a as Area] ?? a).join(', ')}` : 'Alle Bereiche der Stufe'} · {u.lastLogin ? `zuletzt angemeldet ${fmtDateTime(u.lastLogin)}` : 'noch nie angemeldet'}</div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {canTouch(u) && <Btn small variant="ghost" icon={<LuPencil />} onClick={() => setEdit(u)} data-testid="user-edit">Bearbeiten</Btn>}
                  {canTouch(u) && u.active && <Btn small variant="ghost" icon={<LuMail />} disabled={busy === u.id} title={u.lastLogin ? 'Link zum Festlegen eines neuen Passworts schicken' : 'Einladung erneut schicken (Link zum Passwort-Festlegen)'} onClick={async () => { setBusy(u.id); const r = await sendPasswordLink(u.email); setBusy(''); toast(r ?? `Link an ${u.email} geschickt.`, r ? 'warn' : 'ok'); }}>{u.lastLogin ? 'Passwort-Link' : 'Einladung erneut'}</Btn>}
                  {canTouch(u) && <Btn small variant={u.active ? 'danger' : 'success'} icon={u.active ? <LuUserX /> : <LuUserCheck />} disabled={busy === u.id} onClick={() => run(u.id, () => setMemberActive(u.id, !u.active), u.active ? `${fullName(u)} deaktiviert.` : `${fullName(u)} aktiviert.`)} data-testid="user-toggle">{u.active ? 'Deaktivieren' : 'Aktivieren'}</Btn>}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-slate-500">Neue Personen bekommen eine E-Mail mit einem Link zum Festlegen ihres Passworts. Konten werden deaktiviert, nie gelöscht. Sperren nach Fehlversuchen übernimmt der Anmeldedienst automatisch.</p>
      </Card>
    </>
  );
}

function CloudUserEditor({ u, onDone }: { u: User | null; onDone: () => void }) {
  const me = useCurrentUser()!;
  const users = useStore((s) => s.users);
  const [f, setF] = useState<MemberInput>(() => u
    ? { email: u.email, firstName: u.firstName, lastName: u.lastName, personalNr: u.personalNr, dept: u.dept, position: u.position, level: u.level, areas: u.areas, short: u.short ?? '' }
    : { email: '', firstName: '', lastName: '', personalNr: '', dept: '', position: '', level: 'bearbeiten', areas: null, short: '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof MemberInput>(k: K, v: MemberInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const nrTaken = !!f.personalNr.trim() && users.some((x) => x.id !== u?.id && x.active && x.personalNr.toLowerCase() === f.personalNr.trim().toLowerCase());
  const errs = [
    !f.firstName.trim() || !f.lastName.trim() ? 'Vor- und Nachname' : '',
    !u && !MAIL_RE.test(f.email.trim()) ? 'E-Mail-Adresse' : '',
    f.personalNr.trim() && !/^[A-Za-z0-9-]{2,12}$/.test(f.personalNr.trim()) ? 'Personalnummer (2–12 Zeichen, Buchstaben/Ziffern)' : '',
    nrTaken ? 'Personalnummer ist schon vergeben' : '',
    !SHORT_RE.test(f.short.trim().toUpperCase()) ? 'Kürzel (höchstens 4 Buchstaben/Ziffern)' : '',
  ].filter(Boolean);
  const levels = LEVELS.filter((l) => l !== 'host' && (me.level === 'host' || l !== 'admin'));
  const avail = areasForRole(LEVEL_ROLE[f.level]);
  const save = async () => {
    setTried(true);
    if (errs.length) { toast('Bitte prüfen: ' + errs[0], 'warn'); return; }
    setBusy(true);
    try {
      if (!u) { const r = await inviteMember(f); toast(r.status === 'invited' ? `Einladung an ${f.email.trim()} verschickt.` : `${r.name} hat schon ein Konto und kann sich sofort anmelden.`); }
      else { const { email: _e, ...patch } = f; void _e; await updateMember(u.id, patch); toast('Gespeichert.'); }
      onDone();
    } catch { /* Hinweis kommt aus runQueued */ }
    setBusy(false);
  };
  return (
    <Card title={u ? `Benutzer bearbeiten: ${fullName(u)}` : 'Person einladen'} icon={<LuUserRound />} right={<button type="button" onClick={onDone} aria-label="Schließen"><LuX /></button>}>
      <div className="grid gap-3 sm:grid-cols-3" data-testid="user-form">
        <TextField label="Vorname" required value={f.firstName} onChange={(v) => set('firstName', v)} error={tried && !f.firstName.trim() && 'Pflicht'} />
        <TextField label="Nachname" required value={f.lastName} onChange={(v) => set('lastName', v)} error={tried && !f.lastName.trim() && 'Pflicht'} />
        <TextField label="E-Mail (Login)" type="email" required={!u} value={f.email} onChange={(v) => set('email', v)} disabled={!!u} hint={u ? 'Ändert die Person selbst im Profil' : 'Hierhin geht die Einladung'} error={tried && !u && !MAIL_RE.test(f.email.trim()) && 'E-Mail ungültig'} />
        <TextField label="Personalnummer" value={f.personalNr} onChange={(v) => set('personalNr', v)} error={tried && (nrTaken ? 'Schon vergeben' : errs.find((e) => e.startsWith('Personalnummer')))} />
        <TextField label="Kürzel" value={f.short} onChange={(v) => set('short', v.toUpperCase())} placeholder={initials({ firstName: f.firstName || ' ', lastName: f.lastName || ' ' }).trim() || 'z. B. MM'} hint="leer = Anfangsbuchstaben" error={tried && !SHORT_RE.test(f.short.trim().toUpperCase()) && 'höchstens 4 Zeichen'} />
        <SelectField label="Abteilung (steuert Prüf-Routing-Aufgaben)" value={f.dept} options={departments().concat(allDepartments().filter((d) => !d.active && d.code === f.dept)).map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` }))} onChange={(v) => set('dept', v as Dept | '')} placeholder="– keine –" />
        <TextField label="Funktion (erscheint in Klammern)" value={f.position} onChange={(v) => set('position', v)} placeholder="z. B. Montage, QS, Technik" />
        <div className="flex items-end text-xs text-slate-500 sm:col-span-2">In Formularen als <b className="ml-1 text-slate-800">{f.firstName && f.lastName ? displayName(f) : '–'}</b></div>
      </div>
      <div className="mt-4">
        <div className="mb-1.5 text-sm font-semibold text-slate-700">Rechte-Stufe</div>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" data-testid="level-pick">
          {levels.map((l) => <button key={l} type="button" role="radio" aria-checked={f.level === l} onClick={() => setF((x) => ({ ...x, level: l, areas: null }))} className={cx('rounded-2xl border-2 p-2.5 text-left', f.level === l ? 'border-brand-600 bg-brand-50' : 'border-slate-200 bg-white hover:border-slate-300')}><LevelBadge l={l} /><div className="mt-1 text-[11.5px] leading-snug text-slate-600">{LEVEL_HINT[l]}</div></button>)}
        </div>
        <div className="mt-3 rounded-2xl border border-slate-200 p-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-700"><input type="checkbox" checked={f.areas === null} onChange={(e) => set('areas', e.target.checked ? null : [...avail])} data-testid="areas-all" /> Alle Bereiche dieser Stufe</label>
          {f.areas !== null && <div className="mt-2 flex flex-wrap gap-1.5" data-testid="areas">{avail.map((a) => { const on = f.areas!.includes(a); return <button key={a} type="button" aria-pressed={on} onClick={() => set('areas', on ? f.areas!.filter((x) => x !== a) : [...f.areas!, a])} className={cx('rounded-full border px-2.5 py-1 text-xs font-semibold', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-500')}>{on ? '✓ ' : ''}{AREA_LABEL[a]}</button>; })}</div>}
          <p className="mt-1.5 text-[11px] text-slate-500">Begrenzt: Die Person sieht nur die markierten Bereiche (plus „Meine Aufgaben“). Was sie dort darf, bestimmt die Stufe.</p>
        </div>
      </div>
      <div className="mt-4 flex gap-2"><Btn icon={u ? <LuCheck /> : <LuMail />} onClick={save} disabled={busy} data-testid="user-save">{busy ? 'Speichert …' : u ? 'Speichern' : 'Einladung schicken'}</Btn><Btn variant="ghost" onClick={onDone}>Abbrechen</Btn></div>
    </Card>
  );
}

// =====================================================================================================
export function CloudCompanyTab() {
  const c = useStore((s) => s.company);
  const [f, setF] = useState(c);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Card title="Unternehmen" icon={<LuBuilding2 />}>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Firmenname" value={f.name} onChange={(v) => setF({ ...f, name: v })} />
          <TextField label="Hauptstandort / Werk" value={f.site} onChange={(v) => setF({ ...f, site: v })} />
          <div className="sm:col-span-2"><TextField label="Adresse" value={f.address} onChange={(v) => setF({ ...f, address: v })} /></div>
          <div className="sm:col-span-2"><TextField label="Leitsatz (Anmeldeseite)" value={f.claim} onChange={(v) => setF({ ...f, claim: v })} /></div>
        </div>
        <Btn className="mt-3" icon={<LuCheck />} disabled={busy || !f.name.trim() || JSON.stringify(f) === JSON.stringify(c)} onClick={async () => { setBusy(true); try { await saveCompany(f); toast('Gespeichert.'); } catch { /* Hinweis */ } setBusy(false); }}>Speichern</Btn>
      </Card>
      <DataBackends />
    </>
  );
}

/** Welche Bereiche liegen schon in der Datenbank, welche noch lokal im Browser (Bereichs-Schalter) */
export function DataBackends() {
  return (
    <Card title="Datenhaltung" icon={<LuCloud />}>
      <p className="mb-2 text-xs text-slate-600">Der Umstieg auf die Datenbank (Supabase, EU/Frankfurt) läuft bereichsweise. Noch lokale Bereiche liegen nur in diesem Browser – getrennt je Firma.</p>
      <ul className="grid gap-1 text-sm sm:grid-cols-2" data-testid="backends">
        {backendOverview().map((b) => <li key={b.area} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-2.5 py-1.5"><span>{b.label}</span><span className={cx('rounded-full px-2 py-0.5 text-[11px] font-bold', b.actual === 'supabase' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600')}>{b.actual === 'supabase' ? 'Datenbank' : `lokal (ab ${b.step})`}</span></li>)}
      </ul>
    </Card>
  );
}

export function CloudSecurityTab() {
  const perm = usePerm();
  const sec = useStore((s) => s.security);
  const users = useStore((s) => s.users);
  const [f, setF] = useState<SecurityPolicy>(sec);
  const [to, setTo] = useState(''); const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const n = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number(v)) || min));
  return (
    <>
      {!perm.isHost && <LockBanner>Die Sicherheitsrichtlinie ändert nur der Host.</LockBanner>}
      <Card title="Sicherheitsrichtlinie" icon={<LuLock />}>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Passwort-Mindestlänge (8–64)" type="number" value={String(f.minPw)} disabled={!perm.isHost} onChange={(v) => setF({ ...f, minPw: n(v, 8, 64) })} />
          <label className="flex items-end gap-2 pb-2 text-sm font-semibold text-slate-700"><input type="checkbox" checked={f.requireMixed} disabled={!perm.isHost} onChange={(e) => setF({ ...f, requireMixed: e.target.checked })} /> Groß-/Kleinbuchstaben und Ziffer verlangen</label>
          <TextField label="Automatische Abmeldung nach Inaktivität (Minuten, 5–720)" type="number" value={String(f.sessionMin)} disabled={!perm.isHost} onChange={(v) => setF({ ...f, sessionMin: n(v, 5, 720) })} />
        </div>
        <h3 className="mt-4 text-sm font-bold text-slate-800">PIN-Anmeldung am Tablet (Werker)</h3>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="sec-pin">
          {(Object.keys(PIN_LIMITS) as (keyof PinRules)[]).map((k) => (
            <TextField key={k} label={`${PIN_LIMITS[k][2]} (${PIN_LIMITS[k][0]}–${PIN_LIMITS[k][1]})`} type="number" value={String(f[k] ?? PIN_RULES_DEFAULT[k])} disabled={!perm.isHost}
              onChange={(v) => setF({ ...f, [k]: n(v, PIN_LIMITS[k][0], PIN_LIMITS[k][1]) })} />
          ))}
        </div>
        <p className="mt-1 text-xs text-slate-500">Eine neue PIN-Länge gilt für neue PINs; bestehende PINs bleiben gültig.</p>
        <Btn className="mt-3" icon={<LuCheck />} disabled={!perm.isHost || busy} onClick={async () => { setBusy(true); try { await saveSecurity(f); toast('Richtlinie gespeichert.'); } catch { /* Hinweis */ } setBusy(false); }}>Speichern</Btn>
        <div className="mt-3"><Notice kind="info">Anmeldung über Supabase Auth (EU/Frankfurt). Sperren nach Fehlversuchen übernimmt der Anmeldedienst; jeder Fehlversuch steht im Audit-Trail. Die Passwortregel gilt beim nächsten Festlegen oder Ändern eines Passworts.</Notice></div>
      </Card>
      {perm.isHost && (
        <Card title="Host-Rolle übertragen" icon={<LuKeyRound />}>
          <p className="mb-2 text-sm text-slate-600">Es gibt genau einen Host. Bei Übergabe (z. B. Nachfolge in der QM-Leitung) wirst du selbst Administrator.</p>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <SelectField label="Neuer Host" value={to} options={users.filter((u) => u.active && u.level === 'admin').map((u) => ({ value: u.id, label: `${fullName(u)}${u.email ? ` (${u.email})` : ''}` }))} onChange={setTo} placeholder="– nur Administratoren –" />
            <TextField label="Dein Passwort zur Bestätigung" type="password" value={pw} onChange={setPw} />
            <Btn variant="warn" disabled={!to || !pw || busy} onClick={async () => { setBusy(true); const r = await transferHost(to, pw); setBusy(false); if (r) toast(r, 'warn'); else { toast('Host übertragen.'); setPw(''); setTo(''); } }}>Übertragen</Btn>
          </div>
        </Card>
      )}
    </>
  );
}

// =====================================================================================================
export function CloudProfilPage() {
  const u = useCurrentUser();
  const [p, setP] = useState(() => ({ firstName: u?.firstName ?? '', lastName: u?.lastName ?? '', short: u?.short ?? '', color: u?.color ?? COLORS[0] }));
  const [mail, setMail] = useState(cloudState().email);
  const [a, setA] = useState(''); const [b, setB] = useState(''); const [c, setC] = useState('');
  const [busy, setBusy] = useState('');
  const [speech, setSpeech] = useState(speechConsent());
  const [logins, setLogins] = useState<LoginEntry[] | null>(null);
  useEffect(() => { myLogins().then(setLogins).catch(() => setLogins([])); }, []);
  if (!u) return null;
  const shortOk = SHORT_RE.test(p.short.trim().toUpperCase());
  const changed = p.firstName.trim() !== u.firstName || p.lastName.trim() !== u.lastName || p.short.trim().toUpperCase() !== (u.short ?? '') || p.color.toLowerCase() !== u.color.toLowerCase();
  const preview = { ...u, firstName: p.firstName || u.firstName, lastName: p.lastName || u.lastName, short: p.short.trim().toUpperCase() || undefined, color: p.color };
  return (
    <ToolFrame title="Mein Profil" icon={<LuUserRound />} subtitle={`${fullName(u)}${u.personalNr ? ` · Personalnr. ${u.personalNr}` : ''}`} steps={['Deine Kontodaten und dein Passwort.', 'Vorname, Nachname, Kürzel, Farbe, E-Mail und Passwort pflegst du selbst; Stufe, Bereiche, Personalnummer und Abteilung ändert die Verwaltung.', 'Jede Änderung wird im Audit-Trail protokolliert. Bestehende Datensätze behalten den Namen von damals.']} audit={{ type: 'system', id: u.id }}>
      <NavPrefsCard />
      <Card title="Konto" icon={<LuUserRound />}>
        <div className="flex flex-wrap items-center gap-4"><Avatar u={preview} size={56} /><div><div className="text-lg font-semibold">{fullName(preview)}</div><div className="text-sm text-slate-500">{u.position}{u.dept ? ` · ${deptLabel(u.dept)}` : ''} · in Formularen als „{displayName(preview)}“</div><div className="mt-1"><LevelBadge l={u.level} /></div></div></div>
        <p className="mt-3 text-sm text-slate-600">{LEVEL_HINT[u.level]}{u.areas ? ` Sichtbare Bereiche: ${u.areas.map((x) => AREA_LABEL[x as Area] ?? x).join(', ')}.` : ''}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-4" data-testid="profile-form">
          <TextField label="Vorname" required value={p.firstName} onChange={(v) => setP({ ...p, firstName: v })} error={!p.firstName.trim() && 'Pflicht'} />
          <TextField label="Nachname" required value={p.lastName} onChange={(v) => setP({ ...p, lastName: v })} error={!p.lastName.trim() && 'Pflicht'} />
          <TextField label="Kürzel" value={p.short} onChange={(v) => setP({ ...p, short: v.toUpperCase() })} hint="leer = Anfangsbuchstaben" error={!shortOk && 'höchstens 4 Buchstaben/Ziffern'} />
          <div><span className="mb-1 block text-sm font-semibold text-slate-700">Farbe</span><div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Farbe">{COLORS.map((col) => <button key={col} type="button" role="radio" aria-checked={p.color.toLowerCase() === col} aria-label={col} onClick={() => setP({ ...p, color: col })} className={cx('h-7 w-7 rounded-full ring-offset-2', p.color.toLowerCase() === col && 'ring-2 ring-slate-800')} style={{ background: col }} />)}</div></div>
        </div>
        <Btn className="mt-3" icon={<LuCheck />} disabled={!changed || !shortOk || !p.firstName.trim() || !p.lastName.trim() || busy === 'p'} onClick={async () => { setBusy('p'); try { await updateProfile(p); toast('Profil gespeichert.'); } catch { /* Hinweis */ } setBusy(''); }} data-testid="profile-save">Speichern</Btn>
        <p className="mt-2 text-xs text-slate-500">Stufe, Bereiche, Personalnummer und Abteilung ändert die Verwaltung.</p>
      </Card>
      <Card title="E-Mail-Adresse (Login)" icon={<LuMail />}>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <TextField label="E-Mail" type="email" value={mail} onChange={setMail} />
          <Btn icon={<LuCheck />} disabled={!MAIL_RE.test(mail.trim()) || mail.trim().toLowerCase() === cloudState().email || busy === 'm'} onClick={async () => { setBusy('m'); const r = await changeEmail(mail); setBusy(''); toast(r ?? 'Bestätigungslinks verschickt – die neue Adresse gilt, sobald du sie bestätigt hast.', r ? 'warn' : 'ok'); }}>Ändern</Btn>
        </div>
      </Card>
      <Card title="Passwort ändern" icon={<LuKeyRound />}>
        <div className="grid gap-3 sm:grid-cols-3" data-testid="pw-form">
          <TextField label="Bisheriges Passwort" type="password" value={a} onChange={setA} />
          <TextField label="Neues Passwort" type="password" value={b} onChange={setB} hint="Regeln deiner Firma(en) prüft der Server" />
          <TextField label="Wiederholen" type="password" value={c} onChange={setC} error={c && b !== c && 'Stimmt nicht überein'} />
        </div>
        <Btn className="mt-3" icon={<LuCheck />} disabled={!a || !b || b !== c || busy === 'pw'} onClick={async () => { setBusy('pw'); const r = await changePassword(a, b); setBusy(''); if (r) toast(r, 'warn'); else { toast('Passwort geändert.'); setA(''); setB(''); setC(''); } }}>Passwort ändern</Btn>
      </Card>
      <Card title="Datenschutz-Einstellungen" icon={<LuShieldCheck />}>
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm" data-testid="speech-consent">
          <p className="text-slate-700"><b>Spracheingabe:</b> {speech ? `erlaubt seit ${fmtDateTime(speech)} (auf diesem Gerät)` : 'nicht erlaubt – vor der ersten Nutzung wird nachgefragt'}. <Link to="/datenschutz" className="font-semibold text-brand-700 underline">Datenschutzerklärung</Link></p>
          {speech && <Btn variant="ghost" small onClick={() => { setSpeechConsent(false); setSpeech(null); toast('Zustimmung zur Spracheingabe widerrufen.'); }}>Zustimmung widerrufen</Btn>}
        </div>
      </Card>
      <Card title="Meine letzten Anmeldungen" icon={<LuShieldCheck />}>
        {logins === null ? <p className="text-sm text-slate-500">Lädt …</p> : logins.length ? <ul className="space-y-0.5 text-sm text-slate-600" data-testid="my-logins">{logins.map((e, i) => <li key={i} className={cx(/Fehlgeschlagen/.test(e.text) && 'font-semibold text-red-700')}>{fmtDateTime(e.at)} · {e.text}</li>)}</ul> : <p className="text-sm text-slate-500">–</p>}
      </Card>
    </ToolFrame>
  );
}
