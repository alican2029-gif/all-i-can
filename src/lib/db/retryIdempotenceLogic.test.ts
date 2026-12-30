// Logik-Tests Stufe B2b: „Erneut senden“ legt in Audits, Dokumenten, FMEA, Maßnahmen, Projekten, Prüfen, Prüfkarten und Shopfloor keine Doppelten an
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createOutbox, insertIdempotent, isDuplicateOn, isTransientMessage } from './outboxLogic.ts';

const MIG = new URL('../../../supabase/migrations/', import.meta.url);
const sql = readdirSync(MIG).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(new URL(f, MIG), 'utf8')).join('\n');
const tableBody = (t: string): string => {
  const m = new RegExp(`create table if not exists public\\.${t}\\s*\\((.*?)\\n\\);`, 's').exec(sql);
  assert.ok(m, `Tabelle ${t} fehlt in den Migrationen`);
  return m![1];
};

/** Alle Tabellen, die die wiederholbaren sync()-Vorgänge einfügen. Der Primärschlüssel heißt nach PostgreSQL-Standard <Tabelle>_pkey, solange er inline an der Spalte „id“ steht. */
const TABLES = {
  audits: ['audits', 'audit_answers', 'audit_findings', 'audit_team_members', 'audit_events', 'audit_plan_items', 'audit_plan_members'],
  dokumente: ['documents', 'document_revisions'],
  fmea: ['fmea_projects', 'fmea_docs', 'fmea_rows', 'fmea_blocks', 'fmea_row_sources'],
  massnahmen: ['measures'],
  projekte: ['projects', 'project_reqs', 'project_milestones', 'project_tasks'],
  pruefen: ['inspection_orders', 'protocols', 'protocol_rows', 'protocol_scans', 'protocol_markups', 'norm_tables'],
  pruefkarten: ['workplaces', 'pk_records'],
  shopfloor: ['sfm_points', 'sfm_meetings'],
};
for (const [area, tables] of Object.entries(TABLES)) {
  test(`${area}: Primärschlüssel „id“ steht inline (Name <Tabelle>_pkey), feste ID vom Gerät`, () => {
    for (const t of tables) assert.match(tableBody(t), /\bid\s+uuid\s+primary key\b/i, t);
  });
}
test('Prüfmittel: Identität ist der feste Schlüssel gauge_key (Eindeutigkeit je Firma)', () => {
  const b = tableBody('pk_gauges');
  assert.match(b, /unique \(org_id, gauge_key\)/);
  assert.doesNotMatch(b, /constraint\s+\w+\s+unique/i, 'eigener Name würde die Prüfung des Konfliktnamens brechen');
});

// Fake-Datenbank mit den PostgreSQL-Meldungen
const pgDup = (constraint: string) => ({ code: '23505', message: `duplicate key value violates unique constraint "${constraint}"`, details: 'Key (id)=(x) already exists.' });
function fakeTable(name: string, extraUnique: { constraint: string; key: (r: Record<string, unknown>) => string }[] = []) {
  const rows = new Map<string, Record<string, unknown>>(); const seen = new Map<string, Set<string>>(extraUnique.map((u) => [u.constraint, new Set()]));
  return {
    rows,
    insert: async (r: Record<string, unknown>[]) => {
      if (r.some((x) => rows.has(x.id as string))) return { error: pgDup(`${name}_pkey`) };
      for (const u of extraUnique) if (r.some((x) => seen.get(u.constraint)!.has(u.key(x)))) return { error: pgDup(u.constraint) };
      r.forEach((x) => { rows.set(x.id as string, x); extraUnique.forEach((u) => seen.get(u.constraint)!.add(u.key(x))); });
      return { error: null };
    },
  };
}

