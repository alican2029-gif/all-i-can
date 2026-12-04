// Logik-Tests Lieferantenstamm (AP 3a) – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSupplier, cleanSupplier, emptySupplier, matchSupplier, supplierNorm } from './supplierMatch.ts';
import type { Supplier } from '../types.ts';

const sup = (id: string, nr: string, name: string, aliases: string[] = [], active = true): Supplier => ({
  ...emptySupplier(), id, nr, name, aliases, active, source: 'manuell', createdAt: '', updatedAt: '',
});
const LIST = [sup('a', '70010', 'Gusswerk Ost AG', ['GW Ost']), sup('b', '70020', 'Präzisionsdreherei Muster GmbH'), sup('c', '', 'Alt Lieferant KG', [], false)];

test('Normierung wie supplier_norm: Rechtsform, Groß/klein und Satzzeichen zählen nicht', () => {
  assert.equal(supplierNorm('Gusswerk Ost AG'), 'gusswerkost');
  assert.equal(supplierNorm('GUSSWERK-OST'), 'gusswerkost');
  assert.equal(supplierNorm('Präzisionsdreherei Muster Ges.m.b.H.'), 'präzisionsdrehereimuster');
  assert.equal(supplierNorm('Muster GmbH & Co. KG'), 'muster');
  assert.equal(supplierNorm('  '), '');
});

test('Treffer über Nummer, Name und Alias – aktive vor deaktivierten', () => {
  assert.equal(matchSupplier('70020', LIST)?.id, 'b');
  assert.equal(matchSupplier('gusswerk ost', LIST)?.id, 'a');
  assert.equal(matchSupplier('GW-Ost GmbH', LIST)?.id, 'a');
  assert.equal(matchSupplier('Alt Lieferant', LIST)?.id, 'c');
  assert.equal(matchSupplier('Unbekannt AG', LIST), undefined);
  assert.equal(matchSupplier('', LIST), undefined);
});

test('Bereinigen: Leerraum, Aliase ohne Doppelte und ohne den Namen', () => {
  const d = cleanSupplier({ ...emptySupplier(), name: '  Gusswerk   Ost AG ', aliases: ['GW Ost', 'gw-ost', 'Gusswerk Ost', ' ', 'Gießerei Ost'] });
  assert.equal(d.name, 'Gusswerk Ost AG');
  assert.deepEqual(d.aliases, ['GW Ost', 'Gießerei Ost']);
});

test('Prüfungen: Name, Nummer, E-Mail, Dubletten über Nummer/Name/Alias', () => {
  const ok = cleanSupplier({ ...emptySupplier(), nr: '70030', name: 'Federnwerk Beispiel GmbH', contactEmail: 'qs@federn.example' });
  assert.equal(checkSupplier(ok, LIST), null);
  assert.match(checkSupplier({ ...ok, name: 'X' }, LIST) ?? '', /2 bis 200/);
  assert.match(checkSupplier({ ...ok, nr: '70 30' }, LIST) ?? '', /Nummer/);
  assert.match(checkSupplier({ ...ok, contactEmail: 'kein-mail' }, LIST) ?? '', /E-Mail/);
  assert.match(checkSupplier({ ...ok, nr: '70010' }, LIST) ?? '', /gehört schon zu Gusswerk/);
  assert.match(checkSupplier({ ...ok, aliases: ['GW Ost'] }, LIST) ?? '', /gehört schon zu Lieferant Gusswerk/);
  assert.equal(checkSupplier({ ...ok, nr: '70010' }, LIST, 'a'), null, 'eigener Datensatz zählt nicht');
  assert.equal(checkSupplier({ ...ok, name: 'Alt Lieferant' }, LIST), null, 'deaktivierte zählen nicht');
});

test('Rechtsform nur als eigenes Wort – auch neben Umlauten', () => {
  assert.equal(supplierNorm('Gießag Werke'), 'gießagwerke');
  assert.equal(supplierNorm('Kägel AG'), 'kägel');
  assert.equal(supplierNorm('Colsa s.r.o.'), 'colsa');
});
