// Dokumentenlenkung (ISO 9001, 7.5) – reine Logik ohne Seiteneffekte: Zustand, Fristen, Lesebestätigung, Freigabe-Prüfung, Prüfsumme.
import { type AppState, type Dept, type DokKind, type DokRead, type DokRevision, type DokStep, type Dokument, type Employee, type User } from '../types';
import { itemsIn } from './picklistDefs';
import { fmtNr as fmtNrDk, kindLabel } from './dokKinds';
import { daysBetween, sha256, todayISO, uid } from './util';
import { allDepartments, deptLabel, deptTag } from './masterData';
import { checkFlow } from './procLogic';
import { cardBlockers, cardHashPart } from './pkLogic';
import { guideBlockers, guideHashPart } from './guideLogic';
import { levelsOf, missingRequired, type RequiredLevel } from './requiredLogic';

// Anzeigename wie in auth.ts – hier eigenständig, damit Seed/Migration keinen Import-Zyklus über auth → store auslösen
const displayName = (u: Pick<User, 'firstName' | 'lastName' | 'position' | 'dept'>) => { const tag = u.position.trim() || (u.dept ? deptTag(u.dept) : ''); return `${u.firstName.trim().charAt(0).toUpperCase()}. ${u.lastName.trim()}${tag ? ` (${tag})` : ''}`; };

export const personKey = (n: string) => n.split('(')[0].trim().toLowerCase();

/** Die Fassung, die gerade gilt (höchstens eine) */
export const validRev = (d: Dokument): DokRevision | undefined => d.revisions.find((r) => r.status === 'gueltig');
/** Die Fassung, an der gerade gearbeitet wird (höchstens eine: Entwurf oder in Prüfung) */
export const openRev = (d: Dokument): DokRevision | undefined => d.revisions.find((r) => r.status === 'entwurf' || r.status === 'in_pruefung');
export const revOf = (d: Dokument, rev: number) => d.revisions.find((r) => r.rev === rev);
export const archivedRevs = (d: Dokument) => d.revisions.filter((r) => r.status === 'ersetzt' || r.status === 'zurueckgezogen').sort((a, b) => b.rev - a.rev);
export const latestRev = (d: Dokument) => d.revisions.reduce((m, r) => (r.rev > m.rev ? r : m), d.revisions[0]);

export type DokState = 'gueltig' | 'ueberarbeitung' | 'entwurf' | 'in_pruefung' | 'zurueckgezogen';
/** Zustand des Dokuments im Register */
export function dokState(d: Dokument): DokState {
  const v = validRev(d);
  const o = openRev(d);
  if (v) return o ? 'ueberarbeitung' : 'gueltig';
  if (o) return o.status === 'in_pruefung' ? 'in_pruefung' : 'entwurf';
  return 'zurueckgezogen';
}
export const DOK_STATE_LABEL: Record<DokState, string> = { gueltig: 'Gültig', ueberarbeitung: 'In Überarbeitung', entwurf: 'Entwurf', in_pruefung: 'In Prüfung', zurueckgezogen: 'Zurückgezogen' };

/** Tage bis zur nächsten Überprüfung (negativ = überfällig); null, wenn kein gültiges Dokument oder kein Termin */
export const reviewDays = (d: Dokument): number | null => (validRev(d) && d.nextReview ? daysBetween(todayISO(), d.nextReview) : null);
export const reviewDue = (d: Dokument) => { const n = reviewDays(d); return n !== null && n < 0; };
export const reviewSoon = (d: Dokument) => { const n = reviewDays(d); return n !== null && n >= 0 && n <= 30; };

export const addMonths = (iso: string, months: number) => {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00');
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() !== day) d.setDate(0); // 31.01. + 1 Monat → 28./29.02.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Letzte Änderung am Dokument (Inhalt, Status oder Stammdaten) */
export const lastChange = (d: Dokument) => d.updatedAt || d.createdAt;

