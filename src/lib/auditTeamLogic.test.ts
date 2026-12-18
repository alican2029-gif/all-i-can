// Logik-Tests Paket 2.4a: Auditteam, Unabhängigkeit, Durchführungsart – Start: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeMembers, conflictsFor, execLine, exceptionGate, independence, personKey, safeHttpLink, sealExtras, startBlockers, submitBlockers, teamRows, type TeamCtx } from './auditTeamLogic.ts';
import type { AuditException, AuditTeamMember, QAudit } from '../types.ts';

const ctx: TeamCtx = {
  users: [
    { firstName: 'Anna', lastName: 'Auditor', dept: 'QS', active: true, level: 'bearbeiten' },
    { firstName: 'Frieda', lastName: 'Freigabe', dept: 'QS', active: true, level: 'freigabe' },
    { firstName: 'Hanna', lastName: 'Host', dept: 'TE', active: true, level: 'host' },
    { firstName: 'Mona', lastName: 'Montage', dept: 'MO', active: true, level: 'bearbeiten' },
  ],
  employees: [{ firstName: 'Karla', lastName: 'Kontrolle', team: 'Montage', active: true }, { firstName: 'Inge', lastName: 'Inaktiv', team: 'Montage', active: false }],
  orgRoles: [{ id: 'r1', unitId: 'u1', holder: 'P. Prozess (Montage)', deputy: 'V. Vertreter' }],
  orgUnits: [{ id: 'u1', name: 'Fertigung Süd', short: 'FS', deptCode: 'MO' }],
  departments: [{ code: 'MO', name: 'Montage' }, { code: 'QS', name: 'Qualitätssicherung' }, { code: 'TE', name: 'Technik' }],
  mapProcesses: [{ id: 'p1', name: 'Montage / Endkontrolle', teams: ['Montage'], ownerRoleId: 'r1' }, { id: 'p2', name: 'Versand', teams: [], ownerRoleId: null }],
};
const ex = (reason: string, over: Partial<AuditException> = {}): AuditException => ({ reason, by: 'F. Freigabe', at: '2026-12-18T10:00:00Z', self: false, conflicts: [], ...over });
const mem = (p: Partial<AuditTeamMember> & { person: string }): AuditTeamMember => ({ id: p.person, role: 'co_auditor', ...p });
const au = (p: Partial<QAudit> = {}): QAudit => ({
  id: 'a1', nr: 'AU-2026-001', kind: 'prozess', title: 'T', scope: '', chapters: [], processId: 'p1', date: '2026-12-20', lead: 'A. Auditor (QS)', team: '', auditee: 'A. Ansprechpartner',
  createdAt: '', status: 'geplant', questions: [], answers: {}, findings: [], summary: '', strengths: '', releasedBy: '', releasedAt: '', hash: '', teamRules: true, ...p,
});

test('Personenschlüssel: Klammerzusatz, Groß/Klein und Leerzeichen werden normalisiert (wie in der Datenbank)', () => {
  assert.equal(personKey('K.   KONTROLLE (Montage)'), 'k. kontrolle');
  assert.equal(personKey(''), '');
});

test('Konfliktquellen: Prozessverantwortung, Vertretung, Abteilung, Auditierte', () => {
  const s = { processId: 'p1', auditee: 'A. Eins; Z. Zwei und Q. Drei' };
  assert.deepEqual(conflictsFor('P. Prozess', s, ctx), ['prozessverantwortung']);
  assert.deepEqual(conflictsFor('P. Prozess (Montage)', s, ctx), ['prozessverantwortung', 'abteilung']);   // Klammerzusatz zählt als Abteilung
  assert.deepEqual(conflictsFor('V. Vertreter (QS)', s, ctx), ['prozessverantwortung']);
  assert.deepEqual(conflictsFor('K. Kontrolle', s, ctx), ['abteilung']);
  assert.deepEqual(conflictsFor('M. Montage', s, ctx), ['abteilung']);                         // Konto in Abteilung MO = Einheit/Abteilung der Verantwortung
  assert.deepEqual(conflictsFor('A. Auditor', s, ctx), []);
  assert.deepEqual(conflictsFor('Z. Zwei', s, ctx), ['auditiert']);
  assert.deepEqual(conflictsFor('K. Kontrolle', { processId: 'p2', auditee: '' }, ctx), []);
  assert.deepEqual(conflictsFor('I. Inaktiv', s, ctx), []);                                    // inaktive Mitarbeitende zählen nicht
  assert.deepEqual(conflictsFor('Unbekannt', s, ctx), []);
});

