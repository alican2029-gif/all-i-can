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
const ORGS = ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'];
const maintSeen: string[] = [];
let orgsDown = false;
let groupInput: unknown = null;
const offKeys = new Set<string>();   // ausgeschaltete Module (feature_on liefert false)
let featureDown = false;
const n8nSeen: string[] = [];
const CARDS = [{ id: '11111111-1111-4111-8111-111111111111', column: 'A', text: 'Material fehlt, Tel. 4711', nickname: 'Kolibri' }, { id: '22222222-2222-4222-8222-222222222222', column: 'B', text: 'mail an x@muster.at' }];
const SESSION = '33333333-3333-4333-8333-333333333333';
const ANSWER = { groups: [{ cards: [2, 1, 9], reason: 'gleich' }, { cards: [1] }] };
// Anlagen-KI (D8b): Antwort der Datenbank-Funktion, Antwort der KI und Protokoll-Aufrufe der Gegenstelle
let assetCtx: unknown = null;
let kiAnswer: unknown = null;
let kiDown = false, logDown = false;
const logSeen: Record<string, unknown>[] = [];

before(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const send = (status: number, data: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
      if (req.url === '/api/tags' || req.url === '/api/chat') { ollamaSeen.push({ url: req.url, auth: req.headers.authorization, body }); if (kiDown) return send(500, { error: 'aus' }); return send(200, { models: [], message: { content: JSON.stringify(kiAnswer ?? ANSWER) } }); }
      if (req.url === '/api/show') { const m = (JSON.parse(body || '{}') as { model?: string }).model; ollamaSeen.push({ url: req.url, auth: req.headers.authorization, body }); return send(200, { capabilities: m === 'sieht' ? ['completion', 'vision'] : ['completion', 'tools'] }); }
      if (req.url === '/ki') { n8nSeen.push(body); if (kiDown) return send(500, { error: 'aus' }); return send(200, kiAnswer ?? ANSWER); }
      if (req.url?.startsWith('/rest/v1/rpc/') && req.url !== '/rest/v1/rpc/feature_on') rpcSeen.push(req.url.slice('/rest/v1/rpc/'.length));
      if (req.url === '/hook') { hooked.push({ headers: req.headers, body }); return send(200, { ok: true }); }
      const token = String(req.headers.authorization ?? '').replace('Bearer ', '');
      if (!/^(gut|leser|melder\d*|test-service)$/.test(token)) return send(401, { message: 'invalid' });
      if (req.url === '/auth/v1/user') return send(200, { id: `user-${token}`, aud: 'authenticated' });
      if (req.url === '/rest/v1/rpc/feature_on') { if (featureDown) return send(500, { message: 'aus' }); const j = JSON.parse(body || '{}'); return send(200, j.p_org === ORG && !offKeys.has(j.p_key)); }
      if (req.url === '/rest/v1/rpc/live_group_input') return send(200, groupInput);
      if (req.url === '/rest/v1/rpc/asset_ai_context') return send(200, assetCtx);
      // das Protokoll darf nur der Server mit dem Betreiber-Schlüssel schreiben
      if (req.url === '/rest/v1/rpc/asset_ai_log_write') { if (token !== 'test-service') return send(403, { message: 'nur service_role' }); logSeen.push(JSON.parse(body)); return logDown ? send(500, { message: 'Protokoll aus' }) : send(200, null); }
      if (req.url?.startsWith('/rest/v1/organizations')) { maintSeen.push('orgs'); return orgsDown ? send(500, { message: 'x' }) : send(200, [{ id: ORGS[0] }, { id: ORGS[1] }, { id: ORGS[2] }, { id: 'kein-uuid' }]); }
      if (req.url === '/rest/v1/rpc/asset_ai_log_expire') { const j = JSON.parse(body); maintSeen.push(`expire ${j.p_org} ${j.p_before}`); return j.p_org === ORGS[1] ? send(500, { message: 'relation "asset_ai_log" is broken' }) : send(200, j.p_org === ORGS[0] ? 4 : 1); }
      if (req.url === '/rest/v1/rpc/live_sessions_close_expired') { maintSeen.push('live'); return send(200, 2); }
      if (req.url === '/rest/v1/rpc/notify_run') return send(500, { message: 'relation "notifications" does not exist' });
      if (req.url === '/rest/v1/rpc/actor_name') return send(200, 'M. Muster (QS)');
      // „melder“ = „Begrenzt bearbeiten“: nur can_report
      const own = JSON.parse(body || '{}').p_org === ORG;
      return send(200, own && (token === 'gut' || (token.startsWith('melder') && req.url === '/rest/v1/rpc/can_report')));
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
    // Anlagen-KI braucht zusätzlich Anlage und Frage: mit Recht, aber ohne beides 400 (nach der Rechteprüfung)
    const expected = aiRight(action) === 'can_report' ? (action === 'asset_chat' ? 400 : 200) : 403;
    rpcSeen.length = 0;
    assert.equal((await local('chat', 'melder', ORG, body)).status, expected, action);
    assert.deepEqual(rpcSeen, [aiRight(action)], action);
    assert.equal((await call(ai, { orgId: ORG, action }, 'melder')).status === 403, expected === 403, action);
  }
  for (const action of ['defect_text', 'defect_sperre', 'classify_fehlerbild', 'lpa_actions', 'asset_chat']) assert.equal(aiRight(action), 'can_report');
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

// ---------- Anlagen-KI (D8b) ----------
const ASSET = '44444444-4444-4444-8444-444444444444';
const EXC = 'Betriebsdruck: Der Hydraulikdruck beträgt 120 bar (Toleranz ±5 bar). Die Schutzhaube muss beim Rüsten geschlossen sein.';
const okCtx = (patch: Record<string, unknown> = {}) => ({ result: 'ok', asset: { nr: 'M-1', name: 'Presse' }, ampel: 'gruen', qual: 'darf', block: null, has_source: true, excerpt: { rev: 3, sha256: 'a'.repeat(64), text: EXC }, guides: [], ...patch });
const GOOD = { found: true, answer: 'Der Hydraulikdruck beträgt 120 bar.', quote: 'Der Hydraulikdruck beträgt 120 bar (Toleranz ±5 bar).', safety_unclear: false };
const chatBody = (extra: Record<string, unknown> = {}) => ({ assetId: ASSET, question: 'Wie hoch ist der Druck?', language: 'tr', ...extra });
// jedes Konto darf je Minute nur 30-mal fragen: jeder Test nimmt ein eigenes „melder…“-Konto
let tok = 'melder';
const viaAi = (extra: Record<string, unknown> = {}, token = tok) => call(ai, { orgId: ORG, action: 'asset_chat', ...chatBody(), ...extra }, token);
const viaOllama = (extra: Record<string, unknown> = {}, token = tok) => local('chat', token, ORG, JSON.stringify({ action: 'asset_chat', model: 'm', ...chatBody(), ...extra }));
const routes: [string, (e?: Record<string, unknown>, t?: string) => Promise<Response>][] = [['n8n', viaAi], ['ollama', viaOllama]];
const reset = () => { n8nSeen.length = 0; ollamaSeen.length = 0; logSeen.length = 0; rpcSeen.length = 0; kiAnswer = null; kiDown = false; logDown = false; assetCtx = okCtx(); };
const kiCalls = () => n8nSeen.length + ollamaSeen.filter((x) => x.url === '/api/chat').length;

test('Anlagen-KI: Recht „Melden“ wird vor allem anderen geprüft, Schalter und Anlage am Server', async () => {
  tok = 'melder1';
  Object.assign(process.env, { N8N_AI_WEBHOOK_URL: `${base}/ki`, N8N_AI_WEBHOOK_SECRET: SECRET });
  for (const [, send] of routes) {
    reset();
    assert.equal((await send({}, 'leser')).status, 403);
    assert.deepEqual(rpcSeen, ['can_report'], 'ohne Recht keine weitere Abfrage');
    assert.equal((await send({}, 'abgelaufen')).status, 401);
    for (const [result, status] of [['recht', 403], ['aus', 403], ['keine_anlage', 404]] as const) {
      reset(); assetCtx = { result };
      const r = await send();
      assert.equal(r.status, status, result);
      if (result === 'aus') assert.equal(((await r.json()) as { error: string }).error, 'Die Anlagen-KI ist für diese Firma nicht eingeschaltet.');
      assert.equal(kiCalls(), 0); assert.equal(logSeen.length, 0);
    }
    reset();
    for (const bad of [{ assetId: 'x' }, { assetId: undefined }, { question: '   ' }, { question: undefined }, { question: 42 }]) assert.equal((await send(bad)).status, 400, JSON.stringify(bad));
    assert.equal(kiCalls(), 0);
    assert.equal(rpcSeen.filter((x) => x === 'asset_ai_context').length, 0, 'ungültige Anfrage kommt nicht bis zur Datenbank');
  }
  for (const k of ['N8N_AI_WEBHOOK_URL', 'N8N_AI_WEBHOOK_SECRET']) delete process.env[k];
});

test('Anlagen-KI: Sperre und fehlende Freigabe – kein KI-Aufruf, nur die feste Meldung, Protokoll „blocked“', async () => {
  tok = 'melder2';
  Object.assign(process.env, { N8N_AI_WEBHOOK_URL: `${base}/ki`, N8N_AI_WEBHOOK_SECRET: SECRET });
  const T = (await import('./assetChatLogic.ts')).TEXTS;
  for (const [, send] of routes) {
    for (const [patch, key, warning] of [[{ qual: 'nicht_freigegeben', block: 'nicht_freigegeben' }, 'blockedQual', true], [{ ampel: 'rot', block: 'gesperrt' }, 'blockedLocked', false], [{ ampel: 'rot', qual: 'nicht_freigegeben', block: 'gesperrt' }, 'blockedLocked', true]] as const) {
      reset(); kiAnswer = GOOD; assetCtx = okCtx(patch);
      const r = await send();
      assert.equal(r.status, 200);
      const j = (await r.json()) as { outcome: string; blocks: { kind: string; text: string }[] };
      assert.equal(j.outcome, 'blocked');
      assert.deepEqual(j.blocks.map((b) => [b.kind, b.text]), [['warn', T.tr[key]]]);
      assert.ok(!JSON.stringify(j).includes('120 bar'));
      assert.equal(kiCalls(), 0, 'kein KI-Aufruf');
      assert.equal(logSeen.length, 1);
      assert.deepEqual([logSeen[0].p_outcome, logSeen[0].p_qual_warning], ['blocked', warning]);
    }
    reset(); assetCtx = okCtx({ block: 'kein_auszug', has_source: false, excerpt: null });
    const r = await send({ language: 'de' });
    const j = (await r.json()) as { outcome: string; blocks: { text: string }[] };
    assert.equal(j.outcome, 'no_excerpt');
    assert.match(j.blocks[0].text, /Kein Handbuch-Auszug hinterlegt/);
    assert.equal(kiCalls(), 0);
    assert.equal(logSeen[0].p_outcome, 'no_excerpt');
  }
  for (const k of ['N8N_AI_WEBHOOK_URL', 'N8N_AI_WEBHOOK_SECRET']) delete process.env[k];
});

test('Anlagen-KI: Frage an die KI – nur Auszug, Frage, Sprache, Status; Antwort wird geprüft und protokolliert', async () => {
  tok = 'melder3';
  Object.assign(process.env, { N8N_AI_WEBHOOK_URL: `${base}/ki`, N8N_AI_WEBHOOK_SECRET: SECRET });
  for (const [provider, send] of routes) {
    reset(); kiAnswer = GOOD;
    const r = await send({ question: 'Wie hoch ist der Druck? Mail x@muster.at', userId: 'UNTERGESCHOBEN', context: { excerpt: 'UNTERGESCHOBEN' }, employeeId: 'E-77', url: 'http://boese' });
    assert.equal(r.status, 200);
    const j = (await r.json()) as Record<string, unknown> & { blocks: { kind: string; text: string; label?: string }[] };
    assert.deepEqual(Object.keys(j).sort(), ['ampel', 'block', 'blocks', 'lang', 'outcome', 'qual', 'truncated']);
    assert.equal(j.outcome, 'answered');
    assert.deepEqual(j.blocks.map((b) => b.kind), ['answer', 'quote', 'footer']);
    assert.equal(j.blocks[0].text, GOOD.answer);
    assert.deepEqual([j.lang, j.qual, j.ampel, j.block, j.truncated], ['tr', 'darf', 'gruen', null, false]);
    assert.ok(!new RegExp(`${ASSET}|${ORG}|user-melder|test-service`).test(JSON.stringify(j)), 'keine Kennungen an den Browser');
    // an die KI gehen nur Auszug, Frage, Sprache und der abstrakte Status
    const sent = provider === 'n8n' ? n8nSeen[0] : ollamaSeen.find((x) => x.url === '/api/chat')!.body;
    assert.ok(!new RegExp(`${ASSET}|${ORG}|user-melder|UNTERGESCHOBEN|E-77|boese|muster\\.at`).test(sent), sent);
    assert.match(sent, /\[E-Mail entfernt\]/);
    assert.match(sent, /Hydraulikdruck beträgt 120 bar/);
    if (provider === 'n8n') assert.deepEqual(JSON.parse(sent), { action: 'asset_chat', language: 'tr', context: { excerpt: EXC, question: 'Wie hoch ist der Druck? Mail [E-Mail entfernt]', truncated: false, qual: 'darf' } });
    else {
      const o = JSON.parse(sent) as { options: { temperature: number }; messages: { content: string }[] };
      assert.equal(o.options.temperature, 0.1);
      assert.match(o.messages[0].content, /AUSSCHLIESSLICH aus dem Handbuch-Auszug/);
      assert.match(o.messages[1].content, /Türkisch \(tr\)/);
    }
    // Protokoll: Betreiber-Schlüssel, nur anlagenbezogene Felder
    assert.equal(logSeen.length, 1);
    assert.deepEqual(Object.keys(logSeen[0]).sort(), ['p_answer', 'p_asset', 'p_excerpt_rev', 'p_excerpt_sha', 'p_lang', 'p_org', 'p_outcome', 'p_provider', 'p_qual_warning', 'p_question', 'p_truncated']);
    assert.deepEqual([logSeen[0].p_org, logSeen[0].p_asset, logSeen[0].p_lang, logSeen[0].p_outcome, logSeen[0].p_provider, logSeen[0].p_qual_warning, logSeen[0].p_excerpt_rev, logSeen[0].p_truncated], [ORG, ASSET, 'tr', 'answered', provider, false, 3, false]);
    assert.equal(logSeen[0].p_question, 'Wie hoch ist der Druck? Mail [E-Mail entfernt]');
    assert.equal(logSeen[0].p_answer, GOOD.answer);
    // unbekannte Sprache = Deutsch
    reset(); kiAnswer = GOOD;
    assert.equal(((await (await send({ language: 'xx' })).json()) as { lang: string }).lang, 'de');
  }
  for (const k of ['N8N_AI_WEBHOOK_URL', 'N8N_AI_WEBHOOK_SECRET']) delete process.env[k];
});

test('Anlagen-KI: bald ablaufend → Hinweis voran, keine Vorgabe → grau; erfundene Zahl, falsches Zitat, Unsicherheit → feste Meldung', async () => {
  tok = 'melder4';
  Object.assign(process.env, { N8N_AI_WEBHOOK_URL: `${base}/ki`, N8N_AI_WEBHOOK_SECRET: SECRET });
  const T = (await import('./assetChatLogic.ts')).TEXTS;
  for (const [, send] of routes) {
    reset(); kiAnswer = GOOD; assetCtx = okCtx({ qual: 'bald_ablaufend' });
    let j = (await (await send({ language: 'de' })).json()) as { outcome: string; blocks: { kind: string; text: string; tone?: string }[] };
    assert.deepEqual(j.blocks.map((b) => b.kind), ['warn', 'answer', 'quote', 'footer']);
    assert.deepEqual([j.blocks[0].text, j.blocks[0].tone], [T.de.expiring, 'yellow']);
    reset(); kiAnswer = GOOD; assetCtx = okCtx({ qual: 'keine_vorgabe' });
    j = (await (await send({ language: 'de' })).json()) as typeof j;
    assert.deepEqual([j.blocks[0].kind, j.blocks[0].tone, j.blocks[0].text], ['note', 'grey', 'Freigabe nicht prüfbar, Schichtleiter fragen.']);
    reset(); kiAnswer = GOOD; assetCtx = okCtx({ qual: 'unbekannt' });
    j = (await (await send({ language: 'de' })).json()) as typeof j;
    assert.equal(j.blocks[0].text, 'Qualifikation nicht geprüft.');
    // KI-Antworten, die nicht standhalten
    for (const [bad, outcome, key] of [
      [{ ...GOOD, answer: 'Der Hydraulikdruck beträgt 150 bar.' }, 'rejected_by_check', 'rejected'],
      [{ ...GOOD, quote: 'Der Hydraulikdruck beträgt 150 bar im Betrieb.' }, 'rejected_by_check', 'rejected'],
      [{ ...GOOD, found: false }, 'not_in_manual', 'notInManual'],
      [{ ...GOOD, safety_unclear: true }, 'safety_unclear', 'safetyUnclear'],
      [{ nonsense: true }, 'not_in_manual', 'notInManual'],
    ] as const) {
      reset(); kiAnswer = bad;
      const r = (await (await send({ language: 'es' })).json()) as { outcome: string; blocks: { kind: string; text: string }[] };
      assert.equal(r.outcome, outcome);
      assert.deepEqual(r.blocks.map((b) => [b.kind, b.text]), [['warn', T.es[key]]]);
      assert.ok(!JSON.stringify(r).includes('150 bar') && !JSON.stringify(r).includes('120 bar'), 'KI-Text wird nicht angezeigt');
      assert.equal(logSeen[0].p_outcome, outcome);
      assert.equal(logSeen[0].p_answer, T.es[key], 'im Protokoll nur der feste Text');
    }
  }
  for (const k of ['N8N_AI_WEBHOOK_URL', 'N8N_AI_WEBHOOK_SECRET']) delete process.env[k];
});

test('Anlagen-KI: KI fällt aus → HTTP 200 mit fester Meldung, Protokoll „unavailable“; Protokollfehler blockiert nie', async () => {
  tok = 'melder5';
  const T = (await import('./assetChatLogic.ts')).TEXTS;
  // n8n nicht eingerichtet (kein Webhook, kein Geheimnis)
  reset();
  let r = await viaAi({ language: 'ru' });
  assert.equal(r.status, 200);
  let j = (await r.json()) as { outcome: string; blocks: { text: string }[] };
  assert.deepEqual([j.outcome, j.blocks[0].text], ['unavailable', T.ru.unavailable]);
  assert.equal(logSeen[0].p_outcome, 'unavailable');
  Object.assign(process.env, { N8N_AI_WEBHOOK_URL: `${base}/ki`, N8N_AI_WEBHOOK_SECRET: SECRET });
  for (const [provider, send] of routes) {
    reset(); kiDown = true;
    r = await send({ language: 'ar' });
    assert.equal(r.status, 200, provider);
    j = (await r.json()) as typeof j;
    assert.deepEqual([j.outcome, j.blocks[0].text], ['unavailable', T.ar.unavailable]);
    assert.deepEqual([logSeen[0].p_outcome, logSeen[0].p_provider], ['unavailable', provider]);
    // Protokoll nicht erreichbar: die Antwort kommt trotzdem
    reset(); kiAnswer = GOOD; logDown = true;
    r = await send();
    assert.equal(r.status, 200);
    assert.equal(((await r.json()) as { outcome: string }).outcome, 'answered');
  }
  // lokale KI nicht erreichbar (Verbindung abgelehnt)
  const saved = process.env.OLLAMA_HOST;
  process.env.OLLAMA_HOST = 'http://127.0.0.1:9';
  reset();
  r = await viaOllama();
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as { outcome: string }).outcome, 'unavailable');
  process.env.OLLAMA_HOST = saved;
  for (const k of ['N8N_AI_WEBHOOK_URL', 'N8N_AI_WEBHOOK_SECRET']) delete process.env[k];
});

