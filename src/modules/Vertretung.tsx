// Vertreterregelung (E3-3): Verwaltung → „Vertretungen“ (Host/Administrator, alle Personen) und die Karte „Ich bin abwesend“ in Meine Aufgaben
// (jede Person für die eigene Abwesenheit). Die Vertretung ändert nur die Zustellung, nie die Rechte; Server prüft Rechte, Zeitraum, Ketten und
// Überschneidung verbindlich, jede Änderung steht im Audit-Trail. Nie vom Tablet. Nur mit Datenbank (Supabase).
import { useEffect, useMemo, useState } from 'react';
import { LuCalendarOff, LuCheck, LuClipboardList, LuUserRoundCheck, LuX } from 'react-icons/lu';
import { dbMessage } from '../lib/db/client';
import { loadDeputyActsCloud, returnSeenCloud, revokeDeputyCloud, saveDeputyCloud } from '../lib/db/vertretung';
import {
  DEPUTY_MAX_DAYS, DEPUTY_NOTE_MAX, DEPUTY_STATE_LABEL, LEVEL_LABEL, actLine, checkDeputyInput, levelWarning, myDeputy, rangeLabel, representing, unseenReturns,
  type DeputyActRow, type DeputyRow, type DeputyState,
} from '../lib/deputyLogic';
import { useDeputies } from '../lib/vertretungStore';
import { Btn, Card, Notice } from '../components/ui';
import { toast } from '../lib/toast';
import { cx, fmtDateTime } from '../lib/util';

const STATE_CLS: Record<DeputyState, string> = { aktiv: 'bg-emerald-100 text-emerald-800', geplant: 'bg-brand-50 text-brand-800', abgelaufen: 'bg-slate-100 text-slate-600', beendet: 'bg-slate-100 text-slate-600' };
const addDaysISO = (iso: string, n: number) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const input = 'w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm';