export const revLabel = (d: Dokument, r: DokRevision) => (d.kind === 'EXT' && r.extVersion.trim() ? `${r.rev} (Ausgabe ${r.extVersion.trim()})` : String(r.rev));

// ---------- Nummernkreis: Kürzel-Laufnummer, z. B. AA-014 ----------
// Nummernformat je Art aus den Einstellungen (Paket 3e)
export { fmtNr } from './dokKinds';
const fmtNrIn = (s: AppState, kind: DokKind, n: number) => fmtNrDk(kind, n, s);
export function nextNr(s: AppState, kind: DokKind): { nr: string; n: number } {
  let n = (s.counters.dok?.[kind] ?? 0) + 1;
  const taken = new Set(s.dokumente.map((d) => d.nr.toLowerCase()));
  while (taken.has(fmtNrIn(s, kind, n).toLowerCase())) n++;
  return { nr: fmtNrIn(s, kind, n), n };
}
export const nrTaken = (s: AppState, nr: string, exceptId?: string) => s.dokumente.some((d) => d.id !== exceptId && d.nr.trim().toLowerCase() === nr.trim().toLowerCase());

// ---------- Zielgruppe & Lesebestätigung ----------
// Zielgruppe (Dokument.audience): Abteilungs-Kürzel, Funktionen (Text) und Teams als ID der Auswahlliste „Teams“ ('teams:<code>').
// Leer = alle. Zu lesen haben aktive Benutzerkonten (außer „Nur lesen“) und – seit AP 5b – aktive Mitarbeitende aus „Schulungen“
// ohne eigenes Konto; Konto und Mitarbeiter/in werden über die Personalnummer (sonst den Namen) als dieselbe Person erkannt.
// Mitarbeitende ohne Konto bestätigen über die Unterweisung durch Bearbeiter (actD.confirmReadFor, Server: dok_confirm_read_for).
const isTeam = (a: string) => a.startsWith('teams:');
type TS = Pick<AppState, 'picklists'>;
const teamItem = (id: string, s?: Partial<TS>) => itemsIn('teams', s).find((i) => i.id === id);
const teamName = (id: string, s?: Partial<TS>) => teamItem(id, s)?.label ?? id.slice(6);
/** Auswahl für „Wer muss lesen?“: Abteilungen, Teams und die Funktionen der angelegten Personen */
export function audienceOptions(s: AppState): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = allDepartments(s).filter((d) => d.active).map((d) => ({ value: d.code, label: d.name }));
  itemsIn('teams', s).filter((t) => t.active).forEach((t) => out.push({ value: t.id, label: `Team ${t.label}` }));
  const seen = new Set(out.map((o) => o.value.toLowerCase()).concat(out.map((o) => o.label.toLowerCase())));
  [...(s.users ?? []).filter((u) => u.active).map((u) => u.position), ...(s.employees ?? []).filter((e) => e.active).map((e) => e.position)].forEach((pos) => {
    const p = (pos ?? '').trim(); if (p && !seen.has(p.toLowerCase())) { seen.add(p.toLowerCase()); out.push({ value: p, label: p }); }
  });
  return out;
}
export const audienceLabel = (d: Pick<Dokument, 'audience'>, s?: Partial<TS>) =>
  (d.audience.length ? d.audience.map((a) => (isTeam(a) ? `Team ${teamName(a, s)}` : deptLabel(a as Dept))).join(', ') : 'Alle Mitarbeitenden');
