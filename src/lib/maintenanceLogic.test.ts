import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AI_LOG_MIN_DAYS, AI_LOG_RETENTION_DAYS, retentionCutoff, retentionDays } from './maintenanceLogic.ts';

test('Frist: 90 Tage Standard, nie unter 30, Unsinn = Standard', () => {
  assert.equal(AI_LOG_RETENTION_DAYS, 90);
  assert.equal(retentionDays(undefined), 90);
  assert.equal(retentionDays(''), 90);
  assert.equal(retentionDays('abc'), 90);
  assert.equal(retentionDays('45.5'), 90);
  assert.equal(retentionDays('180'), 180);
  assert.equal(retentionDays('5'), AI_LOG_MIN_DAYS);
  assert.equal(retentionDays('-10'), AI_LOG_MIN_DAYS);
  assert.equal(retentionDays('999999'), 3650);
});
test('Stichtag liegt genau n Tage zurück', () => {
  assert.equal(retentionCutoff(new Date('2026-12-16T12:00:00Z'), 90), '2026-09-17T12:00:00.000Z');
});
test('Mindestfrist und Datenbank-Funktion stimmen überein', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261215090000_anlagen_ki.sql', import.meta.url), 'utf8');
  assert.match(sql, new RegExp(`now\\(\\) - interval '${AI_LOG_MIN_DAYS} days'`));
});
test('Datenschutzseite nennt die Frist des Protokolls', () => {
  const legal = readFileSync(new URL('../modules/Legal.tsx', import.meta.url), 'utf8');
  assert.match(legal, new RegExp(`dauer="${AI_LOG_RETENTION_DAYS} Tage`));
  assert.ok(!/Aufbewahrungsfrist\] \(Richtwert: 12 Monate wie bei Live-Sitzungen; danach werden Frage und Antwort/.test(legal));
});
test('n8n-Ablauf Wartung: täglich, Header Auth, ruft /api/maintenance, speichert keine Ausführungsdaten bei Erfolg', () => {
  const w = JSON.parse(readFileSync(new URL('../../n8n/ALL-I-CAN_Wartung_n8n.json', import.meta.url), 'utf8')) as { nodes: { type: string; parameters: Record<string, unknown> }[]; settings: Record<string, unknown> };
  const trig = w.nodes.find((n) => n.type.endsWith('scheduleTrigger'))!;
  assert.match(JSON.stringify(trig.parameters), /30 3 \* \* \*/);
  const http = w.nodes.find((n) => n.type.endsWith('httpRequest'))!;
  assert.match(String(http.parameters.url), /\/api\/maintenance$/);
  assert.equal(http.parameters.genericAuthType, 'httpHeaderAuth');
  assert.match(String(http.parameters.jsonBody), /"daily"/);
  assert.equal(w.settings.saveDataSuccessExecution, 'none');
  assert.ok(!/Bearer\s+[A-Za-z0-9]{20,}/.test(JSON.stringify(w)), 'kein Geheimnis im Workflow');
});
