// Logik-Tests Managementbewertung 9.3.2 a–h, Audit-Abteilungsblatt, 8D-Selbstprüfung – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import type { AppState } from '../types.ts';
import type { ReviewData } from './reviewLogic.ts';

// Die App importiert ohne Dateiendung (Next) – für Node „.ts“ ergänzen
registerHooks({ resolve(spec, ctx, next) { try { return next(spec, ctx); } catch (e) { if (spec.startsWith('.')) return next(`${spec}.ts`, ctx); throw e; } } });
(globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: () => null, setItem: () => undefined };
const store = await import('./store' + '.ts') as typeof import('./store');   // zuerst: löst die Importreihenfolge der Beispieldaten auf
const { aiPayload, collectReviewData, ruleSummary } = await import('./reviewLogic.ts');
const { reviewUserPrompt, sanitizePayload, unknownNumbers } = await import('./reviewPrompt.ts');
const { AREAS, PREP_TIPS, SYSTEM_COUNT, areaCounts, departmentSheet, systemQuestions } = await import('./auditCatalog.ts');
const { EIGHT_D_SELFCHECK } = await import('./eightDSelfCheck.ts');

const state = () => store.getState() as AppState;
const P = { from: '2026-01-01', to: '2026-12-17' };

test('Risiken und Chancen werden getrennt ausgewiesen (g neben f)', () => {
  const d = collectReviewData(state(), P, '2026-12-17');
  assert.ok(d.e_chances, 'e_chances vorhanden');
  assert.equal(d.e_chances!.chances, d.e_risks.chances);
  const s = state();
  const risks = (s.risks ?? []).filter((r) => r.active);
  assert.equal(d.e_risks.risks + d.e_chances!.chances, risks.length);
});

test('KI-Payload gliedert nach a–h, ältere Freigabe ohne e_chances bleibt lesbar', () => {
  const d = collectReviewData(state(), P, '2026-12-17');
  const p = aiPayload(d);
  for (const k of ['a_massnahmen_letzte_bewertung', 'b_kontext', 'c_interessierte_parteien', 'd1_kundenreklamationen', 'd6_audits', 'd7_lieferanten', 'e_ressourcen', 'f_risiken', 'g_chancen', 'h_verbesserung']) assert.ok(k in p, k);
  assert.ok(!('c1_kundenreklamationen' in p));
  const old = { ...d } as ReviewData; delete (old as { e_chances?: unknown }).e_chances;
  const po = aiPayload(old) as Record<string, Record<string, unknown>>;
  assert.equal(po.g_chancen.chancen, old.e_risks.chances);
  assert.ok(ruleSummary(old).length > 100);
  assert.deepEqual(sanitizePayload(p), JSON.parse(JSON.stringify(sanitizePayload(p))), 'Payload übersteht die Server-Bereinigung');
  assert.match(reviewUserPrompt(p), /a–h/);
  assert.deepEqual(unknownNumbers('Siehe 9.3.2 g und 1. Punkt.', p, [2026]), []);
});

test('Audit: Abteilungsblatt aus dem vorhandenen Systemkatalog', () => {
  const counts = areaCounts();
  for (const a of AREAS) {
    const sh = departmentSheet(a);
    assert.equal(sh.items.length, counts[a]);
    assert.ok(sh.items.length > 0, a);
    assert.ok(sh.items.every((i) => i.evidence.length > 0 && i.text.length > 10));
    assert.equal(sh.chapters.reduce((n, c) => n + c.items.length, 0), sh.items.length);
  }
  assert.equal(systemQuestions([]).length, SYSTEM_COUNT);
  assert.ok(PREP_TIPS.length >= 4 && PREP_TIPS.length <= 5);
});

test('Katalogtexte A1: keine Pflichtbehauptung „seit 2026“, Klima nur Empfehlung', () => {
  const all = systemQuestions([]);
  assert.ok(all.every((q) => !/Pflicht seit 2026|seit Amendment 2024 Pflicht/i.test(q.hint + q.text)));
  const klima = all.find((q) => /Klimawandel/.test(q.text))!;
  assert.match(klima.hint, /keine Normpflicht/);
  assert.ok(!all.find((q) => q.ref === '7.5')!.new2026);
  assert.ok(all.some((q) => q.ref === '5.3' && /Verbesserungsmöglichkeiten/.test(q.text)));
  assert.match(all.find((q) => q.ref === '6.1.3')!.hint, /getrennte Betrachtung/i);
});

test('8D-Selbstprüfung: 4 bis 5 eindeutige Fragen', () => {
  assert.ok(EIGHT_D_SELFCHECK.length >= 4 && EIGHT_D_SELFCHECK.length <= 5);
  assert.equal(new Set(EIGHT_D_SELFCHECK.map((c) => c.id)).size, EIGHT_D_SELFCHECK.length);
  assert.ok(EIGHT_D_SELFCHECK.every((c) => c.q.endsWith('?')));
});
