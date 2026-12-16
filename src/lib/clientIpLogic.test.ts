import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNKNOWN_IP, ipConfigFromEnv, ipLimit, normalizeIp, resolveClientIp } from './clientIpLogic.ts';

const h = (o: Record<string, string>) => (n: string) => o[n] ?? null;

test('ohne Einstellung werden alle Weiterleitungs-Köpfe ignoriert (nicht fälschbar)', () => {
  assert.equal(resolveClientIp(h({ 'x-forwarded-for': '6.6.6.6', 'x-real-ip': '7.7.7.7' }), {}), UNKNOWN_IP);
  assert.equal(resolveClientIp(h({}), { hops: 0 }), UNKNOWN_IP);
});
test('Kopf des vertrauenswürdigen Proxys (X-Real-IP): gilt, ungültiges nicht', () => {
  const cfg = { header: 'x-real-ip' };
  assert.equal(resolveClientIp(h({ 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '6.6.6.6' }), cfg), '203.0.113.9');
  assert.equal(resolveClientIp(h({ 'x-real-ip': 'kein-ip' }), cfg), UNKNOWN_IP);
  assert.equal(resolveClientIp(h({}), cfg), UNKNOWN_IP);
});
test('X-Forwarded-For: bei einem Proxy zählt der letzte Eintrag, nie der frei wählbare erste', () => {
  const cfg = { hops: 1 };
  assert.equal(resolveClientIp(h({ 'x-forwarded-for': '6.6.6.6, 198.51.100.4' }), cfg), '198.51.100.4');
  assert.equal(resolveClientIp(h({ 'x-forwarded-for': '198.51.100.4' }), cfg), '198.51.100.4');
  assert.equal(resolveClientIp(h({ 'x-forwarded-for': '6.6.6.6, 5.5.5.5, 198.51.100.4, 10.0.0.2' }), { hops: 2 }), '198.51.100.4');
  assert.equal(resolveClientIp(h({ 'x-forwarded-for': '198.51.100.4' }), { hops: 2 }), UNKNOWN_IP);   // zu kurz: kein Raten
  assert.equal(resolveClientIp(h({}), cfg), UNKNOWN_IP);
  assert.equal(resolveClientIp(h({ 'x-forwarded-for': 'abc' }), cfg), UNKNOWN_IP);
});
test('IPv6: ein Anschluss (/64) ist eine Adresse, IPv4-in-IPv6 wie IPv4', () => {
  const a = normalizeIp('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), b = normalizeIp('2001:0DB8:0001:0002::1');
  assert.equal(a, '2001:db8:1:2::/64');
  assert.equal(a, b);
  assert.notEqual(a, normalizeIp('2001:db8:1:3::1'));
  assert.equal(normalizeIp('::ffff:203.0.113.5'), '203.0.113.5');
  assert.equal(normalizeIp('[2001:db8::1]'), '2001:db8:0:0::/64');
  assert.equal(normalizeIp('fe80::1%eth0'), 'fe80:0:0:0::/64');
  assert.equal(normalizeIp('999.1.1.1'), null);
  assert.equal(normalizeIp(''), null);
});
test('Einstellung aus der Umgebung: nur gültige Werte', () => {
  assert.deepEqual(ipConfigFromEnv({}), { header: undefined, hops: 0 });
  assert.deepEqual(ipConfigFromEnv({ CLIENT_IP_HEADER: ' X-Real-IP ', TRUSTED_PROXY_HOPS: '1' }), { header: 'x-real-ip', hops: 1 });
  assert.deepEqual(ipConfigFromEnv({ CLIENT_IP_HEADER: 'x real\nip', TRUSTED_PROXY_HOPS: '9' }), { header: undefined, hops: 0 });
});
test('unbekannte Adresse: höhere Grenzen, damit kein Gerät das ganze Werk sperrt', () => {
  assert.equal(ipLimit('203.0.113.9', 10), 10);
  assert.equal(ipLimit(UNKNOWN_IP, 10), 200);
});
