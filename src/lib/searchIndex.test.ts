// Logik-Tests Globale Suche (AP 5a) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flatHits, forms, queryTokens, scoreItem, search, toolItems, TOOL_KIND, type SearchItem } from './searchIndex.ts';

const it = (kind: string, title: string, fields: string[], to = '/' + title): SearchItem => ({ kind, title, sub: '', to, fields });

test('Schreibweisen: Umlaute, ß, Groß/Klein, Akzente', () => {
  assert.ok(scoreItem('pruef', ['Prüfauftrag']) > 0);
  assert.ok(scoreItem('pruf', ['Prüfauftrag']) > 0);
  assert.ok(scoreItem('PRÜF', ['prüfauftrag']) > 0);
  assert.ok(scoreItem('strasse', ['Hauptstraße 1']) > 0);
  assert.ok(scoreItem('cafe', ['Café Muster']) > 0);
  assert.deepEqual(forms('Ölpumpe'), ['oelpumpe', 'olpumpe']);
});

test('Nummern ohne Satzzeichen und Teilnummern', () => {
  assert.ok(scoreItem('mp2026005', ['MP-2026-005']) > 0);
  assert.ok(scoreItem('2026-005', ['MP-2026-005']) > 0);
  assert.equal(scoreItem('2026-006', ['MP-2026-005']), 0);
});

test('Mehrere Wörter: alle müssen vorkommen, auch über verschiedene Felder', () => {
  const f = ['F-2026-004', 'Motorhalter MH-1', 'Kratzer'];
  assert.ok(scoreItem('motorhalter kratzer', f) > 0);
  assert.equal(scoreItem('motorhalter delle', f), 0);
  assert.deepEqual(queryTokens('  a   b '), ['a', 'b']);
});

test('Rangfolge: exakte Nummer > Anfang des Schlüssels > Schlüssel enthält > nur Beschreibung', () => {
  const exact = scoreItem('VA-001', ['VA-001', 'Lenkung']);
  const starts = scoreItem('VA', ['VA-001', 'Lenkung']);
  const inKey = scoreItem('001', ['VA-001', 'Lenkung']);
  const inDesc = scoreItem('lenk', ['VA-001', 'Lenkung']);
  assert.ok(exact > starts && starts > inKey && inKey > inDesc && inDesc > 0);
});

test('Gruppen: Werkzeug zuerst, dann nach bestem Treffer; je Gruppe begrenzt, aufklappbar', () => {
  const items: SearchItem[] = [
    ...toolItems([{ area: '8d', to: '/8d', label: '8D-Reports' }, { area: 'fehler', to: '/fehler', label: 'Fehleraufnahme' }]),
    ...Array.from({ length: 7 }, (_, i) => it('Meldung', `F-2026-00${i + 1}`, [`F-2026-00${i + 1}`, 'Reklamation Kunde'])),
    it('8D', '8D-2026-001', ['8D-2026-001', 'Reklamation Lenkgehäuse']),
  ];
  const g = search(items, 'reklamation');
  assert.equal(g[0].kind, TOOL_KIND);
  assert.deepEqual(g[0].hits.map((h) => h.to).sort(), ['/8d', '/fehler']);
  const m = g.find((x) => x.kind === 'Meldung')!;
  assert.equal(m.hits.length, 5);
  assert.equal(m.total, 7);
  assert.equal(search(items, 'reklamation', { expanded: 'Meldung' }).find((x) => x.kind === 'Meldung')!.hits.length, 7);
  assert.equal(flatHits(g).length, 2 + 5 + 1);
});

test('Mindestens 2 Zeichen, keine doppelten Treffer', () => {
  const items = [it('Dokument', 'VA-001', ['VA-001']), it('Dokument', 'VA-001', ['VA-001'])];
  assert.deepEqual(search(items, 'v'), []);
  assert.equal(search(items, 'va')[0].hits.length, 1);
});

test('Werkzeuge über Alltagsbegriffe', () => {
  const t = toolItems([{ area: 'pruef', to: '/pruef', label: 'Prüf-Routing (WE)' }, { area: 'capa', to: '/capa', label: 'Maßnahmen-Cockpit (CAPA)' }]);
  assert.equal(search(t, 'wareneingang')[0].hits[0].to, '/pruef');
  assert.equal(search(t, 'massnahmen')[0].hits[0].to, '/capa');
});
