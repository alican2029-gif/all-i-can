// Beispieldaten Schulungen & Qualifikationen – fiktive Personen, Telefonnummern als Platzhalter, Mailadressen @example.com.
// Alles relativ zu heute, damit Grün/Gelb/Rot, Onboarding-Rückstände, Engpässe und ein Termin „morgen“ sofort sichtbar sind.
import type { AppState, Employee, Skill, TrainingRecord, TrainingSession } from '../types';
import { addMonths } from './dokLogic';
import { addDays } from './util';

const NOW = () => new Date().toISOString();
const d = (n: number) => addDays(n);

const SK: [string, string, Skill['category'], number, string[], Skill['onboardingDay'], number, string, string][] = [
  // id, Name, Kategorie, Monate (0 = einmalig), Pflicht-Teams, Onboarding-Tag, Mindestanzahl je Team, Arbeitsplatz, Beschreibung
  ['sk-saege3', 'Säge 3 (Kappsäge Profile)', 'maschine', 0, ['Zuschnitt'], 60, 2, 'Säge 3', 'Rüsten, Anschlag einstellen, Sägeblattwechsel, Schutzhaube prüfen.'],
  ['sk-saege4', 'Säge 4 (Doppelgehrung)', 'maschine', 0, ['Zuschnitt'], null, 2, 'Säge 4', 'Gehrungswinkel einstellen, Programmwahl, Spannzangen.'],
  ['sk-bieg', 'Biegestation', 'maschine', 0, ['Montage'], 60, 2, 'Biegestation 1', 'Rollen einstellen, Biegewinkel prüfen (Prüfkarte PA-001).'],
  ['sk-mont', 'Endmontage Getriebe', 'maschine', 0, ['Montage'], 90, 2, 'Endmontage Getriebe', 'Montagefolge, Schraubenanzug, Funktionstest.'],
  ['sk-verp', 'Verpacken & Kennzeichnen', 'maschine', 0, ['Verpackung'], 30, 2, 'Packplatz 1', 'Verpackungsvorschrift, Etiketten, Lieferpapiere.'],
  ['sk-erp', 'ERP: Rückmeldung & Umbuchung', 'tool', 0, ['Zuschnitt', 'Montage', 'Verpackung', 'QS'], 30, 0, '', 'Auftrag rückmelden, Ausschuss buchen, Umbuchung auf Sperrlager.'],
  ['sk-asi', 'Arbeitssicherheit – jährliche Unterweisung', 'sicherheit', 12, ['*'], 30, 0, '', 'Gefahren am Arbeitsplatz, PSA, Verhalten im Notfall.'],
  ['sk-stapler', 'Flurförderzeuge (Stapler) – Unterweisung', 'sicherheit', 12, ['Verpackung'], null, 2, '', 'Jährliche Unterweisung, nur mit gültigem Fahrausweis.'],
  ['sk-brand', 'Brandschutzhelfer', 'sicherheit', 36, [], null, 0, '', 'Löschübung, Räumung – benannte Personen je Bereich.'],
  ['sk-fehl', 'Fehleraufnahme in ALL I CAN', 'qm', 0, ['*'], 30, 0, '', 'Fehler melden mit Foto, Sofort-Sperre, Fehlerart wählen.'],
  ['sk-pk', 'Prüfkarte lesen & Prüfung erfassen', 'qm', 0, ['Zuschnitt', 'Montage'], 30, 0, '', 'Sollwert, Toleranz, Intervall, Reaktion bei n.i.O.'],
  ['sk-mess', 'Messmittel-Handhabung', 'qm', 24, ['Zuschnitt', 'Montage', 'QS'], 60, 0, '', 'Messschieber, Winkelmesser, Nullstellen, Pflege, Prüfmittel-Status.'],
  ['sk-8d', '8D-Report & 5-Warum', 'qm', 0, ['QS'], 90, 2, '', 'Problemlösung im Team, D1–D8, Wirksamkeitsprüfung.'],
];

