// Datei-Import (Phase D, 6a-1): Word, Excel, CSV oder Text → neuer Entwurf für Checkliste, Prozess oder Bildanleitung.
// Ablauf: Datei wählen (wird im Browser gelesen) → Text prüfen und bereinigen → Entwurf erzeugen → „Prüfen & übernehmen“.
// Es wird immer ein neuer Entwurf angelegt, nie etwas überschrieben, freigegeben oder veröffentlicht.
import { useState } from 'react';
import { LuCheck, LuFileUp, LuLoader, LuSparkles, LuX } from 'react-icons/lu';
import { FlowDiagram } from '../components/ProcView';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Dialog, Empty, Notice, SelectField, TextField } from '../components/ui';
import { AI_LABEL, AI_SHORT, aiMode, type AiMode } from '../lib/aiBackend';
import { IMPORT_GUIDE_MAX_CHARS, IMPORT_MAX_CHARS } from '../lib/aiProxyLogic';
import { newItem } from '../lib/checklistLogic';
import { actC, canEditChecklists, checklistsOf } from '../lib/checklistStore';
import { actD } from '../lib/dokStore';
import { aiGuideSteps } from '../lib/guideAi';
import { GUIDE_MAX, LEVEL_LABEL, newGuideStep, type GuideDraftStep } from '../lib/guideLogic';
import { aiImportChecklist, aiImportProcess } from '../lib/importAi';
import { IMPORT_ACCEPT, IMPORT_MAX_BYTES, ImportError, PDF_MAX_PAGES, ScanPdfError, cleanImportText, limitText, readImportFile, type FileKind, type ImportItem } from '../lib/importLogic';
import { readPdfImport } from '../lib/importPdf';
import { usePerm } from '../lib/perm';
import { isActivity } from '../lib/procLogic';
import { go } from '../lib/router';
import { act, getState, useStore } from '../lib/store';
import { defaultMe } from '../lib/tasks';
import { toast } from '../lib/toast';
import { uid, uuid } from '../lib/util';
import type { ChecklistKind, ProcFlow } from '../types';

export type ImportTarget = 'checkliste' | 'prozess' | 'anleitung';
const TARGET: Record<ImportTarget, { label: string; hint: string }> = {
  checkliste: { label: 'Checkliste', hint: 'Prüffragen für LPA oder andere Kontrollen' },
  prozess: { label: 'Prozess (VA / AA)', hint: 'Ablauf mit Schritten und Entscheidungen' },
  anleitung: { label: 'Bildanleitung', hint: 'Schritt für Schritt am Arbeitsplatz, Fotos kommen danach' },
};
const STEPS: [string, string, string] = [
  'Aus einer vorhandenen Word-, Excel-, CSV-, Text- oder PDF-Datei (mit Textebene) wird ein neuer Entwurf. Vorhandenes wird nie überschrieben.',
  'Ziel wählen, Datei wählen, den gelesenen Text prüfen und Namen oder persönliche Angaben löschen.',
  'Entwurf erzeugen, Punkte ansehen und mit „Prüfen & übernehmen“ anlegen. Freigegeben wird erst später im Editor.',
];
type Draft =
  | { target: 'checkliste'; items: ImportItem[]; mode: AiMode; note?: string }
  | { target: 'prozess'; flow: ProcFlow; mode: AiMode; note?: string }
  | { target: 'anleitung'; steps: GuideDraftStep[]; mode: AiMode; note?: string };

const maxOf = (t: ImportTarget) => (t === 'anleitung' ? IMPORT_GUIDE_MAX_CHARS : IMPORT_MAX_CHARS);
const num = (n: number) => n.toLocaleString('de-DE');

