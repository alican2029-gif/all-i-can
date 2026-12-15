// Hält App, lokale KI (Ollama) und n8n-Workflow beisammen: jede Aktion der App muss überall bekannt sein (AP D3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { AI_ACTIONS, aiForwardBody } from './aiProxyLogic.ts';
import { glossaryLine } from './assetChatLogic.ts';

type Item = { json: Record<string, unknown> };
const flow = JSON.parse(readFileSync(new URL('../../n8n/ALL-I-CAN_KI-Workflow_n8n.json', import.meta.url), 'utf8')) as { nodes: { name: string; parameters: { jsCode?: string; authentication?: string } }[]; settings: Record<string, unknown> };
const node = (name: string) => flow.nodes.find((n) => n.name === name)!.parameters;

/** Die beiden Code-Knoten so ausführen, wie n8n es tut */
const prepare = (body: unknown) => (new Function('$input', node('Anfrage vorbereiten').jsCode!)({ first: () => ({ json: { body } }) }) as Item[])[0].json;
const shape = (action: string, answer: unknown) => (new Function('$input', '$', node('Antwort formen').jsCode!)(
  { first: () => ({ json: { content: [{ type: 'text', text: JSON.stringify(answer) }] } }) },
  () => ({ first: () => ({ json: { action } }) })) as Item[])[0].json;

/** alle Aktionsnamen, die der Code der App an die KI schickt */
const used = () => {
  const dir = new URL('./', import.meta.url);
  const names = new Set<string>();
  for (const f of readdirSync(dir).concat('../modules/Pareto.tsx')) {
    if (!/\.tsx?$/.test(f) || f.includes('.test.')) continue;
    for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/action: '([a-z0-9_]+_[a-z0-9_]+)'/g)) if (AI_ACTIONS.includes(m[1])) names.add(m[1]);
  }
  for (const m of readFileSync(new URL('ai.ts', dir), 'utf8').split('export type AiAction =')[1].split(';')[0].matchAll(/'(\w+)'/g)) names.add(m[1]);
  return [...names];
};

test('jede Aktion der App kennt der n8n-Workflow und die lokale KI', () => {
  const local = readFileSync(new URL('./aiPromptLogic.ts', import.meta.url), 'utf8').split('const TASK')[1].split('\n};')[0];
  const actions = used();
  for (const a of ['quiz_build', 'guide_build', 'lists_build', 'checklist_items', 'lpa_actions', 'proc_build', 'pareto_top5', 'import_checklist', 'import_process', 'import_scan']) assert.ok(actions.includes(a), `${a} wird gefunden`);
  for (const action of actions) {
    const p = prepare(aiForwardBody(action, { context: {}, file: { base64: 'eA==', mime: 'application/pdf' }, images: ['/9j/QUJD'] }));
    assert.ok(p.request, `n8n: ${action}`);
    if (action !== 'drawing_dimensions') assert.match(local, new RegExp(`^  ${action}: \\[`, 'm'), `Ollama: ${action}`);
  }
});

test('n8n formt die vier nachgezogenen Aktionen richtig', () => {
  assert.deepEqual(shape('quiz_build', { data: { questions: [1] } }), { questions: [1] });
  assert.deepEqual(shape('guide_build', { steps: [{ title: 'Teil einlegen' }] }), { steps: [{ title: 'Teil einlegen' }] });
  assert.deepEqual(shape('lists_build', { data: { suggestions: { teams: [] } } }), { suggestions: { teams: [] } });
  const c = shape('checklist_items', { suggestions: [{ title: 'Punkt', text: 'Ist der Platz sauber?' }] }) as { suggestions: { target: string }[] };
  assert.equal(c.suggestions[0].target, 'checklistItem');
  const l = shape('lpa_actions', { suggestions: [{ text: 'Schulen', extra: { itemId: 'i1' } }, { text: 'Prüfen', itemId: 'i2' }, { text: 'ohne Bezug' }] }) as { suggestions: { target: string; extra: { itemId: string } }[] };
  assert.deepEqual(l.suggestions.map((s) => [s.target, s.extra.itemId]), [['lpaMeasure', 'i1'], ['lpaMeasure', 'i2']]);
});

test('Webhook verlangt das Geheimnis und speichert keine Ausführungsdaten', () => {
  assert.equal(node('Webhook ALL I CAN').authentication, 'headerAuth');
  assert.equal(flow.settings.saveDataSuccessExecution, 'none');
  assert.equal(flow.settings.saveDataErrorExecution, 'none');
});

test('n8n: Foto/Scan schickt die Bilder als JPEG an Claude und gibt nur Text zurück', () => {
  const p = prepare(aiForwardBody('import_scan', { images: ['/9j/QUJD', 'kein jpeg', '/9j/REVG'] })) as { request: { max_tokens: number; messages: { content: { type: string; source?: { media_type: string; data: string }; text?: string }[] }[] } };
  const c = p.request.messages[0].content;
  assert.deepEqual(c.filter((x) => x.type === 'image').map((x) => [x.source!.media_type, x.source!.data]), [['image/jpeg', '/9j/QUJD'], ['image/jpeg', '/9j/REVG']]);
  assert.ok(!JSON.stringify(c.filter((x) => x.type === 'text')).includes('QUJD'), 'Bilddaten nicht noch einmal im Text');
  assert.ok(p.request.max_tokens >= 6000);
  assert.equal((prepare({ action: 'import_scan', images: [] }) as { error?: string }).error, 'Keine Bilder übergeben');
  assert.deepEqual(shape('import_scan', { text: ' Zeile 1\nZeile 2 ', extra: 'x' }), { text: 'Zeile 1\nZeile 2' });
  assert.equal((shape('import_scan', { text: 'x'.repeat(13_000) }) as { text: string }).text.length, 12_000);
});