test('Quelle 4: nur Verantwortung für die Behebung zählt, nicht das Anlegen von Feststellungen', () => {
  const f = (owner: string, kind: 'haupt' | 'neben' | 'positiv' = 'neben') => ({ id: owner, nr: 'F', qid: null, ref: 'x', kind, text: 't', cause: '', measure: '', owner, due: '', measureId: null, effective: '', closedAt: null });
  const s = { processId: 'p2', auditee: '', findings: [f('X. Extern'), f('P. Positiv', 'positiv')] };
  assert.deepEqual(conflictsFor('X. Extern', s, ctx), ['massnahme']);
  assert.deepEqual(conflictsFor('A. Auditor', s, ctx), []);                                    // Auditor legt nur an – kein Konflikt
  assert.deepEqual(conflictsFor('P. Positiv', s, ctx), []);                                    // positive Feststellung hat keine Behebung
  assert.deepEqual(conflictsFor('X. Extern', { processId: 'p2', auditee: '' }, ctx), []);      // ohne Feststellungen (Kern ohne Audit) nie
});

test('Ampel: Betreuer nur Hinweis, andere Rollen harte Sperre mit gültiger Ausnahme als Entlastung', () => {
  assert.equal(independence('betreuer', ['abteilung']), 'hinweis');
  assert.equal(independence('betreuer', []), 'ok');
  assert.equal(independence('co_auditor', ['abteilung']), 'konflikt');
  assert.equal(independence('co_auditor', ['abteilung'], ex('zu kurz')), 'konflikt');
  assert.equal(independence('co_auditor', ['abteilung'], ex('Anlagenkenntnis, Gegenlesen durch QM')), 'ausnahme');
  assert.equal(independence('lead', ['abteilung'], ex('Anlagenkenntnis, Gegenlesen durch QM', { self: true })), 'selbst');
  assert.equal(independence('fachexperte', []), 'ok');
});

test('Teamzeilen: Leitung zuerst, entfernte Rollen zählen nicht, Rollenwechsel ändert das Ergebnis', () => {
  const a = au({ teamMembers: [mem({ person: 'P. Prozess', role: 'betreuer' }), mem({ person: 'X. Weg', removed: true }), mem({ person: 'K. Kontrolle', role: 'beobachter' })] });
  const rows = teamRows(a, ctx);
  assert.deepEqual(rows.map((r) => [r.person, r.status]), [['A. Auditor (QS)', 'ok'], ['P. Prozess', 'hinweis'], ['K. Kontrolle', 'konflikt']]);
  assert.equal(activeMembers(a).length, 2);
  const b = au({ teamMembers: [mem({ person: 'P. Prozess', role: 'co_auditor' })] });
  assert.equal(teamRows(b, ctx)[1].status, 'konflikt');
});

test('Einreichen: Konflikt ohne Ausnahme sperrt, Betreuer nicht, Altbestand bleibt unberührt', () => {
  const a = au({ teamMembers: [mem({ person: 'K. Kontrolle', role: 'fachexperte' }), mem({ person: 'P. Prozess', role: 'betreuer' })] });
  const bl = submitBlockers(a, ctx);
  assert.equal(bl.length, 1);
  assert.match(bl[0], /K\. Kontrolle: Interessenkonflikt/);
  const ok = au({ teamMembers: [mem({ person: 'K. Kontrolle', role: 'fachexperte', exception: ex('Anlagenkenntnis, Gegenlesen durch QM') })] });
  assert.deepEqual(submitBlockers(ok, ctx), []);
  const legacy = au({ teamRules: false, lead: 'K. Kontrolle (Montage)' });
  assert.deepEqual(submitBlockers(legacy, ctx), []);
  const leadConflict = au({ lead: 'K. Kontrolle' });
  assert.equal(submitBlockers(leadConflict, ctx).length, 1);
});

