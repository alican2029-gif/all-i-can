// Massenbearbeitung (E4-3): Verwaltung → „Massenbearbeitung“. Mehrere Stammdaten-Datensätze gemeinsam deaktivieren/aktivieren (nie löschen).
// Ablauf: Bereich wählen → Datensätze auswählen (höchstens 200) → Vorschau (Probelauf am Server, ändert nichts) → Warnungen bestätigen → Ausführen.
// Blockierte Datensätze verhindern den Lauf, bis sie abgewählt sind (alles oder nichts). Rechte, Modul-Schalter, Prüfwert und Audit prüft der Server;
// ein Sammel-Eintrag je Lauf im Audit-Trail. Nur mit Datenbank (Supabase), nur Host/Administrator, nie am Tablet.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LuEye, LuLayers, LuPlay, LuTriangleAlert } from 'react-icons/lu';
import { dbMessage } from '../lib/db/client';
import { cloudEnabled } from '../lib/db/env';
import { applyBulkCloud, applyMoveCloud, loadBulkListCloud, loadBulkOverviewCloud, loadMoveOptionsCloud, previewBulkCloud, previewMoveCloud, type BulkMoveOption } from '../lib/db/massenbearbeitung';
import {
  ACTION_LABEL, BULK_MAX, VERDICT_LABEL, actionButton, actionVerb, bulkAreaDef, canRun, modeLabel, modesOf, moveDef, parseMode, previewLine, reasonError, refsText, selectAll, toggleSelection, withoutBlocked,
  type BulkArea, type BulkList, type BulkMode, type BulkOverview, type BulkPreview, type BulkVerdict,
} from '../lib/bulkLogic';
import { Btn, Card, Notice } from '../components/ui';
import { toast } from '../lib/toast';
import { cx } from '../lib/util';

const VERDICT_CLS: Record<BulkVerdict, string> = { ok: 'bg-emerald-100 text-emerald-800', warn: 'bg-amber-100 text-amber-900', blocked: 'bg-red-100 text-red-800', unchanged: 'bg-slate-100 text-slate-600' };
const input = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm';
type StateFilter = 'alle' | 'aktiv' | 'inaktiv';

export function BulkTab() {
  const [ov, setOv] = useState<BulkOverview | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!cloudEnabled) return;
    let alive = true;
    loadBulkOverviewCloud().then((o) => { if (alive) setOv(o); }).catch((e) => { if (alive) setError(dbMessage(e)); });
    return () => { alive = false; };
  }, []);
  if (!cloudEnabled) return <Notice kind="info">Lokaler Prototyp-Modus: Massenbearbeitung gibt es nur mit Datenbank (Supabase).</Notice>;
  if (error) return <Notice kind="err">{error}</Notice>;
  if (!ov) return <p className="text-sm text-slate-500">Lädt …</p>;
  return <BulkWork ov={ov} />;
}