test('Anlagen-KI: Quellcode – Rechteprüfung vor asset_chat, im Protokoll und in forward kein Bezug zur Person', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  for (const [file, marker] of [['../../app/api/ai/route.ts', 'runAssetChat('], ['../../app/api/ollama/[name]/route.ts', 'runAssetChat(']] as const) {
    const src = read(file);
    assert.ok(src.indexOf('.rpc(right') > 0 && src.indexOf('.rpc(right') < src.indexOf(marker), `${file}: Rechteprüfung zuerst`);
  }
  const chat = read('./server/assetChat.ts');
  assert.ok(!/employee|worker|device|session|\buser|werker|benutzer|gerät|sitzung|\bpin\b|actor|member/i.test(chat), 'assetChat.ts nennt keine Person');
  assert.match(chat, /asset_ai_context/);
  assert.match(chat, /asset_ai_log_write/);
  assert.ok(chat.indexOf('adminClient') < 0 || !/adminClient\(/.test(chat), 'Betreiber-Client kommt von der Route, nicht aus dieser Datei');
  // Protokollaufruf: genau die anlagenbezogenen Felder
  const call = chat.split("rpc('asset_ai_log_write', {")[1].split('});')[0];
  assert.deepEqual([...call.matchAll(/\bp_\w+/g)].map((m) => m[0]).sort(), ['p_answer', 'p_asset', 'p_excerpt_rev', 'p_excerpt_sha', 'p_lang', 'p_org', 'p_outcome', 'p_provider', 'p_qual_warning', 'p_question', 'p_truncated']);
  // der Client schickt nur Anlage, Frage, Sprache
  const client = read('./assetChatClient.ts');
  assert.match(client, /assetId, question, language: lang/);
  assert.ok(!/employee|worker|werker|pin\b/i.test(client.replace(/\/\/.*$/gm, '')), 'Browser-Anfrage ohne Personenbezug');
});

