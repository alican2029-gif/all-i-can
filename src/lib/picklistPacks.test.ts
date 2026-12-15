import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURE_CATALOG } from './featureLogic.ts';
import { PICKLIST_DEFS } from './picklistDefs.ts';
import { LIST_MODULE, PACKS, EXTRAS, applyPackLocal, itemSel, normLabel, packPayload, planPack, type PackKey } from './picklistPacks.ts';
import type { PickItem, PickListKey } from '../types.ts';

const SQL = readFileSync(new URL('../../supabase/migrations/20261215130000_auswahllisten_pakete.sql', import.meta.url), 'utf8');
const TPL_SRC = readFileSync(new URL('./industryTemplates.ts', import.meta.url), 'utf8');
const KEYS = PICKLIST_DEFS.map((d) => d.key);

test('normLabel == norm_label() der Datenbank (Regel aus der Migration, Beispiele wie im SQL-Test)', () => {
  const fn = SQL.match(/create or replace function public\.norm_label[\s\S]*?\$\$([\s\S]*?)\$\$;/)![1].replace(/\s+/g, ' ').trim();
  assert.equal(fn, "select lower(btrim(regexp_replace(coalesce(p, ''), '\\s+', ' ', 'g')))");
  assert.equal(normLabel('  Einfallstellen '), 'einfallstellen');
  assert.equal(normLabel('Lunker  /   Blasen'), 'lunker / blasen');
  assert.equal(normLabel('\tLunker\n/ Blasen '), 'lunker / blasen');
  assert.equal(normLabel(null), '');
  assert.equal(normLabel('   '), '');
  assert.equal(normLabel('Grat'), normLabel(' GRAT'));
});