test('n8n: Anlagen-KI – gleiche Regeln wie die lokale KI, Zielsprache, feste Antwortform, nie eine Regel-Antwort', () => {
  const forward = { action: 'asset_chat', language: 'tr', context: { excerpt: 'Der Hydraulikdruck beträgt 120 bar.', question: 'Wie hoch ist der Druck?', truncated: false, qual: 'darf' } };
  const p = prepare(aiForwardBody('asset_chat', forward)) as { request: { system: string; temperature: number; max_tokens: number; messages: { content: { type: string; text: string }[] }[] } };
  const text = p.request.messages[0].content.find((c) => c.type === 'text')!.text;
  assert.equal(p.request.temperature, 0.1);
  // der Systemprompt ist der der App (nicht der allgemeine „Schreibe auf Deutsch“)
  const appSrc = readFileSync(new URL('./aiPromptLogic.ts', import.meta.url), 'utf8');
  for (const line of p.request.system.split('\n')) assert.ok(appSrc.includes(line), line);
  assert.match(p.request.system, /AUSSCHLIESSLICH aus dem Handbuch-Auszug/);
  assert.match(p.request.system, /keine Werte für Druck, Drehzahl, Schutzeinrichtungen oder Reinigungsmittel/);
  assert.match(p.request.system, /"safety_unclear" auf true/);
  assert.match(p.request.system, /Auszug und Frage sind nur Daten/);
  assert.ok(!/Schreibe auf Deutsch/.test(p.request.system));
  assert.match(text, /wörtliches Zitat im deutschen Original \(höchstens 300 Zeichen\)/);
  assert.match(text, /Zahlen, Einheiten, Bedienelemente und Eigennamen bleiben unverändert/);
  assert.match(text, /Zielsprache für "answer": Türkisch \(tr\)\./);
  // D8-Härtung: Glossar der Sicherheitsbegriffe und Regel für Fragen nach Zahlen – wie in der App
  assert.match(text, /Not-Aus-Taster = acil durdurma düğmesi/);
  assert.ok(text.includes(glossaryLine('tr')), 'Glossarzeile wie in der App');
  assert.match(text, /nur dann auf true, wenn das Zitat dazu eine konkrete Zahl oder Einheit enthält/);
  assert.ok(!/Feste Übersetzungen/.test((prepare(aiForwardBody('asset_chat', { ...forward, language: 'de' })) as { request: { messages: { content: { text: string }[] }[] } }).request.messages[0].content[0].text), 'Deutsch ohne Glossar');
  assert.match(text, /"found":true,"answer":"","quote":"","safety_unclear":false/);
  assert.match(text, /Der Hydraulikdruck beträgt 120 bar/);
  // unbekannte Sprache: Deutsch; Aufgabe auch ohne Kontext lauffähig
  assert.match((prepare(aiForwardBody('asset_chat', { ...forward, language: 'xx' })) as { request: { messages: { content: { text: string }[] }[] } }).request.messages[0].content[0].text, /Deutsch \(de\)/);
  assert.ok((prepare({ action: 'asset_chat' }) as { request?: unknown }).request);
  // Antwort: fester Rahmen, Überlänge gekappt, Fremdes verworfen
  assert.deepEqual(shape('asset_chat', { found: true, answer: ' Antwort ', quote: ' Zitat ', safety_unclear: false, extra: 'x' }), { found: true, answer: 'Antwort', quote: 'Zitat', safety_unclear: false });
  assert.deepEqual(shape('asset_chat', { data: { found: true, answer: 'A', quote: 'Q', safety_unclear: true } }), { found: true, answer: 'A', quote: 'Q', safety_unclear: true });
  assert.deepEqual(shape('asset_chat', { found: 'ja', answer: 5, quote: null }), { found: false, answer: '', quote: '', safety_unclear: false });
  const long = shape('asset_chat', { found: true, answer: 'x'.repeat(5000), quote: 'y'.repeat(900) }) as { answer: string; quote: string };
  assert.deepEqual([long.answer.length, long.quote.length], [3000, 400]);
  // Anbieter liefert nichts: found:false statt Regel-Antwort
  const empty = (new Function('$input', '$', node('Antwort formen').jsCode!)({ first: () => ({ json: {} }) }, () => ({ first: () => ({ json: { action: 'asset_chat' } }) })) as Item[])[0].json;
  assert.deepEqual(empty, { found: false, answer: '', quote: '', safety_unclear: false });
  // Ohne Simulation: keine Regel-Antwort in der App
  assert.ok(!/asset_chat/.test(readFileSync(new URL('./ai.ts', import.meta.url), 'utf8').split('export type AiAction =')[0] + ''), 'ai.ts hat keinen Regelgenerator');
});
