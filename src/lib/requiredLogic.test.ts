import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURE_CATALOG } from './featureLogic.ts';
import { REQUIRED_CATALOG, REQUIRED_FORMS, defaultFormRows, fieldsOf, isRequired, levelsOf, missingRequired, parseRequiredMessage, visibleForms, type RequiredFormRow, type RequiredLevel } from './requiredLogic.ts';

const SQL = readFileSync(new URL('../../supabase/migrations/20261215160000_pflichtfelder.sql', import.meta.url), 'utf8');
// letzte Fassung von required_catalog(): Foto freiwillig
const part = readFileSync(new URL('../../supabase/migrations/20270102120000_foto_optional.sql', import.meta.url), 'utf8');
const str = (s: string | undefined) => (s === undefined || s === 'null' || s === 'null::text' ? undefined : s.replace(/^'|'$/g, ''));
/** ('form', 'field', 'Label', 'modul', 'tabelle', 'spalte', 'vtype', min, cond_key, cond_val, alt_col, '{a,b}', 'def', core, ord) */
const sqlCatalog = [...part.matchAll(/^\s*\(('[a-z]+'), ('[a-z_]+'),\s+'([^']+)',\s+'([a-z0-9_]+)',\s+'([a-z_]+)',\s+'([a-z_]+)',\s+'([a-z]+)',\s+(\d+),\s+(null(?:::text)?|'[a-z_]+'),\s+(null(?:::text)?|'[A-Za-z]+'),\s+(null(?:::text)?|'[a-z_]+'),\s+'\{([a-z,]+)\}(?:'::text\[\]|'),\s+'([a-z]+)',\s+(true|false),\s+(\d+)\)/gm)]
  .map((m) => ({ form: str(m[1])!, field: str(m[2])!, label: m[3], module: m[4], tbl: m[5], col: m[6], vtype: m[7], minLen: Number(m[8]), condKey: str(m[9]), condVal: str(m[10]), altCol: str(m[11]), allowed: m[12].split(','), def: m[13], core: m[14] === 'true' }));

test('Katalog in TypeScript == required_catalog() der Datenbank (Felder, Stufen, Standard, Kern, Bedingungen, Reihenfolge)', () => {
  assert.equal(sqlCatalog.length, 18);
  assert.deepEqual(REQUIRED_CATALOG.map((f) => ({ form: f.form, field: f.field, label: f.label, module: f.module, tbl: f.tbl, col: f.col, vtype: f.vtype, minLen: f.minLen, condKey: f.condKey, condVal: f.condVal, altCol: f.altCol, allowed: [...f.allowed], def: f.def, core: f.core })), sqlCatalog);
});

test('Formulare == required_forms(); jedes Modul ist in featureLogic schaltbar', () => {
  const forms = SQL.slice(SQL.indexOf('function public.required_forms()'), SQL.indexOf('function public.required_fields_error'));
  const sqlForms = [...forms.matchAll(/\('([a-z]+)',\s+'([^']+)',\s+'([a-z]+)',\s+'([^']+)'\)/g)].map((m) => ({ form: m[1], label: m[2], module: m[3], target: m[4] }));
  assert.deepEqual([...REQUIRED_FORMS], sqlForms);
  for (const f of REQUIRED_CATALOG) assert.ok(FEATURE_CATALOG.some((x) => x.key === f.module && !x.neverOff), f.module);
});

test('Standard = heutiges Verhalten der Fehlermeldung (Fehler.tsx): leere Meldung → alle Pflichten, Foto freiwillig', () => {
  const lv = levelsOf('defect');
  const miss = missingRequired('defect', 'anlegen', { article: '', batch: '', location: '', blocked: null, description: '', qty: null, origin: 'intern' }, lv, { photos: 0 });
  assert.deepEqual(miss.map((m) => m.field), ['article', 'batch', 'location', 'blocked', 'description']);
  const full = { article: 'Welle', batch: 'C-1', error_type: 'Kratzer', location: 'Montage', blocked: false, description: 'Kratzer an der Oberseite', qty: null, origin: 'intern' };
  assert.deepEqual(missingRequired('defect', 'anlegen', full, lv, { photos: 1 }), []);
  assert.deepEqual(missingRequired('defect', 'abschliessen', full, lv, { photos: 0 }), [], 'Standard hat keine Pflicht beim Abschließen');
});

test('Reklamation verlangt Produktgruppe, Fehlerbild (auch als Vorschlag) und Lieferdatum', () => {
  const lv = levelsOf('defect');
  const base = { article: 'Welle', batch: 'C-1', location: 'Montage', blocked: true, description: 'Kratzer an der Oberseite', origin: 'reklamation' };
  assert.deepEqual(missingRequired('defect', 'anlegen', base, lv, { photos: 1 }).map((m) => m.field), ['product_group', 'fehlerbild', 'delivery_date']);
  assert.deepEqual(missingRequired('defect', 'anlegen', { ...base, product_group: 'PG1', fehlerbild_proposal: 'Riefen', delivery_date: '2026-12-01' }, lv, { photos: 1 }), []);
});

