import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BLACK, DARK, LOGO_MAX_BASE64, LOGO_MAX_BYTES, LOGO_MAX_PIXELS, THEME_VAR_NAMES, WCAG_TEXT, WCAG_UI, WHITE, accentHint, brandingFromRow, contrast, deriveTheme, ensureOn, isHexColor,
  logoBytesError, logoError, logoSrc, mix, onColor, sniffMime,
} from './brandingLogic.ts';

const SQL = readFileSync(new URL('../../supabase/migrations/20261216110000_branding.sql', import.meta.url), 'utf8');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const bytes = (hex: string) => Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)));
const JPG = bytes('ffd8ffe000104a46494600010100000100010000' + '00'.repeat(8) + 'ffd9');

test('Grenzen stimmen mit der Migration überein', () => {
  assert.match(SQL, new RegExp(`logo_bytes between 1 and ${LOGO_MAX_BYTES}`));
  assert.match(SQL, new RegExp(`char_length\\(logo\\) <= ${LOGO_MAX_BASE64}`));
  assert.match(SQL, new RegExp(`char_length\\(p_data\\) > ${LOGO_MAX_BASE64}`));
  assert.match(SQL, new RegExp(`n > ${LOGO_MAX_BYTES} then`));
  assert.match(SQL, new RegExp(`w > ${LOGO_MAX_PIXELS} or h > ${LOGO_MAX_PIXELS}`));
  assert.match(SQL, /accent ~ '\^#\[0-9a-f\]\{6\}\$'/);
  assert.match(SQL, /logo_mime in \('image\/png', 'image\/jpeg'\)/);
  assert.match(SQL, /\\x89504e470d0a1a0a/); assert.match(SQL, /\\x49484452/); assert.match(SQL, /\\xffd8ff/); assert.match(SQL, /\\xffd9/);
  assert.match(SQL, /'accent', 'logo'/);
});

test('Logo: echtes PNG und JPEG gültig, Fälschungen abgelehnt', () => {
  assert.equal(logoError('image/png', PNG), null);
  assert.equal(logoBytesError('image/jpeg', JPG), null);
  assert.match(logoBytesError('image/png', JPG)!, /kein echtes PNG/);
  assert.match(logoBytesError('image/jpeg', Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0)))!, /kein echtes JPEG/);
  assert.match(logoBytesError('image/gif', JPG)!, /Nur PNG oder JPEG/);
  assert.match(logoBytesError('image/svg+xml', JPG)!, /Nur PNG oder JPEG/);
  assert.match(logoError('image/png', 'kein base64!!')!, /Base64/);
  assert.match(logoError('image/png', '')!, /leer/);
  assert.match(logoBytesError('image/png', new Uint8Array(LOGO_MAX_BYTES + 1))!, /200 KB/);
  const wide = Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0)); wide[18] = 0x10; wide[19] = 0x01;   // Breite 4097
  assert.match(logoBytesError('image/png', wide)!, /4096/);
  const open = JPG.slice(); open[open.length - 1] = 0; assert.match(logoBytesError('image/jpeg', open)!, /unvollständig/);
});

test('Dateityp aus den Bytes, nicht aus dem Namen', () => {
  assert.equal(sniffMime(Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0))), 'image/png');
  assert.equal(sniffMime(JPG), 'image/jpeg');
  assert.equal(sniffMime(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
});

test('Antwort der Datenbank → Branding', () => {
  assert.equal(brandingFromRow(null).accent, null);
  assert.equal(brandingFromRow({ accent: '#00616D', logo: PNG, logo_mime: 'image/png', logo_bytes: 70, logo_sha256: 'ab' }).accent, '#00616d');
  assert.equal(logoSrc(brandingFromRow({ logo: PNG, logo_mime: 'image/png' }))!.startsWith('data:image/png;base64,'), true);
  assert.equal(brandingFromRow({ logo: PNG, logo_mime: 'image/gif' }).logo, null);
  assert.equal(brandingFromRow({ accent: 'rot' }).accent, null);
});

test('Kontrast: bekannte Werte', () => {
  assert.ok(Math.abs(contrast(WHITE, BLACK) - 21) < 0.01);
  assert.ok(Math.abs(contrast('#777777', WHITE) - 4.48) < 0.05);
  assert.equal(isHexColor('#00616d'), true); assert.equal(isHexColor('00616d'), false); assert.equal(isHexColor('#fff'), false);
});

test('Textfarbe zur Akzentfarbe: immer ≥ 4,5:1, auch bei hellen und mittleren Farben', () => {
  assert.equal(onColor('#00616d'), WHITE);
  assert.equal(onColor('#fde68a'), DARK);     // helles Gelb: dunkle Schrift
  assert.equal(onColor('#ffffff'), DARK);
  // Schwarz nur, wo Dunkelblau nicht reicht (mittlere Töne); jede Farbe erreicht 4,5:1
  let blackUsed = 0;
  for (let r = 0; r < 256; r += 17) for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 17) {
    const bg = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
    const on = onColor(bg);
    assert.ok(contrast(on, bg) >= WCAG_TEXT, `${bg} mit ${on}: ${contrast(on, bg).toFixed(2)}`);
    if (on === BLACK) blackUsed++;
  }
  assert.ok(blackUsed > 0);
});

test('Farbfamilie: Textfarbe auf jeder Fläche, Schrift auf Weiß lesbar, Rahmen ≥ 3:1', () => {
  for (const a of ['#00616d', '#008291', '#fde68a', '#ffffff', '#ffd400', '#e11d48', '#777777', '#1e3a8a', '#7c3aed', '#16a34a', '#000000', '#aaaaaa']) {
    const t = deriveTheme(a);
    const v = t.vars;
    for (const k of ['600', '700', '800', '900']) assert.ok(contrast(v[`--brand-on-${k}`], v[`--color-brand-${k}`]) >= WCAG_TEXT, `${a}: Text auf brand-${k}`);
    assert.ok(contrast(v['--brand-on-soft'], v['--color-brand-600']) >= WCAG_TEXT, `${a}: Nebentext auf Akzent`);
    assert.ok(contrast(v['--brand-ink'], WHITE) >= WCAG_TEXT && contrast(v['--brand-ink'], v['--color-brand-50']) >= WCAG_TEXT, `${a}: Schrift (ink) auf Weiß und brand-50`);
    assert.ok(contrast(v['--brand-ink-strong'], WHITE) >= WCAG_TEXT, `${a}: Schrift (stark) auf Weiß`);
    assert.ok(contrast(v['--brand-edge'], WHITE) >= WCAG_UI, `${a}: Rahmen auf Weiß`);
    assert.ok(contrast(v['--pd-on'], v['--pd-accent']) >= WCAG_TEXT, `${a}: PDF-Kopf lesbar`);
    assert.equal(v['--color-brand-600'], a);
    for (const k of ['from', 'mid', 'to']) assert.ok(contrast(v['--brand-hero-on'], v[`--brand-hero-${k}`]) >= WCAG_TEXT, `${a}: Startbanner-Verlauf ${k} lesbar`);
    assert.equal(v['--brand-hero-mid'], a);
    assert.deepEqual(Object.keys(v), THEME_VAR_NAMES);
  }
});

test('Hinweise zur Farbe', () => {
  assert.equal(accentHint('#00616d'), '');
  assert.match(accentHint('#fde68a'), /dunkel gesetzt/);
  assert.match(accentHint('#fde68a'), /abgedunkelt/);
  assert.match(accentHint('rot'), /Farbwert/);
  assert.equal(ensureOn('#fde68a', [WHITE], WCAG_TEXT) !== '#fde68a', true);
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
});