// Mitarbeitende: Vorname, Nachname, Pers.-Nr., Team, Funktion, Eintritt (Datum oder Tage zurück), Telefon-Platzhalter, SMS-Einwilligung, E-Mail
const EM: [string, string, string, string, string, string | number, boolean, string][] = [
  ['Markus', 'Mustermann', '2101', 'Zuschnitt', 'Schichtleiter', '2016-04-04', true, ''],
  ['Jasmin', 'Normal', '2102', 'Zuschnitt', 'Maschinenbedienerin', '2021-09-01', false, 'jasmin.normal@example.com'],
  ['Florian', 'Schema', '2103', 'Zuschnitt', 'Maschinenbediener', '2018-02-12', true, ''],
  ['Dominik', 'Skizze', '2104', 'Zuschnitt', 'Maschinenbediener (neu)', 20, true, ''],
  ['Stefan', 'Test', '2201', 'Montage', 'Vorarbeiter', '2014-03-03', false, 'stefan.test@example.com'],
  ['Andreas', 'Exempel', '1006', 'Montage', 'Monteur', '2017-05-02', true, ''],
  ['Sarah', 'Rahmen', '2203', 'Montage', 'Monteurin', '2020-10-05', false, ''],
  ['Lukas', 'Neuling', '2204', 'Montage', 'Monteur (neu)', 75, true, 'lukas.neuling@example.com'],
  ['Anna', 'Beispiel', '1002', 'QS', 'QS-Leitung', '2015-01-12', false, 'anna.beispiel@example.com'],
  ['Elena', 'Vorbild', '2302', 'QS', 'Qualitätsprüferin', '2022-06-01', true, 'elena.vorbild@example.com'],
  ['Ahmet', 'Anonym', '2401', 'Verpackung', 'Teamleiter Versand', '2018-08-20', true, ''],
  ['Mario', 'Modul', '2402', 'Verpackung', 'Lagerist', '2019-11-11', false, ''],
  ['Katrin', 'Beleg', '2403', 'Verpackung', 'Verpackerin (neu)', 45, true, ''],
  // Paket 3b: alle in den Beispieldaten verantwortlichen Personen sind Mitarbeitende (eine Quelle für Personenfelder)
  ['Robert', 'Fiktiv', '1007', 'Stanzerei', 'Einrichter Stanzerei', '2016-09-05', true, ''],
  ['Lisa', 'Test', '2501', 'Beschichtung', 'Teamleiterin Beschichtung', '2017-02-13', true, ''],
  ['Paul', 'Platzhalter', '2105', 'Zuschnitt', 'Vorarbeiter Zuschnitt', '2015-06-01', true, ''],
  ['Franz', 'Normal', '2601', 'Instandhaltung', 'Instandhalter', '2013-10-01', false, ''],
  ['Daniel', 'Demo', '2404', 'Verpackung', 'Versand', '2019-03-18', false, ''],
  ['Julia', 'Entwurf', '2405', 'Logistik', 'Logistik', '2020-01-07', false, ''],
  ['Max', 'Muster', '1003', 'Technik', 'Technik / Konstruktion', '2012-04-02', false, ''],
  ['Karin', 'Vorlage', '1004', 'Einkauf', 'Einkauf', '2018-05-14', false, ''],
  ['Markus', 'Probe', '1005', 'Wareneingang', 'Wareneingang', '2019-07-01', false, ''],
  ['Klaus', 'Schablone', '2602', 'Instandhaltung', 'Instandhalter', '2011-03-01', false, ''],
  ['Heinz', 'Prototyp', '2603', 'Instandhaltung', 'Leitung Instandhaltung', '2009-09-01', false, ''],
  ['Martin', 'Exempel', '2502', 'Beschichtung', 'Anlagenführer Beschichtung', '2019-04-15', true, ''],
  ['Georg', 'Generisch', '2001', 'Produktion', 'Produktionsleitung', '2010-01-04', false, ''],
  ['Nina', 'Neutral', '2002', 'Arbeitsvorbereitung', 'Arbeitsvorbereitung', '2016-11-02', false, ''],
  ['Rainer', 'Normal', '2701', 'Entwicklung', 'Entwicklung', '2014-08-01', false, ''],
  ['Peter', 'Modell', '2702', 'Entwicklung', 'Elektronik', '2021-02-01', false, ''],
  ['Claudia', 'Modell', '1001', 'Geschäftsleitung', 'Geschäftsführerin', '2008-01-02', false, ''],
  ['Doris', 'Dummy', '2801', 'Personal', 'Personalleitung', '2012-05-02', false, ''],
];

