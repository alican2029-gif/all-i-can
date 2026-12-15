// Echte Server-Routen gegen eine nachgestellte Supabase- und n8n-Gegenstelle auf 127.0.0.1:
// ohne Anmeldung 401, ohne Recht bzw. fremde Firma 403, Adresse und Geheimnis nur aus der Umgebung.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { PROCESS_EVENTS } from './processEventLogic.ts';
import { AI_ACTIONS, aiRight, isOwnOllamaProxy } from './aiProxyLogic.ts';

// Die Routen importieren ohne Dateiendung (Next) – für Node „.ts“ ergänzen
registerHooks({
  resolve(spec, context, next) {
    if (spec.startsWith('.') && !/\.\w+$/.test(spec)) { try { return next(`${spec}.ts`, context); } catch { /* normal weiter */ } }
    return next(spec, context);
  },
});

const SECRET = 's'.repeat(32), ORG = 'org-eigen', FOREIGN = 'org-fremd';
const hooked: { headers: IncomingMessage['headers']; body: string }[] = [];
let server: Server, base = '';
type Route = { POST: (r: Request) => Promise<Response> };
let review: Route, events: Route, ai: Route;
type Ollama = Record<'GET' | 'POST', (r: Request, ctx: { params: Promise<{ name: string }> }) => Promise<Response>>;
let ollama: Ollama;
let canOllama: (action: string) => boolean;
const ollamaSeen: { url: string; auth: unknown; body: string }[] = [];
const rpcSeen: string[] = [];
let groupInput: unknown = null;
const n8nSeen: string[] = [];
const CARDS = [{ id: '11111111-1111-4111-8111-111111111111', column: 'A', text: 'Material fehlt, Tel. 4711', nickname: 'Kolibri' }, { id: '22222222-2222-4222-8222-222222222222', column: 'B', text: 'mail an x@muster.at' }];
const SESSION = '33333333-3333-4333-8333-333333333333';
const ANSWER = { groups: [{ cards: [2, 1, 9], reason: 'gleich' }, { cards: [1] }] };

before(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const send = (status: number, data: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
      if (req.url === '/api/tags' || req.url === '/api/chat') { ollamaSeen.push({ url: req.url, auth: req.headers.authorization, body }); return send(200, { models: [], message: { content: JSON.stringify(ANSWER) } }); }
      if (req.url === '/api/show') { const m = (JSON.parse(body || '{}') as { model?: string }).model; ollamaSeen.push({ url: req.url, auth: req.headers.authorization, body }); return send(200, { capabilities: m === 'sieht' ? ['completion', 'vision'] : ['completion', 'tools'] }); }
      if (req.url === '/ki') { n8nSeen.push(body); return send(200, ANSWER); }
      if (req.url?.startsWith('/rest/v1/rpc/')) rpcSeen.push(req.url.slice('/rest/v1/rpc/'.length));
      if (req.url === '/hook') { hooked.push({ headers: req.headers, body }); return send(200, { ok: true }); }
      const token = String(req.headers.authorization ?? '').replace('Bearer ', '');
      if (!['gut', 'leser', 'melder'].includes(token)) return send(401, { message: 'invalid' });
      if (req.url === '/auth/v1/user') return send(200, { id: `user-${token}`, aud: 'authenticated' });
      if (req.url === '/rest/v1/rpc/live_group_input') return send(200, groupInput);
      if (req.url === '/rest/v1/rpc/actor_name') return send(200, 'M. Muster (QS)');
      // „melder“ = „Begrenzt bearbeiten“: nur can_report
      const own = JSON.parse(body || '{}').p_org === ORG;
      return send(200, own && (token === 'gut' || (token === 'melder' && req.url === '/rest/v1/rpc/can_report')));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, { OLLAMA_HOST: base, SUPABASE_URL: base, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'test-public', SUPABASE_SERVICE_ROLE_KEY: 'test-service' });
  for (const k of ['ANTHROPIC_API_KEY', 'SUPABASE_SECRET_KEY', 'PROCESS_WEBHOOK_URL', 'PROCESS_WEBHOOK_SECRET', 'N8N_AI_WEBHOOK_URL', 'N8N_AI_WEBHOOK_SECRET']) delete process.env[k];
  review = await import('../../app/api/generate-review/route.ts');
  events = await import('../../app/api/process-event/route.ts');
  ai = await import('../../app/api/ai/route.ts');
  ollama = await import('../../app/api/ollama/[name]/route.ts');
  ({ canOllama } = await import('./aiPromptLogic.ts'));
});
after(() => { server.closeAllConnections(); server.close(); });

