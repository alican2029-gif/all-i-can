import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXCERPT_MAX, EXCERPT_MIN, canApproveExcerpt, canEditExcerpt, canRedactLog, excerptProblem, gapOf, groupUnanswered, hourLabel, shaShort, warnCell, type LogRow } from './assetChatUiLogic.ts';

test('Länge 20 bis 30.000 wie in der Datenbank (nach Zuschnitt)', () => {
  assert.match(excerptProblem(''), /Mindestens 20/);
  assert.match(excerptProblem('x'.repeat(EXCERPT_MIN - 1)), /Mindestens/);
  assert.equal(excerptProblem('x'.repeat(EXCERPT_MIN)), '');
  assert.equal(excerptProblem('x'.repeat(EXCERPT_MAX)), '');
  assert.match(excerptProblem('x'.repeat(EXCERPT_MAX + 1)), /Höchstens 30\.000/);
  assert.match(excerptProblem(`   ${'x'.repeat(10)}   `), /Mindestens/, 'Leerraum am Rand zählt nicht');
  assert.equal(excerptProblem(`${'x'.repeat(10)}\r\n${'y'.repeat(9)}`), '', 'CRLF = 1 Zeichen');
});

test('Rechte-Stufen: Entwurf ab Bearbeiten, Freigabe ab Freigeben, Schwärzen ab Administrator', () => {
  const levels = ['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen', undefined] as const;
  assert.deepEqual(levels.map(canEditExcerpt), [true, true, true, true, false, false, false]);
  assert.deepEqual(levels.map(canApproveExcerpt), [true, true, true, false, false, false, false]);
  assert.deepEqual(levels.map(canRedactLog), [true, true, false, false, false, false, false]);
});

test('Warn-Zähler: nur mit Wert ab 5, nie „0“ oder 1–4', () => {
  assert.deepEqual(warnCell(null), { text: '–', title: 'unter 5 wird nicht angezeigt' });
  assert.equal(warnCell(undefined).text, '–');
  assert.equal(warnCell(3).text, '–');
  assert.equal(warnCell(5).text, '5');
  assert.equal(warnCell(12).text, '12');
});

const row = (id: string, q: string, outcome = 'not_in_manual', extra: Partial<LogRow> = {}): LogRow => ({ id, asset_id: 'a', asset_nr: 'AN-1', asked_at: '2026-12-15T09:00:00Z', question: q, answer: '', lang: 'de', outcome, redacted_at: null, ...extra });
test('unbeantwortete Fragen: nur die drei Ergebnisse, gleich lautende gruppiert, häufigste zuerst', () => {
  const g = groupUnanswered([
    row('1', 'Wie reinige ich die Düse?'), row('2', 'wie reinige ich die düse'), row('3', 'Wie reinige ich die Düse??', 'safety_unclear', { lang: 'tr', asked_at: '2026-12-16T09:00:00Z' }),
    row('4', 'Welcher Druck?', 'rejected_by_check'), row('5', 'Beantwortet', 'answered'), row('6', 'KI aus', 'unavailable'), row('7', 'Gesperrt', 'blocked'),
    row('8', 'Geschwärzt', 'not_in_manual', { redacted_at: '2026-12-16T00:00:00Z' }), row('9', '   ', 'not_in_manual'),
  ]);
  assert.deepEqual(g.map((x) => [x.question, x.count]), [['Wie reinige ich die Düse?', 3], ['Welcher Druck?', 1]]);
  assert.deepEqual(g[0].langs, ['de', 'tr']);
  assert.deepEqual(g[0].outcomes, ['not_in_manual', 'safety_unclear']);
  assert.equal(g[0].last, '2026-12-16T09:00:00Z');
  assert.deepEqual(g[0].ids, ['1', '2', '3']);
  assert.deepEqual(groupUnanswered([]), []);
});

test('Lückenbericht-Zeilen: Zähler als Zahl, Warn-Zähler bleibt null', () => {
  const r = gapOf({ asset_id: 'a', asset_nr: 'AN-1', period: '2026-12-01', total: '6', not_in_manual: '1', safety_unclear: '0', rejected: '0', unavailable: '1', blocked: '4', qual_warnings: null });
  assert.deepEqual([r.total, r.blocked, r.qual_warnings], [6, 4, null]);
  assert.equal(gapOf({ asset_id: 'a', asset_nr: 'x', period: 'p', total: 9, not_in_manual: 0, safety_unclear: 0, rejected: 0, unavailable: 0, blocked: 9, qual_warnings: '7' }).qual_warnings, 7);
  assert.equal(shaShort('a'.repeat(64)), 'aaaaaaaaaaaa …');
  assert.equal(shaShort(''), '–');
  assert.match(hourLabel('2026-12-15T09:30:00'), /09 Uhr/);
});

test('Werker-Chat: Sperre geht vor, Hinweisbalken je Status, Rückfall bei aus/recht/Simulation', async () => {
  const { chatGate, chatFallbackOutcome } = await import('./assetChatUiLogic.ts');
  const ok = { sim: false, device: false };
  const base = { result: 'ok', qual: 'darf', block: null, ampel: 'gruen' };
  assert.deepEqual(chatGate(base, ok), { mode: 'ask', bar: undefined });
  for (const b of [{ qual: 'nicht_freigegeben' }, { block: 'nicht_freigegeben' }, { block: 'gesperrt' }, { ampel: 'rot' }]) {
    const g = chatGate({ ...base, ...b }, ok);
    assert.equal(g.mode, 'blocked'); assert.equal(g.bar?.tone, 'red');
  }
  assert.equal(chatGate({ ...base, ampel: 'rot' }, ok).bar?.key, 'blockedLocked');
  assert.equal(chatGate({ ...base, qual: 'nicht_freigegeben' }, ok).bar?.key, 'blockedQual');
  // Sperre auch in der Simulation und ohne Gerät
  assert.equal(chatGate({ ...base, qual: 'nicht_freigegeben' }, { sim: true, device: true }).mode, 'blocked');
  assert.deepEqual(chatGate({ ...base, qual: 'bald_ablaufend' }, ok), { mode: 'ask', bar: { tone: 'yellow', key: 'expiring' } });
  assert.deepEqual(chatGate({ ...base, qual: 'keine_vorgabe' }, ok).bar, { tone: 'grey', key: 'noRequirement' });
  assert.deepEqual(chatGate({ ...base, qual: 'unbekannt' }, ok).bar, { tone: 'grey', key: 'unknownQual' });
  assert.equal(chatGate({ result: 'aus' }, ok).fallback?.key, 'notEnabled');
  const r = chatGate({ result: 'recht' }, { sim: false, device: true });
  assert.equal(r.login, true); assert.equal(r.fallback?.key, 'noWorkerLogin');
  assert.equal(chatGate({ result: 'recht' }, ok).login, undefined);
  assert.equal(chatGate(base, { sim: true, device: false }).mode, 'fallback');
  assert.equal(chatGate({ ...base, block: 'kein_auszug' }, ok).fallback?.key, 'noExcerpt');
  assert.equal(chatGate(null, ok).mode, 'fallback');
  assert.equal(chatGate({ result: 'fehler' }, ok).mode, 'fallback');
  assert.ok(chatFallbackOutcome('unavailable') && chatFallbackOutcome('no_excerpt') && !chatFallbackOutcome('answered'));
});
