import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUCKET_MIMES, canShowInline, checkUpload, storageBlob, uploadTypeError, UPLOAD_MIMES } from './uploadAllow.ts';

const uploadError = async (x: File) => { const r = await checkUpload(x); return r.ok ? null : r.msg; };

const f = (name: string, type: string, bytes: number[]) => new File([new Uint8Array([...bytes, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])], name, { type });
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MZ = [0x4d, 0x5a, 0x90, 0x00];

test('erlaubt: PDF, PNG, JPG, WebP, Word, Excel mit passender Endung, Typ und Anfang', async () => {
  assert.equal(await uploadError(f('a.pdf', 'application/pdf', PDF)), null);
  assert.equal(await uploadError(f('a.PNG', 'image/png', PNG)), null);
  assert.equal(await uploadError(f('a.jpg', 'image/jpeg', [0xff, 0xd8, 0xff, 0xe0])), null);
  assert.equal(await uploadError(f('a.webp', 'image/webp', [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), null);
  assert.equal(await uploadError(f('a.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', [0x50, 0x4b, 0x03, 0x04])), null);
  assert.equal(await uploadError(f('a.xls', 'application/vnd.ms-excel', [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])), null);
});
test('abgelehnt: exe, svg, html, js, bat, sh, Typ ohne Endung', () => {
  for (const [n, t] of [['x.exe', 'application/x-msdownload'], ['x.svg', 'image/svg+xml'], ['x.html', 'text/html'], ['x.js', 'text/javascript'], ['x.bat', ''], ['x.sh', 'text/x-sh'], ['x', 'application/pdf']] as const) {
    assert.ok(uploadTypeError(n, t), n);
  }
});
test('umbenannte Programmdatei: Endung .pdf, Typ PDF, aber falscher Inhalt → abgelehnt', async () => {
  assert.match((await uploadError(f('rechnung.pdf', 'application/pdf', MZ)))!, /Inhalt/);
  assert.ok(await uploadError(f('x.png', 'image/png', MZ)));
});
test('Endung und Typ müssen zusammenpassen', () => {
  assert.ok(uploadTypeError('a.pdf', 'image/png'));
  assert.equal(uploadTypeError('a.pdf', ''), null);   // ohne Typ entscheiden Endung und Dateianfang
});
test('Bucket-Liste enthält weder SVG noch HTML noch Programme', () => {
  for (const m of UPLOAD_MIMES) assert.doesNotMatch(m, /svg|html|javascript|x-msdownload|x-sh/);
});
test('Browser ohne Typ (Word ohne installiertes Office): fester Typ aus der Liste statt octet-stream', async () => {
  const zip = [0x50, 0x4b, 0x03, 0x04], DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  for (const t of ['', 'application/octet-stream']) {
    const r = await checkUpload(f('a.docx', t, zip));
    assert.ok(r.ok); assert.equal(r.blob.type, DOCX); assert.equal(r.mime, DOCX);
  }
  assert.equal((await checkUpload(f('a.docx', '', MZ))).ok, false);
  assert.equal((await checkUpload(f('a.png', 'image/png', PNG), ['pdf'], 'PDF')).ok, false);
});
test('storageBlob: erlaubte Typen bleiben, fehlender Typ nach Dateianfang, sonst Ablehnung', async () => {
  for (const t of ['image/vnd.dxf', 'model/stl', 'model/step']) assert.equal((await storageBlob(new Blob(['x'], { type: t }))).type, t);
  assert.equal((await storageBlob(f('a', '', PDF))).type, 'application/pdf');
  for (const t of ['', 'application/octet-stream', 'image/svg+xml', 'text/html']) await assert.rejects(storageBlob(new Blob(['<svg/>'], { type: t })));
});
test('Bucket-Liste der App == allowed_mime_types der Migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20270102110000_files_bucket_mime.sql', import.meta.url), 'utf8');
  const list = [...sql.slice(sql.indexOf('= array['), sql.indexOf(']', sql.indexOf('= array['))).matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual([...list].sort(), [...BUCKET_MIMES].sort());
});
test('Anzeige im Browser nur für PDF und Bilder – HTML und SVG nie', () => {
  for (const m of ['application/pdf', 'image/png', 'image/jpeg']) assert.ok(canShowInline(m));
  for (const m of ['text/html', 'image/svg+xml', 'application/octet-stream', '']) assert.equal(canShowInline(m), false);
});