// ---- 7a: Module je Firma ----
test('Modul aus (7a): KI-Aktion, lokale KI, Bewertung und Prüf-Ereignis werden mit 403 abgelehnt – ohne Weiterleitung', async () => {
  reset(); offKeys.clear(); hooked.length = 0;
  process.env.N8N_AI_WEBHOOK_URL = `${base}/ki`; process.env.N8N_AI_WEBHOOK_SECRET = SECRET;
  process.env.PROCESS_WEBHOOK_URL = `${base}/hook`; process.env.PROCESS_WEBHOOK_SECRET = SECRET;
  const aiBody = { orgId: ORG, action: 'why_causes', context: { a: 1 }, messages: [{ role: 'user', content: 'x' }] };
  // an: läuft durch
  assert.equal((await call(ai, aiBody, 'gut')).status, 200);
  offKeys.add('analyse');
  let r = await call(ai, aiBody, 'gut');
  assert.equal(r.status, 403);
  assert.equal(((await r.json()) as { error: string }).error, 'Dieses Modul ist für Ihre Firma nicht aktiviert.');
  assert.equal(n8nSeen.length, 1, 'nur der erste Aufruf ging an n8n');
  r = await local('chat', 'gut', ORG, JSON.stringify({ action: 'why_causes', model: 'm', context: { a: 1 }, messages: [{ role: 'user', content: 'x' }] }));
  assert.equal(r.status, 403);
  assert.equal(ollamaSeen.filter((x) => x.url === '/api/chat').length, 0);
  // ein anderes Modul bleibt unberührt
  assert.equal((await call(ai, { ...aiBody, action: 'd3_containment' }, 'gut')).status, 200);
  // Bewertung und Prüf-Ereignis
  offKeys.add('managementbewertung'); offKeys.add('pruef');
  assert.equal((await call(review, { orgId: ORG, kennzahlen: { a: 1 } }, 'gut')).status, 403);
  assert.equal((await call(events, eventBody(ORG), 'gut')).status, 403);
  assert.equal(hooked.length, 0, 'kein Webhook bei ausgeschaltetem Modul');
  // Recht zuerst: ohne Recht bleibt es bei der Rechte-Meldung, die Modulprüfung verrät nichts
  r = await call(ai, aiBody, 'leser');
  assert.equal(((await r.json()) as { error: string }).error, 'Für diese KI-Funktion fehlt das Recht.');
  offKeys.clear();
  assert.equal((await call(events, eventBody(ORG), 'gut')).status, 200);
});