test('Stufen: anlegen vs. abschliessen, aus, Fotos nur im Browser beim Anlegen, auf dem Server nur beim Abschließen', () => {
  const lv: Record<string, RequiredLevel> = { ...levelsOf('defect'), batch: 'aus', location: 'abschliessen', photos: 'abschliessen', qty: 'anlegen' };
  const row = { article: 'Welle', batch: '', location: '', blocked: false, description: 'Kratzer an der Oberseite', qty: null, origin: 'intern' };
  assert.deepEqual(missingRequired('defect', 'anlegen', row, lv).map((m) => m.field), ['qty']);
  assert.deepEqual(missingRequired('defect', 'abschliessen', row, lv, { photos: 0 }).map((m) => m.field), ['location', 'photos']);
  assert.deepEqual(missingRequired('defect', 'beide', row, lv, { photos: 0 }).map((m) => m.field), ['location', 'qty', 'photos']);
  const photoAtCreate = { ...lv, photos: 'anlegen' as RequiredLevel };
  assert.ok(missingRequired('defect', 'anlegen', row, photoAtCreate, { photos: 0 }).some((m) => m.field === 'photos'), 'Browser verlangt das Foto beim Anlegen');
  assert.ok(!missingRequired('defect', 'anlegen', row, photoAtCreate, { photos: 0, where: 'server' }).some((m) => m.field === 'photos'), 'Server nie beim Anlegen');
});

test('Dokument: Anlegen (Herausgeber nur bei EXT), Fassung (nur Inhaltsart Text), Tabellenfilter', () => {
  const lv: Record<string, RequiredLevel> = { ...levelsOf('document'), process: 'anlegen', purpose: 'abschliessen', scope: 'abschliessen' };
  const doc = { kind: 'VA', title: 'Wareneingang', owner: '', issuer: '', process: '' };
  assert.deepEqual(missingRequired('document', 'anlegen', doc, lv, { tbl: 'documents' }).map((m) => m.field), ['owner', 'process']);
  assert.deepEqual(missingRequired('document', 'anlegen', { ...doc, kind: 'EXT', owner: 'M', process: 'P' }, lv, { tbl: 'documents' }).map((m) => m.field), ['issuer']);
  assert.deepEqual(missingRequired('document', 'abschliessen', { purpose: '', scope: 'Alle', doc_mode: 'text' }, lv, { tbl: 'document_revisions' }).map((m) => m.field), ['purpose']);
  assert.deepEqual(missingRequired('document', 'abschliessen', { purpose: '', scope: '', doc_mode: 'datei' }, lv, { tbl: 'document_revisions' }), []);
});

test('Dokument-Formular (E2-8): Standard = bisheriges Verhalten (Verantwortlich ja, Herausgeber nur EXT, Prozess nein, Fassung nichts)', () => {
  const lv = levelsOf('document');
  assert.deepEqual(missingRequired('document', 'anlegen', { kind: 'VA', title: 'Wareneingang', owner: '', issuer: '', process: '' }, lv, { tbl: 'documents' }).map((m) => m.field), ['owner']);
  assert.deepEqual(missingRequired('document', 'anlegen', { kind: 'EXT', title: 'Norm', owner: 'M', issuer: '', process: '' }, lv, { tbl: 'documents' }).map((m) => m.field), ['issuer']);
  assert.deepEqual(missingRequired('document', 'abschliessen', { purpose: '', scope: '', doc_mode: 'text' }, lv, { tbl: 'document_revisions' }), []);
  const aus = { ...lv, owner: 'aus' as RequiredLevel };
  assert.deepEqual(missingRequired('document', 'anlegen', { kind: 'VA', title: 'Wareneingang', owner: '', issuer: '', process: '' }, aus, { tbl: 'documents' }), []);
  assert.equal(isRequired(aus, 'owner'), false);
  assert.equal(isRequired({ ...lv, scope: 'abschliessen' }, 'scope', 'abschliessen'), true);
});

test('levelsOf: Antwort des Servers gewinnt, Kernfelder immer „anlegen“; isRequired; Meldung des Servers', () => {
  const rows: RequiredFormRow[] = defaultFormRows();
  rows[0].fields.find((f) => f.field === 'batch')!.level = 'aus';
  const lv = levelsOf('defect', rows);
  assert.equal(lv.batch, 'aus');
  assert.equal(lv.error_type, 'anlegen');
  assert.equal(isRequired(lv, 'article'), true);
  assert.equal(isRequired(lv, 'batch'), false);
  assert.equal(parseRequiredMessage('Pflichtfeld fehlt: Fehlerort'), 'Fehlerort');
  assert.equal(parseRequiredMessage('anderer Fehler'), null);
  assert.equal(fieldsOf('defect').length, 11);
});

test('Module aus blenden Formulare aus', () => {
  const rows = defaultFormRows();
  assert.equal(visibleForms(rows, {}).length, 2);
  assert.deepEqual(visibleForms(rows, { dokumente: false }).map((r) => r.form), ['defect']);
});
