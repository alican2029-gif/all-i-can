// Logik-Tests Stufe B2a: lesbare Audit-Zeilen, unbekannte/verschachtelte Werte, nie still weglassen, HTML bleibt Text – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatAuditText, humanValue, flatten } from './auditFormatLogic.ts';

const labels = (k: string) => ({ live: 'Live-Sitzungen', risiken: 'Risiken & Chancen', pruef_lager: 'Prüflager' } as Record<string, string>)[k];

test('feature_flags: Schalter-Diff statt rohem JSON', () => {
  const t = 'Einstellungen geändert: feature_flags: {"live":false,"risiken":true,"pruef_lager":true} → {"live":true,"risiken":true,"pruef_lager":false}, erp_name: „ERP“ → „SAP“';
  const lines = formatAuditText(t, labels);
  assert.deepEqual(lines, [
    'Einstellungen geändert:',
    'Module & Funktionen – Live-Sitzungen: aus → ein',
    'Module & Funktionen – Prüflager: ein → aus',
    'ERP-System: „ERP“ → „SAP“',
  ]);
  assert.ok(!lines.join('\n').includes('{'), 'kein rohes JSON');
});
test('feature_flags: hinzugekommene und entfernte Schalter, unbekannter Schlüssel bleibt mit Rohnamen', () => {
  const l = formatAuditText('feature_flags: {"a":true} → {"b":false}', labels);
  assert.deepEqual(l, ['Module & Funktionen – a: ein → (entfernt)', 'Module & Funktionen – b: (nicht gesetzt) → aus']);
});
test('Status, Richtung, Schalter und Personen aus rohen Feldern', () => {
  assert.deepEqual(formatAuditText('status: in_arbeit → freigegeben'), ['Status: In Arbeit → Freigegeben']);
  assert.deepEqual(formatAuditText('direction: null → kunde'), ['Richtung: (leer) → Kunde']);
  assert.deepEqual(formatAuditText('blocked: false → true · active: true → false'), ['Sofort-Sperre: Nein → Ja', 'Aktiv: aktiv → inaktiv']);
  assert.deepEqual(formatAuditText('owner: A. Beispiel (QM) → B. Muster (TE)'), ['Verantwortlich: A. Beispiel (QM) → B. Muster (TE)']);
});
test('bereits lesbare deutsche Texte bleiben unverändert', () => {
  for (const t of ['Fehlermeldung angelegt (Sofort-Sperre: Ja)', 'Status: Offen → In Arbeit', 'Angelegt', 'Modul „Live“ ausgeschaltet']) assert.deepEqual(formatAuditText(t), [t]);
  assert.deepEqual(formatAuditText('Artikel / Bauteil: „A“ → „B“ · Menge: „5“ → „6“'), ['Artikel / Bauteil: „A“ → „B“', 'Menge: „5“ → „6“']);
});
test('leer, null, undefined: eine Zeile „(leer)“ – nie ein leerer Eintrag', () => {
  assert.deepEqual(formatAuditText(''), ['(leer)']);
  assert.deepEqual(formatAuditText(null), ['(leer)']);
  assert.deepEqual(formatAuditText(undefined), ['(leer)']);
  assert.deepEqual(formatAuditText('   \n  '), ['(leer)']);
});
test('unbekannte Felder und verschachtelte Objekte: Schlüssel + Wert bleiben, ordentlich je Zeile', () => {
  const l = formatAuditText('neues_feld: {"a":{"b":1,"c":[1,2,3]},"d":"x","e":null,"f":[{"g":true}]}');
  assert.deepEqual(l, ['neues_feld – a.b: 1', 'neues_feld – a.c: 1, 2, 3', 'neues_feld – d: x', 'neues_feld – e: (leer)', 'neues_feld – f[1].g: Ja']);
  // nichts verloren: jeder Blattwert ist im Ergebnis
  const all = l.join('\n');
  for (const v of ['1', '2', '3', 'x']) assert.ok(all.includes(v));
});
test('unbekanntes Feld mit einfachem Wert bleibt mit Rohnamen sichtbar', () => {
  assert.deepEqual(formatAuditText('zukunft_flag: 42'), ['zukunft_flag: 42']);
  assert.deepEqual(formatAuditText('zukunft_flag: a → b'), ['zukunft_flag: a → b']);
});
test('JSON-Objekt ohne Schlüssel davor und kaputtes JSON', () => {
  assert.deepEqual(formatAuditText('Import {"zeilen":3,"fehler":0}'), ['Import', 'zeilen: 3', 'fehler: 0']);
  const broken = 'Wert {"a": 1 kaputt';
  assert.deepEqual(formatAuditText(broken), [broken], 'ungültiges JSON bleibt wörtlich');
});
test('Zeichenketten mit Klammern im JSON bringen das Parsen nicht durcheinander', () => {
  const l = formatAuditText('notiz: {"text":"a } b { c","n":1}');
  assert.deepEqual(l, ['notiz – text: a } b { c', 'notiz – n: 1']);
});
test('XSS/HTML bleibt Text: keine Entfernung, keine Umwandlung', () => {
  const evil = '<img src=x onerror=alert(1)>';
  assert.deepEqual(formatAuditText(evil), [evil]);
  assert.deepEqual(formatAuditText(`claim: ${evil}`), [`Claim: ${evil}`]);
  const l = formatAuditText(`beschreibung: {"x":"<script>alert(1)</script>"}`);
  assert.deepEqual(l, ['beschreibung – x: <script>alert(1)</script>']);
});
test('humanValue und flatten: Randfälle', () => {
  assert.equal(humanValue('x', ''), '(leer)');
  assert.equal(humanValue('x', 'null'), '(leer)');
  assert.equal(humanValue('x', true, { flag: true }), 'ein');
  assert.equal(humanValue('status', 'in_pruefung'), 'In Prüfung');
  assert.deepEqual(flatten('k', []), [['k', '(leer)']]);
  assert.deepEqual(flatten('k', {}), [['k', '(leer)']]);
  const deep = { a: { b: { c: { d: { e: 1 } } } } };
  assert.equal(flatten('', deep).map(([p, v]) => `${p}=${v}`).join(''), 'a.b.c.d={"e":1}');
});