/** Abweichungen vom Normalfall „alles gültig“: ok = gültig, warn:N = läuft in N Tagen ab, exp:N = seit N Tagen abgelaufen, none = nie geschult, done:N = vor N Tagen geschult */
const DEV: Record<string, Record<string, string>> = {
  '2101': { 'sk-asi': 'warn:12', 'sk-brand': 'ok' },
  '2102': { 'sk-saege4': 'none', 'sk-asi': 'warn:12', 'sk-mess': 'exp:20' },
  '2103': { 'sk-saege4': 'none', 'sk-asi': 'warn:12' },
  '2104': { 'sk-asi': 'done:19', 'sk-fehl': 'done:18', 'sk-erp': 'none', 'sk-pk': 'none', 'sk-saege3': 'none', 'sk-saege4': 'none', 'sk-mess': 'none' },
  '2201': { 'sk-brand': 'ok', 'sk-mess': 'warn:25' },
  '1006': { 'sk-asi': 'exp:9' },
  '2203': { 'sk-mont': 'none' },
  '2204': { 'sk-asi': 'done:74', 'sk-fehl': 'done:73', 'sk-erp': 'done:60', 'sk-pk': 'done:40', 'sk-bieg': 'none', 'sk-mess': 'none', 'sk-mont': 'none' },
  '1002': { 'sk-brand': 'ok' },
  '2302': { 'sk-8d': 'none', 'sk-asi': 'warn:5' },
  '2401': { 'sk-stapler': 'warn:18' },
  '2402': { 'sk-stapler': 'exp:40' },
  '2403': { 'sk-asi': 'done:44', 'sk-fehl': 'done:44', 'sk-erp': 'none', 'sk-verp': 'done:30', 'sk-stapler': 'none' },
};
const TRAINER: Record<string, string> = {
  maschine: 'M. Mustermann (Zuschnitt)', tool: 'K. Vorlage (Einkauf)', sicherheit: 'Sicherheitsfachkraft (extern)', qm: 'A. Beispiel (QS)',
};

