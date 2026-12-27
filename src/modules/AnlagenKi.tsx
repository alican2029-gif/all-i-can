// Anlagen-KI, QM-Oberfläche (D8c): Handbuch-Auszug (Import, Entwurf, Freigabe, Revisionen), KI-Lückenbericht.
// Entwürfe sind am Tablet unsichtbar; freigeben darf erst die Stufe „Freigeben“ (die Datenbank erzwingt es zusätzlich).
// Dateiname und Dateiinhalt gehen nirgends hin außer in den Auszug-Text, den die Person bestätigt (Datei wird nur im Browser gelesen).
import { useCallback, useEffect, useState } from 'react';
import { LuCheck, LuFileUp, LuLoader, LuSave, LuShieldCheck, LuSparkles, LuTriangleAlert } from 'react-icons/lu';
import { Btn, Card, Collapsible, Dialog, Notice } from '../components/ui';
import { EXCERPT_MAX, DRAFT_HINT, OUTCOME_LABEL, RELEASE_HINT, STATUS_LABEL, canApproveExcerpt, canEditExcerpt, canRedactLog, excerptNormalize, excerptProblem, groupUnanswered, hourLabel, monthLabel, shaShort, warnCell, type GapRow, type LogRow } from '../lib/assetChatUiLogic';
import { assetChatAvailable, excerptList, excerptRelease, excerptSave, gaps, logList, logRedact, type ExcerptRow } from '../lib/db/assetChatDb';
import { isDeviceMode } from '../lib/db/worker';
import { IMPORT_MAX_BYTES, ImportError, ScanPdfError, cleanImportText, limitText, readImportFile } from '../lib/importLogic';
import { readPdfImport } from '../lib/importPdf';
import { useStore } from '../lib/store';
import { toast } from '../lib/toast';
import { cx, fmtDateTime } from '../lib/util';
import type { Asset } from '../types';

const NO_DB = 'Nur mit Datenbank-Anmeldung verfügbar.';
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Fehlgeschlagen.');

