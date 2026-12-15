import { useEffect, useState } from 'react';
import { act, getState, setSlices, useStore } from '../lib/store';
import { backendOf } from '../lib/db/adapter';
import { AI_MODEL_RE } from '../lib/aiProxyLogic';
import { usePerm } from '../lib/perm';
import { toast } from '../lib/toast';
import { Btn, Card, Collapsible, Notice, TextField } from '../components/ui';
import { DRAWING_CONTRACT } from '../lib/drawingAi';
import { AI_LABEL, OLLAMA_DEFAULT_MODEL, OLLAMA_DEFAULT_URL, aiMode, aiSettings, pingN8n, pingOllama, type AiMode } from '../lib/aiBackend';
import { cx } from '../lib/util';
import { cloudEnabled } from '../lib/db/env';
import { setAiAssetChat, setAiConfig, setAiLiveContent } from '../lib/db/konto';

/** Firmenschalter für Live-Inhalte (D5) – gilt für alle Geräte der Firma, der Server prüft ihn bei jedem Aufruf */
function AiLiveCard() {
  const perm = usePerm();
  const on = useStore((s) => !!s.aiLive);
  const [busy, setBusy] = useState(false);
  const change = async (next: boolean) => {
    setBusy(true);
    try { await setAiLiveContent(next); toast(next ? 'KI darf Live-Inhalte auswerten.' : 'KI-Auswertung von Live-Inhalten ausgeschaltet.'); }
    catch (e) { toast((e as { message?: string }).message ?? 'Nicht gespeichert.', 'warn'); }
    setBusy(false);
  };
  return (
    <Card title="KI und Live-Sitzungen">
      <div className="space-y-2" data-testid="ai-live">
        <label className="flex items-start gap-3 text-sm font-semibold text-slate-900">
          <input type="checkbox" role="switch" checked={on} disabled={!perm.editSettings || busy} onChange={(e) => void change(e.target.checked)} className="mt-0.5 size-5" data-testid="ai-live-toggle" />
          KI darf Live-Inhalte auswerten
        </label>
        <p className="text-sm text-slate-600">Standard: aus. Eingeschaltet kann die Moderation für Workshop-Boards Gruppenvorschläge anfordern und muss jeden Versand bestätigen. Gesendet werden nur Kartentexte mit Spalte und laufender Nummer. Q&amp;A und Puls-Check gehen nie an eine KI.</p>
        <p className="text-sm text-slate-600">Vor dem Einschalten: Datenschutzhinweise (Ziffer 9) und die Vereinbarung mit dem KI-Anbieter prüfen. Jedes Umschalten steht im Audit-Trail.</p>
      </div>
    </Card>
  );
}

/** Firmenschalter für die Anlagen-KI am Tablet (D8c) – Standard aus, der Server prüft ihn bei jeder Frage */
function AiAssetCard() {
  const perm = usePerm();
  const on = useStore((s) => !!s.aiAsset);
  const [busy, setBusy] = useState(false);
  const change = async (next: boolean) => {
    setBusy(true);
    try { await setAiAssetChat(next); toast(next ? 'Anlagen-KI am Tablet eingeschaltet.' : 'Anlagen-KI am Tablet ausgeschaltet.'); }
    catch (e) { toast((e as { message?: string }).message ?? 'Nicht gespeichert.', 'warn'); }
    setBusy(false);
  };
  return (
    <Card title="KI und Anlagen am Tablet">
      <div className="space-y-2" data-testid="ai-asset">
        <label className="flex items-start gap-3 text-sm font-semibold text-slate-900">
          <input type="checkbox" role="switch" checked={on} disabled={!perm.editSettings || busy} onChange={(e) => void change(e.target.checked)} className="mt-0.5 size-5" data-testid="ai-asset-toggle" />
          Anlagen-KI am Tablet
        </label>
        <p className="text-sm text-slate-600">Standard: aus. Werker können am Tablet Fragen zum Handbuch-Auszug der Anlage stellen. Gesendet werden nur Auszug, Frage, Sprache und der abstrakte Qualifikationsstatus – nie Name, Personalnummer oder PIN. Das Chat-Protokoll ist rein anlagenbezogen.</p>
        <p className="text-sm text-slate-600">Vor dem Einschalten: Datenschutzhinweise (Ziffer 9), die Vereinbarung mit dem KI-Anbieter und die Beteiligung von Betriebsrat bzw. Datenschutzbeauftragten prüfen. Ändern dürfen nur Host und Administratoren; jedes Umschalten steht im Audit-Trail.</p>
      </div>
    </Card>
  );
}