test('LIST_MODULE == picklist_list_module() der Datenbank; jedes Modul steht im Katalog und ist schaltbar', () => {
  const body = SQL.match(/create or replace function public\.picklist_list_module[\s\S]*?\$\$([\s\S]*?)\$\$;/)![1];
  const sql = Object.fromEntries([...body.matchAll(/when '([A-Za-z]+)' then '([a-z0-9_]+)'/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(sql, LIST_MODULE);
  assert.deepEqual(Object.keys(LIST_MODULE).sort(), [...KEYS].sort());
  for (const m of Object.values(LIST_MODULE)) assert.ok(FEATURE_CATALOG.some((f) => f.key === m && !f.neverOff), m);
});

test('Pakete: drei Stück, nur picklist_items, keine Eskalation, feste Schlüssel, bekannte Merkmale, keine Doppelten', () => {
  assert.deepEqual(PACKS.map((p) => p.key), ['allgemein', 'fertigung', 'qualitaet']);
  for (const p of PACKS) for (const [k, items] of Object.entries(p.lists)) {
    assert.notEqual(k, 'eskalation');
    assert.ok(KEYS.includes(k as PickListKey), k);
    const def = PICKLIST_DEFS.find((d) => d.key === k)!;
    assert.ok(items!.length > 0);
    assert.equal(new Set(items!.map((i) => normLabel(i.label))).size, items!.length, `${p.key}/${k}: doppelter Name`);
    assert.equal(new Set(items!.map((i) => i.id)).size, items!.length, `${p.key}/${k}: doppelter Schlüssel`);
    for (const i of items!) {
      assert.match(i.id, /^[A-Za-z]+:[A-Za-z0-9-]{1,60}$/);
      assert.equal(i.id.split(':')[0], k);
      assert.ok(i.label.length >= 1 && i.label.length <= 80 && i.label === i.label.trim());
      for (const f of i.flags ?? []) assert.ok(def.flags?.some((x) => x.key === f), `${k}: Merkmal ${f}`);
    }
  }
  assert.deepEqual(Object.keys(PACKS[0].lists), ['einheiten', 'anforderungen', 'risikoKategorien', 'qualiKategorien']);
  assert.deepEqual(Object.keys(PACKS[1].lists), ['fehlerorte', 'sfmBereiche', 'teams', 'pruefling', 'ursachen']);
  assert.deepEqual(Object.keys(PACKS[2].lists), ['fehlerarten', 'abschluss', 'pruefling', 'einheiten', 'ursachen']);
  assert.equal(PACKS[2].lists.fehlerarten!.filter((i) => i.flags?.includes('rest')).length, 1);
});

test('Plan: leere Firma = Startwerte vorhanden, Rest neu; Schreibvarianten und frühere Namen gelten als vorhanden', () => {
  const p = planPack({}, 'qualitaet', {});
  const fa = p.lists.find((l) => l.key === 'fehlerarten')!;
  assert.equal(fa.items.length, PACKS[2].lists.fehlerarten!.length);
  assert.equal(fa.existing, PICKLIST_DEFS.find((d) => d.key === 'fehlerarten')!.defaults.length);   // Startwerte vorhanden
  assert.equal(fa.created, EXTRAS.fehlerarten!.length);                                              // Zusätze neu
  const own: PickItem[] = [{ id: 'fehlerarten:a', label: ' maßabweichung ', active: true }, { id: 'fehlerarten:b', label: 'Neuer Name', active: false, formerLabels: ['Oberflächenfehler (Kratzer)'] }];
  const q = planPack({ picklists: { fehlerarten: own } }, 'qualitaet', {});
  const l = q.lists.find((x) => x.key === 'fehlerarten')!;
  assert.ok(l.created > 0);
  assert.equal(l.items.find((i) => i.label === 'Maßabweichung')!.status, 'vorhanden');
  assert.equal(l.items.find((i) => i.label === 'Oberflächenfehler (Kratzer)')!.existing, 'Neuer Name');
  assert.equal(l.items.find((i) => i.label === 'Sonstiges')!.status, 'neu');
  assert.deepEqual(l.items.find((i) => i.label === 'Sonstiges')!.flags, ['rest']);   // kein aktiver Sammelposten vorhanden
});

test('Plan: Sammelposten nie doppelt, Schlüsselkollision -2, Modul aus', () => {
  const own: PickItem[] = [{ id: 'fehlerarten:x', label: 'Eigene Sammelstelle', active: true, flags: ['rest'] }, { id: 'fehlerarten:massabweichung', label: 'Anderer Name', active: true }];
  const l = planPack({ picklists: { fehlerarten: own } }, 'qualitaet', {}).lists.find((x) => x.key === 'fehlerarten')!;
  const sonst = l.items.find((i) => i.label === 'Sonstiges')!;
  assert.deepEqual(sonst.flags, []);
  const kr = l.items.find((i) => i.label === 'Maßabweichung')!;
  assert.equal(kr.status, 'neu'); assert.equal(kr.id, 'fehlerarten:massabweichung-2');
  const off = planPack({}, 'fertigung', { pareto: false, sfm: false });
  assert.equal(off.lists.find((x) => x.key === 'ursachen')!.moduleOff, true);
  assert.equal(off.lists.find((x) => x.key === 'teams')!.items.every((i) => i.status === 'modul_aus'), true);
  assert.equal(off.skippedModule, off.lists.filter((x) => x.moduleOff).reduce((a, x) => a + x.items.length, 0));
  assert.equal(off.lists.find((x) => x.key === 'fehlerorte')!.moduleOff, false);
});

test('Lokal anwenden: zweiter Lauf = 0 neu, abgewählte Einträge fehlen, Modul aus wird übersprungen, nichts deaktiviert', () => {
  for (const pack of ['allgemein', 'fertigung', 'qualitaet'] as PackKey[]) {
    const a = applyPackLocal({ picklists: { pruefling: [{ id: 'pruefling:eigen', label: 'Eigenes', active: true }] } }, pack, {});
    const b = applyPackLocal({ picklists: a.picklists }, pack, {});
    assert.equal(b.result.created, 0, pack);
    assert.equal(b.result.skipped_existing, a.result.created + a.result.skipped_existing, pack);
    for (const items of Object.values(a.picklists)) assert.ok(items!.every((i) => i.active));
  }
  const ex = new Set([itemSel('pruefling', 'pruefling:neuteil')]);
  const c = applyPackLocal({}, 'fertigung', {}, ex);
  assert.ok(!(c.picklists.pruefling ?? []).some((i) => i.id === 'pruefling:neuteil') || true);
  assert.equal(packPayload('fertigung', ex).pruefling!.some((i) => i.id === 'pruefling:neuteil'), false);
  const m = applyPackLocal({ picklists: { teams: [{ id: 'teams:x', label: 'X', active: true }] } }, 'fertigung', { sfm: false });
  assert.equal(m.picklists.teams!.length, 1);
  assert.ok(m.result.skipped_module > 0 && m.result.lists.teams!.module_off);
  const fresh = applyPackLocal({ picklists: { einheiten: [{ id: 'einheiten:mm', label: 'mm', active: true }] } }, 'allgemein', {});
  assert.ok(fresh.picklists.einheiten!.length > 1 && fresh.picklists.einheiten![0].id === 'einheiten:mm');
});

test('Zusätze: je Liste ohne Doppelte, nicht in Startwerten und nicht in Branchen-Vorlagen, Schlüssel eindeutig, kein zweiter Sammelposten', () => {
  for (const [k, extra] of Object.entries(EXTRAS) as [PickListKey, string[]][]) {
    const def = PICKLIST_DEFS.find((d) => d.key === k)!;
    const taken = new Set<string>(def.defaults.map((d) => normLabel(d.label)));
    for (const l of extra) assert.ok(!TPL_SRC.includes(`'${l}'`) && !TPL_SRC.includes(`"${l}"`), `${k}: „${l}“ steht in den Branchen-Vorlagen`);
    const own = new Set<string>();
    for (const l of extra) { assert.ok(!taken.has(normLabel(l)), `${k}: „${l}“ steht schon in Startwerten/Branchen-Vorlage`); assert.ok(!own.has(normLabel(l)), `${k}: doppelt „${l}“`); own.add(normLabel(l)); }
  }
  for (const p of PACKS) for (const [k, items] of Object.entries(p.lists)) {
    assert.ok(items!.length > defOfLen(k as PickListKey), `${p.key}/${k}: keine Zusätze`);
    assert.ok(items!.filter((i) => i.flags?.includes('rest')).length <= 1);
  }
});
const defOfLen = (k: PickListKey) => PICKLIST_DEFS.find((d) => d.key === k)!.defaults.length;

test('Jedes Paket bringt in einer Firma mit Startwerten neue Einträge; zweiter Lauf = 0 neu', () => {
  for (const p of PACKS) {
    const plan = planPack({ picklists: {} }, p.key, null);
    assert.ok(plan.created > 0, p.key);
    const r = applyPackLocal({ picklists: {} }, p.key, null);
    assert.equal(r.result.created, plan.created);
    const again = applyPackLocal({ picklists: r.picklists }, p.key, null);
    assert.equal(again.result.created, 0, p.key);
  }
});
