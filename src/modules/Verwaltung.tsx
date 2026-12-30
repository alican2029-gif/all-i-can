import { FirstReviewSettings } from '../components/FirstReviewSettings';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { LuPalette, LuBuilding2, LuCheck, LuCopy, LuDatabase, LuDownload, LuKeyRound, LuLock, LuLockOpen, LuPencil, LuPlug, LuPlus, LuShieldCheck, LuTrash2, LuUpload, LuUserCheck, LuUserRound, LuUserX, LuUsers, LuX, LuNetwork, LuHash, LuListChecks, LuToggleRight, LuTabletSmartphone, LuBell, LuUserRoundCheck, LuLayers } from 'react-icons/lu';
import { LEVEL_HINT, LEVEL_LABEL, LEVEL_ROLE, type AccessLevel, type Department, type Dept, type SecurityPolicy, type User } from '../types';
import { actM, allDepartments, deptLabel, departments, erpName } from '../lib/masterData';
import { act, factoryReset, getState, useStore } from '../lib/store';
import { AREA_LABEL, MATRIX, areasForRole, usePerm, type Area } from '../lib/perm';
import { Link } from '../lib/router';
import { verifyChain } from '../lib/audit';
import { DEFAULT_SECURITY, actU, displayName, fullName, initials, pwProblems, useCurrentUser, validateUser, type UserInput } from '../lib/auth';
import { cx, fmtDateTime } from '../lib/util';
import { toast } from '../lib/toast';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty, LockBanner, Notice, SelectField, Stat, TextField } from '../components/ui';
import { IntegrationCards } from './Einstellungen';
import { setSpeechConsent, speechConsent } from '../lib/legal';
import { cloudEnabled } from '../lib/db/env';
import { CloudCompanyTab, CloudProfilPage, CloudSecurityTab, CloudUsers } from './CloudKonto';
import { DevicesTab } from './Geraete';
import { NotifyTab } from './Benachrichtigungen';
import { ModuleTab } from './ModuleFunktionen';
import { NumberTab } from './Nummernkreise';
import { RequiredTab } from './Pflichtfelder';
import { DeputyTab } from './Vertretung';
import { BulkTab } from './Massenbearbeitung';
import { BrandingTab } from './Erscheinungsbild';

const STEPS: [string, string, string] = [
  'Zentrale Verwaltung: Benutzerkonten mit Rechte-Stufen, Unternehmensdaten, Sicherheitsrichtlinie, Integrationen und Datensicherung.',
  cloudEnabled
    ? 'Neue Person mit E-Mail (= Login), Vor-/Nachname, Personalnummer, Abteilung, Funktion und Rechte-Stufe einladen; optional die sichtbaren Bereiche einschränken. Die Person bekommt eine E-Mail mit einem Link zum Festlegen ihres Passworts.'
    : 'Neue Person mit Vor-/Nachname, Personalnummer (= Login), Abteilung, Funktion und Rechte-Stufe anlegen; optional die sichtbaren Bereiche einschränken. Die Person bekommt ein Startpasswort und muss es bei der ersten Anmeldung ändern.',
  'Der Name erscheint automatisch in allen Formularen, Verantwortlichen-Listen und in „Meine Aufgaben“. Jede Änderung an Konten wird mit Name und Zeit im Audit-Trail protokolliert. Konten werden deaktiviert statt gelöscht, damit die Historie erhalten bleibt.',
];
const LEVELS: AccessLevel[] = ['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'];
const LEVEL_CLS: Record<AccessLevel, string> = { host: 'bg-rust-100 text-rust-900', admin: 'bg-violet-100 text-violet-800', freigabe: 'bg-emerald-100 text-emerald-800', bearbeiten: 'bg-brand-50 text-brand-800', begrenzt: 'bg-sky-100 text-sky-800', lesen: 'bg-slate-100 text-slate-700' };
const TABS: [string, string, ReactNode][] = [['benutzer', 'Benutzer', <LuUsers key="u" />], ['rechte', 'Rechte-Stufen', <LuShieldCheck key="r" />], ['unternehmen', 'Unternehmen', <LuBuilding2 key="c" />], ['erscheinungsbild', 'Erscheinungsbild', <LuPalette key="e" />], ['module', 'Module & Funktionen', <LuToggleRight key="f" />], ['stammdaten', 'Abteilungen & Stammdaten', <LuNetwork key="m" />], ['nummern', 'Nummernkreise', <LuHash key="n" />], ['pflicht', 'Pflichtfelder', <LuListChecks key="p" />], ['vertretung', 'Vertretungen', <LuUserRoundCheck key="v" />], ['massen', 'Massenbearbeitung', <LuLayers key="x" />], ['sicherheit', 'Sicherheit', <LuLock key="s" />], ['tablets', 'Tablets & PIN', <LuTabletSmartphone key="t" />], ['benachrichtigungen', 'Benachrichtigungen', <LuBell key="b" />], ['integrationen', 'Integrationen', <LuPlug key="i" />], ['daten', 'Daten & Sicherung', <LuDatabase key="d" />]];
export const LevelBadge = ({ l }: { l: AccessLevel }) => <span className={cx('whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold', LEVEL_CLS[l])}>{LEVEL_LABEL[l]}</span>;
const Avatar = ({ u, size = 36 }: { u: User; size?: number }) => <span className="flex shrink-0 items-center justify-center rounded-full font-extrabold text-white" style={{ background: u.color, width: size, height: size, fontSize: size * 0.36 }}>{initials(u)}</span>;
const genPw = () => `Start-${Math.random().toString(36).slice(2, 6).toUpperCase()}${Math.floor(10 + Math.random() * 89)}`;