/** Welche KI liefert die Vorschläge? Simulation · lokale KI (Ollama) · n8n */
function AiProviderCard() {
  const perm = usePerm();
  useStore((s) => s.settings);
  useStore((s) => s.aiConfig);
  const st = aiSettings();
  const cur = aiMode(st);
  const firm = backendOf('konto') === 'supabase';   // mit Datenbank gelten Anbieter und Modell für die ganze Firma (D5b)
  const [prov, setProv] = useState<AiMode>(st.aiProvider ?? cur);
  const [oUrl, setOUrl] = useState(st.ollamaUrl ?? OLLAMA_DEFAULT_URL);
  const [model, setModel] = useState(st.ollamaModel ?? OLLAMA_DEFAULT_MODEL);
  const [models, setModels] = useState<string[]>([]);
  const [res, setRes] = useState<{ ok: boolean; msg: string } | null>(null);
  const OPTS: { k: AiMode; t: string; d: string }[] = [
    { k: 'sim', t: 'Eingebaute Simulation', d: 'Kostenlos, ohne Internet. Feste QM-Regeln statt echter KI.' },
    { k: 'ollama', t: 'Lokale KI (Ollama)', d: 'Kostenlos. Läuft auf dem App-Rechner – keine Daten gehen an externe Anbieter.' },
    { k: 'n8n', t: 'n8n-Workflow', d: 'Beliebige KI über deinen n8n-Workflow (z. B. Claude), aufgerufen vom App-Server. Kosten und Datenfluss je nach Anbieter.' },
  ];
  const [testing, setTesting] = useState(false);
  const test = async () => { setTesting(true); const r = await pingOllama(oUrl); setTesting(false); setRes(r); setModels(r.models); if (r.models.length && !r.models.includes(model)) setModel(r.models[0]); };
  const [saving, setSaving] = useState(false);
  // Die Firmen-Einstellung kommt erst nach dem Laden bzw. ändert sich an einem anderen Gerät
  useEffect(() => { setProv(st.aiProvider ?? cur); setModel(st.ollamaModel ?? OLLAMA_DEFAULT_MODEL); }, [st.aiProvider, st.ollamaModel]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    const url = oUrl.trim() || OLLAMA_DEFAULT_URL, m = model.trim() || OLLAMA_DEFAULT_MODEL;
    if (!AI_MODEL_RE.test(m)) { toast('Modellname: nur Buchstaben, Ziffern und . _ : - (höchstens 80 Zeichen).', 'warn'); return; }
    if (!firm) act.setAi({ aiProvider: prov, ollamaUrl: url, ollamaModel: m });
    else {
      setSlices({ settings: { ...getState().settings, ollamaUrl: url } });   // Adresse bleibt an diesem Gerät
      setSaving(true);
      const ok = await setAiConfig(prov, m).then(() => true, () => false);   // Fehlermeldung zeigt die Adapter-Schicht
      setSaving(false);
      if (!ok) return;
    }
    toast(`KI-Anbindung: ${AI_LABEL[prov]}`);
  };
  return (
    <Card title="KI-Anbindung">
      <div className="space-y-3" data-testid="ai-provider">
        <p className="text-sm text-slate-700">Aktiv: <b>{AI_LABEL[cur]}</b>. Fällt die gewählte KI aus, nutzt die App automatisch die eingebaute Simulation. Vorschläge bleiben immer Entwürfe.{firm ? ' Anbieter und Modell gelten für alle Geräte der Firma (ändern: Host und Administratoren), die Ollama-Adresse nur für dieses Gerät.' : ''}</p>
        <div className="grid gap-2 md:grid-cols-3" role="radiogroup" aria-label="KI-Anbindung">
          {OPTS.map((o) => (
            <button key={o.k} type="button" role="radio" aria-checked={prov === o.k} disabled={!perm.editSettings} onClick={() => setProv(o.k)} data-prov={o.k}
              className={cx('rounded-2xl border-2 p-3 text-left transition disabled:opacity-60', prov === o.k ? 'border-brand-700 bg-brand-50' : 'border-slate-200 bg-white hover:border-slate-300')}>
              <span className="block font-bold text-slate-900">{o.t}</span><span className="mt-1 block text-xs text-slate-600">{o.d}</span>
            </button>
          ))}
        </div>
        {prov === 'ollama' && (
          <div className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <TextField label="Ollama-Adresse" value={oUrl} onChange={setOUrl} disabled={!perm.editSettings} hint="Standard: /api/ollama (über den App-Server – klappt auch am Handy). Direkt wäre z. B. http://localhost:11434." />
            {models.length ? (
              <label className="block text-xs font-semibold text-slate-700">Modell
                <select value={model} onChange={(e) => setModel(e.target.value)} disabled={!perm.editSettings} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">{models.map((m) => <option key={m}>{m}</option>)}</select>
              </label>
            ) : <TextField label="Modell" value={model} onChange={setModel} disabled={!perm.editSettings} hint="Nach „Verbindung testen“ zur Auswahl" />}
            <Btn variant="ghost" disabled={testing} onClick={test} data-testid="ollama-test">{testing ? 'Teste …' : 'Verbindung testen'}</Btn>
          </div>
        )}
        {res && prov === 'ollama' && <Notice kind={res.ok ? 'ok' : 'err'}>{res.msg}</Notice>}
        <Btn disabled={!perm.editSettings || saving} onClick={save} data-testid="ai-save">Speichern</Btn>
      </div>
    </Card>
  );
}