export function seedSkills(s: AppState): { employees: Employee[]; skills: Skill[]; records: TrainingRecord[]; sessions: TrainingSession[] } {
  const wp = (name: string) => (s.workplaces ?? []).find((w) => w.name === name)?.id ?? null;
  const skills: Skill[] = SK.map(([id, name, category, intervalMonths, teams, onboardingDay, minQualified, wpName, description]) => ({
    id, name, category, intervalMonths, teams, onboardingDay, minQualified, workplaceId: wpName ? wp(wpName) : null, description, active: true, createdAt: NOW(), createdBy: 'Beispieldaten',
  }));
  const employees: Employee[] = EM.map(([firstName, lastName, personalNr, team, position, start, sms, email], i) => ({
    id: `em-${personalNr}`, firstName, lastName, personalNr, team, position, startDate: typeof start === 'number' ? d(-start) : start,
    phone: `+43 000 00${String(i + 10).padStart(4, '0')}`, email, smsConsent: sms,
    extraSkills: ['2101', '2201', '1002'].includes(personalNr) ? ['sk-brand'] : [], exemptSkills: personalNr === '2402' ? [] : [],
    active: true, leftAt: null, createdAt: NOW(), createdBy: 'Beispieldaten',
  }));
  const records: TrainingRecord[] = [];
  let n = 0;
  const rec = (e: Employee, k: Skill, trainedAt: string, trainer: string): TrainingRecord => ({
    id: `tr-${++n}`, employeeId: e.id, skillId: k.id, status: 'geschult', trainedAt, trainer: k.category === 'maschine' && e.team === 'Montage' ? 'S. Test (Montage)' : k.category === 'maschine' && e.team === 'Verpackung' ? 'A. Anonym (Verpackung)' : trainer,
    validUntil: k.intervalMonths ? addMonths(trainedAt, k.intervalMonths) : null, sessionId: null, effective: true, note: '', createdAt: NOW(), createdBy: 'Beispieldaten',
  });
  for (const e of employees) {
    const dev = DEV[e.personalNr] ?? {};
    const isNew = e.startDate > d(-120);
    for (const k of skills) {
      const required = !e.exemptSkills.includes(k.id) && (e.extraSkills.includes(k.id) || k.teams.includes('*') || k.teams.includes(e.team));
      const mode = dev[k.id] ?? (required && !isNew ? 'ok' : 'none');
      if (mode === 'none') continue;
      const [m, v] = mode.split(':'); const x = Number(v ?? 0);
      let at: string;
      if (m === 'done') at = d(-x);
      else if (m === 'warn' && k.intervalMonths) at = addMonths(d(x), -k.intervalMonths);
      else if (m === 'exp' && k.intervalMonths) at = addMonths(d(-x), -k.intervalMonths);
      else at = k.intervalMonths ? d(-(60 + ((e.personalNr.charCodeAt(3) * 37 + k.id.length * 11) % 200))) : e.startDate > '2020-01-01' ? addDays(45, new Date(e.startDate + 'T12:00:00')) : d(-(900 + (k.id.length * 53) % 900));
      records.push(rec(e, k, at, TRAINER[k.category]));
      // Historie: bei jährlichen Schulungen auch das Jahr davor
      if (k.intervalMonths === 12 && !isNew && m !== 'done') records.push(rec(e, k, addMonths(at, -12), TRAINER[k.category]));
    }
  }
  const asiDue = employees.filter((e) => ['2101', '2102', '2103'].includes(e.personalNr)).map((e) => e.id);
  const sessions: TrainingSession[] = [
    { id: 'ts-asi', skillId: 'sk-asi', date: d(1), time: '07:30', durationMin: 60, location: 'Schulungsraum Halle 1', trainer: 'Sicherheitsfachkraft (extern)', participants: asiDue, status: 'geplant', note: 'Bitte PSA mitbringen.', createdAt: NOW(), createdBy: 'Beispieldaten', doneAt: null },
    { id: 'ts-mess', skillId: 'sk-mess', date: d(9), time: '13:00', durationMin: 90, location: 'Messraum QS', trainer: 'A. Beispiel (QS)', participants: ['em-2102', 'em-2204'], status: 'geplant', note: '', createdAt: NOW(), createdBy: 'Beispieldaten', doneAt: null },
  ];
  return { employees, skills, records, sessions };
}

export function withSkills(s: AppState): AppState {
  if (s.skillsSeeded) return { ...s, employees: s.employees ?? [], skills: s.skills ?? [], trainingRecords: s.trainingRecords ?? [], trainingSessions: s.trainingSessions ?? [] };
  const x = seedSkills(s);
  return { ...s, skillsSeeded: true, employees: [...x.employees, ...(s.employees ?? [])], skills: [...x.skills, ...(s.skills ?? [])], trainingRecords: [...x.records, ...(s.trainingRecords ?? [])], trainingSessions: [...x.sessions, ...(s.trainingSessions ?? [])] };
}