const sameText = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
/** Gehört ein/e Mitarbeiter/in zur Zielgruppe? Team (heutiger oder früherer Name) oder Funktion – wie dok_employee_in_audience */
export function employeeInAudience(d: Pick<Dokument, 'audience'>, e: Pick<Employee, 'team' | 'position'>, s?: Partial<TS>): boolean {
  if (!d.audience.length) return true;
  return d.audience.some((a) => {
    if (isTeam(a)) { const t = teamItem(a, s); return !!t && (sameText(t.label, e.team) || (t.formerLabels ?? []).some((x) => sameText(x, e.team))); }
    return sameText(a, e.position);
  });
}
/** Mitarbeiter/in zu einem Benutzerkonto (Personalnummer, sonst gleicher Name) */
export function employeeOfUser(s: Pick<AppState, 'employees'>, u: Pick<User, 'personalNr' | 'firstName' | 'lastName'>): Employee | undefined {
  const list = (s.employees ?? []).filter((e) => e.active);
  const nr = (u.personalNr ?? '').trim();
  return (nr ? list.find((e) => e.personalNr.trim() === nr) : undefined)
    ?? list.find((e) => sameText(e.firstName, u.firstName) && sameText(e.lastName, u.lastName));
}
const inAudience = (s: Partial<AppState>, d: Dokument, u: User) => {
  if (!d.audience.length || (!!u.dept && d.audience.includes(u.dept)) || d.audience.some((a) => sameText(a, u.position))) return true;
  const e = employeeOfUser(s as AppState, u);
  return !!e && employeeInAudience(d, e, s);
};
/** Benutzerkonten, die die gültige Fassung lesen müssen (aktive Konten der Zielgruppe, ohne reine Leser wie externe Auditoren) */
export const readers = (s: AppState, d: Dokument): User[] => (s.users ?? []).filter((u) => u.active && u.level !== 'lesen' && inAudience(s, d, u));
/** Eine Person, die lesen muss: Benutzerkonto (ggf. mit verknüpftem Mitarbeiter-Profil) oder Mitarbeiter/in ohne Konto */
export interface ReaderRow { key: string; name: string; kind: 'konto' | 'mitarbeiter'; team: string; employeeId: string | null; read: DokRead | null }
const readOf = (d: Dokument, rev: number, name: string | null, employeeId: string | null): DokRead | null =>
  d.reads.find((r) => r.rev === rev && ((!!name && !r.employeeId && personKey(r.user) === personKey(name)) || (!!employeeId && r.employeeId === employeeId))) ?? null;
