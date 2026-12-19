// Personenschlüssel: Parität zur SQL-Funktion audit_person_key und Erkennung von Schreibvarianten / Klammer-Kollisionen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keyIssues, looseKey, personKey, personSuffix, pgNorm } from './personKey.ts';
import { personKey as auditKey } from './auditTeamLogic.ts';

// Erwartete Werte stammen aus PostgreSQL 16 (Container allican-pg16, Datenbank-Locale wie in der Test-Umgebung):
//   select lower(btrim(regexp_replace(split_part(v, '(', 1), '\s+', ' ', 'g'))) – also genau die Definition von audit_person_key.
const GOLDEN: [string, string][] = [
  ["A. Meier (QS)", "a. meier"],
  ["A. Meier(QS)", "a. meier"],
  ["  A.  Meier  ", "a. meier"],
  ["A.\u00a0Meier (QS)", "a.\u00a0meier"],
  ["\u00a0A. Meier", "\u00a0a. meier"],
  ["A.\tMeier\n(QS)", "a. meier"],
  ["A.\u2003Meier", "a. meier"],
  ["A.\u3000Meier", "a. meier"],
  ["A.\u2007Meier", "a.\u2007meier"],
  ["A.\u202fMeier", "a.\u202fmeier"],
  ["A.\u200bMeier", "a.\u200bmeier"],
  ["A.\ufeffMeier", "a.\ufeffmeier"],
  ["A.\u0085Meier", "a.\u0085meier"],
  ["Ä. Müller (Prod)", "ä. müller"],
  ["B. STRAßE", "b. straße"],
  ["", ""],
  ["   ", ""],
  ["(QS)", ""],
  ["Team (Q) (X)", "team"],
  ["A.\u2028Meier", "a. meier"],
  ["\u1680A. Meier\u205f", "a. meier"],
  ["A. Meier (QS", "a. meier"],
  ["a. meier", "a. meier"],
];

test('Parität: personKey liefert dieselben Schlüssel wie audit_person_key (PG16)', () => {
  for (const [input, expected] of GOLDEN) assert.equal(personKey(input), expected, JSON.stringify(input));
});

test('Eine Definition: auditTeamLogic und personKey sind dieselbe Funktion', () => {
  for (const [input] of GOLDEN) assert.equal(auditKey(input), personKey(input));
  assert.equal(pgNorm('  A.\u00a0 B  '), 'a.\u00a0 b');
});

test('SQL-Definition unverändert (sonst Parität neu prüfen)', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261218180000_audit_team_durchfuehrung.sql', import.meta.url), 'utf8');
  assert.match(sql, /select lower\(btrim\(regexp_replace\(coalesce\(p, ''\), '\\s\+', ' ', 'g'\)\)\)/);
  assert.match(sql, /select public\.audit_norm\(split_part\(coalesce\(p, ''\), '\(', 1\)\)/);
});

test('Geschütztes Leerzeichen bleibt im Schlüssel (wie am Server), ist aber als Schreibvariante erkennbar', () => {
  assert.notEqual(personKey('A.\u00a0Meier'), personKey('A. Meier'));
  assert.equal(looseKey('A.\u00a0Meier'), looseKey('A. Meier'));
  const i = keyIssues(['A. Meier (QS)', 'A.\u00a0Meier (QS)']);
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
