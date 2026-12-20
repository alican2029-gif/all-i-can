import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAFT_MAX_AGE_MS, clearDraft, draftKey, draftKeyFor, draftNotice, loadDraft, nextSubmitStep, pickPhotos, saveDraft, type KeyValueStorage } from './draftLogic.ts';

interface D { article: string; articleRef?: { id: string }; blocked: boolean | null; qty: string; photos: string[] }
const EMPTY: D = { article: '', blocked: null, qty: '', photos: [] };

const mem = (limit = Infinity): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { if (v.length > limit) throw new Error('QuotaExceededError'); data.set(k, v); },
    removeItem: (k) => void data.delete(k),
  };
};
const KEY = draftKey('defect', 'org1', 'u1');

test('Entwurf: Text und Fotos überleben ein „Neuladen“ (speichern → laden), ID bleibt gleich', () => {
  const st = mem();
  const r = saveDraft(st, KEY, 'id-1', { ...EMPTY, article: 'Welle 12', blocked: true, photos: ['data:image/jpeg;base64,AAAA'] }, EMPTY, 1000);
  assert.deepEqual(r, { ok: true, empty: false, photosKept: 1, photosDropped: 0 });
  const l = loadDraft(st, KEY, EMPTY, 2000);
  assert.equal(l?.id, 'id-1');
  assert.equal(l?.draft.article, 'Welle 12');
  assert.equal(l?.draft.blocked, true);
  assert.deepEqual(l?.draft.photos, ['data:image/jpeg;base64,AAAA']);
});

test('Entwurf: leerer Entwurf wird nicht gespeichert und entfernt einen alten Eintrag', () => {
  const st = mem();
  saveDraft(st, KEY, 'id-1', { ...EMPTY, article: 'x' }, EMPTY);
  assert.equal(st.data.size, 1);
  const r = saveDraft(st, KEY, 'id-1', { ...EMPTY }, EMPTY);
  assert.equal(r.empty, true);
  assert.equal(st.data.size, 0);
});

test('Entwurf: nach erfolgreichem Speichern sauber leeren (clearDraft)', () => {
  const st = mem();
  saveDraft(st, KEY, 'id-1', { ...EMPTY, article: 'x' }, EMPTY);
  clearDraft(st, KEY);
  assert.equal(loadDraft(st, KEY, EMPTY), null);
});

test('Entwurf: Speicher voll → Text bleibt, Fotos werden gezählt statt still verloren', () => {
  const big = 'data:image/jpeg;base64,' + 'A'.repeat(500);
  const st = mem(400); // zu klein für ein Foto, aber genug für Text
  const r = saveDraft(st, KEY, 'id-1', { ...EMPTY, article: 'Welle', photos: [big, big] }, EMPTY, 1);
  assert.equal(r.ok, true);
  assert.equal(r.photosKept, 0);
  assert.equal(r.photosDropped, 2);
  const l = loadDraft(st, KEY, EMPTY, 2);
  assert.equal(l?.draft.article, 'Welle');
  assert.equal(l?.photosDropped, 2);
  assert.deepEqual(l?.draft.photos, []);
  assert.match(draftNotice(2) ?? '', /2 Fotos/);
  assert.equal(draftNotice(0), null);
});

test('Entwurf: nicht einmal Text passt → ok false (Oberfläche warnt)', () => {
  const st = mem(5);
  const r = saveDraft(st, KEY, 'id-1', { ...EMPTY, article: 'Welle' }, EMPTY);
  assert.equal(r.ok, false);
});

test('Entwurf: Foto-Budget – zu große Fotos übersprungen, kleine dahinter dürfen rein', () => {
  assert.deepEqual(pickPhotos(['aaaa', 'bbbbbbbbbb', 'cc'], 8), ['aaaa', 'cc']);
  assert.deepEqual(pickPhotos([], 8), []);
});

test('Entwurf: abgelaufene und defekte Einträge werden entfernt, nie geworfen', () => {
  const st = mem();
  saveDraft(st, KEY, 'id-1', { ...EMPTY, article: 'x' }, EMPTY, 0);
  assert.equal(loadDraft(st, KEY, EMPTY, DRAFT_MAX_AGE_MS + 1), null);
  assert.equal(st.data.size, 0);
  st.setItem(KEY, '{kaputt');
  assert.equal(loadDraft(st, KEY, EMPTY), null);
  assert.equal(st.data.size, 0);
  st.setItem(KEY, JSON.stringify({ v: 99, savedAt: 1, id: 'x', fields: {}, photos: [] }));
  assert.equal(loadDraft(st, KEY, EMPTY, 2), null);
});

test('Entwurf: Felder falschen Typs werden ignoriert, optionale Verweise nur über extra', () => {
  const st = mem();
  st.setItem(KEY, JSON.stringify({ v: 1, savedAt: 1, id: 'a', fields: { article: 42, qty: '3', blocked: false, articleRef: { id: 'r1' }, evil: 'x' }, photos: ['p', 7] }));
  const l = loadDraft(st, KEY, EMPTY, 2, ['articleRef']);
  assert.equal(l?.draft.article, '');
  assert.equal(l?.draft.qty, '3');
  assert.equal(l?.draft.blocked, false);
  assert.deepEqual(l?.draft.articleRef, { id: 'r1' });
  assert.equal((l?.draft as unknown as Record<string, unknown>).evil, undefined);
  assert.deepEqual(l?.draft.photos, ['p']);
  const noExtra = loadDraft(st, KEY, EMPTY, 2);
  assert.equal(noExtra?.draft.articleRef, undefined);
});

test('Entwurf: Schlüssel trennt Firma und Person (geteiltes Tablet)', () => {
  assert.notEqual(draftKey('defect', 'o1', 'u1'), draftKey('defect', 'o1', 'u2'));
  assert.notEqual(draftKey('defect', 'o1', 'u1'), draftKey('defect', 'o2', 'u1'));
});

test('Senden: wartende Meldung wird erneut gesendet, gespeicherte nicht noch einmal geschrieben, sonst mit gleicher ID neu angelegt', () => {
  assert.equal(nextSubmitStep({ savedInStore: true, held: true }), 'resend');
  assert.equal(nextSubmitStep({ savedInStore: false, held: true }), 'resend');
  assert.equal(nextSubmitStep({ savedInStore: true, held: false }), 'finish');
  assert.equal(nextSubmitStep({ savedInStore: false, held: false }), 'create');
});

test('Entwurfsschlüssel (Cloud): ohne Firma oder Konto-ID kein Entwurf, Wechsel von Person oder Firma trennt die Entwürfe', () => {
  assert.equal(draftKeyFor('defect', true, null, 'u1'), null);
  assert.equal(draftKeyFor('defect', true, 'o1', null), null);
  assert.notEqual(draftKeyFor('defect', true, 'o1', 'u1'), draftKeyFor('defect', true, 'o1', 'u2'));
  assert.notEqual(draftKeyFor('defect', true, 'o1', 'u1'), draftKeyFor('defect', true, 'o2', 'u1'));
  assert.equal(draftKeyFor('defect', true, 'o1', 'u1'), draftKeyFor('defect', true, 'o1', 'u1'));   // nach Sitzungsablauf dieselbe Person: derselbe Entwurf
  assert.equal(draftKeyFor('defect', false, null, null), null);
  assert.ok(draftKeyFor('defect', false, null, 'A. Muster'));
});
