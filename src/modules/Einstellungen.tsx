import { useState } from 'react';
import { act, useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { toast } from '../lib/toast';
import { Btn, Card, Collapsible, Notice, TextField } from '../components/ui';
import { actP } from '../lib/pruefStore';
import { DRAWING_CONTRACT } from '../lib/drawingAi';
import { AI_LABEL, OLLAMA_DEFAULT_MODEL, OLLAMA_DEFAULT_URL, aiMode, pingN8n, pingOllama, type AiMode } from '../lib/aiBackend';
import { cx } from '../lib/util';

/** Welche KI liefert die Vorschläge? Simulation · lokale KI (Ollama) · n8n */
function AiProviderCard() {
  const perm = usePerm();
  const st = useStore((s) => s.settings);
  const cur = aiMode(st);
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
  const test = async () => { const r = await pingOllama(oUrl); setRes(r); setModels(r.models); if (r.models.length && !r.models.includes(model)) setModel(r.models[0]); };
  const save = () => {
    act.setAi({ aiProvider: prov, ollamaUrl: oUrl.trim() || OLLAMA_DEFAULT_URL, ollamaModel: model.trim() || OLLAMA_DEFAULT_MODEL });
    toast(`KI-Anbindung: ${AI_LABEL[prov]}`);
  };
  return (
    <Card title="KI-Anbindung">
      <div className="space-y-3" data-testid="ai-provider">
        <p className="text-sm text-slate-700">Aktiv: <b>{AI_LABEL[cur]}</b>. Fällt die gewählte KI aus, nutzt die App automatisch die eingebaute Simulation. Vorschläge bleiben immer Entwürfe.</p>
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
            <Btn variant="ghost" onClick={test} data-testid="ollama-test">Verbindung testen</Btn>
          </div>
        )}
        {res && prov === 'ollama' && <Notice kind={res.ok ? 'ok' : 'err'}>{res.msg}</Notice>}
        <Btn disabled={!perm.editSettings} onClick={save} data-testid="ai-save">Speichern</Btn>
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
  const purl = useStore((s) => s.settings.processWebhookUrl ?? '');
  const [pval, setPval] = useState(purl);
  const [test, setTest] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <AiProviderCard />

      <Card title="n8n für die KI (optional)">
        <div className="space-y-3" data-testid="n8n-server">
          <p className="text-sm text-slate-600">Die Adresse des n8n-Workflows und das Geheimnis stehen nur auf dem App-Server (<code>.env.local</code>: <code>N8N_AI_WEBHOOK_URL</code>, <code>N8N_AI_WEBHOOK_SECRET</code>). Der Browser kennt beides nicht. Workflow-Vorlage: Ordner n8n im Projekt.</p>
          <Btn variant="ghost" disabled={!perm.editSettings || busy} onClick={async () => { setBusy(true); setTest(await pingN8n()); setBusy(false); }} data-testid="n8n-test">Verbindung testen</Btn>
          {test && <Notice kind={test.ok ? 'ok' : 'err'}>{test.msg}</Notice>}
        </div>
      </Card>

      <Card title="Prozess-Ereignisse an andere Systeme (n8n → ERP, Teams, Mail)">
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Bei jedem Schritt eines Prüfauftrags schickt die App ein Ereignis an diesen n8n-Webhook. Dort kann n8n z. B. die Umbuchung im ERP auslösen, den Prüfhaken entfernen oder die Logistik in Teams benachrichtigen – statt Checker-Mail.</p>
          <TextField label="n8n-Webhook für Prozess-Ereignisse" value={pval} onChange={setPval} disabled={!perm.editSettings} placeholder="https://n8n.example.com/webhook/all-i-can-events" hint="Leer = Ereignisse werden nur im Audit-Trail festgehalten." />
          <Btn disabled={!perm.editSettings} onClick={() => { actP.setProcessWebhook(pval.trim()); toast('Gespeichert'); }}>Speichern</Btn>
          <Collapsible title="Ereignisse & Nutzlast">
            <ul className="mb-2 list-disc pl-5 text-xs">
              {['pruefauftrag.angelegt', 'pruefauftrag.eingegangen (gebucht auf Prüfplatz)', 'pruefauftrag.angefordert (QS bestellt)', 'pruefauftrag.an_pruefstelle', 'pruefauftrag.in_pruefung', 'pruefauftrag.abgeschlossen (Ergebnis + Ziel-Lagerplatz)', 'pruefauftrag.umgebucht (Prüfhaken entfernen / bleibt)'].map((e) => <li key={e} className="font-mono">{e}</li>)}
            </ul>
            <pre className="whitespace-pre-wrap text-[11px]">{'{ "app": "ALL I CAN", "event": "pruefauftrag.abgeschlossen", "ts": "…", "by": "A. Beispiel (QS)",\n  "auftrag": { "nr": "PA-2026-004", "cat": "G", "orderNo": "…", "articleNo": "…", "bookedPlace": "HRL-PRUEF-SP", "result": "io", "finalPlace": "HRL-FREI (Hochregallager)", … } }'}</pre>
          </Collapsible>
          <Collapsible title="Schnittstelle KI-Zeichnungsanalyse (n8n für die KI, oben)"><pre className="whitespace-pre-wrap text-[11px]">{DRAWING_CONTRACT}</pre></Collapsible>
        </div>
      </Card>

    </>
  );
}
