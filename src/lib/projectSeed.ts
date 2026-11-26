// Beispielprojekte (fiktiv, Muster Fertigung GmbH): A-Projekt Produktentwicklung (verknüpft mit Design-FMEA EPB-200), A-Projekt Prozess, zwei B-Projekte.
// Wettbewerber und Patente sind ausdrücklich als Demo gekennzeichnet.
import type { AppState, ProjMilestone, ProjReq, ProjTask, Project } from '../types';

const rel = (d: number) => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
const ts = (d: number) => `${rel(d)}T09:00:00.000Z`;
const Y = new Date().getFullYear();
const base = (p: Partial<Project> & Pick<Project, 'id' | 'nr' | 'cls' | 'type' | 'title'>): Project => ({
  customer: '', product: '', reason: '', goal: '', scope: '', outScope: '', kpis: '', sponsor: 'Geschäftsleitung', lead: '', team: '', start: rel(-30), end: rel(90), budget: null, costActual: null,
  status: 'aktiv', phase: 0, gates: [], createdAt: ts(-60), criteria: [], competitors: [], scores: {}, benchSummary: '', sota: [], sotaSummary: '',
  patentSearch: { terms: '', ipc: '', databases: [], from: '', date: '', by: '', conclusion: '', conclusionNote: '' }, patents: [], reqs: [], lh: null, ph: null, milestones: [], tasks: [],
  fmeaProjectId: null, fmeaDocIds: [], lessons: '', closeNote: '', ...p,
});
const ms = (id: string, name: string, due: number, owner: string, gate: number | null, done?: number): ProjMilestone => ({ id, name, due: rel(due), owner, gate, criteria: '', doneAt: done !== undefined ? ts(done) : null });
let tn = 0;
const tk = (id: string, title: string, owner: string, s: number, e: number, progress: number, phase: number, msId: string | null, dep: string[] = [], done?: number): ProjTask => ({ id, nr: `AP-${String(++tn).padStart(3, '0')}`, title, owner, start: rel(s), end: rel(e), progress: done !== undefined ? 100 : progress, dependsOn: dep, milestoneId: msId, phase, doneAt: done !== undefined ? ts(done) : null, note: '' });
let rn = 0;
const rq = (cat: string, kind: ProjReq['kind'], text: string, value: string, acceptance: string, source: string, solution = '', verification = '', fmeaFunctionId: string | null = null): ProjReq => ({ id: `rq${++rn}`, nr: `LH-${String(rn).padStart(3, '0')}`, cat, kind, text, value, acceptance, source, solution, verification, verifyStatus: 'offen', verifyNote: '', fmeaFunctionId });