const call = (route: Route, body: unknown, token?: string) => route.POST(new Request('http://app.test/api/x', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
}));
const eventBody = (orgId: string) => ({ orgId, event: 'pruefauftrag.angelegt', auftrag: { nr: 'PA-1', geheim: 'x' }, url: 'http://boese', by: 'Gefälscht' });

test('401 ohne oder mit ungültiger Anmeldung', async () => {
  for (const route of [review, events, ai]) {
    for (const token of [undefined, 'abgelaufen']) assert.equal((await call(route, eventBody(ORG), token)).status, 401);
  }
  assert.equal(hooked.length, 0);
});

test('403 ohne Recht oder für eine fremde Firma', async () => {
  for (const [token, org] of [['leser', ORG], ['gut', FOREIGN]]) {
    assert.equal((await call(review, { orgId: org, kennzahlen: {} }, token)).status, 403);
    assert.equal((await call(events, eventBody(org), token)).status, 403);
    assert.equal((await call(ai, { orgId: org, action: 'proc_text' }, token)).status, 403);
  }
  assert.equal(hooked.length, 0);
});

test('Server-KI: berechtigt, aber ohne Schlüssel = 501; ohne Firma = 400', async () => {
  assert.equal((await call(review, { orgId: ORG, kennzahlen: {} }, 'gut')).status, 501);
  assert.equal((await call(review, { kennzahlen: {} }, 'gut')).status, 400);
});

test('Prozess-Ereignis: ohne Einrichtung nichts, mit Einrichtung Geheimnis und Name vom Server', async () => {
  assert.deepEqual(await (await call(events, eventBody(ORG), 'gut')).json(), { sent: false });
  process.env.PROCESS_WEBHOOK_URL = `${base}/hook`;
  process.env.PROCESS_WEBHOOK_SECRET = 'kurz';
  assert.deepEqual(await (await call(events, eventBody(ORG), 'gut')).json(), { sent: false });
  process.env.PROCESS_WEBHOOK_SECRET = SECRET;
  assert.deepEqual(await (await call(events, eventBody(ORG), 'gut')).json(), { sent: true });
  assert.equal(hooked.length, 1);
  assert.equal(hooked[0].headers['x-allican-secret'], SECRET);
  const sent = JSON.parse(hooked[0].body);
  assert.equal(sent.by, 'M. Muster (QS)');
  assert.equal(sent.orgId, ORG);
  assert.deepEqual(sent.auftrag, { nr: 'PA-1' });
  assert.equal(sent.url, undefined);
  assert.equal((await call(events, { ...eventBody(ORG), event: 'irgendwas' }, 'gut')).status, 400);
});

test('jedes Ereignis der App ist dem Server bekannt, keine Webhook-Adresse mehr im Browser', () => {
  const store = readFileSync(new URL('./pruefStore.ts', import.meta.url), 'utf8');
  const used = [...new Set(store.match(/'pruefauftrag\.\w+'/g)!.map((x) => x.slice(1, -1)))].sort();
  assert.deepEqual(used, [...PROCESS_EVENTS].sort());
  assert.ok(!/processWebhookUrl|fetch\(/.test(store));
});

const local = (name: string, token?: string, org?: string, body = JSON.stringify({ action: 'proc_text', model: 'm', context: { a: 1 }, messages: [{ role: 'user', content: 'UNTERGESCHOBEN' }], url: 'http://boese' })) => {
  const method = name === 'chat' ? 'POST' : 'GET';
  return ollama[method](new Request(`http://app.test/api/ollama/${name}`, {
    method, ...(method === 'POST' ? { body } : {}),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(org ? { 'x-allican-org': org } : {}) },
  }), { params: Promise.resolve({ name }) });
};

test('lokale KI: 401 ohne Anmeldung, 403 ohne Firma, fremde Firma oder zu wenig Rechte', async () => {
  for (const name of ['tags', 'chat']) {
    for (const token of [undefined, 'abgelaufen']) assert.equal((await local(name, token, ORG)).status, 401);
    assert.equal((await local(name, 'gut')).status, 403);
    assert.equal((await local(name, 'gut', FOREIGN)).status, 403);
    assert.equal((await local(name, 'leser', ORG)).status, 403);
  }
  assert.equal(ollamaSeen.length, 0);
});

