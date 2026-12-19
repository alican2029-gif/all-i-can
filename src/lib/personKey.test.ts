// Personenschlüssel: Parität zur SQL-Funktion audit_person_key und Erkennung von Schreibvarianten / Klammer-Kollisionen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keyIssues, looseKey, personKey, personSuffix, pgNorm } from './personKey.ts';
import { personKey as auditKey } from './auditTeamLogic.ts';

// Erwartete Werte: Messung 19.12.2026 mit public.audit_person_key auf dem gehosteten Supabase („ALL I CAN Frankfurt“, en_US.UTF-8).
// Der lokale PG16-Container (anderes glibc/Locale) weicht bei genau U+00A0, U+0085, U+2007 und U+202F ab: dort bleiben sie im Schlüssel,
// am gehosteten Server werden sie wie Leerzeichen zusammengefasst. Maßgeblich ist das gehostete Supabase – nicht zurückdrehen.
const GOLDEN: [string, string][] = [
  ["A. Meier (QS)", "a. meier"],
  ["  A.  Meier  ", "a. meier"],
  ["A.\u00a0Meier (QS)", "a. meier"],
  ["\u00a0A. Meier", "a. meier"],
  ["A.\tMeier\n(QS)", "a. meier"],
  ["A.\u2003Meier", "a. meier"],
  ["A.\u3000Meier", "a. meier"],
  ["A.\u2007Meier", "a. meier"],
  ["A.\u202fMeier", "a. meier"],
  ["A.\u200bMeier", "a.\u200bmeier"],
  ["A.\ufeffMeier", "a.\ufeffmeier"],
  ["A.\u0085Meier", "a. meier"],
  ["Ä. Müller (Prod)", "ä. müller"],
  ["B. STRAßE", "b. straße"],
  ["Ärger (QS)", "ärger"],
  ["Öl", "öl"],
  ["Über  Müller", "über müller"],
  ["ÄRGER", "ärger"],
  ["ÖL ÜBER", "öl über"],
  ["(QS)", ""],
  ["A.\u2028Meier", "a. meier"],
  ["\u1680A. Meier\u205f", "a. meier"],
  ["", ""],
  ["A. Meier(QS)", "a. meier"],
  ["Team (Q) (X)", "team"],
  ["A. Meier (QS", "a. meier"],
];

test('Parität: personKey liefert dieselben Schlüssel wie audit_person_key (gehostetes Supabase)', () => {
  for (const [input, expected] of GOLDEN) assert.equal(personKey(input), expected, JSON.stringify(input));
});

test('Eine Definition: auditTeamLogic und personKey sind dieselbe Funktion', () => {
  for (const [input] of GOLDEN) assert.equal(auditKey(input), personKey(input));
  assert.equal(pgNorm('  A.\u00a0 B  '), 'a. b');
});

test('SQL-Definition unverändert (sonst Parität neu prüfen)', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261218180000_audit_team_durchfuehrung.sql', import.meta.url), 'utf8');
  assert.match(sql, /select lower\(btrim\(regexp_replace\(coalesce\(p, ''\), '\\s\+', ' ', 'g'\)\)\)/);
  assert.match(sql, /select public\.audit_norm\(split_part\(coalesce\(p, ''\), '\(', 1\)\)/);
});

test('Geschütztes Leerzeichen zählt wie am Server als Leerraum; Zero-Width bleibt im Schlüssel, ist aber als Schreibvariante erkennbar', () => {
  assert.equal(personKey('A.\u00a0Meier'), personKey('A. Meier'));
  assert.notEqual(personKey('A.\u200bMeier'), personKey('A. Meier'));
  assert.equal(looseKey('A.\u200bMeier'), looseKey('A. Meier'));
  const i = keyIssues(['A. Meier (QS)', 'A.\u200bMeier (QS)']);
  assert.equal(i.length, 1);
  assert.equal(i[0].kind, 'schreibweise');
});

test('Schreibvarianten: Punkt, Umlaut, Leerraum', () => {
  assert.equal(looseKey('A Meier'), looseKey('A. Meier (QS)'));
  assert.equal(looseKey('Ä. Müller'), looseKey('a. muller'));
  assert.notEqual(looseKey('A. Meier'), looseKey('B. Meier'));
  assert.equal(keyIssues(['A. Meier', 'A Meier']).length, 1);
});

test('Klammer-Kollision: gleicher Schlüssel, verschiedene Zusätze wird erkennbar', () => {
  const i = keyIssues(['A. Meier (QS)', 'A. Meier (Produktion)', 'B. Koch (QS)']);
  assert.equal(i.length, 1);
  assert.deepEqual(i[0], { kind: 'klammer', key: 'a. meier', names: ['A. Meier (Produktion)', 'A. Meier (QS)'] });
  assert.equal(personSuffix('A. Meier (QS)'), 'qs');
  assert.equal(personSuffix('A. Meier'), '');
});

test('Ein Name ohne Klammerzusatz neben einem mit Zusatz ist keine Klammer-Kollision', () => {
  assert.deepEqual(keyIssues(['A. Meier', 'A. Meier (QS)']), []);
});

test('Keine Warnung bei gleicher Schreibweise, Groß-/Kleinschreibung des Zusatzes oder leeren Namen', () => {
  assert.deepEqual(keyIssues(['A. Meier (QS)', 'A. Meier (qs)', 'A. Meier (QS)', '', null, undefined, '   ']), []);
  assert.equal(personKey(null), '');
  assert.equal(personKey(undefined), '');
});