// =====================================================================================================
// Karte „Anlagen-KI · Handbuch-Auszug“ (Asset-Detail, nur Maschinen)
// =====================================================================================================
export function AssetKiCard({ a }: { a: Asset }) {
  const level = useStore((s) => s.userLevel);
  const [list, setList] = useState<ExcerptRow[] | null>(null);
  const [text, setText] = useState('');
  const [fileNote, setFileNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const mayEdit = canEditExcerpt(level), mayRelease = canApproveExcerpt(level);
  const available = assetChatAvailable();

  const load = useCallback(async () => {
    try {
      const rows = await excerptList(a.id);
      setList(rows); setError('');
      const d = rows.find((r) => r.status === 'entwurf');
      setText((t) => t || d?.body || '');
    } catch (e) { setError(msg(e)); setList([]); }
  }, [a.id]);
  useEffect(() => { if (available && mayEdit) void load(); }, [available, mayEdit, load]);

  if (a.kind !== 'maschine' || !a.active || !mayEdit || isDeviceMode()) return null;
  if (!available) return <Card title="Anlagen-KI · Handbuch-Auszug" icon={<LuSparkles />}><p className="text-sm text-slate-700" data-testid="ki-nodb">{NO_DB}</p></Card>;

  const valid = list?.find((r) => r.status === 'gueltig');
  const draft = list?.find((r) => r.status === 'entwurf');
  const problem = excerptProblem(text);
  const dirty = !!draft && excerptNormalize(text) !== draft.body;
  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); toast(ok); await load(); } catch (e) { toast(msg(e), 'warn'); }
    setBusy(false);
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setError(''); setFileNote('');
    try {
      if (f.size > IMPORT_MAX_BYTES) throw new ImportError('Die Datei ist größer als 5 MB.');
      const bytes = new Uint8Array(await f.arrayBuffer());
      const r = /\.pdf$/i.test(f.name) ? await readPdfImport(bytes) : await readImportFile(f.name, bytes);
      const cut = limitText(cleanImportText(r.text), EXCERPT_MAX);
      setText(cut.text);
      setFileNote(`Aus ${r.kind.toUpperCase()}-Datei gelesen${cut.cut ? ` und auf ${EXCERPT_MAX.toLocaleString('de-DE')} Zeichen gekürzt` : ''}. E-Mail-Adressen und Telefonnummern sind entfernt. Bitte lesen, Namen und persönliche Angaben löschen und Fehler korrigieren – erst dann speichern.`);
    } catch (e) {
      setError(e instanceof ScanPdfError ? 'Diese PDF ist ein Scan ohne Text. Scans: Text abtippen oder die Datei zuerst bei „Dokumente → Aus Datei importieren“ abschreiben lassen.' : e instanceof ImportError ? e.message : 'Die Datei konnte nicht gelesen werden.');
    }
    setBusy(false);
  };

  return (
    <Card title="Anlagen-KI · Handbuch-Auszug" icon={<LuSparkles />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">QM</span>}>
      <div className="space-y-4" data-testid="ki-card">
        <p className="text-sm text-slate-700">Werker können am Tablet Fragen zu dieser Anlage stellen. Die KI antwortet <b>nur</b> aus dem hier freigegebenen Auszug und den Bildanleitungen des Arbeitsplatzes.</p>
        {a.workplaceId
          ? <p className="text-xs text-slate-600" data-testid="ki-source-wp">Bildanleitungen des verknüpften Arbeitsplatzes fließen automatisch ein.</p>
          : <Notice kind="warn">Ohne Arbeitsplatz kann die Qualifikation nicht geprüft werden (Status „keine Vorgabe“). Die Verknüpfung steht in den Stammdaten der Anlage.</Notice>}
        {error && <Notice kind="err">{error}</Notice>}

        <section aria-label="Gültiger Auszug" className="rounded-2xl bg-slate-50 p-3 text-sm" data-testid="ki-valid">
          {!list ? <span className="inline-flex items-center gap-2 text-slate-600"><LuLoader className="animate-spin" aria-hidden /> Lädt …</span>
            : valid ? <div><b className="text-emerald-800">Gültig: Revision {valid.rev}</b> · SHA-256 <span className="font-mono text-xs" title={valid.sha256}>{shaShort(valid.sha256)}</span><div className="text-xs text-slate-600">freigegeben von {valid.released_by} am {valid.released_at ? fmtDateTime(valid.released_at) : '–'} · {valid.body.length.toLocaleString('de-DE')} Zeichen</div></div>
            : <span className="text-slate-700">Noch kein gültiger Auszug. Ohne Auszug und ohne Bildanleitung zeigt das Tablet „Kein Handbuch-Auszug hinterlegt“.</span>}
        </section>

        <section aria-label="Entwurf" className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">{draft ? `Entwurf (Revision ${draft.rev})` : 'Neuer Entwurf'}</h3>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50">
              <LuFileUp aria-hidden /> Aus Datei importieren
              <input type="file" accept=".docx,.xlsx,.csv,.txt,.pdf" className="sr-only" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} data-testid="ki-file" />
            </label>
          </div>
          <p className="text-xs text-slate-600">Word, Excel, CSV, Text oder PDF mit Textebene. Gelesen wird nur im Browser. Scans: Text abtippen oder zuerst bei Dokumenten abschreiben lassen.</p>
          {fileNote && <Notice kind="info">{fileNote}</Notice>}
          <label className="block">
            <span className="sr-only">Handbuch-Auszug (Text)</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} maxLength={EXCERPT_MAX + 2000} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm" placeholder="Handbuch-Auszug: Bedienung, Reinigung, Sicherheitshinweise, Werte … (nur Text, keine Personendaten)" data-testid="ki-text" />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className={cx('font-semibold', problem && text.trim() ? 'text-red-700' : 'text-slate-700')} data-testid="ki-count" aria-live="polite">{excerptNormalize(text).length.toLocaleString('de-DE')} / {EXCERPT_MAX.toLocaleString('de-DE')} Zeichen{problem && text.trim() ? ` – ${problem}` : ''}</span>
            {draft && <span className="inline-flex items-center gap-1 font-semibold text-amber-900" data-testid="ki-draft-hint"><LuTriangleAlert aria-hidden /> {DRAFT_HINT}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Btn icon={<LuSave />} disabled={busy || !!problem || (!!draft && !dirty)} onClick={() => void run(async () => { await excerptSave(a.id, text); }, 'Entwurf gespeichert.')} data-testid="ki-save">Als Entwurf speichern</Btn>
            <Btn variant="success" icon={<LuShieldCheck />} disabled={busy || !draft || dirty || !mayRelease} onClick={() => setConfirm(true)} data-testid="ki-release" title={!mayRelease ? RELEASE_HINT : dirty ? 'Zuerst den Entwurf speichern' : undefined}>Freigeben</Btn>
          </div>
          {!mayRelease && <p className="text-xs text-slate-700" data-testid="ki-release-hint">{RELEASE_HINT}. Mit deiner Stufe kannst du Entwürfe anlegen, aber nicht freigeben.</p>}
          {dirty && mayRelease && <p className="text-xs text-slate-700">Der Text ist geändert – zum Freigeben zuerst speichern.</p>}
        </section>

        <section aria-label="Revisionen">
          <h3 className="mb-1 text-sm font-bold text-slate-900">Revisionen</h3>
          {list && !list.length ? <p className="text-xs text-slate-600">Noch keine Revision.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs" data-testid="ki-revs">
                <thead><tr className="text-slate-700"><th className="py-1 pr-3">Rev.</th><th className="pr-3">Status</th><th className="pr-3">SHA-256</th><th className="pr-3">Zeit</th><th>Name</th></tr></thead>
                <tbody>{(list ?? []).map((r) => (
                  <tr key={r.id} className="border-t border-slate-100" data-status={r.status}>
                    <td className="py-1 pr-3 font-semibold">{r.rev}</td>
                    <td className="pr-3"><span className={cx('rounded-full px-2 py-0.5 font-bold', r.status === 'gueltig' ? 'bg-emerald-100 text-emerald-900' : r.status === 'entwurf' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700')}>{STATUS_LABEL[r.status]}</span></td>
                    <td className="pr-3 font-mono" title={r.sha256}>{shaShort(r.sha256)}</td>
                    <td className="pr-3">{fmtDateTime(r.released_at ?? r.updated_at)}</td>
                    <td>{r.released_by || r.created_by}</td>
                  </tr>))}</tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      {confirm && draft && (
        <Dialog label="Handbuch-Auszug freigeben" onClose={() => setConfirm(false)}>
          <div className="space-y-3 p-5">
            <h2 className="text-lg font-bold">Revision {draft.rev} freigeben?</h2>
            <p className="text-sm text-slate-700">Ab sofort beantwortet die KI am Tablet Fragen zu {a.nr} aus diesem Auszug. Der bisherige gültige Auszug wird „ersetzt“ und bleibt als Revision erhalten. Die Freigabe steht im Audit-Trail und ist danach unveränderlich.</p>
            <p className="text-xs text-slate-600">SHA-256: <span className="font-mono">{shaShort(draft.sha256)}</span> · {draft.body.length.toLocaleString('de-DE')} Zeichen</p>
            <div className="flex justify-end gap-2"><Btn variant="secondary" onClick={() => setConfirm(false)} data-testid="ki-release-cancel">Abbrechen</Btn><Btn variant="success" icon={<LuCheck />} disabled={busy} onClick={() => { setConfirm(false); void run(async () => { await excerptRelease(draft.id); setText(''); setFileNote(''); }, `Revision ${draft.rev} freigegeben.`); }} data-testid="ki-release-ok">Jetzt freigeben</Btn></div>
          </div>
        </Dialog>
      )}
    </Card>
  );
}

// =====================================================================================================
// Karte „KI-Lückenbericht“ (ab Stufe „Freigeben“) – je Anlage oder als Übersicht über alle
// =====================================================================================================
export function KiGapReport({ assetId }: { assetId?: string }) {
  const level = useStore((s) => s.userLevel);
  const may = canApproveExcerpt(level), mayRedact = canRedactLog(level);
  const [rows, setRows] = useState<GapRow[] | null>(null);
  const [log, setLog] = useState<LogRow[]>([]);
  const [error, setError] = useState('');
  const [redact, setRedact] = useState<{ ids: string[]; question: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const available = assetChatAvailable();
  const load = useCallback(async () => {
    try {
      const [g, l] = await Promise.all([gaps(), logList(assetId)]);
      setRows(assetId ? g.filter((r) => r.asset_id === assetId) : g); setLog(l); setError('');
    } catch (e) { setError(msg(e)); setRows([]); }
  }, [assetId]);
  useEffect(() => { if (available && may && !isDeviceMode()) void load(); }, [available, may, load]);
  if (!may || isDeviceMode()) return null;
  if (!available) return <Card title="KI-Lückenbericht" icon={<LuSparkles />}><p className="text-sm text-slate-700">{NO_DB}</p></Card>;
  const groups = groupUnanswered(log);
  const th = 'py-1 pr-3 font-semibold';
  return (
    <Card title="KI-Lückenbericht" icon={<LuSparkles />}>
      <div className="space-y-4" data-testid="ki-gaps">
        <p className="text-xs text-slate-600">Wo fragen Werker am Tablet etwas, das im Handbuch fehlt? Monatszähler je Anlage – ohne Namen, Personalnummern oder Geräte. Der Zähler „ohne Freigabe“ erscheint erst ab 5 Anfragen je Anlage und Monat und nie je Einzelfrage.</p>
        {error && <Notice kind="err">{error}</Notice>}
        {!rows ? <span className="inline-flex items-center gap-2 text-sm text-slate-600"><LuLoader className="animate-spin" aria-hidden /> Lädt …</span>
          : !rows.length ? <p className="text-sm text-slate-700" data-testid="ki-gaps-empty">Noch keine Fragen am Tablet gestellt.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs" data-testid="ki-gaps-table">
                <thead><tr className="text-slate-700"><th className={th}>Monat</th>{!assetId && <th className={th}>Anlage</th>}<th className={th}>Fragen</th><th className={th}>Nicht im Handbuch</th><th className={th}>Sicherheitskritisch unklar</th><th className={th}>Abgelehnt</th><th className={th}>KI nicht verfügbar</th><th className={th}>Gesperrt / ohne Auszug</th><th className={th}>Ohne Freigabe</th></tr></thead>
                <tbody>{rows.map((r) => { const w = warnCell(r.qual_warnings); return (
                  <tr key={`${r.asset_id}${r.period}`} className="border-t border-slate-100">
                    <td className="py-1 pr-3">{monthLabel(r.period)}</td>{!assetId && <td className="pr-3 font-mono">{r.asset_nr}</td>}
                    <td className="pr-3 font-semibold">{r.total}</td><td className="pr-3">{r.not_in_manual}</td><td className="pr-3">{r.safety_unclear}</td><td className="pr-3">{r.rejected}</td><td className="pr-3">{r.unavailable}</td><td className="pr-3">{r.blocked}</td>
                    <td className="pr-3" title={w.title} data-testid="ki-warn">{w.text}</td>
                  </tr>); })}</tbody>
              </table>
            </div>
          )}
        <section aria-label="Unbeantwortete Fragen">
          <h3 className="mb-1 text-sm font-bold text-slate-900">Unbeantwortete Fragen</h3>
          {!groups.length ? <p className="text-xs text-slate-600">Keine unbeantworteten Fragen.</p> : (
            <ul className="divide-y divide-slate-100 text-sm" data-testid="ki-unanswered">
              {groups.map((g) => (
                <li key={g.key} className="flex flex-wrap items-start justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900">{g.question}{g.count > 1 && <span className="ml-2 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-bold text-brand-800">{g.count}×</span>}</div>
                    <div className="text-xs text-slate-600">{hourLabel(g.last)} · {g.assetNrs.join(', ')} · {g.langs.join(', ').toUpperCase()} · {g.outcomes.map((o) => OUTCOME_LABEL[o] ?? o).join(', ')}</div>
                  </div>
                  {mayRedact && <Btn small variant="danger" onClick={() => setRedact({ ids: g.ids, question: g.question })} data-testid="ki-redact">Schwärzen</Btn>}
                </li>))}
            </ul>
          )}
        </section>
      </div>
      {redact && (
        <Dialog label="Protokolleintrag schwärzen" onClose={() => setRedact(null)}>
          <div className="space-y-3 p-5">
            <h2 className="text-lg font-bold">{redact.ids.length > 1 ? `${redact.ids.length} Einträge schwärzen?` : 'Eintrag schwärzen?'}</h2>
            <p className="text-sm text-slate-700">Frage und Antwort werden durch „[geschwärzt]“ ersetzt, zum Beispiel wenn jemand einen Namen eingetippt hat. Das lässt sich nicht rückgängig machen; der Eintrag bleibt als Zähler erhalten. Das Schwärzen steht im Audit-Trail (ohne den Text).</p>
            <p className="rounded-xl bg-slate-50 p-2 text-xs text-slate-700">{redact.question}</p>
            <div className="flex justify-end gap-2"><Btn variant="secondary" onClick={() => setRedact(null)}>Abbrechen</Btn><Btn variant="warn" disabled={busy} onClick={async () => { setBusy(true); try { for (const id of redact.ids) await logRedact(id); toast('Geschwärzt.'); setRedact(null); await load(); } catch (e) { toast(msg(e), 'warn'); } setBusy(false); }} data-testid="ki-redact-ok">Endgültig schwärzen</Btn></div>
          </div>
        </Dialog>
      )}
    </Card>
  );
}

/** Einklappbare Übersicht über alle Anlagen (Anlagen-Seite); nur ab Stufe „Freigeben“ */
export function KiGapOverview() {
  const level = useStore((s) => s.userLevel);
  if (!canApproveExcerpt(level) || isDeviceMode()) return null;
  return <Collapsible title="KI-Lückenbericht (alle Anlagen)" icon={<LuSparkles aria-hidden />}><KiGapReport /></Collapsible>;
}