test('Vier-Augen: Selbst-Ausnahme nur, wenn niemand sonst Freigabe-Recht hat', () => {
  const g = { canApprove: true, me: 'F. Freigabe (QS)', users: ctx.users };
  assert.deepEqual(exceptionGate('Eigene Begründung lang genug', 'K. Kontrolle', g), { ok: true, self: false });
  const r = exceptionGate('Eigene Begründung lang genug', 'F. Freigabe', g);
  assert.equal(r.ok, false);
  const single = { canApprove: true, me: 'F. Freigabe', users: ctx.users.filter((u) => u.lastName === 'Freigabe') };
  assert.deepEqual(exceptionGate('Eigene Begründung lang genug', 'F. Freigabe', single), { ok: true, self: true });
  assert.equal(exceptionGate('kurz', 'K. Kontrolle', g).ok, false);
  assert.equal(exceptionGate('Eigene Begründung lang genug', 'K. Kontrolle', { ...g, canApprove: false }).ok, false);
  // inaktive Freigabe-Personen zählen nicht
  const inactive = { ...g, users: ctx.users.map((u) => (u.lastName === 'Freigabe' ? u : { ...u, active: false })) };
  assert.deepEqual(exceptionGate('Eigene Begründung lang genug', 'F. Freigabe', inactive), { ok: true, self: true });
});

test('Durchführungsart: Hinweis bei remote/hybrid vor dem Start, vor Ort und Altbestand ohne Sperre', () => {
  const e = (mode: 'vor_ort' | 'remote' | 'hybrid', confChecked = false) => ({ mode, location: '', link: '', confChecked, confBy: '', confAt: '' });
  assert.deepEqual(startBlockers(au({ exec: e('vor_ort') })), []);
  assert.deepEqual(startBlockers(au()), []);
  assert.equal(startBlockers(au({ exec: e('remote') })).length, 1);
  assert.equal(startBlockers(au({ exec: e('hybrid') })).length, 1);
  assert.deepEqual(startBlockers(au({ exec: e('hybrid', true) })), []);
});

test('Anzeige: hybrid zeigt Ort und Link, link nur als http/https', () => {
  assert.equal(execLine({ mode: 'hybrid', location: 'Halle 2', link: 'https://meet.example.test/x', confChecked: true, confBy: 'B', confAt: '' }), 'Hybrid · Ort: Halle 2 · Link: https://meet.example.test/x');
  assert.equal(execLine({ mode: 'remote', location: 'unbeachtet', link: '', confChecked: false, confBy: '', confAt: '' }), 'Remote');
  assert.equal(execLine(undefined), '');
  assert.equal(safeHttpLink('https://x.test/a'), true);
  assert.equal(safeHttpLink('javascript:alert(1)'), false);
  assert.equal(safeHttpLink('ftp://x.test'), false);
});

test('Siegel-Zusatz nur wenn gesetzt (Altaudits bleiben unverändert gültig)', () => {
  assert.deepEqual(sealExtras(au()), {});
  assert.deepEqual(sealExtras(au({ endDate: '2026-12-20' })), {}, 'Ende am selben Tag: kein Zusatz (Alt-Siegel bleiben gleich)');
  assert.deepEqual(sealExtras(au({ endDate: '2026-12-22' })), { enddatum: '2026-12-22' }, 'Mehrtägig: Ende im Siegel');
  const a = au({ exec: { mode: 'remote', location: '', link: 'https://x.test/r', confChecked: true, confBy: 'B. Bearbeiter', confAt: '' }, teamMembers: [mem({ person: 'M. Muster', role: 'beobachter' }), mem({ person: 'X', removed: true })], leadException: ex('Anlagenkenntnis, Gegenlesen durch QM', { self: true }) });
  const x = sealExtras(a) as { durchfuehrung: string[]; team: string[][]; leitungAusnahme: string[] };
  assert.deepEqual(x.durchfuehrung, ['remote', '', 'https://x.test/r', 'B. Bearbeiter']);
  assert.deepEqual(x.team, [['M. Muster', 'beobachter', '']]);
  assert.equal(x.leitungAusnahme[0], 'Selbst-Ausnahme');
});