/** Formular „Vertretung anlegen“. admin = Host/Administrator (beliebige Person, Nachtrag erlaubt); sonst nur die eigene Abwesenheit. */
function DeputyForm({ admin }: { admin: boolean }) {
  const { list, reload } = useDeputies();
  const today = list?.today ?? '';
  const people = list?.people ?? [];
  const [absent, setAbsent] = useState('');
  const [deputy, setDeputy] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const absentUser = admin ? absent : list?.me ?? '';
  const f = from || today;
  const t = to || f;
  const problem = list && absentUser && deputy ? checkDeputyInput({ absent: absentUser, deputy, from: f, to: t, note }, list.rows, list.today, admin, people) : null;
  const warn = levelWarning(people.find((p) => p.user === absentUser)?.level ?? null, people.find((p) => p.user === deputy)?.level ?? null);
  const ready = !!absentUser && !!deputy && !problem && !busy;
  const save = async () => {
    setBusy(true);
    try {
      await saveDeputyCloud(absentUser, deputy, f, t, note.trim());
      toast('Vertretung angelegt.');
      setDeputy(''); setNote(''); setFrom(''); setTo('');
      await reload();
    } catch (e) { toast(dbMessage(e), 'warn'); }
    setBusy(false);
  };
  return (
    <div className="space-y-3" data-testid="deputy-form">
      <div className="grid gap-3 md:grid-cols-2">
        {admin && (
          <label className="text-xs font-semibold text-slate-600">Abwesende Person
            <select className={input} value={absent} onChange={(e) => setAbsent(e.target.value)} data-testid="deputy-absent">
              <option value="">– wählen –</option>
              {people.map((p) => <option key={p.user} value={p.user}>{p.name} ({LEVEL_LABEL[p.level] ?? p.level})</option>)}
            </select>
          </label>
        )}
        <label className="text-xs font-semibold text-slate-600">Vertretung
          <select className={input} value={deputy} onChange={(e) => setDeputy(e.target.value)} data-testid="deputy-deputy">
            <option value="">– wählen –</option>
            {people.filter((p) => p.user !== absentUser).map((p) => <option key={p.user} value={p.user}>{p.name} ({LEVEL_LABEL[p.level] ?? p.level})</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600">Von
          <input type="date" className={input} value={f} min={admin ? undefined : today} onChange={(e) => { setFrom(e.target.value); if (to && e.target.value > to) setTo(e.target.value); }} data-testid="deputy-from" />
        </label>
        <label className="text-xs font-semibold text-slate-600">Bis (einschließlich, höchstens {DEPUTY_MAX_DAYS / 7} Wochen)
          <input type="date" className={input} value={t} min={f} max={f ? addDaysISO(f, DEPUTY_MAX_DAYS - 1) : undefined} onChange={(e) => setTo(e.target.value)} data-testid="deputy-to" />
        </label>
      </div>
      <label className="block text-xs font-semibold text-slate-600">Notiz (optional, z. B. Urlaub – erreichbar unter …)
        <input className={input} value={note} maxLength={DEPUTY_NOTE_MAX} onChange={(e) => setNote(e.target.value)} data-testid="deputy-note" />
      </label>
      {problem && <Notice kind="warn">{problem}</Notice>}
      {warn && !problem && <Notice kind="info">{warn}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        <Btn variant="success" icon={<LuCheck />} disabled={!ready} onClick={() => void save()} data-testid="deputy-save">Vertretung anlegen</Btn>
        <span className="text-xs text-slate-500">Aufgaben der abwesenden Person erscheinen zusätzlich bei der Vertretung, Benachrichtigungen kommen als Kopie. Rechte ändern sich nicht.</span>
      </div>
    </div>
  );
}

/** Handlungen „im Auftrag“ einer Vertretung (Host/Administrator und die Beteiligten sehen sie; Server-RLS) */
function ActsList({ rows }: { rows: DeputyActRow[] }) {
  if (!rows.length) return <p className="text-xs text-slate-500">Keine Handlungen im Auftrag protokolliert.</p>;
  return <ul className="space-y-0.5 text-xs text-slate-700" data-testid="acts-list">{rows.map((a, i) => <li key={i}><span className="text-slate-500">{fmtDateTime(a.at)}</span> · {actLine(a)}</li>)}</ul>;
}
function ActsToggle({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [acts, setActs] = useState<DeputyActRow[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!open || acts) return;
    loadDeputyActsCloud(id).then(setActs).catch((e) => setErr(dbMessage(e)));
  }, [open, acts, id]);
  return (
    <div className="mt-1">
      <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="acts-toggle"><LuClipboardList /> Im Auftrag erledigt</button>
      {open && <div className="mt-1">{err ? <span className="text-xs text-red-700">{err}</span> : acts ? <ActsList rows={acts} /> : <span className="text-xs text-slate-500">Lädt …</span>}</div>}
    </div>
  );
}

function DeputyTable({ rows, me, admin, onRevoke, busy }: { rows: DeputyRow[]; me: string | null; admin: boolean; onRevoke: (r: DeputyRow) => void; busy: boolean }) {
  if (!rows.length) return <p className="text-sm text-slate-500" data-testid="deputy-empty">Keine Vertretungen.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm" data-testid="deputy-table">
        <thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500"><th className="py-2 pr-3">Abwesend</th><th className="pr-3">Vertretung</th><th className="pr-3">Zeitraum</th><th className="pr-3">Stand</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => {
            const canEnd = (r.state === 'aktiv' || r.state === 'geplant') && (admin || r.absentUser === me || r.deputyUser === me);
            return (
              <tr key={r.id} className="border-b border-slate-100 align-top" data-deputy={r.id}>
                <td className="py-2 pr-3 font-medium text-slate-900">{r.absentName}{r.absentUser === me && <span className="ml-1 text-xs text-slate-500">(du)</span>}</td>
                <td className="pr-3">{r.deputyName}{r.deputyUser === me && <span className="ml-1 text-xs text-slate-500">(du)</span>}{r.note && <div className="text-xs text-slate-500">{r.note}</div>}{r.state !== 'geplant' && <ActsToggle id={r.id} />}</td>
                <td className="pr-3 whitespace-nowrap">{rangeLabel(r.from, r.to)}</td>
                <td className="pr-3"><span className={cx('rounded-full px-2 py-0.5 text-xs font-bold', STATE_CLS[r.state])}>{DEPUTY_STATE_LABEL[r.state]}</span>{r.revokedBy && <div className="text-[11px] text-slate-500">beendet von {r.revokedBy}</div>}</td>
                <td className="text-right">{canEnd && <Btn small variant="secondary" icon={<LuX />} disabled={busy} onClick={() => onRevoke(r)} data-testid="deputy-revoke">Beenden</Btn>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function useRevoke() {
  const { reload } = useDeputies();
  const [busy, setBusy] = useState(false);
  const revoke = async (r: DeputyRow) => {
    if (!window.confirm(`Vertretung für ${r.absentName} (${rangeLabel(r.from, r.to)}) beenden? Bereits protokollierte Handlungen bleiben erhalten.`)) return;
    setBusy(true);
    try { await revokeDeputyCloud(r.id); toast('Vertretung beendet.'); await reload(); } catch (e) { toast(dbMessage(e), 'warn'); }
    setBusy(false);
  };
  return { busy, revoke };
}

const Unavailable = ({ error, loading, enabled, device }: { error: string; loading: boolean; enabled: boolean; device?: boolean }) => (
  <>
    {!enabled && <Notice kind="info">Lokaler Prototyp-Modus: Vertretungen gibt es nur mit Datenbank (Supabase).</Notice>}
    {enabled && error && <Notice kind="err">{error}</Notice>}
    {enabled && loading && <p className="text-sm text-slate-500">Lädt …</p>}
    {device && <Notice kind="info">Am Tablet nur lesen – Vertretungen legt eine Person an ihrem eigenen Konto oder ein Administrator an.</Notice>}
  </>
);

/** Verwaltung → Vertretungen */
export function DeputyTab() {
  const d = useDeputies();
  const { busy, revoke } = useRevoke();
  const admin = !!d.list?.canAdmin;
  return (
    <div className="space-y-4" data-testid="deputy-tab">
      <Unavailable error={d.error} loading={d.loading && !d.list} enabled={d.enabled} device={d.list?.device} />
      {d.list && admin && (
        <Card title="Vertretung anlegen" icon={<LuUserRoundCheck />}>
          <DeputyForm admin />
        </Card>
      )}
      {d.list && (
        <Card title="Alle Vertretungen" icon={<LuCalendarOff />} right={<span className="text-xs text-slate-500">laufende, geplante und der letzten 180 Tage</span>}>
          <DeputyTable rows={d.list.rows} me={d.list.me} admin={admin} onRevoke={(r) => void revoke(r)} busy={busy} />
        </Card>
      )}
      <p className="text-xs text-slate-500">
        Regeln: höchstens {DEPUTY_MAX_DAYS / 7} Wochen je Eintrag, keine Ketten (A → B → C), keine Überschneidung bei derselben Person. Lesebestätigungen, Unterweisungen und Schulungsteilnahme bleiben persönlich.
        Angelegt und beendet wird nur im Audit-Trail sichtbar; nichts wird gelöscht.
      </p>
    </div>
  );
}

/** Meine Aufgaben → „Ich bin abwesend“ (eigene Abwesenheit) mit Hinweisen „Du wirst vertreten“ / „Du vertrittst“ */
export function AbsenceCard() {
  const d = useDeputies();
  const { busy, revoke } = useRevoke();
  const [open, setOpen] = useState(false);
  const list = d.list;
  const mine = useMemo(() => (list ? list.rows.filter((r) => r.absentUser === list.me && (r.state === 'aktiv' || r.state === 'geplant')) : []), [list]);
  const back = useMemo(() => unseenReturns(d.returns), [d.returns]);
  const [seenBusy, setSeenBusy] = useState(false);
  const seen = async (id: string) => {
    setSeenBusy(true);
    try { await returnSeenCloud(id); await d.reload(); } catch (e) { toast(dbMessage(e), 'warn'); }
    setSeenBusy(false);
  };
  if (!d.enabled) return null;
  if (!list) return d.error ? <Notice kind="err">{d.error}</Notice> : null;
  const cover = representing(list);
  const mineNow = myDeputy(list);
  const device = list.device;
  return (
    <Card title="Abwesenheit & Vertretung" icon={<LuCalendarOff />} right={!device && <Btn small variant={open ? 'secondary' : 'primary'} onClick={() => setOpen(!open)} data-testid="absence-toggle">{open ? 'Schließen' : 'Ich bin abwesend'}</Btn>}>
      <div className="space-y-3" data-testid="absence-card">
        {mineNow && <Notice kind="info">Du wirst bis {rangeLabel(mineNow.to, mineNow.to)} von <b>{mineNow.deputyName}</b> vertreten. Deine Aufgaben erscheinen dort zusätzlich, deine Benachrichtigungen kommen als Kopie dorthin.</Notice>}
        {cover.map((r) => <Notice key={r.id} kind="info">Du vertrittst <b>{r.absentName}</b> bis {rangeLabel(r.to, r.to)}: Aufgaben siehst du unten in der Gruppe „In Vertretung“.</Notice>)}
        {back.map((r) => (
          <div key={r.id} className="rounded-2xl border border-brand-200 bg-brand-50/60 p-3" data-testid="return-overview" data-return={r.id}>
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-sm text-slate-900">Während deiner Abwesenheit ({rangeLabel(r.from, r.to)})</b>
              <span className="text-xs text-slate-600">vertreten von {r.deputyName}</span>
              {!device && <Btn small variant="secondary" icon={<LuCheck />} disabled={seenBusy} onClick={() => void seen(r.id)} className="ml-auto" data-testid="return-seen">Gesehen</Btn>}
            </div>
            <div className="mt-1.5"><ActsList rows={r.acts} /></div>
          </div>
        ))}
        {open && !device && <DeputyForm admin={false} />}
        {mine.length > 0 && <DeputyTable rows={mine} me={list.me} admin={false} onRevoke={(r) => void revoke(r)} busy={busy} />}
        {!mineNow && !cover.length && !mine.length && !back.length && !open && <p className="text-xs text-slate-500">Keine Abwesenheit eingetragen. Wenn du ausfällst, lege hier eine Vertretung an – deine Aufgaben und Benachrichtigungen gehen währenddessen zusätzlich an sie.</p>}
      </div>
    </Card>
  );
}