/** Alle Personen der Zielgruppe für die gültige Fassung – mit ihrer Bestätigung (selbst oder unterwiesen) */
export function readerRows(s: AppState, d: Dokument): ReaderRow[] {
  const v = validRev(d);
  if (!v) return [];
  const rows: ReaderRow[] = [];
  const taken = new Set<string>();
  readers(s, d).forEach((u) => {
    const e = employeeOfUser(s, u);
    if (e) taken.add(e.id);
    const name = displayName(u);
    rows.push({ key: 'u' + u.id, name, kind: 'konto', team: e?.team ?? (u.dept ? deptLabel(u.dept) : ''), employeeId: e?.id ?? null, read: readOf(d, v.rev, name, e?.id ?? null) });
  });
  (s.employees ?? []).filter((e) => e.active && !taken.has(e.id) && employeeInAudience(d, e, s)).forEach((e) => {
    const name = `${e.firstName.trim().charAt(0).toUpperCase()}. ${e.lastName.trim()} (${e.team})`;
    rows.push({ key: 'e' + e.id, name, kind: 'mitarbeiter', team: e.team, employeeId: e.id, read: readOf(d, v.rev, null, e.id) });
  });
  return rows.sort((a, b) => a.team.localeCompare(b.team, 'de') || a.name.localeCompare(b.name, 'de'));
}
export const hasRead = (d: Dokument, rev: number, name: string) => d.reads.some((r) => r.rev === rev && (!r.employeeId || r.method === 'tablet') && personKey(r.user) === personKey(name));
export function readStats(s: AppState, d: Dokument) {
  const rows = readerRows(s, d);
  const done = rows.filter((r) => r.read);
  return { total: rows.length, done: done.length, missing: rows.filter((r) => !r.read).map((r) => r.name), rows };
}
/** Muss diese Person die gültige Fassung noch bestätigen? (eine Unterweisung ihres Mitarbeiter-Profils zählt) */
export function mustRead(s: AppState, d: Dokument, name: string): boolean {
  const v = validRev(d);
  if (!v) return false;
  // Tablet (AP 5h): angemeldeter Werker = Mitarbeiter/in; Bestätigung über die Mitarbeiter-ID
  if (s.meEmployeeId) {
    const e = (s.employees ?? []).find((x) => x.id === s.meEmployeeId);
    return !!e && employeeInAudience(d, e, s) && !d.reads.some((r) => r.rev === v.rev && r.employeeId === e.id);
  }
  const u = (s.users ?? []).find((x) => x.active && personKey(displayName(x)) === personKey(name));
  if (!u || u.kind === 'device' || u.level === 'lesen' || !inAudience(s, d, u)) return false;
  return !readOf(d, v.rev, name, employeeOfUser(s, u)?.id ?? null);
}
/** Mitarbeitende, die für die gültige Fassung noch unterwiesen werden können (aktiv, Zielgruppe, ohne Bestätigung) */
export const pendingInstruction = (s: AppState, d: Dokument) => readerRows(s, d).filter((r) => !r.read && r.employeeId);
/** Frist für die Lesebestätigung: 14 Tage nach „gültig ab“ */
export const readDue = (r: DokRevision) => { const d = new Date((r.validFrom ?? todayISO()) + 'T00:00:00'); d.setDate(d.getDate() + 14); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ---------- Freigabe-Prüfung (Poka-Yoke) ----------
/** Arten, bei denen ein geschriebenes Dokument einen Ablauf in Schritten braucht */
export const needsSteps = (k: DokKind) => k === 'AA' || k === 'VA' || k === 'PA';
/** `levels` = Stufen der Pflichtfelder (E2-8); ohne Angabe die Standardstufen = bisheriges Verhalten. Titel und Dokumentart sind Kernfelder und immer Pflicht. */
export function releaseBlockers(d: Dokument, r: DokRevision, levels: Record<string, RequiredLevel> = levelsOf('document')): string[] {
  const b: string[] = [];
  if (d.title.trim().length < 4) b.push('Titel fehlt oder ist zu kurz');
  if (levels.owner !== 'aus' && !d.owner.trim()) b.push('Verantwortliche Person fehlt');
  if (r.rev > 1 && r.changeReason.trim().length < 10) b.push('Änderungsgrund fehlt (mindestens 10 Zeichen: Was wurde geändert und warum?)');
  if (d.kind === 'EXT' && levels.issuer !== 'aus' && !d.issuer.trim()) b.push('Herausgeber des externen Dokuments fehlt');
  // Felder der Fassung, die die Firma „beim Abschließen“ verlangt (Zweck deckt die feste Regel unten ab, ab 10 Zeichen)
  for (const m of missingRequired('document', 'abschliessen', { purpose: r.purpose, scope: r.scope, doc_mode: d.mode }, levels, { tbl: 'document_revisions' })) {
    if (m.field !== 'purpose') b.push(`${m.label} fehlt`);
  }
  if (d.mode === 'datei') {
    if (!r.file) b.push('Es wurde noch keine Datei hochgeladen');
  } else if (d.mode === 'pruefkarte') {
    cardBlockers(r.card).forEach((x) => b.push(x));
  } else if (d.mode === 'anleitung') {
    guideBlockers(r.guide).forEach((x) => b.push(x));
  } else if (d.mode === 'prozess') {
    if (r.purpose.trim().length < 10) b.push('Zweck fehlt (mindestens 10 Zeichen)');
    if (!r.flow) b.push('Der Prozess ist noch nicht modelliert');
    else checkFlow(r.flow).filter((i) => i.level === 'err').forEach((i) => b.push(i.text));
  } else {
    if (r.purpose.trim().length < 10) b.push('Zweck fehlt (mindestens 10 Zeichen)');
    if (needsSteps(d.kind)) {
      if (!r.steps.length) b.push('Der Ablauf hat noch keinen Schritt');
      const noText = r.steps.filter((s) => !s.text.trim()).length;
      const noWho = r.steps.filter((s) => s.text.trim() && !s.who.trim()).length;
      if (noText) b.push(`${noText} Schritt${noText > 1 ? 'e' : ''} ohne Beschreibung`);
      if (noWho) b.push(`${noWho} Schritt${noWho > 1 ? 'e' : ''} ohne ausführende Stelle (Wer?)`);
    } else if (!r.steps.length && r.body.trim().length < 20) b.push('Inhalt fehlt (Text oder Schritte)');
  }
  return b;
}

/** Prüfsumme über alles, was die freigegebene Fassung ausmacht */
/** Inhalt des Siegels ohne Freigabedaten (JSON-Text) – Supabase hängt approvedBy, approvedAt und validFrom an (RPC dok_approve) */
export function revBody(d: Dokument, r: DokRevision): string {
  return JSON.stringify(revContent(d, r));
}
export function revHash(d: Dokument, r: DokRevision, approvedBy: string, approvedAt: string, validFrom: string): string {
  return sha256(JSON.stringify({ ...revContent(d, r), approvedBy, approvedAt, validFrom }));
}
function revContent(d: Dokument, r: DokRevision) {
  return ({
    nr: d.nr, kind: d.kind, title: d.title, rev: r.rev, purpose: r.purpose, scope: r.scope, steps: r.steps.map((s) => [s.text, s.who, s.note]), body: r.body, related: r.related, flow: r.flow ? { roles: r.flow.roles.map((x) => [x.name, x.short]), nodes: r.flow.nodes.map((n) => [n.id, n.kind, n.title, n.text, n.input, n.output, r.flow!.roles.map((x) => n.raci[x.id] ?? '')]), edges: r.flow.edges.map((e) => [e.from, e.to, e.label]) } : null,
    ...(r.card ? { card: cardHashPart(r.card) } : {}),
    // Bildanleitung (AP 5c): nur wenn vorhanden – ältere Siegel bleiben gültig; der Server vergleicht diesen Teil mit der gespeicherten Anleitung
    ...(r.guide ? { guide: guideHashPart(r.guide) } : {}),
    extVersion: r.extVersion, file: r.file ? { name: r.file.name, size: r.file.size, sha256: r.file.sha256 } : null, changeReason: r.changeReason, createdBy: r.createdBy,
  });
}

export const emptyRev = (rev: number, by: string): DokRevision => ({
  rev, status: 'entwurf', createdAt: new Date().toISOString(), createdBy: by, changeReason: '', purpose: '', scope: '', steps: [], body: '', related: '', extVersion: '', file: null, flow: null, card: null, guide: null,
  submittedAt: null, submittedBy: null, approvedAt: null, approvedBy: null, validFrom: null, validUntil: null, hash: '',
});
export const newStep = (text = '', who = '', note = ''): DokStep => ({ id: uid(), text, who, note });

export const fmtSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const fileExt = (name: string) => { const m = /\.([A-Za-z0-9]{1,8})$/.exec(name); return m ? m[1].toLowerCase() : ''; };
/** Dateiname beim Herunterladen: Nummer, Revision und Titel – so bleibt erkennbar, welche Fassung es ist */
export function downloadName(d: Dokument, r: DokRevision): string {
  const clean = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  const ext = r.file ? fileExt(r.file.name) : 'pdf';
  const mark = r.status === 'gueltig' ? '' : r.status === 'ersetzt' || r.status === 'zurueckgezogen' ? '_UNGUELTIG' : '_ENTWURF';
  return `${clean(d.nr)}_Rev${r.rev}${mark}_${clean(d.title) || 'Dokument'}${ext ? '.' + ext : ''}`;
}

// ---------- KI-Helfer (regelbasiert, immer Vorschlag) ----------
export interface DokHint { id: string; title: string; text: string; apply?: { field: 'purpose' | 'scope' | 'related'; value: string } | { steps: DokStep[] } }

const TEMPLATES: { match: RegExp; steps: [string, string, string][] }[] = [
  { match: /wareneingang|anliefer|lieferung/i, steps: [
    ['Lieferschein mit Bestellung vergleichen (Artikel, Menge, Lieferant)', 'Wareneingang', 'Abweichung sofort an den Einkauf melden'],
    ['Verpackung und Ware auf Transportschäden prüfen', 'Wareneingang', 'Schäden fotografieren, auf dem Lieferschein vermerken'],
    ['Wareneingang buchen und Prüfkategorie laut Prüf-Routing feststellen', 'Wareneingang', ''],
    ['Prüfling auf den Prüflagerplatz stellen und Prüfung anfordern', 'Wareneingang', ''],
    ['Prüfung laut Prüfanweisung durchführen und Ergebnis dokumentieren', 'Qualitätssicherung', 'i.O. → freigeben; n.i.O. → sperren und Fehlermeldung anlegen'],
    ['Ware nach Freigabe auf den Lagerplatz umbuchen', 'Wareneingang', ''],
  ] },
  { match: /prüf|mess|kontroll/i, steps: [
    ['Prüfmittel bereitlegen und Kalibrierstatus prüfen', 'Prüfer', 'Prüfmittel mit abgelaufener Kalibrierung nicht verwenden'],
    ['Stichprobe laut Prüfplan entnehmen', 'Prüfer', 'Stichprobenumfang: __'],
    ['Merkmale laut Prüfplan messen bzw. bewerten', 'Prüfer', 'Soll und Toleranz: __'],
    ['Ergebnis im Prüfprotokoll eintragen', 'Prüfer', ''],
    ['Bei Abweichung: Ware sperren, kennzeichnen und Fehlermeldung anlegen', 'Prüfer', ''],
  ] },
  { match: /reklam|beanstand/i, steps: [
    ['Reklamation erfassen (Kunde, Artikel, Lieferdatum, Fehlerbild, Fotos)', 'Vertrieb / Innendienst', ''],
    ['Sofortmaßnahme festlegen und betroffene Ware sperren', 'Qualitätssicherung', 'Rückmeldung an den Kunden innerhalb von __ Stunden'],
    ['Ursache analysieren (5-Warum, Ishikawa) und 8D-Report anlegen', 'Qualitätssicherung', ''],
    ['Abstellmaßnahmen umsetzen und Wirksamkeit prüfen', 'Verantwortliche laut 8D', ''],
    ['8D-Report freigeben und an den Kunden senden', 'QM-Leitung', ''],
  ] },
  { match: /dokument|lenkung|steuerung|aufzeichnung/i, steps: [
    ['Bedarf für ein neues oder geändertes Dokument feststellen', 'Fachabteilung', ''],
    ['Dokument im Bereich „Dokumente“ anlegen bzw. neue Revision mit Änderungsgrund beginnen', 'Ersteller', ''],
    ['Entwurf zur Prüfung einreichen', 'Ersteller', ''],
    ['Inhalt prüfen und freigeben', 'QM-Leitung', 'Vier-Augen-Prinzip'],
    ['Betroffene Mitarbeitende lesen und bestätigen die neue Fassung', 'Zielgruppe', 'Frist: 14 Tage'],
    ['Dokument spätestens alle 12 Monate auf Aktualität überprüfen', 'Verantwortliche Person', ''],
  ] },
];
const GENERIC: [string, string, string][] = [
  ['Arbeitsplatz und Material vorbereiten', '__', 'Benötigte Unterlagen und Hilfsmittel: __'],
  ['Arbeitsschritt durchführen: __', '__', 'Worauf ist besonders zu achten? __'],
  ['Ergebnis prüfen (Selbstprüfung)', '__', 'Prüfmerkmal und Soll: __'],
  ['Abweichung melden und Ware kennzeichnen', '__', 'Fehlermeldung in ALL I CAN anlegen'],
  ['Arbeitsplatz aufräumen, Auftrag rückmelden', '__', ''],
];
const VAGUE = /\b(ggf\.?|gegebenenfalls|bei bedarf|möglichst|zeitnah|regelmäßig|ausreichend|angemessen|sorgfältig|in der regel|etc\.?|usw\.?)\b/i;

/** Gliederung vorschlagen: Zweck, Geltungsbereich und ein Ablauf als Entwurf (Lücken sind mit „__“ markiert) */
export function suggestOutline(d: Dokument, r: DokRevision): DokHint[] {
  const out: DokHint[] = [];
  const t = d.title.trim() || 'diese Tätigkeit';
  if (!r.purpose.trim()) out.push({ id: uid(), title: 'Zweck', text: `Diese ${kindLabel(d.kind)} legt fest, wie „${t}“ einheitlich und nachvollziehbar durchgeführt wird, damit Fehler vermieden und Anforderungen von Kunden und Normen erfüllt werden.`, apply: { field: 'purpose', value: `Diese ${kindLabel(d.kind)} legt fest, wie „${t}“ einheitlich und nachvollziehbar durchgeführt wird, damit Fehler vermieden und Anforderungen von Kunden und Normen erfüllt werden.` } });
  if (!r.scope.trim()) { const v = `Gilt für ${d.audience.length ? audienceLabel(d) : 'alle Mitarbeitenden'}${d.process.trim() ? ` im Prozess ${d.process.trim()}` : ''} am Standort __.`; out.push({ id: uid(), title: 'Geltungsbereich', text: v, apply: { field: 'scope', value: v } }); }
  if (d.mode === 'text' && !r.steps.length) {
    const tpl = TEMPLATES.find((x) => x.match.test(d.title + ' ' + d.process))?.steps ?? GENERIC;
    out.push({ id: uid(), title: `Ablauf in ${tpl.length} Schritten`, text: tpl.map((s, i) => `${i + 1}. ${s[0]} – ${s[1]}`).join('\n'), apply: { steps: tpl.map((s) => newStep(s[0], s[1], s[2])) } });
  }
  if (!r.related.trim()) { const v = 'Fehlermeldung (ALL I CAN, Fehleraufnahme) · Prüf-Routing · mitgeltende Formblätter: __'; out.push({ id: uid(), title: 'Mitgeltende Unterlagen', text: v, apply: { field: 'related', value: v } }); }
  if (!out.length) out.push({ id: uid(), title: 'Nichts zu ergänzen', text: 'Zweck, Geltungsbereich, Ablauf und mitgeltende Unterlagen sind schon ausgefüllt. Nutze „Dokument prüfen“ für Hinweise zur Qualität.' });
  return out;
}

/** Dokument prüfen: Hinweise auf Lücken und unklare Formulierungen – nichts wird automatisch geändert */
export function reviewDoc(s: AppState, d: Dokument, r: DokRevision): DokHint[] {
  const out: DokHint[] = [];
  const add = (title: string, text: string) => out.push({ id: uid(), title, text });
  releaseBlockers(d, r).forEach((b) => add('Vor der Freigabe nötig', b));
  if (d.mode === 'text') {
    if (!r.scope.trim()) add('Geltungsbereich', 'Für wen und wo gilt das Dokument? Ohne Geltungsbereich ist im Audit unklar, wer sich daran halten muss.');
    r.steps.forEach((st, i) => {
      const m = VAGUE.exec(st.text + ' ' + st.note);
      if (m) add(`Schritt ${i + 1}: unklare Formulierung`, `„${m[0]}“ lässt offen, was genau zu tun ist. Besser eine klare Regel: wann, wie oft, welcher Grenzwert.`);
      if (st.text.trim().length > 160) add(`Schritt ${i + 1}: sehr lang`, 'Ein Schritt = eine Tätigkeit. Lange Schritte besser in zwei aufteilen.');
      if (/\bund\b.*\bund\b/i.test(st.text)) add(`Schritt ${i + 1}: mehrere Tätigkeiten`, 'Der Schritt enthält mehrere Tätigkeiten. Getrennte Schritte lassen sich leichter prüfen und schulen.');
    });
    if (needsSteps(d.kind) && r.steps.length && !r.steps.some((st) => /prüf|kontroll|mess|vergleich/i.test(st.text + st.note))) add('Kein Prüfschritt', 'Im Ablauf fehlt eine Prüfung oder Selbstkontrolle. Wo wird festgestellt, ob das Ergebnis passt?');
    if (needsSteps(d.kind) && r.steps.length && !r.steps.some((st) => /abweich|fehler|n\.?\s?i\.?\s?o|sperr|melde/i.test(st.text + st.note))) add('Abweichung nicht geregelt', 'Was passiert, wenn etwas nicht passt? Ein Schritt „Abweichung melden / Ware sperren“ fehlt.');
    if (new Set(r.steps.map((st) => st.who.trim().toLowerCase()).filter(Boolean)).size > 4) add('Viele beteiligte Stellen', 'Mehr als vier Stellen in einem Dokument – eventuell ist eine Verfahrensanweisung mit getrennten Arbeitsanweisungen übersichtlicher.');
    if (!r.related.trim()) add('Mitgeltende Unterlagen', 'Gibt es Formblätter, Prüfpläne oder andere Anweisungen, auf die verwiesen werden sollte?');
  }
  if (!d.audience.length && d.kind === 'AA') add('Zielgruppe', 'Die Arbeitsanweisung gilt für alle. Wenn nur bestimmte Abteilungen betroffen sind, die Zielgruppe einschränken – dann müssen nur diese lesen und bestätigen.');
  const dup = s.dokumente.find((x) => x.id !== d.id && dokState(x) !== 'zurueckgezogen' && x.title.trim().toLowerCase() === d.title.trim().toLowerCase());
  if (dup) add('Möglicher Doppelgänger', `${dup.nr} hat denselben Titel. Zwei gültige Dokumente zum selben Thema widersprechen sich leicht.`);
  if (!out.length) add('Keine Auffälligkeiten', 'Pflichtangaben vollständig, keine unklaren Formulierungen gefunden. Die fachliche Prüfung bleibt bei dir.');
  return out;
}

/** Steuerungs-Check fürs Register: wo die Dokumentensteuerung gerade Aufmerksamkeit braucht */
export function registerCheck(s: AppState): { tone: 'err' | 'warn' | 'ok'; text: string; to?: string }[] {
  const out: { tone: 'err' | 'warn' | 'ok'; text: string; to?: string }[] = [];
  const docs = s.dokumente;
  docs.filter(reviewDue).forEach((d) => out.push({ tone: 'err', text: `${d.nr}: Überprüfung seit ${-(reviewDays(d) ?? 0)} Tagen überfällig`, to: `/dokumente/${d.id}` }));
  docs.filter((d) => openRev(d)?.status === 'in_pruefung').forEach((d) => out.push({ tone: 'warn', text: `${d.nr}: Rev. ${openRev(d)!.rev} wartet auf Freigabe`, to: `/dokumente/${d.id}/entwurf` }));
  docs.filter((d) => { const o = openRev(d); return o?.status === 'entwurf' && daysBetween(o.createdAt.slice(0, 10), todayISO()) > 30; }).forEach((d) => out.push({ tone: 'warn', text: `${d.nr}: Entwurf liegt seit über 30 Tagen`, to: `/dokumente/${d.id}/entwurf` }));
  docs.filter((d) => validRev(d)).forEach((d) => { const v = validRev(d)!; const st = readStats(s, d); if (st.total && st.done < st.total && daysBetween(readDue(v), todayISO()) > 0) out.push({ tone: 'warn', text: `${d.nr}: ${st.total - st.done} von ${st.total} Lesebestätigungen fehlen (Frist abgelaufen)`, to: `/dokumente/${d.id}` }); });
  docs.filter(reviewSoon).forEach((d) => out.push({ tone: 'warn', text: `${d.nr}: Überprüfung in ${reviewDays(d)} Tagen fällig`, to: `/dokumente/${d.id}` }));
  if (!out.length) out.push({ tone: 'ok', text: 'Alle gültigen Dokumente sind aktuell, nichts wartet auf Freigabe.' });
  return out;
}