export function VerwaltungPage({ tab }: { tab?: string }) {
  const perm = usePerm();
  const t = TABS.some(([k]) => k === tab) ? tab! : 'benutzer';
  if (!perm.manageUsers) return <ToolFrame title="Verwaltung" icon={<LuShieldCheck />} steps={STEPS}><LockBanner>Nur Host und Administratoren.</LockBanner></ToolFrame>;
  return (
    <ToolFrame title="Verwaltung" icon={<LuShieldCheck />} subtitle="Benutzer, Rechte, Unternehmen, Sicherheit, Integrationen und Datensicherung" steps={STEPS} status="freigegeben" statusLabel="Aktiv" onExport={() => window.print()}
      ai={<AdminHints />} audit={{ type: 'system', id: '*' }}>
      <nav className="no-print flex flex-wrap gap-1.5" aria-label="Verwaltungsbereiche" data-testid="admin-tabs">
        {TABS.map(([k, l, i]) => <Link key={k} to={`/verwaltung/${k}`} className={cx('inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-semibold', t === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-brand-400')}>{i}{l}</Link>)}
      </nav>
      {t === 'benutzer' && (cloudEnabled ? <CloudUsers /> : <Users />)}
      {t === 'rechte' && <Rights />}
      {t === 'unternehmen' && (cloudEnabled ? <CloudCompanyTab /> : <CompanyTab />)}
      {t === 'erscheinungsbild' && <BrandingTab />}
      {t === 'stammdaten' && <MasterDataTab />}
      {t === 'sicherheit' && (cloudEnabled ? <CloudSecurityTab /> : <SecurityTab />)}
      {t === 'tablets' && <DevicesTab />}
      {t === 'benachrichtigungen' && <NotifyTab />}
      {t === 'module' && <ModuleTab />}
      {t === 'nummern' && <NumberTab />}
      {t === 'pflicht' && <RequiredTab />}
      {t === 'vertretung' && <DeputyTab />}
      {t === 'massen' && <BulkTab />}
      {t === 'integrationen' && <IntegrationCards />}
      {t === 'daten' && <DataTab />}
    </ToolFrame>
  );
}

// =====================================================================================================
function Users() {
  const users = useStore((s) => s.users);
  const me = useCurrentUser()!;
  const [q, setQ] = useState('');
  const [lvl, setLvl] = useState<AccessLevel | ''>('');
  const [showInactive, setShowInactive] = useState(false);
  const [edit, setEdit] = useState<User | 'new' | null>(null);
  const [tmp, setTmp] = useState<{ name: string; pw: string } | null>(null);
  const now = new Date().toISOString();
  const list = users.filter((u) => (showInactive || u.active) && (!lvl || u.level === lvl) && (!q.trim() || `${fullName(u)} ${u.personalNr} ${u.email} ${u.position}`.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.lastName.localeCompare(b.lastName, 'de'));
  const canTouch = (u: User) => u.id !== me.id && u.level !== 'host' && (me.level === 'host' || u.level !== 'admin');
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Aktive Benutzer" value={users.filter((u) => u.active).length} sub={`${users.length} Konten gesamt`} />
        <Stat label="Administratoren" value={users.filter((u) => u.active && (u.level === 'admin' || u.level === 'host')).length} sub="inkl. Host" />
        <Stat label="Nie angemeldet" value={users.filter((u) => u.active && !u.lastLogin).length} tone="amber" />
        <Stat label="Gesperrt" value={users.filter((u) => u.lockedUntil && u.lockedUntil > now).length} tone={users.some((u) => u.lockedUntil && u.lockedUntil > now) ? 'red' : 'green'} sub="nach Fehlversuchen" />
      </div>
      {tmp && <Notice kind="warn"><span data-testid="tmp-pw">Einmal-Passwort für <b>{tmp.name}</b>: <code className="rounded bg-white px-1.5 py-0.5 font-mono text-sm">{tmp.pw}</code></span> – jetzt notieren und persönlich weitergeben. Es wird nicht noch einmal angezeigt; bei der ersten Anmeldung muss ein eigenes Passwort vergeben werden. <button type="button" className="ml-2 inline-flex items-center gap-1 font-semibold underline" onClick={() => { navigator.clipboard?.writeText(tmp.pw); toast('Kopiert.'); }}><LuCopy /> kopieren</button> <button type="button" className="ml-2 underline" onClick={() => setTmp(null)}>schließen</button></Notice>}
      {edit && <UserEditor key={edit === 'new' ? 'new' : edit.id} u={edit === 'new' ? null : edit} onDone={(r) => { setEdit(null); if (r) setTmp(r); }} />}
      <Card>
        <div className="no-print mb-3 flex flex-wrap items-center gap-2">
          <Btn icon={<LuPlus />} onClick={() => setEdit('new')} data-testid="user-new">Benutzer anlegen</Btn>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, Personalnr., E-Mail …" aria-label="Benutzer suchen" className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm sm:max-w-xs" />
          <select value={lvl} onChange={(e) => setLvl(e.target.value as AccessLevel | '')} aria-label="Stufe" className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"><option value="">Alle Stufen</option>{LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select>
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Deaktivierte zeigen</label>
        </div>
        {list.length === 0 ? <Empty>Keine Benutzer in dieser Ansicht.</Empty> : (
          <ul className="space-y-2" data-testid="user-list">
            {list.map((u) => { const locked = !!u.lockedUntil && u.lockedUntil > now; return (
              <li key={u.id} data-user={u.personalNr} className={cx('flex flex-wrap items-center gap-3 rounded-2xl border p-3', !u.active ? 'border-slate-200 bg-slate-50 opacity-70' : locked ? 'border-red-300 bg-red-50/40' : 'border-slate-200 bg-white')}>
                <Avatar u={u} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-slate-900">{fullName(u)}</span><LevelBadge l={u.level} />{u.id === me.id && <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs font-bold text-white">DU</span>}{!u.active && <span className="rounded-full bg-slate-300 px-2 py-0.5 text-xs font-bold text-slate-700">DEAKTIVIERT</span>}{locked && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">GESPERRT</span>}{u.mustChange && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">Startpasswort</span>}</div>
                  <div className="text-xs text-slate-500">Personalnr. {u.personalNr}{u.position ? ` · ${u.position}` : ''}{u.dept && deptLabel(u.dept) !== u.position ? ` · ${deptLabel(u.dept)}` : ''}{u.email ? ` · ${u.email}` : ''}</div>
                  <div className="text-xs text-slate-500">{u.areas ? `Bereiche: ${u.areas.map((a) => AREA_LABEL[a as Area] ?? a).join(', ')}` : 'Alle Bereiche der Stufe'} · {u.lastLogin ? `zuletzt angemeldet ${fmtDateTime(u.lastLogin)}` : 'noch nie angemeldet'}</div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(canTouch(u) || u.id === me.id) && <Btn small variant="secondary" icon={<LuPencil />} onClick={() => setEdit(u)} data-testid="user-edit">Bearbeiten</Btn>}
                  {canTouch(u) && <Btn small variant="secondary" icon={<LuKeyRound />} onClick={() => { const pw = actU.resetPassword(u.id); if (pw) setTmp({ name: fullName(u), pw }); }}>Passwort</Btn>}
                  {canTouch(u) && locked && <Btn small variant="secondary" icon={<LuLockOpen />} onClick={() => actU.unlock(u.id)}>Entsperren</Btn>}
                  {canTouch(u) && <Btn small variant={u.active ? 'danger' : 'success'} icon={u.active ? <LuUserX /> : <LuUserCheck />} onClick={() => actU.setActive(u.id, !u.active)} data-testid="user-toggle">{u.active ? 'Deaktivieren' : 'Aktivieren'}</Btn>}
                  {canTouch(u) && !u.lastLogin && <button type="button" aria-label="Konto entfernen" title="Konto entfernen (nur nie angemeldet, im Audit-Trail vermerkt)" onClick={() => { if (confirm(`${fullName(u)} aus der Liste entfernen? (Nur nie angemeldete Konten, der Vorgang steht im Audit-Trail.)`)) actU.remove(u.id); }} className="px-1 text-red-600"><LuTrash2 /></button>}
                </div>
              </li>
            ); })}
          </ul>
        )}
      </Card>
    </>
  );
}

function UserEditor({ u, onDone }: { u: User | null; onDone: (r?: { name: string; pw: string }) => void }) {
  const me = useCurrentUser()!;
  const self = u?.id === me.id;
  const [f, setF] = useState<UserInput>(() => u ? { personalNr: u.personalNr, firstName: u.firstName, lastName: u.lastName, email: u.email, phone: u.phone, dept: u.dept, position: u.position, site: u.site, level: u.level, areas: u.areas } : { personalNr: '', firstName: '', lastName: '', email: '', phone: '', dept: '', position: '', site: getState().company?.site ?? '', level: 'bearbeiten', areas: null });
  const [pw, setPw] = useState(genPw);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof UserInput>(k: K, v: UserInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const errs = validateUser(f, u?.id);
  const levels = LEVELS.filter((l) => l !== 'host' && (me.level === 'host' || l !== 'admin'));
  const avail = areasForRole(LEVEL_ROLE[f.level]);
  const save = () => {
    setTried(true);
    if (errs.length) { toast('Bitte prüfen: ' + errs[0], 'warn'); return; }
    if (!u) {
      const pr = pwProblems(pw);
      if (pr.length) { toast('Startpasswort braucht ' + pr.join(', '), 'warn'); return; }
      const nu = actU.add(f, pw);
      if (nu) { toast(`${fullName(nu)} angelegt.`); onDone({ name: fullName(nu), pw }); }
    } else { actU.update(u.id, self ? { ...f, level: u.level, areas: u.areas } : f); toast('Gespeichert.'); onDone(); }
  };
  return (
    <Card title={u ? `Benutzer bearbeiten: ${fullName(u)}` : 'Neuen Benutzer anlegen'} icon={<LuUserRound />} right={<button type="button" onClick={() => onDone()} aria-label="Schließen"><LuX /></button>}>
      <div className="grid gap-3 sm:grid-cols-3" data-testid="user-form">
        <TextField label="Vorname" required value={f.firstName} onChange={(v) => set('firstName', v)} error={tried && !f.firstName.trim() && 'Pflicht'} />
        <TextField label="Nachname" required value={f.lastName} onChange={(v) => set('lastName', v)} error={tried && !f.lastName.trim() && 'Pflicht'} />
        <TextField label="Personalnummer (Login)" required value={f.personalNr} onChange={(v) => set('personalNr', v)} error={tried && errs.find((e) => e.startsWith('Personalnummer'))} />
        <TextField label="E-Mail (auch als Login)" type="email" value={f.email} onChange={(v) => set('email', v)} error={tried && errs.find((e) => e.startsWith('E-Mail'))} />
        <TextField label="Telefon" value={f.phone} onChange={(v) => set('phone', v)} />
        <TextField label="Standort / Werk" value={f.site} onChange={(v) => set('site', v)} />
        <SelectField label="Abteilung (steuert Prüf-Routing-Aufgaben)" value={f.dept} options={departments().concat(allDepartments().filter((d) => !d.active && d.code === f.dept)).map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` }))} onChange={(v) => set('dept', v as Dept | '')} placeholder="– keine –" />
        <TextField label="Funktion (erscheint in Klammern)" value={f.position} onChange={(v) => set('position', v)} placeholder="z. B. Montage, QS, Technik" />
        <div className="flex items-end text-xs text-slate-500">In Formularen als <b className="ml-1 text-slate-800">{f.firstName && f.lastName ? displayName(f) : '–'}</b></div>
      </div>
      {!self && (
        <div className="mt-4">
          <div className="mb-1.5 text-sm font-semibold text-slate-700">Rechte-Stufe</div>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" data-testid="level-pick">
            {levels.map((l) => <button key={l} type="button" role="radio" aria-checked={f.level === l} onClick={() => setF((x) => ({ ...x, level: l, areas: null }))} className={cx('rounded-2xl border-2 p-2.5 text-left', f.level === l ? 'border-brand-600 bg-brand-50' : 'border-slate-200 bg-white hover:border-slate-300')}><LevelBadge l={l} /><div className="mt-1 text-xs leading-snug text-slate-600">{LEVEL_HINT[l]}</div></button>)}
          </div>
          <div className="mt-3 rounded-2xl border border-slate-200 p-3">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-700"><input type="checkbox" checked={f.areas === null} onChange={(e) => set('areas', e.target.checked ? null : [...avail])} data-testid="areas-all" /> Alle Bereiche dieser Stufe</label>
            {f.areas !== null && <div className="mt-2 flex flex-wrap gap-1.5" data-testid="areas">{avail.map((a) => { const on = f.areas!.includes(a); return <button key={a} type="button" aria-pressed={on} onClick={() => set('areas', on ? f.areas!.filter((x) => x !== a) : [...f.areas!, a])} className={cx('rounded-full border px-2.5 py-1 text-xs font-semibold', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-500')}>{on ? '✓ ' : ''}{AREA_LABEL[a]}</button>; })}</div>}
            <p className="mt-1.5 text-xs text-slate-500">Begrenzt: Die Person sieht nur die markierten Bereiche (plus „Meine Aufgaben“). Was sie dort darf, bestimmt die Stufe.</p>
          </div>
        </div>
      )}
      {!u && <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"><TextField label="Startpasswort (muss bei erster Anmeldung geändert werden)" value={pw} onChange={setPw} /><Btn variant="secondary" onClick={() => setPw(genPw())}>Neu erzeugen</Btn></div>}
      <div className="mt-4 flex gap-2"><Btn icon={<LuCheck />} onClick={save} data-testid="user-save">{u ? 'Speichern' : 'Anlegen'}</Btn><Btn variant="secondary" onClick={() => onDone()}>Abbrechen</Btn></div>
    </Card>
  );
}

// =====================================================================================================
function Rights() {
  const cols: AccessLevel[] = LEVELS;
  const ADMIN_ROWS: [string, AccessLevel[]][] = [['Benutzer anlegen, bearbeiten, deaktivieren, Passwort zurücksetzen', ['host', 'admin']], ['Administratoren anlegen und bearbeiten', ['host']], ['Unternehmen & Integrationen (n8n) einstellen', ['host', 'admin']], ['Sicherheitsrichtlinie, Datensicherung einspielen, Host übertragen', ['host']]];
  const role = (l: AccessLevel) => LEVEL_ROLE[l];
  const map: Record<string, keyof (typeof MATRIX)[number]> = { melder: 'melder', bearbeiter: 'bearbeiter', leitung: 'leitung', leser: 'leser' };
  const allAreas = (Object.keys(AREA_LABEL) as Area[]).filter((a) => !['einstellungen', 'verwaltung', 'profil'].includes(a));
  const Tick = ({ v }: { v: boolean }) => (v ? <><LuCheck aria-hidden className="mx-auto text-emerald-600" /><span className="sr-only">ja</span></> : <><LuX aria-hidden className="mx-auto text-slate-500" /><span className="sr-only">nein</span></>);
  return (
    <>
      <Card title="Rechte je Stufe" icon={<LuShieldCheck />}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm" data-testid="rights">
            <thead><tr className="border-b text-xs text-slate-500"><th className="py-2 text-left">Recht</th>{cols.map((l) => <th key={l} className="px-1 text-center"><LevelBadge l={l} /></th>)}</tr></thead>
            <tbody>
              {ADMIN_ROWS.map(([r, ls]) => <tr key={r} className="border-b border-slate-100 bg-rust-50/30"><td className="py-1.5 pr-3 font-semibold">{r}</td>{cols.map((l) => <td key={l}><Tick v={ls.includes(l)} /></td>)}</tr>)}
              {MATRIX.map((m) => <tr key={m.recht} className="border-b border-slate-100"><td className="py-1.5 pr-3">{m.recht}</td>{cols.map((l) => <td key={l}><Tick v={!!m[map[role(l)]]} /></td>)}</tr>)}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Sichtbare Bereiche je Stufe" icon={<LuUsers />}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm"><thead><tr className="border-b text-xs text-slate-500"><th className="py-2 text-left">Bereich</th>{cols.map((l) => <th key={l} className="px-1 text-center">{LEVEL_LABEL[l]}</th>)}</tr></thead>
            <tbody>{allAreas.map((a) => <tr key={a} className="border-b border-slate-100"><td className="py-1.5">{AREA_LABEL[a]}</td>{cols.map((l) => <td key={l}><Tick v={(areasForRole(role(l)) as Area[]).includes(a)} /></td>)}</tr>)}</tbody></table>
        </div>
        <p className="mt-2 text-xs text-slate-500">Je Person lassen sich die Bereiche zusätzlich einschränken („Begrenzt“) – aber nie über die Stufe hinaus erweitern.</p>
      </Card>
    </>
  );
}

function CompanyTab() {
  const c = useStore((s) => s.company);
  const [f, setF] = useState(c);
  return (
    <Card title="Unternehmen" icon={<LuBuilding2 />}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Firmenname" value={f.name} onChange={(v) => setF({ ...f, name: v })} />
        <TextField label="Standort / Werk" value={f.site} onChange={(v) => setF({ ...f, site: v })} />
        <div className="sm:col-span-2"><TextField label="Adresse" value={f.address} onChange={(v) => setF({ ...f, address: v })} /></div>
        <div className="sm:col-span-2"><TextField label="Leitsatz (Anmeldeseite)" value={f.claim} onChange={(v) => setF({ ...f, claim: v })} /></div>
      </div>
      <Btn className="mt-3" icon={<LuCheck />} onClick={() => { actU.setCompany(f); toast('Gespeichert.'); }}>Speichern</Btn>
    </Card>
  );
}

function SecurityTab() {
  const perm = usePerm();
  const sec = useStore((s) => s.security) ?? DEFAULT_SECURITY;
  const users = useStore((s) => s.users);
  const [f, setF] = useState<SecurityPolicy>(sec);
  const [to, setTo] = useState(''); const [pw, setPw] = useState('');
  const n = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Number(v) || min));
  return (
    <>
      {!perm.isHost && <LockBanner>Die Sicherheitsrichtlinie ändert nur der Host.</LockBanner>}
      <Card title="Sicherheitsrichtlinie" icon={<LuLock />}>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Passwort-Mindestlänge" type="number" value={String(f.minPw)} disabled={!perm.isHost} onChange={(v) => setF({ ...f, minPw: n(v, 8, 64) })} />
          <label className="flex items-end gap-2 pb-2 text-sm font-semibold text-slate-700"><input type="checkbox" checked={f.requireMixed} disabled={!perm.isHost} onChange={(e) => setF({ ...f, requireMixed: e.target.checked })} /> Groß-/Kleinbuchstaben und Ziffer verlangen</label>
          <TextField label="Automatische Abmeldung nach Inaktivität (Minuten)" type="number" value={String(f.sessionMin)} disabled={!perm.isHost} onChange={(v) => setF({ ...f, sessionMin: n(v, 5, 720) })} />
          <TextField label="Sperre nach Fehlversuchen" type="number" value={String(f.maxFailed)} disabled={!perm.isHost} onChange={(v) => setF({ ...f, maxFailed: n(v, 3, 20) })} />
          <TextField label="Sperrdauer (Minuten)" type="number" value={String(f.lockMin)} disabled={!perm.isHost} onChange={(v) => setF({ ...f, lockMin: n(v, 1, 1440) })} />
        </div>
        <Btn className="mt-3" icon={<LuCheck />} disabled={!perm.isHost} onClick={() => { actU.setSecurity(f); toast('Richtlinie gespeichert.'); }}>Speichern</Btn>
        <div className="mt-3"><Notice kind="info">Prototyp: Konten und Passwort-Hashes liegen lokal in diesem Browser. Für den Mehrplatz-Betrieb wird die Anmeldung auf einen Server-Login (z. B. Supabase Auth mit Zwei-Faktor) umgestellt – Rechte-Stufen und Oberfläche bleiben gleich.</Notice></div>
      </Card>
      {perm.isHost && (
        <Card title="Host-Rolle übertragen" icon={<LuKeyRound />}>
          <p className="mb-2 text-sm text-slate-600">Es gibt genau einen Host. Bei Übergabe (z. B. Nachfolge in der QM-Leitung) wirst du selbst Administrator.</p>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <SelectField label="Neuer Host" value={to} options={users.filter((u) => u.active && u.level === 'admin').map((u) => ({ value: u.id, label: `${fullName(u)} (${u.personalNr})` }))} onChange={setTo} placeholder="– nur Administratoren –" />
            <TextField label="Dein Passwort zur Bestätigung" type="password" value={pw} onChange={setPw} />
            <Btn variant="warn" disabled={!to || !pw} onClick={() => { const r = actU.transferHost(to, pw); if (r) toast(r, 'warn'); else { toast('Host übertragen.'); setPw(''); } }}>Übertragen</Btn>
          </div>
        </Card>
      )}
    </>
  );
}

function DataTab() {
  const perm = usePerm();
  const audit = useStore((s) => s.audit);
  const chain = useMemo(() => verifyChain(audit), [audit]);
  const logins = audit.filter((e) => e.ref === 'Anmeldung').slice(-12).reverse();
  const file = useRef<HTMLInputElement>(null);
  const backup = () => {
    if (!confirm('Die Sicherung enthält Personendaten aller Benutzer und Passwort-Hashes. Nur sicher und zugriffsgeschützt aufbewahren. Jetzt herunterladen?')) return;
    const blob = new Blob([JSON.stringify(getState(), null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `ALL-I-CAN_Sicherung_${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(a.href);
    toast('Sicherung heruntergeladen – sicher aufbewahren (enthält Passwort-Hashes).');
  };
  const restore = async (f: File) => {
    try {
      const s = JSON.parse(await f.text());
      if (!s || s.v !== 1 || !Array.isArray(s.users) || !s.users.some((u: User) => u.level === 'host')) throw new Error('keine gültige ALL-I-CAN-Sicherung');
      if (!confirm(`Sicherung vom ${String(s.audit?.[s.audit.length - 1]?.ts ?? '').slice(0, 10)} einspielen? Alle aktuellen Daten werden ersetzt.`)) return;
      localStorage.setItem('allican.qm.v1', JSON.stringify(s));
      location.reload();
    } catch (e) { toast('Einspielen nicht möglich: ' + (e as Error).message, 'err'); }
  };
  return (
    <>
      <Card title="Audit-Trail & Integrität" icon={<LuShieldCheck />}>
        <p className="text-sm text-slate-700">{audit.length} Einträge – Hash-Kette <b className={chain.ok ? 'text-emerald-700' : 'text-red-700'}>{chain.ok ? 'intakt ✓' : `gebrochen bei Eintrag ${chain.brokenAt}`}</b>.</p>
        <h3 className="mb-1 mt-3 text-xs font-bold uppercase tracking-wide text-slate-500">Letzte Anmeldungen</h3>
        <ul className="space-y-0.5 text-xs text-slate-600" data-testid="login-log">{logins.map((e) => <li key={e.id}>{fmtDateTime(e.ts)} · {e.text}</li>)}</ul>
      </Card>
      <Card title="Datensicherung" icon={<LuDatabase />}>
        <div className="mb-3" data-testid="backup-warning"><Notice kind="warn"><b>Vertraulich:</b> Die Sicherung enthält alle Daten dieser Installation – Personendaten aller Benutzer, Passwort-Hashes, Audit-Trail und Anmeldeprotokoll. Nur verschlüsselt und zugriffsgeschützt aufbewahren, nicht per E-Mail versenden, nicht in geteilte Ordner legen. Siehe <Link to="/datenschutz" className="font-semibold underline">Datenschutzerklärung</Link>, Abschnitt 8.</Notice></div>
        <div className="flex flex-wrap gap-2">
          <Btn icon={<LuDownload />} onClick={backup} data-testid="backup">Sicherung herunterladen (.json)</Btn>
          {!cloudEnabled && <Btn variant="secondary" icon={<LuUpload />} disabled={!perm.isHost} onClick={() => file.current?.click()}>Sicherung einspielen</Btn>}
          <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) restore(f); e.target.value = ''; }} />
          {!cloudEnabled && <Btn variant="danger" disabled={!perm.isHost} onClick={() => { if (confirm('Alle Fachdaten zurücksetzen und Beispielfälle neu laden? Benutzer und Einstellungen bleiben erhalten.')) { act.resetDemo(); toast('Beispieldaten neu geladen.'); } }}>Fachdaten auf Beispieldaten zurücksetzen</Btn>}
        </div>
        <p className="mt-2 text-xs text-slate-500">{cloudEnabled
          ? 'Die Daten der Firma liegen in Supabase (EU/Frankfurt) und werden dort nie gelöscht; Datensätze werden nur deaktiviert oder archiviert. Demo-Daten für eine neue Firma spielt der Betreiber beim Anlegen ein.'
          : 'Einspielen und Zurücksetzen nur durch den Host. Benutzer, Unternehmen und Sicherheit bleiben beim Zurücksetzen erhalten.'}</p>
      </Card>
      <FactoryResetCard enabled={perm.isHost} />
    </>
  );
}

/** Werkszustand: löscht ALLE Daten dieses Browsers – nur Host, doppelte Bestätigung. Lokaler Prototyp: inkl. Benutzer, Dateien,
 *  Audit-Trail. Mit Supabase (AP 1k): nur Zwischenspeicher, Geräte-Einstellungen und Anmeldung – die Firma am Server bleibt unberührt. */
function FactoryResetCard({ enabled }: { enabled: boolean }) {
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = word.trim().toUpperCase() === 'WERKSZUSTAND';
  return (
    <Card title="Werkszustand herstellen" icon={<LuTrash2 />}>
      {cloudEnabled
        ? <Notice kind="info"><b>Nur dieses Gerät:</b> Entfernt in diesem Browser den Zwischenspeicher (Dateien, Fotos), die Geräte-Einstellungen (n8n-Webhook, KI-Anbindung) und die Anmeldung. Die Daten der Firma in Supabase – Fachdaten, Dateien, Benutzer und Audit-Trail – bleiben vollständig erhalten; nach der nächsten Anmeldung lädt die App sie neu.</Notice>
        : <Notice kind="warn"><b>Unwiderruflich:</b> Löscht in diesem Browser alle Daten von ALL I CAN – Benutzer, Unternehmen, Fachdaten, Fotos und Dateien sowie den Audit-Trail. Danach startet die App mit der Ersteinrichtung. Vorher eine Sicherung herunterladen. Daten auf anderen Geräten bleiben unberührt.</Notice>}
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <TextField label="Zur Bestätigung WERKSZUSTAND eingeben" value={word} onChange={setWord} disabled={!enabled || busy} />
        <Btn variant="danger" disabled={!enabled || !ok || busy} data-testid="factory-reset" onClick={async () => { if (!confirm(cloudEnabled ? 'Zwischenspeicher und Anmeldung in diesem Browser entfernen? Die Daten am Server bleiben erhalten.' : 'Wirklich alle Daten in diesem Browser löschen?')) return; setBusy(true); await factoryReset(); }}>{cloudEnabled ? 'Gerät zurücksetzen & neu anmelden' : 'Alles löschen & neu starten'}</Btn>
      </div>
      {!enabled && <p className="mt-2 text-xs text-slate-500">Nur der Host darf den Werkszustand herstellen.</p>}
    </Card>
  );
}

// ---- Stammdaten je Firma: Abteilungen & ERP-Name (Systemname) ------------------------------------------------------
function MasterDataTab() {
  const list = useStore((s) => allDepartments(s));
  const erp = useStore((s) => s.settings.erpName ?? '');
  const users = useStore((s) => s.users);
  const rules = useStore((s) => s.routingRules);
  const [form, setForm] = useState<{ v: Department; isNew: boolean } | null>(null);
  const [erpDraft, setErpDraft] = useState(erp);
  const uses = (c: Dept) => users.filter((u) => u.active && u.dept === c).length + rules.filter((r) => r.dept === c).length;
  const save = () => { if (form && actM.saveDepartment(form.v, form.isNew)) { toast('Abteilung gespeichert.'); setForm(null); } };
  return (
    <>
      <Card title="Abteilungen" icon={<LuNetwork />} right={!form ? <Btn small variant="secondary" icon={<LuPlus />} onClick={() => setForm({ v: { code: '', name: '', active: true }, isNew: true })}>Abteilung</Btn> : undefined}>
        <p className="mb-2 text-xs text-slate-600">Abteilungen steuern, wer im Prüf-Routing welche Aufgabe sieht, und dienen als Zielgruppe in der Dokumentensteuerung. Kürzel bleiben fest (Verknüpfungen), Namen sind frei änderbar. Nicht mehr benötigte Abteilungen werden deaktiviert, nie gelöscht. <b>WE</b> und <b>QS</b> sind Systemabteilungen des Prüf-Routings.</p>
        <table className="w-full text-left text-sm" data-testid="departments">
          <thead><tr className="border-b text-xs uppercase text-slate-500"><th className="py-1.5 pr-2">Kürzel</th><th className="pr-2">Name</th><th className="pr-2">Verwendet</th><th className="pr-2">Status</th><th /></tr></thead>
          <tbody>{list.map((d) => (
            <tr key={d.code} className={cx('border-b border-slate-100', !d.active && 'text-slate-400')}>
              <td className="py-1.5 pr-2 font-mono font-bold">{d.code}</td><td className="pr-2">{d.name}{d.system && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 text-xs font-bold text-slate-600">System</span>}</td>
              <td className="pr-2 text-xs">{uses(d.code)}×</td><td className="pr-2 text-xs">{d.active ? 'aktiv' : 'deaktiviert'}</td>
              <td className="text-right"><Btn small variant="secondary" icon={<LuPencil />} onClick={() => setForm({ v: { ...d }, isNew: false })}>Bearbeiten</Btn></td>
            </tr>
          ))}</tbody>
        </table>
        {form && (
          <div className="mt-3 grid gap-3 rounded-xl border border-brand-200 bg-brand-50/40 p-3 sm:grid-cols-[8rem_1fr_auto] sm:items-end">
            <TextField label="Kürzel" required value={form.v.code} onChange={(v) => setForm({ ...form, v: { ...form.v, code: v } })} disabled={!form.isNew} hint="1–6 Zeichen" />
            <TextField label="Name" required value={form.v.name} onChange={(v) => setForm({ ...form, v: { ...form.v, name: v } })} />
            {!form.isNew && !form.v.system ? <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={form.v.active} onChange={(e) => setForm({ ...form, v: { ...form.v, active: e.target.checked } })} /> aktiv</label> : <span />}
            <div className="flex gap-2 sm:col-span-3"><Btn icon={<LuCheck />} onClick={save}>Speichern</Btn><Btn variant="secondary" onClick={() => setForm(null)}>Abbrechen</Btn></div>
          </div>
        )}
      </Card>
      <FirstReviewSettings />
      <Card title="ERP- / Warenwirtschaftssystem">
        <p className="mb-2 text-xs text-slate-600">Name des Systems, aus dem Bestellungen und Liefermengen importiert werden (erscheint bei Import, Umbuchung und Prüfhaken). Lagerorte und Lagerplätze stehen unter System → Prüfregeln & Lagerplätze.</p>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
          <TextField label="Systemname" value={erpDraft} onChange={setErpDraft} placeholder="ERP" hint={`Aktuell: ${erpName()}`} />
          <Btn icon={<LuCheck />} disabled={erpDraft.trim() === erp.trim()} onClick={() => { actM.setErpName(erpDraft); toast('Gespeichert.'); }}>Speichern</Btn>
        </div>
      </Card>
    </>
  );
}

function AdminHints() {
  const users = useStore((s) => s.users);
  const never = users.filter((u) => u.active && !u.lastLogin && Date.now() - new Date(u.createdAt).getTime() > 14 * 86400000);
  const admins = users.filter((u) => u.active && (u.level === 'admin' || u.level === 'host'));
  const demo = users.filter((u) => u.active && u.createdBy !== 'Ersteinrichtung' && /^(100[2-7]|9001)$/.test(u.personalNr));
  return (
    <Card tone="ai" title="Hinweise" icon={<LuShieldCheck className="text-amber-500" />}>
      <ul className="space-y-2 text-xs text-slate-700" data-testid="admin-hints">
        {admins.length < 2 && <li><b>Vertretung:</b> Nur {admins.length} Person mit Verwaltungsrechten – mindestens einen Administrator als Vertretung anlegen.</li>}
        {demo.length > 0 && <li><b>Beispiel-Team aktiv:</b> {demo.length} Testkonten mit bekanntem Passwort – vor dem Echtbetrieb deaktivieren.</li>}
        {never.length > 0 && <li><b>Nie angemeldet (&gt; 14 Tage):</b> {never.map((u) => fullName(u)).join(', ')} – noch gebraucht?</li>}
        <li className="text-slate-500">Konten mit Historie werden deaktiviert statt gelöscht – Audit-Trail und Verantwortlichkeiten bleiben nachvollziehbar (ISO 9001, 7.5).</li>
      </ul>
    </Card>
  );
}

// =====================================================================================================
export function ProfilPage() {
  return cloudEnabled ? <CloudProfilPage /> : <LocalProfilPage />;
}

function LocalProfilPage() {
  const u = useCurrentUser();
  const audit = useStore((s) => s.audit);
  const [mail, setMail] = useState(u?.email ?? ''); const [phone, setPhone] = useState(u?.phone ?? '');
  const [a, setA] = useState(''); const [b, setB] = useState(''); const [c, setC] = useState('');
  const [speech, setSpeech] = useState(speechConsent());
  if (!u) return null;
  const mine = audit.filter((e) => e.ref === 'Anmeldung' && e.entityId === u.id).slice(-8).reverse();
  return (
    <ToolFrame title="Mein Profil" icon={<LuUserRound />} subtitle={`${fullName(u)} · Personalnr. ${u.personalNr}`} steps={['Deine Kontodaten und dein Passwort.', 'E-Mail und Telefon kannst du selbst pflegen, Name, Personalnummer und Rechte ändert die Verwaltung.', 'Jede Änderung wird im Audit-Trail protokolliert.']} audit={{ type: 'system', id: u.id }}>
      <Card title="Konto" icon={<LuUserRound />}>
        <div className="flex flex-wrap items-center gap-4"><Avatar u={u} size={56} /><div><div className="text-lg font-semibold">{fullName(u)}</div><div className="text-sm text-slate-500">{u.position}{u.dept ? ` · ${deptLabel(u.dept)}` : ''} · in Formularen als „{displayName(u)}“</div><div className="mt-1"><LevelBadge l={u.level} /></div></div></div>
        <p className="mt-3 text-sm text-slate-600">{LEVEL_HINT[u.level]}{u.areas ? ` Sichtbare Bereiche: ${u.areas.map((x) => AREA_LABEL[x as Area] ?? x).join(', ')}.` : ''}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <TextField label="E-Mail" value={mail} onChange={setMail} />
          <TextField label="Telefon" value={phone} onChange={setPhone} />
          <Btn icon={<LuCheck />} onClick={() => { const e = validateUser({ ...u, email: mail, phone }, u.id).filter((x) => x.startsWith('E-Mail')); if (e.length) return toast(e[0], 'warn'); actU.update(u.id, { email: mail, phone }); toast('Gespeichert.'); }}>Speichern</Btn>
        </div>
      </Card>
      <Card title="Passwort ändern" icon={<LuKeyRound />}>
        <div className="grid gap-3 sm:grid-cols-3" data-testid="pw-form">
          <TextField label="Bisheriges Passwort" type="password" value={a} onChange={setA} />
          <TextField label="Neues Passwort" type="password" value={b} onChange={setB} hint={pwProblems(b).length && b ? 'Braucht ' + pwProblems(b).join(', ') : undefined} />
          <TextField label="Wiederholen" type="password" value={c} onChange={setC} error={c && b !== c && 'Stimmt nicht überein'} />
        </div>
        <Btn className="mt-3" icon={<LuCheck />} disabled={!a || !b || b !== c} onClick={() => { const r = actU.changePassword(a, b); if (r) toast(r, 'warn'); else { toast('Passwort geändert.'); setA(''); setB(''); setC(''); } }}>Passwort ändern</Btn>
      </Card>
      <Card title="Datenschutz-Einstellungen" icon={<LuShieldCheck />}>
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm" data-testid="speech-consent">
          <p className="text-slate-700"><b>Spracheingabe:</b> {speech ? `erlaubt seit ${fmtDateTime(speech)} (auf diesem Gerät)` : 'nicht erlaubt – vor der ersten Nutzung wird nachgefragt'}. <Link to="/datenschutz" className="font-semibold text-brand-700 underline">Datenschutzerklärung</Link></p>
          {speech && <Btn variant="secondary" small onClick={() => { setSpeechConsent(false); setSpeech(null); toast('Zustimmung zur Spracheingabe widerrufen.'); }}>Zustimmung widerrufen</Btn>}
        </div>
      </Card>
      <Card title="Meine letzten Anmeldungen" icon={<LuShieldCheck />}>
        {mine.length ? <ul className="space-y-0.5 text-sm text-slate-600">{mine.map((e) => <li key={e.id}>{fmtDateTime(e.ts)} · {e.text}</li>)}</ul> : <p className="text-sm text-slate-500">–</p>}
      </Card>
    </ToolFrame>
  );
}
