// Logik-Tests Stufe B2a: Karten-Relevanz im Falldetail – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planSections, type PlanInput } from './defectDetailLogic.ts';

const base: PlanInput = { direction: 'intern', s8dActive: 0, s8dDone: 0, s8dOverdue: 0, paretoMissing: 0, photoCount: 2, photoLost: 0, costCount: 0 };
const plan = (p: Partial<PlanInput> = {}) => planSections({ ...base, ...p });

test('ruhiger Interner Fall: nur Hinweise im Kopf, alles Nachgelagerte zu', () => {
  const p = plan();
  assert.equal(p.richtung.open, false);
  assert.equal(p.richtung.summary, 'Intern');
  assert.equal(p.lieferant8d.open, false);
  assert.equal(p.lieferant8d.summary, '0 Anforderungen');
  assert.equal(p.rekla.applicable, false);
  assert.equal(p.rekla.open, false);
  assert.equal(p.fotos.open, false);
  assert.equal(p.fotos.summary, '2 Fotos');
  assert.equal(p.kosten.open, false);
  assert.equal(p.kosten.summary, '0 Einträge');
});
test('Richtung fehlt oder Lieferant fehlt: Karte bleibt offen und warnt', () => {
  const u = plan({ direction: null });
  assert.equal(u.richtung.open, true); assert.equal(u.richtung.tone, 'warn'); assert.equal(u.richtung.summary, 'noch nicht eingestuft');
  const u2 = plan({ direction: undefined });
  assert.equal(u2.richtung.open, true);
  const l = plan({ direction: 'lieferant', supplierId: '' });
  assert.equal(l.richtung.open, true); assert.equal(l.richtung.summary, 'Lieferant fehlt');
});
test('Richtung gesetzt: Kopf nennt Richtung und Gegenüber', () => {
  assert.equal(plan({ direction: 'lieferant', supplierId: 's1', supplierName: 'Gusswerk Ost AG' }).richtung.summary, 'Lieferant · Gusswerk Ost AG');
  assert.equal(plan({ direction: 'kunde', customer: 'Muster Kunde AG' }).richtung.summary, 'Kunde · Muster Kunde AG');
  assert.equal(plan({ direction: 'kunde', customer: '  ' }).richtung.summary, 'Kunde');
});
test('Lieferanten-8D: aktive und fällige Anforderung offen, Lieferantenfall ohne Anforderung ebenfalls', () => {
  const a = plan({ direction: 'lieferant', supplierId: 's', s8dActive: 1 });
  assert.equal(a.lieferant8d.open, true); assert.equal(a.lieferant8d.summary, '1 aktiv');
  const late = plan({ direction: 'kunde', supplierId: 's', s8dActive: 2, s8dOverdue: 1 });
  assert.equal(late.lieferant8d.summary, '2 aktiv · 1 überfällig'); assert.equal(late.lieferant8d.tone, 'warn');
  const none = plan({ direction: 'lieferant', supplierId: 's' });
  assert.equal(none.lieferant8d.open, true); assert.equal(none.lieferant8d.summary, 'noch nicht angefordert');
  const done = plan({ direction: 'lieferant', supplierId: 's', s8dDone: 1 });
  assert.equal(done.lieferant8d.open, false); assert.equal(done.lieferant8d.summary, '1 abgeschlossen');
  const kunde = plan({ direction: 'kunde', supplierId: 's' });
  assert.equal(kunde.lieferant8d.open, false, 'Kundenfall mit Verursacher: Anforderung ist optional');
});
test('Kundenreklamation: nur bei Richtung Kunde zutreffend, offen solange Angaben fehlen', () => {
  assert.equal(plan({ direction: 'lieferant', paretoMissing: 3 }).rekla.applicable, false);
  assert.equal(plan({ direction: 'lieferant', paretoMissing: 3 }).rekla.open, false);
  const m = plan({ direction: 'kunde', paretoMissing: 2 });
  assert.equal(m.rekla.open, true); assert.equal(m.rekla.summary, '2 Angaben fehlen'); assert.equal(m.rekla.tone, 'warn');
  assert.equal(plan({ direction: 'kunde', paretoMissing: 1 }).rekla.summary, '1 Angabe fehlt');
  const ok = plan({ direction: 'kunde' });
  assert.equal(ok.rekla.open, false); assert.equal(ok.rekla.summary, 'vollständig'); assert.equal(ok.rekla.tone, 'ok');
});
test('Fotos: fehlendes Foto und nicht gespeicherte Fotos halten die Karte offen', () => {
  assert.equal(plan({ photoCount: 0 }).fotos.open, true);
  assert.equal(plan({ photoCount: 0 }).fotos.summary, 'kein Foto – Pflicht');
  const lost = plan({ photoCount: 1, photoLost: 2 });
  assert.equal(lost.fotos.open, true); assert.equal(lost.fotos.summary, '2 nicht gespeichert'); assert.equal(lost.fotos.tone, 'warn');
  assert.equal(plan({ photoCount: 1 }).fotos.summary, '1 Foto');
});
test('Kosten: offen sobald Einträge da sind, Kopf mit Summe', () => {
  const k = plan({ costCount: 2, costSumText: '120,00 €' });
  assert.equal(k.kosten.open, true); assert.equal(k.kosten.summary, '2 Einträge · 120,00 €');
  assert.equal(plan({ costCount: 1 }).kosten.summary, '1 Eintrag');
});

test('Abgeschlossener Fall: Fehlerdaten als untereinander lesbare Zusammenfassung', async () => {
  const { closedFacts, closedSummary } = await import('./defectDetailLogic.ts');
  const f = closedFacts({ article: 'Gehäuse GH-4020', batch: '', errorType: 'Kratzer', location: 'Montage', qty: 3, blocked: true, description: 'x' });
  assert.deepEqual(f.map((x) => x.label), ['Artikel', 'Fehlerart', 'Fehlerort', 'Menge', 'Sofort-Sperre'], 'leere Charge entfällt');
  assert.equal(f.find((x) => x.label === 'Menge')?.value, '3 Stück');
  assert.equal(f.at(-1)?.value, 'ja');
  assert.equal(closedFacts({ article: ' ', batch: '', errorType: '', location: '', qty: null, blocked: false, description: '' }).length, 1, 'nur die Sperre bleibt');
  assert.equal(closedSummary({ errorType: 'Kratzer' }), 'Kratzer');
  assert.equal(closedSummary({ errorType: '' }), 'Fehlerart offen');
  assert.equal(closedSummary({ errorType: 'A'.repeat(50) }).length, 32);
});