test('lokale KI: berechtigt wird weitergeleitet – Prompt vom Server, ohne Anmeldung', async () => {
  rpcSeen.length = 0;
  assert.equal((await local('tags', 'gut', ORG)).status, 200);
  assert.equal((await local('chat', 'gut', ORG)).status, 200);
  assert.deepEqual(rpcSeen, ['can_edit', 'can_edit']);
  assert.deepEqual(ollamaSeen.map((x) => [x.url, x.auth]), [['/api/tags', undefined], ['/api/chat', undefined]]);
  const sent = JSON.parse(ollamaSeen[1].body);
  assert.deepEqual([sent.model, sent.stream, sent.messages.length], ['m', false, 2]);
  assert.match(sent.messages[1].content, /Arbeitsanweisung/);
  assert.ok(!/UNTERGESCHOBEN|boese/.test(ollamaSeen[1].body));
  assert.equal((await local('chat', 'gut', ORG, 'x'.repeat(100_001))).status, 413);
  assert.equal((await local('pull', 'gut', ORG)).status, 404);
  for (const action of ['ping', 'drawing_dimensions', '__proto__', 'irgendwas']) assert.equal((await local('chat', 'gut', ORG, JSON.stringify({ action }))).status, 400, action);
});

test('lokale KI: Recht je Aktion wie bei /api/ai', async () => {
  for (const action of AI_ACTIONS.filter(canOllama)) {
    const body = JSON.stringify({ action, model: 'm' });
    const expected = aiRight(action) === 'can_report' ? 200 : 403;
    rpcSeen.length = 0;
    assert.equal((await local('chat', 'melder', ORG, body)).status, expected, action);
    assert.deepEqual(rpcSeen, [aiRight(action)], action);
    assert.equal((await call(ai, { orgId: ORG, action }, 'melder')).status === 403, expected === 403, action);
  }
  for (const action of ['defect_text', 'defect_sperre', 'classify_fehlerbild', 'lpa_actions']) assert.equal(aiRight(action), 'can_report');
  for (const action of ['review_summary', 'quiz_build']) assert.equal(aiRight(action), 'can_edit');
  assert.equal((await local('tags', 'melder', ORG)).status, 403);
});

test('Gruppenvorschläge: Schalter, Bestätigung und Datensparsamkeit am Server – n8n und lokal', async () => {
  Object.assign(process.env, { N8N_AI_WEBHOOK_URL: `${base}/ki`, N8N_AI_WEBHOOK_SECRET: SECRET });
  const request = { action: 'live_group', sessionId: SESSION, cardIds: [CARDS[1].id, CARDS[0].id], confirmed: true, context: { karten: [{ nr: 1, text: 'UNTERGESCHOBEN' }] } };
  const paths = [
    (b: Record<string, unknown>) => call(ai, { orgId: ORG, ...b }, 'gut'),
    (b: Record<string, unknown>) => local('chat', 'gut', ORG, JSON.stringify({ model: 'm', ...b })),
  ];
  for (const send of paths) {
    n8nSeen.length = 0; ollamaSeen.length = 0;
    const refused = async (status: number, patch: Record<string, unknown> = {}) => assert.equal((await send({ ...request, ...patch })).status, status);
    groupInput = { result: 'aus' }; await refused(403);
    groupInput = { result: 'recht' }; await refused(403);
    groupInput = { result: 'phase' }; await refused(409);
    groupInput = { result: 'ok', cards: CARDS };
    await refused(400, { confirmed: undefined });
    await refused(400, { sessionId: 'x' });
    await refused(409, { cardIds: [CARDS[0].id] });
    assert.equal(n8nSeen.length + ollamaSeen.length, 0);
    const res = await send(request);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { groups: [{ cards: [CARDS[1].id, CARDS[0].id], source: 'ki', reason: 'gleich' }] });
    const sent = n8nSeen[0] ?? ollamaSeen[0].body;
    assert.match(sent, /Material fehlt, Tel\. \[Telefon entfernt\]/);
    assert.match(sent, /\[E-Mail entfernt\]/);
    assert.ok(!/UNTERGESCHOBEN|Kolibri|4711|muster\.at|1111|2222|3333/.test(sent), sent);
  }
  for (const k of ['N8N_AI_WEBHOOK_URL', 'N8N_AI_WEBHOOK_SECRET']) delete process.env[k];
});

test('Anmeldung geht nur an die eigene Weiterleitung', () => {
  const origin = 'http://localhost:3001';
  assert.ok(isOwnOllamaProxy('/api/ollama/chat', origin));
  assert.ok(isOwnOllamaProxy(`${origin}/api/ollama/tags`, origin));
  for (const url of ['http://boese.test/api/ollama/chat', '//boese.test/api/ollama/chat', 'http://localhost:11434/api/chat', '/api/ai']) assert.ok(!isOwnOllamaProxy(url, origin), url);
});