const STEPS: [string, string, string] = [
  'Hier verbindest du die KI-Assistenten mit deinem n8n-Workflow und siehst, welche Rolle was darf.',
  'Für n8n trägt der Betreiber Adresse und Geheimnis auf dem App-Server ein. Ohne n8n arbeitet der Simulationsmodus mit QM-Fachvorschlägen.',
  'Vorschläge bleiben immer „KI-Vorschlag (ungeprüft)“, bis jemand sie aktiv übernimmt.',
];

/** Integrationen (n8n) – eingebettet in die Verwaltung */
export function IntegrationCards() {
  const perm = usePerm();
  const [test, setTest] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <AiProviderCard />
      {cloudEnabled && <AiLiveCard />}
      {cloudEnabled && <AiAssetCard />}

      <Card title="n8n für die KI (optional)">
        <div className="space-y-3" data-testid="n8n-server">
          <p className="text-sm text-slate-600">Die Adresse des n8n-Workflows und das Geheimnis stehen nur auf dem App-Server (<code>.env.local</code>: <code>N8N_AI_WEBHOOK_URL</code>, <code>N8N_AI_WEBHOOK_SECRET</code>). Der Browser kennt beides nicht. Workflow-Vorlage: Ordner n8n im Projekt.</p>
          <Btn variant="ghost" disabled={!perm.editSettings || busy} onClick={async () => { setBusy(true); setTest(await pingN8n()); setBusy(false); }} data-testid="n8n-test">Verbindung testen</Btn>
          {test && <Notice kind={test.ok ? 'ok' : 'err'}>{test.msg}</Notice>}
        </div>
      </Card>

      <Card title="Prozess-Ereignisse an andere Systeme (n8n → ERP, Teams, Mail)">
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Bei jedem Schritt eines Prüfauftrags schickt die App ein Ereignis über den App-Server an n8n – z. B. für die Umbuchung im ERP oder eine Nachricht an die Logistik statt Checker-Mail.</p>
          <p className="text-sm text-slate-600">Adresse und Geheimnis trägt der Betreiber auf dem App-Server ein (<code>.env.local</code>: <code>PROCESS_WEBHOOK_URL</code>, <code>PROCESS_WEBHOOK_SECRET</code>). Ohne beide Werte werden die Ereignisse nur im Audit-Trail festgehalten.</p>
          <Collapsible title="Ereignisse & Nutzlast">
            <ul className="mb-2 list-disc pl-5 text-xs">
              {['pruefauftrag.angelegt', 'pruefauftrag.eingegangen (gebucht auf Prüfplatz)', 'pruefauftrag.angefordert (QS bestellt)', 'pruefauftrag.an_pruefstelle', 'pruefauftrag.in_pruefung', 'pruefauftrag.abgeschlossen (Ergebnis + Ziel-Lagerplatz)', 'pruefauftrag.skiplot (ohne Prüfung freigegeben)', 'pruefauftrag.umgebucht (Prüfhaken entfernen / bleibt)'].map((e) => <li key={e} className="font-mono">{e}</li>)}
            </ul>
            <pre className="whitespace-pre-wrap text-[11px]">{'{ "app": "ALL I CAN", "event": "pruefauftrag.abgeschlossen", "ts": "…", "orgId": "…", "by": "A. Beispiel (QS)",\n  "auftrag": { "nr": "PA-2026-004", "cat": "G", "orderNo": "…", "articleNo": "…", "bookedPlace": "HRL-PRUEF-SP", "result": "io", "finalPlace": "HRL-FREI (Hochregallager)", … } }'}</pre>
          </Collapsible>
          <Collapsible title="Schnittstelle KI-Zeichnungsanalyse (n8n für die KI, oben)"><pre className="whitespace-pre-wrap text-[11px]">{DRAWING_CONTRACT}</pre></Collapsible>
        </div>
      </Card>

    </>
  );
}