function BulkWork({ ov }: { ov: BulkOverview }) {
  const areas = ov.areas.filter((a) => a.on);
  const off = ov.areas.filter((a) => !a.on);
  const [area, setArea] = useState<BulkArea | ''>(areas[0]?.area ?? '');
  const [mode, setMode] = useState<BulkMode>('deactivate');
  const [target, setTarget] = useState('');
  const [options, setOptions] = useState<BulkMoveOption[]>([]);
  const [search, setSearch] = useState('');
  const [state, setState] = useState<StateFilter>('aktiv');
  const [list, setList] = useState<BulkList | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<BulkPreview | null>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [done, setDone] = useState('');
  const seq = useRef(0);

  const def = area ? bulkAreaDef(area) : undefined;
  const pm = parseMode(mode);
  const isMove = pm.kind === 'move';
  const invalidate = () => { setPreview(null); setAck(false); setError(''); };

  const reloadList = useCallback(async () => {
    if (!area) return;
    const n = ++seq.current;
    try {
      const l = await loadBulkListCloud(area, search, state);
      if (n === seq.current) { setList(l); setError(''); }
    } catch (e) { if (n === seq.current) setError(dbMessage(e)); }
  }, [area, search, state]);
  useEffect(() => { const t = setTimeout(() => void reloadList(), 200); return () => clearTimeout(t); }, [reloadList]);

  const pickArea = (a: BulkArea) => { setArea(a); setMode('deactivate'); setTarget(''); setOptions([]); setSel([]); setReason(''); setSearch(''); setState('aktiv'); setList(null); setDone(''); setNotice(''); invalidate(); };
  const pickMode = (m: BulkMode) => { setMode(m); setTarget(''); setOptions([]); setState(m === 'activate' ? 'inaktiv' : 'aktiv'); setSel([]); setDone(''); invalidate(); };
  useEffect(() => {
    if (pm.kind !== 'move') return;
    let alive = true;
    loadMoveOptionsCloud(pm.field).then((o) => { if (alive) setOptions(o); }).catch((e) => { if (alive) setError(dbMessage(e)); });
    return () => { alive = false; };
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id: string) => { const r = toggleSelection(sel, id); setSel(r.sel); setNotice(r.notice ?? ''); invalidate(); };
  const all = () => { const r = selectAll(sel, (list?.rows ?? []).map((x) => x.id)); setSel(r.sel); setNotice(r.notice ?? ''); invalidate(); };
  const none = () => { setSel([]); setNotice(''); invalidate(); };

  const labelOf = useMemo(() => new Map((list?.rows ?? []).map((r) => [r.id, r.label])), [list]);
  const reasonErr = area && !isMove ? reasonError(area, reason) : null;

  const runPreview = async () => {
    if (!area || !sel.length) return;
    setBusy(true); setError(''); setDone('');
    try { setPreview(pm.kind === 'move' ? await previewMoveCloud(pm.field, sel, target) : await previewBulkCloud(area, sel, pm.action, reason)); setAck(false); } catch (e) { setError(dbMessage(e)); setPreview(null); }
    setBusy(false);
  };
  const dropBlocked = () => { if (!preview) return; setSel(withoutBlocked(sel, preview)); invalidate(); };
  const run = async () => {
    if (!area || !preview) return;
    const irreversible = !isMove && (area === 'anlagen' || area === 'pruefmittel');
    const n = preview.ok + preview.warn;
    const q = pm.kind === 'move'
      ? `${n} Datensätze (${def?.label}): ${moveDef(pm.field)?.label} auf „${preview.targetLabel ?? target}“ setzen? Es wird nichts gelöscht; ein Sammel-Eintrag im Audit-Trail.`
      : irreversible
      ? `${n} ${def?.label} ausscheiden? Das ist unumkehrbar (kein Wiederaktivieren), die Datensätze bleiben mit Historie erhalten.`
      : `${n} Datensätze (${def?.label}) ${actionVerb(area, pm.kind === 'status' ? pm.action : 'deactivate')}? Es wird nichts gelöscht; ein Sammel-Eintrag im Audit-Trail.`;
    if (!window.confirm(q)) return;
    setBusy(true); setError(''); setDone('');
    try {
      const r = pm.kind === 'move' ? await applyMoveCloud(pm.field, sel, target, preview.check) : await applyBulkCloud(area, sel, pm.action, reason, preview.check, ack);
      const what = pm.kind === 'move' ? `umgehängt (${moveDef(pm.field)?.label})` : actionVerb(area, pm.action);
      setDone(`${r.changed} ${what}${r.unchanged ? `, ${r.unchanged} unverändert` : ''}. Ein Sammel-Eintrag steht im Audit-Trail.`);
      toast('Massenbearbeitung ausgeführt.');
      setSel([]); setReason(''); setTarget(''); invalidate();
      await reloadList();
    } catch (e) { setError(dbMessage(e)); setPreview(null); setAck(false); }
    setBusy(false);
  };

  const verdict = canRun(preview, ack, reason);
  const rows = list?.rows ?? [];
  const allChosen = rows.length > 0 && rows.every((r) => sel.includes(r.id));

  return (
    <div className="space-y-4" data-testid="bulk-tab">
      <Notice kind="info">
        Mehrere Datensätze gemeinsam deaktivieren oder wieder aktivieren – höchstens {ov.max} je Lauf, alles oder nichts, <b>nichts wird gelöscht</b>. Erst die Vorschau (ändert nichts), dann Ausführen.
        Anlagen und Prüfmittel scheiden dabei aus (unumkehrbar, mit Grund). Außerdem lassen sich bei Anlagen der Verantwortliche und der Arbeitsplatz, bei Artikeln die Artikelgruppe gemeinsam umhängen (nur auf aktive Ziele). Im Audit-Trail steht ein Sammel-Eintrag je Lauf mit allen Datensätzen.
      </Notice>
      {off.length > 0 && <p className="text-xs text-slate-500" data-testid="bulk-off">Ausgeblendet, weil das Modul ausgeschaltet ist: {off.map((a) => a.label).join(', ')}.</p>}
      <nav className="flex flex-wrap gap-1.5" aria-label="Bereich" data-testid="bulk-areas">
        {areas.map((a) => (
          <button key={a.area} type="button" onClick={() => pickArea(a.area)} data-area={a.area} aria-pressed={area === a.area}
            className={cx('rounded-full border px-3 py-1.5 text-sm font-semibold', area === a.area ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-brand-400')}>{a.label}</button>
        ))}
      </nav>
      {!area && <Notice kind="warn">Kein Bereich verfügbar – alle zugehörigen Module sind ausgeschaltet.</Notice>}
      {area && def && (
        <Card title={`${def.label} auswählen`} icon={<LuLayers />} right={<span className="text-xs font-semibold text-slate-600" data-testid="bulk-count">{sel.length} von {ov.max} gewählt</span>}>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">Aktion
              <select value={mode} onChange={(e) => pickMode(e.target.value as BulkMode)} className={input} data-testid="bulk-action" aria-label="Aktion">
                {modesOf(area).map((m) => <option key={m} value={m}>{m === 'activate' || m === 'deactivate' ? (def.canActivate ? ACTION_LABEL[m] : actionButton(area, m)) : modeLabel(area, m)}</option>)}
              </select>
            </label>
            {isMove && (
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">Neues Ziel
                <select value={target} onChange={(e) => { setTarget(e.target.value); invalidate(); }} className={input} data-testid="bulk-target" aria-label="Neues Ziel">
                  <option value="">– bitte wählen –</option>
                  {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
            )}
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Suchen …" aria-label="Suchen" className={cx(input, 'min-w-0 flex-1 sm:max-w-xs')} data-testid="bulk-search" />
            <select value={state} onChange={(e) => { setState(e.target.value as StateFilter); setSel([]); invalidate(); }} className={input} aria-label="Zustand" data-testid="bulk-state">
              <option value="aktiv">Nur aktive</option><option value="inaktiv">Nur inaktive</option><option value="alle">Alle</option>
            </select>
            <Btn small variant="secondary" onClick={all} disabled={!rows.length || allChosen} data-testid="bulk-all">Alle Treffer wählen</Btn>
            <Btn small variant="secondary" onClick={none} disabled={!sel.length} data-testid="bulk-none">Auswahl leeren</Btn>
          </div>
          {notice && <p className="mb-2 text-xs font-semibold text-amber-800" data-testid="bulk-notice">{notice}</p>}
          {!list ? <p className="text-sm text-slate-500">Lädt …</p> : rows.length === 0 ? <p className="text-sm text-slate-500" data-testid="bulk-empty">Keine Datensätze in dieser Ansicht.</p> : (
            <>
              <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200" data-testid="bulk-list">
                {rows.map((r) => (
                  <li key={r.id} data-id={r.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-slate-50">
                      <input type="checkbox" checked={sel.includes(r.id)} onChange={() => toggle(r.id)} aria-label={r.label} />
                      <span className="min-w-0 flex-1"><span className="font-medium text-slate-900">{r.label}</span>{r.detail && <span className="ml-2 text-xs text-slate-500">{r.detail}</span>}</span>
                      <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-bold', r.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600')}>{r.active ? 'aktiv' : (area === 'anlagen' || area === 'pruefmittel') ? 'ausgeschieden' : 'inaktiv'}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[11px] text-slate-500">{list.total > rows.length ? `Die ersten ${rows.length} von ${list.total} Treffern – Suche eingrenzen für den Rest.` : `${list.total} Treffer.`}</p>
            </>
          )}
          {def.needsReason && !isMove && (
            <label className="mt-3 block text-xs font-semibold text-slate-600">Grund (Pflicht, im Verlauf jeder Anlage)
              <textarea value={reason} onChange={(e) => { setReason(e.target.value); invalidate(); }} rows={2} maxLength={300} className={cx(input, 'mt-1 w-full')} data-testid="bulk-reason" placeholder="z. B. Außer Betrieb genommen, ersetzt durch …" />
            </label>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Btn icon={<LuEye />} onClick={() => void runPreview()} disabled={busy || !sel.length || sel.length > BULK_MAX || !!reasonErr || (isMove && !target)} data-testid="bulk-preview">Vorschau erstellen</Btn>
            {reasonErr && sel.length > 0 && <span className="text-xs text-amber-800">{reasonErr}</span>}
          </div>
        </Card>
      )}
      {error && <Notice kind="err"><span data-testid="bulk-error">{error}</span></Notice>}
      {done && <Notice kind="ok"><span data-testid="bulk-done">{done}</span></Notice>}
      {preview && area && (
        <Card title="Vorschau" icon={<LuEye />} right={<span className="text-xs text-slate-500">ändert noch nichts</span>}>
          <div className="space-y-3" data-testid="bulk-preview-box">
            <p className="text-sm font-semibold text-slate-800" data-testid="bulk-summary">{previewLine(preview)}</p>
            <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-sm" data-testid="bulk-preview-table">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Datensatz</th><th className="px-2">Urteil</th><th className="px-2">Hinweis</th></tr></thead>
                <tbody>
                  {preview.items.map((i) => (
                    <tr key={i.id} className="border-t border-slate-100 align-top" data-verdict={i.verdict} data-id={i.id}>
                      <td className="px-3 py-1.5 font-medium text-slate-900">{i.label || labelOf.get(i.id) || i.id}{i.detail && <span className="ml-2 text-xs font-normal text-slate-500">{i.detail}</span>}</td>
                      <td className="px-2 py-1.5"><span className={cx('rounded-full px-2 py-0.5 text-[11px] font-bold', VERDICT_CLS[i.verdict])}>{VERDICT_LABEL[i.verdict]}</span></td>
                      <td className="px-2 py-1.5 text-xs text-slate-700">{i.reason}{Object.keys(i.refs ?? {}).length > 0 && <div className="text-slate-500">{refsText(i.refs)}</div>}{preview.action === 'move' && i.verdict === 'ok' && <div className="text-slate-600">{i.old || '–'} → {preview.targetLabel}</div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.blocked > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900" data-testid="bulk-blocked">
                <LuTriangleAlert /> <span>{preview.blocked} Datensatz/Datensätze blockiert. Ausführen geht erst, wenn sie abgewählt sind (alles oder nichts).</span>
                <Btn small variant="secondary" onClick={dropBlocked} data-testid="bulk-drop-blocked">Blockierte abwählen</Btn>
              </div>
            )}
            {preview.warn > 0 && preview.blocked === 0 && (
              <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5" data-testid="bulk-ack" />
                <span>Ich habe die {preview.warn} Warnung(en) gelesen und führe trotzdem aus (die Datensätze werden noch verwendet).</span>
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Btn variant={preview.action !== 'move' && (area === 'anlagen' || area === 'pruefmittel') ? 'danger' : 'primary'} icon={<LuPlay />} onClick={() => void run()} disabled={busy || !verdict.ok} data-testid="bulk-run">
                {preview.action === 'move' ? 'Umhängen' : actionButton(area, preview.action)} ({preview.ok + preview.warn})
              </Btn>
              {!verdict.ok && <span className="text-xs text-slate-600" data-testid="bulk-why">{verdict.why}</span>}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
