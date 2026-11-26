import { useState } from 'react';
import { act, useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { pingWebhook } from '../lib/ai';
import { toast } from '../lib/toast';
import { Btn, Card, Collapsible, Notice, TextField } from '../components/ui';
import { actP } from '../lib/pruefStore';
import { DRAWING_CONTRACT } from '../lib/drawingAi';
import { AI_LABEL, OLLAMA_DEFAULT_MODEL, OLLAMA_DEFAULT_URL, aiMode, pingOllama, type AiMode } from '../lib/aiBackend';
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
    { k: 'ollama', t: 'Lokale KI (Ollama)', d: 'Kostenlos. Läuft auf diesem Rechner – keine Daten verlassen das Gerät. Nur am Rechner mit Ollama.' },
    { k: 'n8n', t: 'n8n-Webhook', d: 'Beliebige KI über deinen n8n-Workflow (z. B. Claude). Kosten und Datenfluss je nach Anbieter.' },
  ];
  const test = async () => { const r = await pingOllama(oUrl); setRes(r); setModels(r.models); if (r.models.length && !r.models.includes(model)) setModel(r.models[0]); };
  const save = () => {
    if (prov === 'n8n' && !st.webhookUrl?.trim()) { toast('Bitte zuerst unten die n8n-Webhook-URL speichern.', 'warn'); return; }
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
  'Optional die Webhook-URL deines n8n-Workflows (POST). Ohne URL arbeitet der lokale Simulationsmodus mit QM-Fachvorschlägen.',
  'Alle KI-Panels nutzen sofort die neue URL. Vorschläge bleiben immer „KI-Vorschlag (ungeprüft)“, bis jemand sie aktiv übernimmt.',
];

/** Integrationen (n8n) – eingebettet in die Verwaltung */
export function IntegrationCards() {
  const perm = usePerm();
  const url = useStore((s) => s.settings.webhookUrl);
  const [val, setVal] = useState(url);
  const purl = useStore((s) => s.settings.processWebhookUrl ?? '');
  const [pval, setPval] = useState(purl);
  const [test, setTest] = useState<{ ok: boolean; msg: string } | null>(null);
  return (
    <>
      <AiProviderCard />

      <Card title="n8n-Webhook für die KI (optional)">
        <div className="space-y-3">
          <TextField label="n8n-Webhook-URL" value={val} onChange={setVal} disabled={!perm.editSettings} placeholder="https://n8n.example.com/webhook/all-i-can" hint="Wird nur genutzt, wenn oben „n8n“ gewählt ist. Workflow-Vorlage: Ordner n8n im Projekt." />
          <div className="flex flex-wrap gap-2">
            <Btn disabled={!perm.editSettings} onClick={() => { act.setWebhook(val.trim()); toast('Gespeichert'); }}>Speichern</Btn>
            <Btn variant="ghost" disabled={!val.trim()} onClick={async () => setTest(await pingWebhook(val))}>Verbindung testen</Btn>
          </div>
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
          <Collapsible title="Schnittstelle KI-Zeichnungsanalyse (n8n-Webhook oben)"><pre className="whitespace-pre-wrap text-[11px]">{DRAWING_CONTRACT}</pre></Collapsible>
        </div>
      </Card>

    </>
  );
}