test('Verlorene Antwort: der zweite Versuch legt nichts doppelt an und gilt als erledigt', async () => {
  const t = fakeTable('audits');
  const batch = [{ id: 'a1' }, { id: 'a2' }];
  await insertIdempotent(() => t.insert(batch), 'audits_pkey');
  await insertIdempotent(() => t.insert(batch), 'audits_pkey');
  assert.equal(t.rows.size, 2);
});
test('Anderer Konflikt (Nummer, Frage je Audit) bleibt ein Fehler und wird nicht verschluckt', async () => {
  const t = fakeTable('audit_answers', [{ constraint: 'audit_answers_audit_id_qid_key', key: (r) => `${r.audit_id}|${r.qid}` }]);
  await insertIdempotent(() => t.insert([{ id: 'x1', audit_id: 'A', qid: 'q1' }]), 'audit_answers_pkey');
  // eine andere Person hat dieselbe Frage inzwischen mit anderer ID bewertet
  await assert.rejects(insertIdempotent(() => t.insert([{ id: 'x2', audit_id: 'A', qid: 'q1' }]), 'audit_answers_pkey'), (e) => (e as { code: string }).code === '23505');
  assert.equal(t.rows.size, 1);
  assert.equal(isDuplicateOn(pgDup('audit_answers_audit_id_qid_key'), 'audit_answers_pkey'), false);
  assert.equal(isDuplicateOn(pgDup('sfm_points_org_id_nr_key'), 'sfm_points_pkey'), false);
  assert.equal(isDuplicateOn(pgDup('pk_records_pkey'), 'pk_records_pkey'), true);
  assert.equal(isDuplicateOn(pgDup('pk_gauges_org_id_gauge_key_key'), 'pk_gauges_org_id_gauge_key_key'), true);
});
test('Netz/5xx/408/429 bleiben liegen, 4xx wird abgelehnt (nicht im Ausgang)', () => {
  for (const m of ['Keine Verbindung zum Server (Serverfehler 503) – bitte gleich noch einmal senden.', 'Keine Verbindung zum Server – bitte Internetverbindung prüfen.', 'Keine Verbindung zum Server – Änderungen im Bereich „massnahmen“ warten noch im Ausgang.']) assert.equal(isTransientMessage(m), true, m);
  for (const m of ['Keine Berechtigung für diese Änderung.', 'new row violates row-level security policy', 'Diesen Eintrag gibt es schon.']) assert.equal(isTransientMessage(m), false, m);
});

test('Ausgang: Sync-Vorgang scheitert am Netz, „Erneut senden“ führt ihn aus – genau ein Datensatz je Modul', async () => {
  for (const area of Object.keys(TABLES)) {
    const t = fakeTable(area); const box = createOutbox();
    let online = false; let lostReply = true;
    const run = async () => {
      if (!online) throw new Error('Keine Verbindung zum Server – bitte Internetverbindung prüfen.');
      await insertIdempotent(() => t.insert([{ id: area + '-1' }]), `${area}_pkey`);
      if (lostReply) { lostReply = false; throw new Error('Keine Verbindung zum Server (Serverfehler 504) – bitte gleich noch einmal senden.'); }
    };
    // 1. Versuch: kein Netz → liegt im Ausgang
    try { await run(); } catch (e) { assert.ok(isTransientMessage((e as Error).message)); box.hold(area, 'x', run); }
    assert.equal(box.count(area), 1);
    // Netz da, Server speichert, Antwort geht verloren → bleibt liegen
    online = true;
    const r1 = await box.resend(area, async (j) => { try { await j.run(); return 'ok'; } catch (e) { return isTransientMessage((e as Error).message) ? 'transient' : 'rejected'; } });
    assert.equal(r1.left, 1); assert.equal(t.rows.size, 1);
    // erneut senden: Duplikat auf dem Primärschlüssel = erledigt, kein zweiter Datensatz
    const r2 = await box.resend(area, async (j) => { try { await j.run(); return 'ok'; } catch (e) { return isTransientMessage((e as Error).message) ? 'transient' : 'rejected'; } });
    assert.deepEqual([r2.sent, r2.left, r2.dropped], [1, 0, 0]); assert.equal(t.rows.size, 1, area);
  }
});
