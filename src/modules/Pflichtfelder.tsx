// Verwaltung → „Pflichtfelder“ (Phase E, E2-6): je Formular festlegen, welche Angaben beim Anlegen oder erst beim Abschließen
// Pflicht sind. Die Server-Prüfung gilt erst, wenn Host/Administrator ein Formular aktiviert („Server-Prüfung an“); bis dahin
// prüft nur der Browser mit den Standardpflichten. Kernfelder sind fest. Ändern nur Host/Administrator (Server prüft verbindlich).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LuCheck, LuListChecks } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { cloudEnabled } from '../lib/db/env';
import { loadRequiredCloud, saveRequiredCloud } from '../lib/db/pflichtfelder';
import { dbMessage } from '../lib/db/client';
import { LEVEL_LABEL, defaultFormRows, visibleForms, type RequiredFormRow, type RequiredLevel } from '../lib/requiredLogic';
import { setRequiredCache } from '../lib/requiredStore';
import { Btn, Card, Notice } from '../components/ui';
import { toast } from '../lib/toast';
import { cx } from '../lib/util';

const COND: Record<string, string> = { 'origin=reklamation': 'nur bei Kundenreklamation', 'kind=EXT': 'nur bei externen Dokumenten', 'doc_mode=text': 'nur bei Inhaltsart Text' };

export function RequiredTab() {
  const perm = usePerm();
  const features = useStore((s) => s.features);
  const [rows, setRows] = useState<RequiredFormRow[] | null>(null);
  const [draft, setDraft] = useState<Record<string, Record<string, RequiredLevel>>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const edit = perm.editSettings && cloudEnabled;

  const reload = useCallback(async () => {
    setErr('');
    try { const r = cloudEnabled ? await loadRequiredCloud() : defaultFormRows(); setRows(r); setRequiredCache(r); setDraft({}); }
    catch (e) { setErr(dbMessage(e)); setRows([]); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const shown = useMemo(() => visibleForms(rows ?? [], features), [rows, features]);
  const levelOf = (f: RequiredFormRow, field: string) => draft[f.form]?.[field] ?? f.fields.find((x) => x.field === field)!.level;
  const dirty = (f: RequiredFormRow) => f.fields.some((x) => !x.core && levelOf(f, x.field) !== x.level);
  const body = (f: RequiredFormRow) => Object.fromEntries(f.fields.filter((x) => !x.core).map((x) => [x.field, levelOf(f, x.field)])) as Record<string, RequiredLevel>;

  const save = async (f: RequiredFormRow, msg: string) => {
    setBusy(true);
    try { const out = await saveRequiredCloud(f.form, body(f)); setRows(out); setRequiredCache(out); setDraft((d) => ({ ...d, [f.form]: {} })); toast(msg); }
    catch (e) { toast(dbMessage(e), 'warn'); }
    setBusy(false);
  };
  const off = async (f: RequiredFormRow) => {
    setBusy(true);
    try { const out = await saveRequiredCloud(f.form, null); setRows(out); setRequiredCache(out); setDraft((d) => ({ ...d, [f.form]: {} })); toast(`„${f.label}“: Server-Prüfung ausgeschaltet.`); }
    catch (e) { toast(dbMessage(e), 'warn'); }
    setBusy(false);
  };

  return (
    <div className="space-y-4" data-testid="required-tab">
      {!cloudEnabled && <Notice kind="info">Lokaler Prototyp-Modus: Es gelten die Standardpflichten im Formular. Einstellbar sind Pflichtfelder nur mit Datenbank (Supabase).</Notice>}
      {cloudEnabled && !perm.editSettings && <Notice kind="info">Nur lesen – Pflichtfelder ändern Host und Administratoren.</Notice>}
      {err && <Notice kind="err">{err}</Notice>}
      {rows === null && <p className="text-sm text-slate-500">Lädt …</p>}
      {shown.map((f) => (
        <Card key={f.form} title={`Pflichtfelder: ${f.label}`} icon={<LuListChecks />}>
          <div data-testid={`required-form-${f.form}`}>
            <p className="mb-2 text-sm text-slate-600">Abschluss = {f.target}. „Beim Anlegen“ prüft Formular und – nach Aktivierung – der Server; „beim Abschließen“ prüft der Server am Statuswechsel. Fotos prüft der Server nie beim Anlegen.</p>
            <p className="mb-3 text-sm">
              <span className={cx('rounded-full px-2 py-0.5 text-xs font-bold', f.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700')} data-testid={`required-state-${f.form}`}>{f.active ? 'Server-Prüfung an' : 'Server-Prüfung aus – nur Standardpflichten im Formular'}</span>
              {f.active && f.since && <span className="ml-2 text-xs text-slate-500">seit {f.since}</span>}
            </p>
            <table className="w-full max-w-3xl text-sm">
              <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2 pr-2">Angabe</th><th className="pr-2">Gilt</th><th>Pflicht</th></tr></thead>
              <tbody>
                {f.fields.map((x) => (
                  <tr key={x.field} className="border-b border-slate-100">
                    <td className="py-2 pr-2 font-medium text-slate-900">{x.label}{x.core && <span className="ml-1 rounded-full bg-slate-100 px-1.5 text-[10px] font-bold text-slate-600">fest</span>}</td>
                    <td className="pr-2 text-xs text-slate-500">{x.cond ? (COND[x.cond] ?? x.cond) : 'immer'}</td>
                    <td><select className="rounded-lg border border-slate-300 px-2 py-1" value={x.core ? 'anlegen' : levelOf(f, x.field)} disabled={!edit || busy || x.core} aria-label={`Pflicht ${x.label}`} data-testid={`required-level-${f.form}-${x.field}`} onChange={(e) => setDraft((d) => ({ ...d, [f.form]: { ...d[f.form], [x.field]: e.target.value as RequiredLevel } }))}>
                      {x.allowed.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {edit && <div className="mt-3 flex flex-wrap items-center gap-2">
              <Btn icon={<LuCheck />} variant="success" disabled={busy || (f.active && !dirty(f))} onClick={() => void save(f, f.active ? `„${f.label}“: Pflichtfelder gespeichert.` : `„${f.label}“: Server-Prüfung ist an.`)} data-testid={`required-save-${f.form}`}>{f.active ? 'Prüfen & Speichern' : 'Server-Prüfung einschalten'}</Btn>
              {f.active && <Btn variant="secondary" disabled={busy} onClick={() => void off(f)} data-testid={`required-off-${f.form}`}>Server-Prüfung ausschalten</Btn>}
              {dirty(f) && <Btn variant="secondary" disabled={busy} onClick={() => setDraft((d) => ({ ...d, [f.form]: {} }))}>Verwerfen</Btn>}
            </div>}
          </div>
        </Card>
      ))}
      {rows !== null && shown.length < rows.length && <p className="text-xs text-slate-500">Formulare ausgeschalteter Module sind ausgeblendet; ihre Einstellung bleibt gespeichert.</p>}
      <p className="text-xs text-slate-500">Bestehende Datensätze bleiben unverändert. Jede Änderung steht mit altem und neuem Stand im Audit-Trail. Betreiber-Funktionen und die Demo-Befüllung sind ausgenommen.</p>
    </div>
  );
}
