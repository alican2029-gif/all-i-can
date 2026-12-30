// Logik-Tests Paket 5.1a: Kundenfassung – Whitelist mit Canary-Strings, Warn-Scan, Freigabe-Voraussetzungen, Selbstfreigabe, Druckauswahl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PUBLIC_HEAD_KEYS, PUBLIC_KEYS, PUBLIC_SECTION_KEYS, emptySections, isSelfRelease, nextVersion, pickForPrint, publicView, releaseBlockers, scanText, scanView, sourceTextFor, WATERMARK, type CustomerView } from './customerViewLogic.ts';
import type { Report8D } from '../types.ts';

const view = (o: Partial<CustomerView> = {}): CustomerView => ({
  id: 'v1', reportId: 'r1', reportNr: '8D-2026-001', version: null, status: 'entwurf', kind: 'zwischen',
  head: { nr: '8D-2026-001', customer: 'Muster Kunde AG', article: 'Gehäuse', batch: 'C-77', qty: 12 },
  contactFunction: 'Qualitätsmanagement', contactPerson: '', sections: { ...emptySections(), d2: 'Oberfläche verkratzt, Charge C-77.', d3: 'Teile aussortiert.' },
  releasedBy: '', releasedAt: null, selfReleased: false, scanHits: 0, scanAck: false, releaseBody: '', hash: null, createdBy: 'B. Bearbeiter (QS)', updatedBy: 'B. Bearbeiter (QS)', updatedAt: '', ...o,
});