test('Datei-Import: Recht wie beim Bearbeiten, feste Zeichengrenze in beiden Routen', async () => {
  const send = (text: string, token: string) => call(ai, { action: 'import_checklist', orgId: ORG, context: { text } }, token);
  assert.equal((await send('kurz', 'melder')).status, 403);
  assert.equal((await send('x'.repeat(12_001), 'gut')).status, 413);
  const local = (text: string) => ollama.POST(new Request('http://app.test/api/ollama/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer gut', 'x-allican-org': ORG },
    body: JSON.stringify({ action: 'import_process', context: { text }, model: 'm' }),
  }), { params: Promise.resolve({ name: 'chat' }) });
  assert.equal((await local('x'.repeat(12_001))).status, 413);
  const before = ollamaSeen.length;
  assert.equal((await local('Zeile\n'.repeat(1900) + 'SCHLUSS')).status, 200);
  const sent = JSON.parse(ollamaSeen[before].body) as { options: { num_ctx?: number }; messages: { content: string }[] };
  assert.equal(sent.options.num_ctx, 16384);
  assert.match(sent.messages[1].content, /SCHLUSS/);
});

test('Foto/Scan (D7b): große Anfrage geht durch, Bilder werden geprüft, Recht ab Bearbeiten, lokales Modell braucht Vision', async () => {
  Object.assign(process.env, { N8N_AI_WEBHOOK_URL: `${base}/ki`, N8N_AI_WEBHOOK_SECRET: SECRET });
  const jpeg = (n: number) => '/9j/' + 'QUJD'.repeat(Math.ceil(n / 4));
  const imgs = (k: number, each: number) => Array.from({ length: k }, () => jpeg(each));
  const viaAi = (images: unknown, token = 'gut', extra: Record<string, unknown> = {}) => call(ai, { action: 'import_scan', orgId: ORG, images, ...extra }, token);
  const viaLocal = (images: unknown, model: string, token = 'gut') => ollama.POST(new Request('http://app.test/api/ollama/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-allican-org': ORG }, body: JSON.stringify({ action: 'import_scan', images, model }),
  }), { params: Promise.resolve({ name: 'chat' }) });
  // 5 Seiten à 1,2 MB (Base64) = 6 MB: über der Text-Grenze von 100 KB, unter der Bild-Grenze
  const big = imgs(5, 1_200_000);
  n8nSeen.length = 0;
  assert.equal((await viaAi(big, 'melder')).status, 403);
  assert.equal((await viaAi(big)).status, 200);
  const fwd = JSON.parse(n8nSeen[0]) as { action: string; images: string[]; file?: unknown };
  assert.equal(fwd.action, 'import_scan'); assert.equal(fwd.images.length, 5); assert.equal(fwd.file, undefined);
  // Bilder nur bei import_scan weitergeben
  assert.equal((await call(ai, { action: 'import_checklist', orgId: ORG, images: big, context: { text: 'kurz' } }, 'gut')).status, 413);
  // unzulässig: keine, zu viele, kein JPEG, zu groß
  for (const bad of [undefined, [], imgs(6, 1000), ['iVBORw0KGgo='], [42], imgs(5, 1_400_000)]) assert.equal((await viaAi(bad)).status, 413, JSON.stringify(bad)?.slice(0, 30));
  assert.equal((await viaAi(imgs(1, 1000), 'gut', { filler: 'x'.repeat(2_000_000), images: undefined })).status, 413);
  // lokale KI: ohne Vision klare Meldung (422), mit Vision wird weitergeleitet, Bilder zählen nicht gegen die Text-Grenze
  ollamaSeen.length = 0;
  const no = await viaLocal(big, 'm');
  assert.equal(no.status, 422);
  assert.match(((await no.json()) as { error: string }).error, /kann keine Bilder lesen[\s\S]*n8n/);
  assert.equal(ollamaSeen.filter((x) => x.url === '/api/chat').length, 0);
  assert.equal((await viaLocal(big, 'sieht', 'melder')).status, 403);
  assert.equal((await viaLocal(imgs(6, 1000), 'sieht')).status, 413);
  const ok = await viaLocal(big, 'sieht');
  assert.equal(ok.status, 200);
  const chat = ollamaSeen.find((x) => x.url === '/api/chat')!;
  const sent = JSON.parse(chat.body) as { messages: { images?: string[] }[] };
  assert.equal(sent.messages[1].images?.length, 5);
  for (const k of ['N8N_AI_WEBHOOK_URL', 'N8N_AI_WEBHOOK_SECRET']) delete process.env[k];
});
