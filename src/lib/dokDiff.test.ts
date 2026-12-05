// Logik-Tests „Was ist neu?“ (AP 5b) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineDiff, revDiff } from './dokDiff.ts';
import type { DokRevision } from '../types.ts';

const rev = (p: Partial<DokRevision>): DokRevision => ({
  rev: 1, status: 'gueltig', createdAt: '', createdBy: '', changeReason: '', purpose: '', scope: '', steps: [], body: '', related: '', extVersion: '', file: null,
  submittedAt: null, submittedBy: null, approvedAt: null, approvedBy: null, validFrom: null, validUntil: null, hash: '', ...p,
});
const st = (id: string, text: string, who = '', note = '') => ({ id, text, who, note });

test('Zeilen: hinzugekommen und weggefallen, gleiche Zeilen bleiben unerwähnt', () => {
  assert.deepEqual(lineDiff('A\nB\nC', 'A\nX\nC\nD'), { added: ['X', 'D'], removed: ['B'] });
  assert.deepEqual(lineDiff('', 'Neu'), { added: ['Neu'], removed: [] });
  assert.deepEqual(lineDiff('  A \n\n', 'A'), { added: [], removed: [] });
});

test('Ablauf über die Schritt-ID: neu, geändert, verschoben, entfernt', () => {
  const a = rev({ steps: [st('1', 'Teil einlegen', 'Werker'), st('2', 'Spannen'), st('3', 'Sichtprüfung')] });
  const b = rev({ rev: 2, steps: [st('2', 'Spannen'), st('1', 'Teil einlegen', 'Werker'), st('4', 'Drehmoment 25 Nm prüfen', 'Werker')], purpose: 'Neu: Zweck' });
  const d = revDiff(a, b);
  assert.deepEqual(d.filter((x) => x.area === 'Ablauf').map((x) => x.kind).sort(), ['entfernt', 'geaendert', 'geaendert', 'neu']);
  assert.ok(d.some((x) => x.kind === 'neu' && x.text === 'Schritt 3: Drehmoment 25 Nm prüfen (Werker)'));
  assert.ok(d.some((x) => x.kind === 'entfernt' && x.text.includes('Sichtprüfung')));
  assert.ok(d.some((x) => x.area === 'Zweck' && x.kind === 'neu'));
});

test('Ohne Vorgänger keine Unterschiede; Datei, Prozess, Prüfkarte', () => {
  assert.deepEqual(revDiff(undefined, rev({ purpose: 'x' })), []);
  const f = { id: 'f', name: 'AA.pdf', type: 'application/pdf', size: 1, sha256: 'a'.repeat(64) };
  const d = revDiff(rev({ file: f }), rev({ file: { ...f, name: 'AA2.pdf', sha256: 'b'.repeat(64) }, flow: { nodes: [] } as unknown as DokRevision['flow'] }));
  assert.deepEqual(d.map((x) => x.area), ['Prozess', 'Datei']);
  assert.equal(revDiff(rev({ steps: [st('1', 'A')] }), rev({ steps: [st('1', 'A')] })).length, 0);
});