export function seedProjects(): Project[] {
  tn = 0; rn = 0;
  const L = 'R. Normal (Entwicklung)';
  const a1 = base({
    id: 'pj1', nr: `PJ-${Y}-001`, cls: 'A', type: 'produkt', title: 'Neuer Parkbrems-Aktuator EPB-200', customer: 'Intern – Produktmanagement', product: 'Parkbrems-Aktuator EPB-200',
    reason: 'Der bisherige Aktuator EPB-150 liegt bei Spannkraft und Geräusch hinter dem Wettbewerb; OEM-Kunden fordern zusätzlich eine LIN-Diagnoseschnittstelle. Reklamationen wegen Getriebeverschleiß nach ca. 8 000 Zyklen.',
    goal: 'Serienreifer Parkbrems-Aktuator EPB-200 mit 20 Nm, ≥ 15 000 Zyklen, ≤ 38 dB(A) und LIN-Schnittstelle; Herstellkosten ≤ 52 € je Stück; Serienstart zum Projektende.',
    scope: 'Motor, Getriebe, Wellenanbindung, Steuerung inkl. LIN-Modul, Prüfstand, Erstmuster und Serienfreigabe.', outScope: 'Bremssattel (Zukaufteil), Fahrzeugsteuergerät des OEM, Vertriebsunterlagen.',
    kpis: 'Drehmoment, Zyklenfestigkeit, Geräusch, Herstellkosten, Reklamationsquote Antrieb < 0,3 % im 1. Jahr',
    sponsor: 'Geschäftsleitung', lead: L, team: 'A. Beispiel (QS), P. Modell (Elektronik), M. Muster (Technik), K. Vorlage (Einkauf)', start: rel(-75), end: rel(170), budget: 185000, costActual: 62000,
    phase: 3, gates: [{ phase: 0, passedAt: ts(-72), passedBy: 'Geschäftsleitung', note: 'Projektauftrag unterschrieben' }, { phase: 1, passedAt: ts(-45), passedBy: 'QM-Leitung', note: 'Patentlage: Lösung mit Planetengetriebe weiter verfolgen' }, { phase: 2, passedAt: ts(-30), passedBy: 'QM-Leitung', note: '' }],
    criteria: [{ id: 'k1', name: 'Drehmoment', weight: 5, unit: 'Nm' }, { id: 'k2', name: 'Zyklenfestigkeit', weight: 5, unit: 'Zyklen' }, { id: 'k3', name: 'Geräusch', weight: 3, unit: 'dB(A)' }, { id: 'k4', name: 'Herstellkosten', weight: 4, unit: '€/Stk' }, { id: 'k5', name: 'Montagezeit beim Kunden', weight: 3, unit: 'min' }, { id: 'k6', name: 'LIN-Schnittstelle', weight: 2, unit: '' }],
    competitors: [{ id: 'c0', name: 'Eigenes Produkt (Ist)', product: 'EPB-150', own: true, note: '15 Nm, ca. 8 000 Zyklen, 44 dB(A)' }, { id: 'c1', name: 'Wettbewerber A (Demo)', product: 'Getriebemotor GM-20', own: false, note: 'Messemuster' }, { id: 'c2', name: 'Wettbewerber B (Demo)', product: 'PowerDrive 25', own: false, note: 'Kaufmuster, zerlegt' }, { id: 'c3', name: 'Wettbewerber C (Demo)', product: 'Motion M17', own: false, note: 'Datenblatt' }],
    scores: { 'k1:c0': 2, 'k1:c1': 4, 'k1:c2': 5, 'k1:c3': 3, 'k2:c0': 2, 'k2:c1': 4, 'k2:c2': 4, 'k2:c3': 3, 'k3:c0': 2, 'k3:c1': 4, 'k3:c2': 3, 'k3:c3': 4, 'k4:c0': 4, 'k4:c1': 3, 'k4:c2': 2, 'k4:c3': 4, 'k5:c0': 3, 'k5:c1': 4, 'k5:c2': 3, 'k5:c3': 3, 'k6:c0': 1, 'k6:c1': 4, 'k6:c2': 5, 'k6:c3': 2 },
    benchSummary: 'Größte Lücken bei Spannkraft, Zyklenfestigkeit und LIN. Kostenseitig sind wir gut – das darf mit EPB-200 nicht verloren gehen.',
    sota: [
      { id: 's1', kind: 'Norm / Richtlinie', source: 'ISO 26262 – Funktionale Sicherheit von Straßenfahrzeugen', finding: 'ASIL-Einstufung der Parkbremsfunktion, Sicherheitsanforderungen an Elektronik und Software.', consequence: 'Prüfplan Dauerlauf + Blockierprüfung, Prüfinstitut früh einbinden.', relevance: 3 },
      { id: 's2', kind: 'Norm / Richtlinie', source: 'ISO 16750 – Umgebungsbedingungen für elektrische Ausrüstung im Fahrzeug', finding: 'Temperatur-, Vibrations- und Feuchteprüfungen für den Einbauort am Rad.', consequence: 'Systemprüfung am Bremssattel unter Nennlast.', relevance: 3 },
      { id: 's3', kind: 'Messe / Markt', source: 'Fachmesse Automobilzulieferer, Messebericht Entwicklung', finding: 'Diagnose über LIN ist Standard im oberen Segment.', consequence: 'LIN-Modul von Anfang an vorsehen.', relevance: 2 },
      { id: 's4', kind: 'Intern / Erfahrung', source: '8D-Reports Getriebeverschleiß EPB-150, Design-FMEA', finding: 'Kunststoff-Zahnrad 2. Stufe verschleißt bei Wärme.', consequence: 'Metallzahnrad oder Planetenstufe, Temperatur im Dauerlauf messen.', relevance: 3 },
      { id: 's5', kind: 'Lieferant', source: 'Motorenlieferant – Technologietag', finding: 'BLDC-Motoren mit integrierter Elektronik verfügbar, Kosten +4 €.', consequence: 'Kostenvergleich DC vs. BLDC im Konzept.', relevance: 2 },
    ],
    sotaSummary: 'Stand der Technik ist ein leiser BLDC- oder DC-Antrieb mit Planetengetriebe und LIN-Diagnose. Normative Basis ISO 26262 und ISO 16750.',
    patentSearch: { terms: 'Parkbremse AND Aktuator OR Planetengetriebe AND Spannkraft', ipc: 'B60T 13/74; F16H 1/28', databases: ['DEPATISnet (DPMA)', 'Espacenet (EPA)'], from: '2006-01-01', date: rel(-50), by: 'P. Modell (Elektronik)', conclusion: 'pruefen', conclusionNote: 'Ein Schutzrecht zur Endlagenerkennung genauer prüfen; Planetengetriebe ist Stand der Technik.' },
    patents: [
      { id: 'pt1', number: 'DEMO-DE-0001', title: 'Antrieb mit sensorloser Endlagenerkennung (Demo-Eintrag)', owner: 'Wettbewerber A (Demo)', date: '2019-04-11', status: 'erteilt', risk: 'pruefen', note: 'Unsere Endlagenerkennung über Stromanstieg – Abgrenzung durch Patentanwalt bis Konzept-Gate.', link: '' },
      { id: 'pt2', number: 'DEMO-EP-0002', title: 'Planetengetriebe für Getriebemotoren (Demo-Eintrag)', owner: 'Zulieferer X (Demo)', date: '2005-09-02', status: 'abgelaufen', risk: 'frei', note: 'Abgelaufen – frei nutzbar.', link: '' },
      { id: 'pt3', number: 'DEMO-AT-0003', title: 'Aktuator mit integrierter Spannkraftmessung (Demo-Eintrag)', owner: 'Wettbewerber B (Demo)', date: '2021-02-17', status: 'angemeldet', risk: 'idee', note: 'Andere Steckgeometrie wählen (Umgehungslösung).', link: '' },
    ],
    fmeaProjectId: 'prj2', fmeaDocIds: ['fd3'],
  });
  a1.reqs = [
    rq('Funktion', 'muss', 'Spannkraft auf den Bremskolben übertragen', 'Nennmoment 20 Nm', 'Prüfstandmessung 20 Nm ± 5 % bei 230 V', 'Benchmark', 'Planetengetriebe 2-stufig, Abtriebswelle 42CrMo4', 'Prüfstand Drehmoment, 10 Muster', 'dfn1'),
    rq('Leistung', 'muss', 'Lebensdauer ohne Funktionsausfall', '≥ 15 000 Zyklen', 'Dauerlauf 15 000 Zyklen bei 40 °C ohne Ausfall', '8D / FMEA', 'Metallzahnräder 2. Stufe, Fett Hochtemperatur', 'Dauerlauf Prüfstand, 5 Muster', 'dfn1'),
    rq('Leistung', 'muss', 'Zuspannzeit der Parkbremse', '17 min⁻¹ ± 5 %', 'Messung Drehzahl bei Nennlast', 'Stand der Technik', 'Motorkennlinie und Übersetzung i = 85', 'Drehzahlmessung Prüfstand', 'dfn2'),
    rq('Leistung', 'soll', 'Geräuscharmer Betrieb', '≤ 38 dB(A) in 1 m', 'Schallmessung im Akustikraum', 'Benchmark', 'Schrägverzahnung, Entkopplung Motor', 'Schallmessung extern'),
    rq('Normen / Gesetz', 'muss', 'Erfüllung ISO 26262 (ASIL B)', 'vollständig', 'Prüfbericht akkreditiertes Prüfinstitut', 'Stand der Technik', 'Konstruktion nach Norm, Vorprüfung intern', 'Prüfbericht Prüfinstitut'),
    rq('Normen / Gesetz', 'muss', 'EMV nach OEM-Lastenheft', 'vollständig', 'EU-Konformitätserklärung', 'Stand der Technik', 'LIN-Modul nach OEM-Spezifikation', 'EMV-Prüfbericht, Konformitätserklärung'),
    rq('Schnittstellen', 'soll', 'LIN-Diagnose', 'Fehlerspeicher auslesbar', 'Integrationstest mit Steuerung', 'Benchmark', 'Steckmodul, eigene Geometrie (Patent DEMO-AT-0003 umgehen)', ''),
    rq('Montage / Service', 'soll', 'Montage ohne Spezialwerkzeug', '≤ 5 min je Antrieb', 'Montageversuch mit 3 Monteuren', 'Benchmark', 'Clip-Adapter auf Welle', ''),
    rq('Kosten', 'muss', 'Herstellkosten je Stück', '≤ 52 €', 'Kalkulation bei 10 000 Stk/Jahr', 'Projektauftrag', 'DC-Motor statt BLDC, Gehäuse Druckguss', 'Kalkulation Controlling'),
    rq('Termine', 'muss', 'Serienstart', rel(170), 'Serienfreigabe erteilt', 'Projektauftrag', 'Projektplan mit Meilensteinen', 'Meilenstein Serienfreigabe'),
    rq('Umwelt', 'kann', 'Gehäuse aus Rezyklat', '≥ 30 % Rezyklatanteil', 'Materialdatenblatt', 'Markt'),
  ];
  a1.lh = { by: 'QM-Leitung', at: ts(-30), hash: 'demo-lh-a1', rev: 1 };
  const m = (i: number) => `m1-${i}`;
  a1.milestones = [ms(m(1), 'Projektstart (Kick-off)', -75, L, 0, -74), ms(m(2), 'Analyse abgeschlossen', -45, L, 1, -45), ms(m(3), 'Lastenheft freigegeben', -30, L, 2, -30), ms(m(4), 'Pflichtenheft & Konzept freigegeben', -3, L, 3), ms(m(5), 'Prototyp verifiziert', 60, L, 4), ms(m(6), 'Serienfreigabe', 155, L, 4), ms(m(7), 'Projektabschluss', 170, L, 5)];
  a1.tasks = [
    tk('t1', 'Kick-off, Projektauftrag unterschreiben', L, -75, -73, 100, 0, m(1), [], -73),
    tk('t2', 'Benchmark 3 Wettbewerbsantriebe', 'M. Muster (Technik)', -72, -50, 100, 1, m(2), ['t1'], -50),
    tk('t3', 'Stand der Technik recherchieren', 'P. Modell (Elektronik)', -72, -48, 100, 1, m(2), ['t1'], -48),
    tk('t4', 'Patentrecherche und Bewertung', 'P. Modell (Elektronik)', -70, -46, 100, 1, m(2), ['t1'], -46),
    tk('t5', 'Lastenheft erstellen und abstimmen', L, -45, -31, 100, 2, m(3), ['t2'], -31),
    tk('t6', 'Konzepte DC vs. BLDC bewerten', 'P. Modell (Elektronik)', -30, -12, 100, 3, m(4), ['t5'], -12),
    tk('t7', 'Pflichtenheft erstellen', L, -25, -3, 80, 3, m(4), ['t5']),
    tk('t8', 'Design-FMEA durchführen', 'A. Beispiel (QS)', -25, -5, 70, 3, m(4), ['t5']),
    tk('t9', 'Patent DEMO-DE-0001 durch Patentanwalt abgrenzen', 'K. Vorlage (Einkauf)', -20, 4, 40, 3, m(4), []),
    tk('t10', 'Konstruktion Getriebe und Gehäuse', 'M. Muster (Technik)', -5, 35, 15, 4, m(5), ['t6']),
    tk('t11', 'Prototypen bauen (10 Stk.)', 'M. Muster (Technik)', 30, 50, 0, 4, m(5), ['t10']),
    tk('t12', 'Verifizierung: Dauerlauf, Drehmoment, Geräusch, EMV', 'A. Beispiel (QS)', 45, 110, 0, 4, m(6), ['t11']),
    tk('t13', 'Erstmusterprüfung und Serienfreigabe', 'A. Beispiel (QS)', 120, 155, 0, 4, m(6), ['t12']),
    tk('t14', 'Übergabe an Serie, Lessons Learned', L, 155, 170, 0, 5, m(7), ['t13']),
  ];

  const a2 = base({
    id: 'pj2', nr: `PJ-${Y}-002`, cls: 'A', type: 'prozess', title: 'Chromfreie Vorbehandlung Pulverbeschichtung', customer: 'Intern – Produktion', product: 'Vorbehandlungsanlage Beschichtung',
    reason: 'Die bestehende Vorbehandlung erreicht das Ende der Nutzungsdauer; Farbtonschwankungen und Haftungsprobleme (Shopfloor-Punkte, Reklamationen RAL 7016).',
    goal: 'Neue chromfreie Vorbehandlung mit stabiler Haftung (Gitterschnitt Gt 0–1), Durchsatz +15 %, Inbetriebnahme in der Sommerpause.',
    scope: 'Anlagenkonzept, Lieferantenauswahl, Umbau, Inbetriebnahme, Prozessfreigabe.', outScope: 'Pulverkabine und Ofen.', sponsor: 'Geschäftsleitung', lead: 'L. Test (Beschichtung)', team: 'F. Normal (Instandhaltung), A. Beispiel (QS), K. Vorlage (Einkauf)',
    start: rel(-20), end: rel(240), budget: 420000, costActual: 8000, phase: 1, gates: [{ phase: 0, passedAt: ts(-18), passedBy: 'Geschäftsleitung', note: '' }],
    criteria: [{ id: 'q1', name: 'Taktzeit / Ausbringung', weight: 5, unit: 'm/min' }, { id: 'q2', name: 'Qualität (Haftung, Korrosion)', weight: 5, unit: '' }, { id: 'q3', name: 'Investition', weight: 4, unit: 'T€' }, { id: 'q4', name: 'Energieverbrauch', weight: 3, unit: 'kWh' }, { id: 'q5', name: 'Wartungsaufwand', weight: 3, unit: 'h/Monat' }],
    competitors: [{ id: 'v0', name: 'Bestehende Anlage (Ist)', product: 'Chromatierung 2004', own: true, note: '' }, { id: 'v1', name: 'Anbieter A (Demo)', product: 'Nanokeramik-Linie', own: false, note: 'Referenzbesuch geplant' }, { id: 'v2', name: 'Anbieter B (Demo)', product: 'Zr-Ti-Konversion', own: false, note: '' }],
    scores: { 'q1:v0': 3, 'q1:v1': 4, 'q1:v2': 4, 'q2:v0': 3, 'q2:v1': 4, 'q3:v0': 5, 'q3:v1': 2, 'q3:v2': 3 },
    sota: [{ id: 's21', kind: 'Lieferant', source: 'Angebote Anbieter A und B', finding: 'Beide Verfahren chromfrei, unterschiedliche Badführung.', consequence: 'Referenzbesuche einplanen.', relevance: 3 }, { id: 's22', kind: 'Intern / Erfahrung', source: 'Shopfloor OP Farbtonabweichung, Reklamationen RAL 7016', finding: 'Vorbehandlung beeinflusst Farbton und Haftung.', consequence: 'Abnahmekriterium Farbton ΔE aufnehmen.', relevance: 3 }],
  });
  a2.milestones = [ms('m2-1', 'Projektstart', -20, 'L. Test (Beschichtung)', 0, -18), ms('m2-2', 'Analyse & Anbieterauswahl', 25, 'L. Test (Beschichtung)', 1), ms('m2-3', 'Lastenheft freigegeben', 45, 'L. Test (Beschichtung)', 2), ms('m2-4', 'Inbetriebnahme', 220, 'F. Normal (Instandhaltung)', 4)];
  a2.tasks = [tk('t21', 'Referenzbesuch Anbieter A', 'L. Test (Beschichtung)', -5, 10, 30, 1, 'm2-2'), tk('t22', 'Referenzbesuch Anbieter B', 'L. Test (Beschichtung)', 5, 20, 0, 1, 'm2-2'), tk('t23', 'Benchmark vervollständigen', 'A. Beispiel (QS)', 0, 25, 20, 1, 'm2-2'), tk('t24', 'Patent-/Schutzrechtslage Verfahren prüfen', 'K. Vorlage (Einkauf)', 0, 20, 0, 1, 'm2-2')];

  const b1 = base({
    id: 'pj3', nr: `PJ-${Y}-003`, cls: 'B', type: 'prozess', title: 'Rüstzeit Stanzpresse P3 halbieren (SMED)', product: 'Stanzpresse P3',
    reason: 'Häufige Werkzeugwechsel und Stempelbrüche (Shopfloor OP-002/OP-007) – Rüstzeit derzeit ca. 45 min.', goal: 'Rüstzeit an Presse P3 von 45 auf ≤ 20 min senken, gemessen über 10 Rüstvorgänge.',
    lead: 'R. Fiktiv (Stanzerei)', team: 'F. Normal (Instandhaltung), M. Muster (Technik)', start: rel(-25), end: rel(35), budget: 12000, costActual: 5200, phase: 2,
    gates: [{ phase: 0, passedAt: ts(-24), passedBy: 'Bearbeiter', note: '' }, { phase: 1, passedAt: ts(-18), passedBy: 'Bearbeiter', note: '' }],
  });
  b1.milestones = [ms('m3-1', 'Aktionsplan steht', -18, 'R. Fiktiv (Stanzerei)', 1, -18), ms('m3-2', 'Maßnahmen umgesetzt', 20, 'R. Fiktiv (Stanzerei)', 2), ms('m3-3', 'Wirksamkeit bestätigt (10 Rüstvorgänge)', 35, 'R. Fiktiv (Stanzerei)', 3)];
  b1.tasks = [
    tk('t31', 'Rüstvorgang filmen und in intern/extern aufteilen', 'R. Fiktiv (Stanzerei)', -24, -18, 100, 1, 'm3-1', [], -18),
    tk('t32', 'Werkzeugwagen mit fester Ablage bauen', 'F. Normal (Instandhaltung)', -17, -4, 70, 2, 'm3-2', ['t31']),
    tk('t33', 'Schnellspannsystem für Oberwerkzeug beschaffen', 'K. Vorlage (Einkauf)', -17, 5, 50, 2, 'm3-2', ['t31']),
    tk('t34', 'Rüst-Standard (Checkliste) erstellen und schulen', 'R. Fiktiv (Stanzerei)', -5, 15, 10, 2, 'm3-2', []),
    tk('t35', '10 Rüstvorgänge messen, Standard festschreiben', 'R. Fiktiv (Stanzerei)', 20, 35, 0, 3, 'm3-3', ['t33', 't34']),
  ];

  const b2 = base({
    id: 'pj4', nr: `PJ-${Y}-004`, cls: 'B', type: 'organisation', title: 'Charge auf Versandetikett (aus Audit-Feststellung)', product: 'Versandetikett',
    reason: 'Audit-Feststellung 8.5.2: Charge nicht rückverfolgbar.', goal: 'Jedes Versandetikett trägt Materialcharge und Auftrag; Rückverfolgung in < 5 min.', lead: 'D. Demo (Versand)', team: 'J. Entwurf (Logistik), IT',
    start: rel(-200), end: rel(-150), budget: 3000, costActual: 2400, phase: 3, status: 'abgeschlossen', createdAt: ts(-205),
    gates: [0, 1, 2, 3].map((g) => ({ phase: g, passedAt: ts(-200 + g * 15), passedBy: 'Bearbeiter', note: '' })),
    lessons: 'Feld-Änderungen am Etikett brauchen IT-Vorlauf von 2 Wochen; Test mit Echtdaten vor Umstellung hat Fehler im Barcode früh gezeigt.', closeNote: 'Ziel erreicht – Rückverfolgung 5 Lieferungen in je < 3 min.',
  });
  b2.milestones = [ms('m4-1', 'Etikett-Layout freigegeben', -185, 'D. Demo (Versand)', 1, -186), ms('m4-2', 'Umstellung live', -160, 'D. Demo (Versand)', 2, -161)];
  b2.tasks = [tk('t41', 'Etikett-Layout um Chargenfeld erweitern', 'J. Entwurf (Logistik)', -198, -186, 100, 1, 'm4-1', [], -186), tk('t42', 'ERP-Feld Charge an Druck übergeben', 'J. Entwurf (Logistik)', -185, -165, 100, 2, 'm4-2', ['t41'], -165), tk('t43', 'Rückverfolgung testen (5 Lieferungen)', 'D. Demo (Versand)', -164, -152, 100, 3, 'm4-2', ['t42'], -152)];

  return [a1, a2, b1, b2];
}

export function withProjects(s: AppState): AppState {
  if (Array.isArray(s.projects)) return s;
  return { ...s, projects: seedProjects(), counters: { ...s.counters, projekt: s.counters.projekt ?? 4 } };
}