export function DocImportPage({ preset }: { preset: ImportTarget }) {
  const perm = usePerm();
  useStore((s) => s.settings);
  useStore((s) => s.aiConfig);
  useStore((s) => s.allowedAreas);
  const mayList = canEditChecklists();
  const allowed = (['checkliste', 'prozess', 'anleitung'] as const).filter((t) => (t === 'checkliste' ? mayList : perm.editDok));
  const [target, setTarget] = useState<ImportTarget>(allowed.includes(preset) ? preset : allowed[0] ?? preset);
  const [kind, setKind] = useState<ChecklistKind>('allgemein');
  const [docKind, setDocKind] = useState<'AA' | 'VA'>('AA');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<{ kind: FileKind; full: string; pdf?: { pages: number; noText: number[]; cut: boolean } } | null>(null);
  const [scan, setScan] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [off, setOff] = useState<number[]>([]);
  const mode = aiMode();
  const max = maxOf(target);

  if (!allowed.length) return <Empty>Aus Dateien importieren dürfen Bearbeiter und die QM-Leitung.</Empty>;

  const reset = () => { setDraft(null); setOff([]); };
  const pickTarget = (t: ImportTarget) => { setTarget(t); reset(); if (file) setText(limitText(file.full, maxOf(t)).text); };
  const load = async (f: File | undefined) => {
    if (!f) return;
    setError(''); setScan(false); setFile(null); setText(''); reset(); setBusy(true);
    try {
      if (f.size > IMPORT_MAX_BYTES) throw new ImportError('Die Datei ist größer als 5 MB.');
      const data = new Uint8Array(await f.arrayBuffer());
      if (/\.pdf$/i.test(f.name)) {
        const r = await readPdfImport(data);
        setFile({ kind: 'pdf', full: r.text, pdf: { pages: r.pages, noText: r.noText, cut: r.cut } });
        setText(limitText(r.text, max).text);
      } else {
        const r = await readImportFile(f.name, data);
        setFile({ kind: r.kind, full: r.text });
        setText(limitText(r.text, max).text);
      }
    } catch (e) {
      if (e instanceof ScanPdfError) setScan(true);
      setError(e instanceof ImportError ? e.message : 'Die Datei konnte nicht gelesen werden.');
    }
    setBusy(false);
  };

  const build = async () => {
    setAsk(false); setBusy(true); reset();
    const t = limitText(cleanImportText(text), max).text;
    if (target === 'checkliste') { const r = await aiImportChecklist(t, kind); setDraft({ target, items: r.value, mode: r.mode, note: r.note }); }
    else if (target === 'prozess') { const r = await aiImportProcess(t); setDraft({ target, flow: r.value, mode: r.mode, note: r.note }); }
    else { const r = await aiGuideSteps(t); setDraft({ target, steps: r.steps, mode: r.mode, note: r.note }); }
    setBusy(false);
  };

  const activities = draft?.target === 'prozess' ? draft.flow.nodes.filter((n) => isActivity(n.kind)) : [];
  const total = !draft ? 0 : draft.target === 'checkliste' ? draft.items.length : draft.target === 'anleitung' ? draft.steps.length : activities.length;
  const count = draft?.target === 'prozess' ? total : total - off.length;
  const titleOk = title.trim().length >= (target === 'checkliste' ? 3 : 4);
  /** Protokoll „KI-Vorschlag …“ nur für KI-Entwürfe, ohne Dokumentinhalt und ohne Dateinamen */
  const logAi = (entity: 'checklist' | 'dok', id: string, nr: string, what: string, m: AiMode) => { if (m !== 'sim') act.logAI(entity, id, nr, `Datei-Import: ${what} (${file?.kind}, ${AI_SHORT[m]})`); };

  const apply = async () => {
    if (!draft || !count || !titleOk) return;
    setBusy(true);
    if (draft.target === 'checkliste') {
      const made = await actC.create(kind, title);
      if (!made.ok || !made.id) { if (made.msg) toast(made.msg, 'warn'); setBusy(false); return; }
      const items = draft.items.filter((_, i) => !off.includes(i)).map((x) => ({ ...newItem(uuid().slice(0, 8), kind), text: x.text, hint: x.hint }));
      const saved = await actC.save(made.id, { draft: items });
      if (saved.ok) {
        logAi('checklist', made.id, checklistsOf().find((c) => c.id === made.id)?.nr ?? '', `Checkliste mit ${items.length} Prüfpunkten übernommen`, draft.mode);
        toast(`Entwurf mit ${items.length} Prüfpunkten angelegt – bitte prüfen.`);
      } else if (saved.msg) toast(saved.msg, 'warn');
      go(`/checklisten/${made.id}`);
      return;
    }
    const d = actD.create({ kind: docKind, title, mode: draft.target === 'prozess' ? 'prozess' : 'anleitung', nr: '', process: '', owner: defaultMe(getState()), issuer: '', audience: [], reviewMonths: 12 });
    if (!d) { setBusy(false); return; }
    if (draft.target === 'prozess') {
      actD.setFlow(d.id, draft.flow, `Ablauf aus Datei-Import übernommen (${count} Schritte)`);
      logAi('dok', d.id, d.nr, `Prozess mit ${count} Schritten übernommen`, draft.mode);
    } else {
      const add = draft.steps.filter((_, i) => !off.includes(i)).map((x) => ({ ...newGuideStep(uid(), x.title), hint: x.hint, level: x.level, pictos: x.pictos }));
      actD.updateGuide(d.id, (g) => ({ ...g, steps: add.slice(0, GUIDE_MAX.steps) }), `${add.length} Schritte aus Datei-Import übernommen`);
      logAi('dok', d.id, d.nr, `Bildanleitung mit ${add.length} Schritten übernommen`, draft.mode);
    }
    toast(`${d.nr} als Entwurf angelegt – bitte prüfen.`);
    go(`/dokumente/${d.id}/entwurf`);
  };

  const toggle = (i: number) => setOff((l) => (l.includes(i) ? l.filter((x) => x !== i) : [...l, i]));
  const row = (i: number, title_: string, sub: string, badge?: string) => (
    <li key={i} data-suggestion>
      <label className="flex cursor-pointer items-start gap-2 rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 p-2">
        <input type="checkbox" checked={!off.includes(i)} onChange={() => toggle(i)} className="mt-1 h-4 w-4 accent-[#b45309]" data-testid="import-pick" />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-semibold text-slate-900">{title_}{badge && <span className="ml-2 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">{badge}</span>}</span>
          {sub && <span className="block break-words text-xs text-slate-700">{sub}</span>}
        </span>
      </label>
    </li>
  );
  const full = file?.full.length ?? 0;
  const back = preset === 'checkliste' ? { to: '/checklisten', label: 'Alle Checklisten' } : { to: '/dokumente', label: 'Zurück zum Register' };

  return (
    <ToolFrame title="Aus Datei importieren" icon={<LuFileUp />} subtitle="Word, Excel, CSV, Text oder PDF → neuer Entwurf" steps={STEPS} back={back}
      status={draft ? 'in_arbeit' : 'offen'} statusLabel={draft ? 'Entwurf prüfen' : 'Noch nicht angelegt'}
      ai={
        <Card tone="ai" title="KI-Assistent: Import" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">{AI_LABEL[mode]}</span>}>
          <p className="text-xs text-slate-700">{mode === 'sim' ? 'Ohne KI: Jede Zeile wird ein Punkt bzw. Schritt. Es wird nichts gesendet.' : mode === 'ollama' ? 'Der Text aus der Vorschau geht an die lokale KI auf dem App-Rechner, nicht an einen externen Anbieter.' : 'Der Text aus der Vorschau geht über n8n an den dort eingestellten KI-Anbieter, also nach außen.'}</p>
          <p className="mt-2 text-xs text-slate-700">Nicht gelesen werden Autor und Bearbeiter, Kommentare, Kopf- und Fußzeilen, gelöschte Änderungen, ausgeblendeter Text sowie ausgeblendete Blätter, Zeilen und Spalten.</p>
          <p className="mt-2 text-xs text-slate-700">Das Ergebnis ist immer ein <b>Entwurf</b>.</p>
        </Card>
      }>
      <Card title="1 · Ziel und Datei" icon={<LuFileUp />}>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Was soll entstehen?">
          {allowed.map((t) => (
            <label key={t} className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 ${target === t ? 'border-brand-600 bg-brand-50' : 'border-slate-300 bg-white'}`}>
              <input type="radio" name="import-target" checked={target === t} onChange={() => pickTarget(t)} className="mt-0.5 h-4 w-4 accent-[#006b78]" data-testid={`import-target-${t}`} />
              <span><span className="block text-sm font-semibold text-slate-900">{TARGET[t].label}</span><span className="block text-xs text-slate-600">{TARGET[t].hint}</span></span>
            </label>
          ))}
        </div>
        <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-full bg-brand-600 px-4 py-2 text-sm font-semibold text-white">
          <LuFileUp aria-hidden /> Datei wählen (.docx, .xlsx, .csv, .txt, .pdf – höchstens 5 MB)
          <input type="file" accept={IMPORT_ACCEPT} className="sr-only" data-testid="import-file" onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {error && <div className="mt-3" role="alert" data-testid="import-error"><Notice kind="err">{error}</Notice></div>}
        {scan && <p className="mt-2 text-xs text-slate-700" data-testid="import-scan-hint">Das Auswerten von Scans und Fotos als Bild folgt mit dem nächsten Paket (6a-2, Teil 2). Bis dahin: Datei mit Textebene wählen oder den Entwurf von Hand anlegen.</p>}
      </Card>

      {file && (
        <Card title="2 · Text prüfen" icon={<LuCheck />}>
          {file.pdf && <div className="mb-2" data-testid="import-pdf-info"><Notice kind="info">PDF mit {file.pdf.pages} Seite(n), gelesen wird nur der Text der Textebene{file.pdf.cut ? `, und zwar nur die ersten ${PDF_MAX_PAGES} Seiten – der Rest fehlt im Entwurf` : ''}. Wiederkehrende Kopf- und Fußzeilen wurden weggelassen. Unsichtbarer Text in der PDF lässt sich nicht erkennen: bitte die Vorschau lesen.{file.pdf.noText.length > 0 && <> <b>Ohne Text (Scan) und nicht gelesen: Seite {file.pdf.noText.join(', ')}.</b></>}</Notice></div>}
          {full > max && <div className="mb-2" data-testid="import-cut"><Notice kind="warn">Gekürzt: Die Datei enthält {num(full)} Zeichen, verwendet werden höchstens {num(max)}. Der Rest fehlt im Entwurf.</Notice></div>}
          <label htmlFor="import-text" className="mb-1 block text-xs font-semibold text-slate-700">Gelesener Text (bearbeitbar) – genau das wird verwendet</label>
          <textarea id="import-text" value={text} maxLength={max} rows={14} onChange={(e) => { setText(e.target.value); reset(); }} data-testid="import-text" className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
          <p className="mt-1 text-[11px] text-slate-600" data-testid="import-count">{num(text.length)} von {num(max)} Zeichen. Bitte Namen und persönliche Angaben löschen. Erkannte E-Mail-Adressen und Telefonnummern wurden bereits entfernt (kein vollständiger Schutz).{file.kind === 'xlsx' && ' Excel-Datumswerte erscheinen als TT.MM.JJJJ, andere Zahlen ohne Zahlenformat.'}</p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            {target === 'checkliste'
              ? <SelectField label="Art der Checkliste" value={kind} onChange={(v) => { if (v) { setKind(v as ChecklistKind); reset(); } }} options={[{ value: 'allgemein', label: 'Allgemeine Checkliste' }, { value: 'lpa', label: 'LPA-Checkliste' }]} />
              : <SelectField label="Dokumentart" value={docKind} onChange={(v) => v && setDocKind(v as 'AA' | 'VA')} options={[{ value: 'AA', label: 'Arbeitsanweisung (AA)' }, { value: 'VA', label: 'Verfahrensanweisung (VA)' }]} />}
            <Btn variant="soft" icon={busy ? <LuLoader className="animate-spin" /> : <LuSparkles />} disabled={busy || text.trim().length < 5} onClick={() => (mode === 'sim' ? void build() : setAsk(true))} data-testid="import-build">{busy ? 'Entwurf entsteht …' : 'Entwurf erzeugen'}</Btn>
          </div>
          {busy && mode === 'ollama' && <p className="mt-2 text-[11px] text-slate-600" role="status">Die lokale KI rechnet – bei langen Texten bis zu 3 Minuten.</p>}
        </Card>
      )}

      {draft && (
        <Card tone="ai" title={`3 · Entwurf prüfen (${total} ${draft.target === 'checkliste' ? 'Prüfpunkte' : 'Schritte'})`} icon={<LuSparkles className="text-amber-500" />}>
          <div data-testid="import-draft">
            <p className="mb-2 text-[11px] font-semibold text-slate-700">{draft.mode === 'sim' ? 'Regel-Entwurf ohne KI – ungeprüft.' : 'KI-Vorschlag (ungeprüft).'}</p>
            {draft.note && <p className="mb-2 text-[11px] text-amber-900" data-testid="import-note">{draft.note}</p>}
            {draft.target === 'checkliste' && <ul className="max-h-[420px] space-y-1.5 overflow-auto">{draft.items.map((x, i) => row(i, x.text, x.hint))}</ul>}
            {draft.target === 'anleitung' && <ul className="max-h-[420px] space-y-1.5 overflow-auto">{draft.steps.map((x, i) => row(i, x.title, x.hint, x.level === 'info' ? undefined : LEVEL_LABEL[x.level]))}</ul>}
            {draft.target === 'prozess' && (
              <>
                <div className="max-h-[420px] overflow-auto rounded-lg border border-amber-200 bg-white p-1"><FlowDiagram flow={draft.flow} fit label="Vorschau des vorgeschlagenen Prozesses" /></div>
                <ol className="mt-2 max-h-56 list-decimal overflow-auto pl-6 text-xs text-slate-800">{activities.map((n) => <li key={n.id} className="break-words"><b>{n.title}</b>{n.text ? ` – ${n.text}` : ''}</li>)}</ol>
              </>
            )}
          </div>
          <div className="mt-3 max-w-md"><TextField label="Titel des neuen Entwurfs" required value={title} onChange={setTitle} name="import-title" placeholder="z. B. Wareneingang prüfen" hint="Ohne Personennamen – der Titel steht im Audit-Trail." /></div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn variant="success" icon={<LuCheck />} disabled={busy || !count || !titleOk} onClick={() => void apply()} data-testid="import-apply">Prüfen &amp; übernehmen ({count})</Btn>
            <Btn variant="ghost" icon={<LuX />} disabled={busy} onClick={reset}>Verwerfen</Btn>
          </div>
        </Card>
      )}

      {ask && (
        <Dialog label="Text an die KI senden" onClose={() => setAsk(false)}>
          <h2 className="text-lg font-semibold">Text an die KI senden?</h2>
          <p className="mt-1 text-sm text-slate-700">Ziel: {mode === 'ollama' ? 'lokale KI auf dem App-Rechner' : 'n8n-Workflow und der dort eingestellte KI-Anbieter (außerhalb der App)'}. Gesendet werden {num(text.length)} Zeichen aus der Vorschau – nicht die Datei, ihr Name oder ihre Metadaten.</p>
          <div className="mt-2"><Notice kind="warn">Dokumente enthalten oft Namen und andere Personendaten. Bitte vor dem Senden in der Vorschau prüfen und löschen.</Notice></div>
          <div className="mt-4 flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setAsk(false)}>Abbrechen</Btn>
            <Btn onClick={() => void build()} data-testid="import-confirm">Senden</Btn>
          </div>
        </Dialog>
      )}
    </ToolFrame>
  );
}