test('Modul aus (7a): Anlagen-KI und Live-Gruppen nennen ihre eigene Meldung; Prüfung nicht erreichbar = abgelehnt', async () => {
  reset(); offKeys.clear();
  process.env.N8N_AI_WEBHOOK_URL = `${base}/ki`; process.env.N8N_AI_WEBHOOK_SECRET = SECRET;
  offKeys.add('ai_asset_chat');
  let r = await viaAi({}, 'gut');
  assert.equal(r.status, 403);
  assert.equal(((await r.json()) as { error: string }).error, 'Die Anlagen-KI ist für diese Firma nicht eingeschaltet.');
  assert.equal(kiCalls(), 0);
  offKeys.clear(); offKeys.add('anlagen');
  assert.equal((await viaOllama({}, 'gut')).status, 403);
  assert.equal(kiCalls(), 0);
  offKeys.clear(); offKeys.add('ai_live_content');
  r = await call(ai, { orgId: ORG, action: 'live_group', sessionId: SESSION, confirmed: true }, 'gut');
  assert.equal(r.status, 403);
  assert.equal(((await r.json()) as { error: string }).error, 'Die Firma hat „KI darf Live-Inhalte auswerten“ nicht eingeschaltet.');
  offKeys.clear(); featureDown = true;
  r = await call(ai, { orgId: ORG, action: 'why_causes', context: {}, messages: [{ role: 'user', content: 'x' }] }, 'gut');
  assert.equal(r.status, 503);
  featureDown = false;
});

