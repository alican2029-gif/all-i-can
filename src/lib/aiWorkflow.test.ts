// Hält App, lokale KI (Ollama) und n8n-Workflow beisammen: jede Aktion der App muss überall bekannt sein (AP D3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { AI_ACTIONS, aiForwardBody } from './aiProxyLogic.ts';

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
  for (const a of ['quiz_build', 'guide_build', 'lists_build', 'checklist_items', 'lpa_actions', 'proc_build', 'pareto_top5', 'import_checklist', 'import_process']) assert.ok(actions.includes(a), `${a} wird gefunden`);
  for (const action of actions) {
    const p = prepare(aiForwardBody(action, { context: {}, file: { base64: 'eA==', mime: 'application/pdf' } }));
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