test('Whitelist: Auszug hat genau die erlaubten Schlüssel (gleiche Liste wie der Server-Test Z1)', () => {
  const p = publicView(view());
  assert.deepEqual(Object.keys(p).sort(), [...PUBLIC_KEYS].sort());
  assert.deepEqual(Object.keys(p.head).sort(), [...PUBLIC_HEAD_KEYS].sort());
  assert.deepEqual(Object.keys(p.sections).sort(), [...PUBLIC_SECTION_KEYS].sort());
});
test('Whitelist: Canary in jedem Nicht-Whitelist-Feld taucht nie im Auszug auf', () => {
  const dirty = { ...view(), internalNotes: 'CANARY-NOTIZ', cost: 'CANARY-KOSTEN', supplierName: 'CANARY-LIEFERANT', d1Team: 'CANARY-TEAM', d3Customer: 'CANARY-D3C', rating: 'CANARY-BEWERTUNG',
    head: { ...view().head, internal: 'CANARY-KOPF' } } as unknown as CustomerView;
  const text = JSON.stringify(publicView(dirty));
  assert.equal(text.includes('CANARY'), false);
  assert.equal(text.includes('Muster Kunde AG'), true, 'Kopfdaten sind erlaubt');
});
test('Whitelist: kein Fallback auf interne D3–D8-Felder', () => {
  const src = publicView.toString() + sourceTextFor.toString();
  assert.equal(/d3Customer|d3_customer/.test(publicView.toString()), false);
  assert.ok(src.length > 0);
  const r = { id: 'r1', d2Problem: 'intern D2', d3Containment: 'intern D3', d3Customer: 'CANARY-D3C', d4RootCause: 'intern D4', d6Method: 'Test', d6Result: 'wirksam', d7Text: 'D7', d8Text: 'D8' } as unknown as Report8D;
  for (const k of PUBLIC_SECTION_KEYS) assert.equal(sourceTextFor(k, r, []).includes('CANARY'), false, `Übernahme ${k} nutzt nie d3Customer`);
});
test('Übernahme-Vorschläge: D5/D7 aus den Maßnahmen des 8D, andere 8D ausgeschlossen', () => {
  const r = { id: 'r1', d7Text: 'Anweisung angepasst' } as Report8D;
  const ms = [{ title: 'Verpackung ändern', owner: 'X', due: '2026-12-31', phase: 'D5' as const, refType: '8d' as const, refId: 'r1' },
    { title: 'Fremd', owner: 'X', due: '', phase: 'D5' as const, refType: '8d' as const, refId: 'r2' }, { title: 'Schulung', owner: 'X', due: '', phase: 'D7' as const, refType: '8d' as const, refId: 'r1' }];
  assert.equal(sourceTextFor('d5', r, ms), '• Verpackung ändern (Termin 2026-12-31)');
  assert.equal(sourceTextFor('d7', r, ms), 'Anweisung angepasst\n• Schulung');
});
test('Warn-Scan: Lieferantennamen, €, EUR, CHF, USD, Einkaufspreis, intern', () => {
  const hits = scanText('Wir haben bei Muster Stahl für 120 EUR eingekauft, Einkaufspreis 3,50 €, interne Notiz, USD und CHF auch.', ['Muster Stahl', 'Anderer']);
  const key = hits.map((h) => `${h.kind}:${h.term}`).sort();
  assert.deepEqual(key, ['begriff:Einkaufspreis', 'begriff:intern', 'betrag:CHF', 'betrag:EUR', 'betrag:USD', 'betrag:€', 'lieferant:Muster Stahl'].sort());
});
test('Warn-Scan: Grenzfälle ohne Fehlalarm', () => {
  assert.deepEqual(scanText('Das Ergebnis ist international gleich; Euro und Eurozone sind keine Treffer.', []), []);
  assert.deepEqual(scanText('Zu kurz: AB', ['AB']), [], 'Lieferantennamen unter 3 Zeichen zählen nicht');
  assert.equal(scanText('INTERNER Wert', []).length, 1);
  assert.equal(scanText('', ['Muster']).length, 0);
  assert.equal(scanText('liefert muster stahl gmbh', ['Muster Stahl']).length, 1, 'Groß-/Kleinschreibung egal');
});
test('Warn-Scan über die ganze Fassung inkl. Funktion und Person', () => {
  const v = view({ contactPerson: 'intern Meier', sections: { ...emptySections(), d4: 'kostet 5 CHF' } });
  assert.equal(scanView(v, []).length, 2);
});
test('Freigabe-Voraussetzungen: Zwischenbericht D2+D3, Abschlussbericht zusätzlich D4, D5, D8', () => {
  assert.deepEqual(releaseBlockers(view(), 'zwischen'), []);
  assert.equal(releaseBlockers(view(), 'abschluss').length, 3);
  assert.equal(releaseBlockers(view({ sections: emptySections() }), 'zwischen').length, 2);
  assert.deepEqual(releaseBlockers(view({ sections: { ...emptySections(), d2: 'Problem lang genug', d3: 'Sofort', d4: 'Ursache klar', d5: 'Maßnahme da', d8: 'Abschluss ok' } }), 'abschluss'), []);
});
test('Versionen zählen fortlaufend, Selbstfreigabe wird erkannt', () => {
  assert.equal(nextVersion([]), 1);
  assert.equal(nextVersion([{ version: null }, { version: 1 }, { version: 2 }]), 3);
  assert.equal(isSelfRelease('B. Bearbeiter (QS)', view()), true);
  assert.equal(isSelfRelease('F. Freigabe', view()), false);
  assert.equal(isSelfRelease('', view({ createdBy: '', updatedBy: '' })), false);
});
test('Druckauswahl: freigegebener Stand, sonst Entwurf mit Wasserzeichen, gewählter Stand nur wenn freigegeben', () => {
  const v1 = view({ id: 'a', status: 'freigegeben', version: 1, hash: 'h1' }), v2 = view({ id: 'b', status: 'freigegeben', version: 2, hash: 'h2' }), d = view({ id: 'c' });
  assert.equal(pickForPrint([d, v1, v2]).view?.id, 'b');
  assert.equal(pickForPrint([d, v1, v2], 1).view?.id, 'a');
  assert.deepEqual(pickForPrint([d, v1], 5), { view: null, draft: false }, 'unbekannter Stand wird nicht ersetzt');
  assert.deepEqual(pickForPrint([d]), { view: d, draft: true });
  assert.deepEqual(pickForPrint([]), { view: null, draft: false });
  assert.match(WATERMARK, /ENTWURF/);
});

test('scanText: Wortgrenzen wie PostgreSQL – Umlaute neben EUR/intern zählen als Wortzeichen (Abgleich mit gehostetem en_US.UTF-8)', () => {
  const terms = (s: string) => scanText(s, []).map((h) => h.term).join(',');
  assert.equal(terms('Müeur'), '');
  assert.equal(terms('eurö'), '');
  assert.equal(terms('Éeur'), '');
  assert.equal(terms('Zwischenintern'), '');
  assert.equal(terms('120 EUR'), 'EUR');
  assert.equal(terms('120 €'), '€');
  assert.equal(terms('interne Liste'), 'intern');
  assert.equal(terms('Ärger intern!'), 'intern');
  assert.equal(terms('USD-Preis'), 'USD');
  assert.equal(terms('Neuro'), '');
});

test('Druck-Wasserzeichen des Kunden-8D bricht um statt abgeschnitten zu werden', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../modules/Print8DKunde.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /white-space:nowrap/);
  assert.match(src, /white-space:normal !important;width:80% !important/);
});