test('H3: /api/notify nennt bei einem Fehler weder Tabellen noch Funktionen (nur das Server-Protokoll)', async () => {
  process.env.CRON_SECRET = 'c'.repeat(32);
  const notify = await import('../../app/api/notify/route.ts') as Route;
  const r = await notify.POST(new Request('http://app.test/api/notify', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${'c'.repeat(32)}` }, body: JSON.stringify({ action: 'run' }) }));
  assert.equal(r.status, 502);
  const t = await r.text();
  assert.ok(!/notifications|notify_run|does not exist|Supabase/.test(t), t);
  assert.equal((await notify.POST(new Request('http://app.test/api/notify', { method: 'POST', body: '{}' }))).status, 401);
});

test('H4: Wartungslauf – ohne Schlüssel 401, unbekannte Aktion 400, ein Fehler bei einer Firma bricht die übrigen nicht ab, nur Zähler nach außen', async () => {
  process.env.CRON_SECRET = 'c'.repeat(32);
  const maint = await import('../../app/api/maintenance/route.ts') as Route;
  const post = (body: unknown, auth?: string) => maint.POST(new Request('http://app.test/api/maintenance', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) }, body: JSON.stringify(body) }));
  assert.equal((await post({ action: 'daily' })).status, 401);
  assert.equal((await post({ action: 'daily' }, 'Bearer falsch')).status, 401);
  assert.equal((await post({ action: 'daily' }, `Bearer ${'d'.repeat(32)}`)).status, 401);
  assert.equal((await post({ action: 'x' }, `Bearer ${'c'.repeat(32)}`)).status, 400);
  assert.equal(maintSeen.length, 0);
  const before = Date.now();
  const r = await post({ action: 'daily' }, `Bearer ${'c'.repeat(32)}`);
  assert.equal(r.status, 200);
  const t = await r.json() as Record<string, number>;
  assert.deepEqual(t, { firmen: 2, geschwaerzt: 5, live_geschlossen: 2, fehler: 1 });   // Firma 2 scheitert, 1 und 3 laufen; ungültige ID wird übersprungen
  assert.deepEqual(Object.keys(t).sort(), ['fehler', 'firmen', 'geschwaerzt', 'live_geschlossen']);
  const expired = maintSeen.filter((x) => x.startsWith('expire '));
  assert.equal(expired.length, 3);
  const cut = new Date(expired[0].split(' ')[2]).getTime();
  assert.ok(Math.abs((before - cut) - 90 * 86_400_000) < 60_000, 'Stichtag = 90 Tage');
  assert.ok(maintSeen.includes('live'));
  assert.ok(!JSON.stringify(t).includes('relation'), 'keine Fehlertexte');
});

test('H4: Wartungslauf – fällt die Firmenliste aus, laufen die Live-Sitzungen trotzdem, Fehler wird gezählt', async () => {
  const maint = await import('../../app/api/maintenance/route.ts') as Route;
  orgsDown = true; maintSeen.length = 0;
  const r = await maint.POST(new Request('http://app.test/api/maintenance', { method: 'POST', headers: { Authorization: `Bearer ${'c'.repeat(32)}` }, body: JSON.stringify({ action: 'daily' }) }));
  orgsDown = false;
  assert.deepEqual(await r.json(), { firmen: 0, geschwaerzt: 0, live_geschlossen: 2, fehler: 1 });
  assert.ok(!maintSeen.some((x) => x.startsWith('expire ')));
});

test('H5: Beitritts-Bremse zählt je echter Client-Adresse (Proxy-Kopf), ein Fälscher sperrt nicht das ganze Werk', async () => {
  const join = await import('../../app/api/live/join/route.ts') as Route;
  const post = (ip: string, xff = '') => join.POST(new Request('http://app.test/api/live/join', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-real-ip': ip, ...(xff ? { 'x-forwarded-for': xff } : {}) }, body: JSON.stringify({ code: 'AAAA-AAAA' }) }));
  Object.assign(process.env, { CLIENT_IP_HEADER: 'x-real-ip' });
  try {
    // 10 falsche Codes von einer Adresse (X-Forwarded-For wechselt jedes Mal: darf nichts ändern) → danach gesperrt
    for (let i = 0; i < 10; i += 1) assert.equal((await post('203.0.113.50', `9.9.9.${i}`)).status, 400);
    assert.equal((await post('203.0.113.50', '1.2.3.4')).status, 429);
    // eine andere Adresse im selben Werk ist nicht betroffen
    assert.equal((await post('203.0.113.51')).status, 400);
    // ohne Einstellung wird X-Forwarded-For nicht geglaubt: gemeinsamer Eimer mit hoher Grenze, nicht 10
    delete process.env.CLIENT_IP_HEADER;
    for (let i = 0; i < 12; i += 1) assert.equal((await post('203.0.113.60', `8.8.8.${i}`)).status, 400);
  } finally { delete process.env.CLIENT_IP_HEADER; }
});
