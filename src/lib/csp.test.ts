import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCsp, supabaseOrigins } from './csp.ts';
import { securityHeaders } from '../../next.config.mjs';

const dir = (csp: string, name: string) => csp.split('; ').find((x) => x.startsWith(name + ' ')) ?? '';

test('CSP: Nonce, strict-dynamic, kein unsafe-inline bei Skripten, keine Einbettung', () => {
  const c = buildCsp({ nonce: 'abc', supabaseUrl: 'https://x.supabase.co', production: true });
  assert.match(dir(c, 'script-src'), /'nonce-abc'/);
  assert.match(dir(c, 'script-src'), /'strict-dynamic'/);
  assert.doesNotMatch(dir(c, 'script-src'), /'unsafe-(inline|eval)'/);
  assert.match(dir(c, 'script-src'), /wasm-unsafe-eval/); // pdf.js und OpenCascade
  assert.equal(dir(c, 'frame-ancestors'), "frame-ancestors 'none'");
  assert.match(c, /upgrade-insecure-requests/);
});
test('CSP: Supabase (HTTP und Realtime) erlaubt, ohne Supabase nicht', () => {
  const c = buildCsp({ nonce: 'a', supabaseUrl: 'https://x.supabase.co' });
  assert.match(dir(c, 'connect-src'), /https:\/\/x\.supabase\.co wss:\/\/x\.supabase\.co/);
  assert.match(dir(c, 'img-src'), /https:\/\/x\.supabase\.co/);
  assert.doesNotMatch(dir(buildCsp({ nonce: 'a' }), 'connect-src'), /supabase|wss:/);
  assert.equal(supabaseOrigins('kein url'), null);
  assert.equal(supabaseOrigins('javascript:alert(1)'), null);
});
test('CSP: Entwicklung bekommt unsafe-eval, Betrieb nicht und kein upgrade-insecure-requests in der Entwicklung', () => {
  const dev = buildCsp({ nonce: 'a', dev: true });
  assert.match(dir(dev, 'script-src'), /'unsafe-eval'/);
  assert.doesNotMatch(dev, /upgrade-insecure-requests/);
  assert.doesNotMatch(dir(buildCsp({ nonce: 'a', production: true }), 'script-src'), /'unsafe-eval'/);
});
test('CSP: Kamera/Foto, Blob-Ansichten, Worker und Medien bleiben möglich', () => {
  const c = buildCsp({ nonce: 'a' });
  for (const k of ['img-src', 'media-src', 'worker-src']) assert.match(dir(c, k), /blob:/, k);
  assert.match(dir(c, 'img-src'), /data:/);
  assert.match(dir(c, 'object-src'), /blob:/); // PDF in neuem Tab
});
test('feste Header: HSTS nur im Produktivbetrieb', () => {
  const names = (prod: boolean) => securityHeaders(prod).map((h) => h.key);
  assert.ok(names(true).includes('Strict-Transport-Security'));
  assert.ok(!names(false).includes('Strict-Transport-Security'));
  for (const k of ['X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy', 'Permissions-Policy', 'X-Robots-Tag']) assert.ok(names(false).includes(k), k);
  assert.match(securityHeaders(true).find((h) => h.key === 'Permissions-Policy')!.value, /camera=\(self\)/);
});
