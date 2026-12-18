import type { AppState, FmeaBlock, FmeaDoc, FmeaFunction, FmeaNode, FmeaRow, FmeaType } from '../types';
import { RULE_CURRENT, SEED_BLOCKS } from './fmeaLogic';
import { uid, uuid } from './util';

export const emptyScope = (): FmeaDoc['scope'] => ({ goal: '', inScope: '', outScope: '', sources: [], lessons: '', customer: '', product: '', start: '', end: '', sourceReportIds: [] });

export function newDoc(p: { nr: string; projectId: string; type: FmeaType; title: string; kind?: FmeaDoc['kind']; parentId?: string | null }): FmeaDoc {
  const now = new Date().toISOString();
  return {
    id: uuid(), nr: p.nr, projectId: p.projectId, type: p.type, kind: p.kind ?? 'standard', parentId: p.parentId ?? null, title: p.title,
    status: 'in_arbeit', rev: 1, createdAt: now, updatedAt: now, scope: { ...emptyScope(), ruleVersion: RULE_CURRENT }, team: [], nodes: [], functions: [], meetings: [],
    review: {}, questions: {}, summary: '', conclusion: '', residualAccepted: false, versions: [], pendingConfirms: [],
  };
}

export const rowDefaults = (docId: string): Partial<FmeaRow> => ({
  docId, nodeId: null, functionId: null, failureMode: '', effectOwn: '', effectCustomer: '', effectUser: '', causeElement: '', prevention: '', special: '',
  actionStatus: 'offen', doneDate: '', evidence: '', b2: null, a2: null, e2: null, justification: '', rev: 1, baseRowId: null, baseRev: null, blockId: null,
});

const pad = (n: number) => String(n).padStart(3, '0');
const iso = (d: number) => new Date(Date.now() - d * 86400000).toISOString();

/** Ergänzt fehlende FMEA-Strukturen (ältere Speicherstände) und legt realistische Beispiel-Ordner an. */
export function withFmea(s: AppState): AppState {
  const hasDocs = Array.isArray(s.fmeaDocs) && s.fmeaDocs.length > 0;
  const blocks: FmeaBlock[] = s.fmeaBlocks?.length ? s.fmeaBlocks : SEED_BLOCKS.map((b, i) => ({ ...b, id: `blk${i + 1}`, uses: i < 3 ? 2 + i : 1 }));
  if (hasDocs) {
    const ids = new Set(s.fmeaDocs.map((d) => d.id));
    const inbox = s.fmeaDocs[0];
    return {
      ...s, fmeaBlocks: blocks, fmeaProjects: s.fmeaProjects ?? [],
      fmea: s.fmea.map((r) => ({ ...rowDefaults(inbox.id), ...r, docId: r.docId && ids.has(r.docId) ? r.docId : inbox.id } as FmeaRow)),
    };
  }

  // Ohne Beispiel-Zeilen nichts anlegen: Speicherstände einer Firma mit Datenbank haben leere Listen – das Anlegen
  // brach dort ab, der gespeicherte Stand samt Geräte-Einstellungen ging bei jedem Neuladen verloren.
  if (!s.fmea?.length) return { ...s, fmea: [], fmeaBlocks: s.fmeaBlocks ?? [], fmeaDocs: s.fmeaDocs ?? [], fmeaProjects: s.fmeaProjects ?? [] };

  const P1 = 'prj1', P2 = 'prj2';
  const projects = [
    { id: P1, nr: 'PRJ-2026-001', name: 'Getriebegehäuse-Fertigung Werk Nord', customer: 'Intern – Fertigung', product: 'Getriebegehäuse GG-200', description: 'Prozess-FMEAs der Getriebegehäuse-Fertigung inkl. Familien- und Variantenstruktur.', createdAt: iso(60) },
    { id: P2, nr: 'PRJ-2026-002', name: 'Neuer Parkbrems-Aktuator EPB-200', customer: 'Intern – Entwicklung', product: 'Elektrischer Aktuator für die Parkbremse', description: 'Design-FMEA der Neuentwicklung (Systemebene bis Komponente).', createdAt: iso(20) },
  ];

  const team = (names: [string, string, 'moderator' | 'projektleiter' | 'experte' | 'gast'][]) => names.map(([name, fn, role]) => ({ id: uid(), name, fn, role }));
  const mk = (id: string, nr: string, projectId: string, type: FmeaType, title: string, kind: FmeaDoc['kind'], parentId: string | null): FmeaDoc => ({ ...newDoc({ nr, projectId, type, title, kind, parentId }), id });

  // ---- F1: Familien-FMEA (Basis) ----
  const f1 = mk('fd1', 'FMEA-2026-001', P1, 'pfmea', 'Familien-FMEA Getriebegehäuse-Fertigung (Basis)', 'familie', null);
  f1.status = 'in_pruefung'; f1.createdAt = iso(45);
  f1.scope = {
    ...emptyScope(), goal: 'Vorbeugende Absicherung der gesamten Getriebegehäuse-Fertigung (Guss-Bearbeitung bis Versand) für alle Gehäusetypen als gemeinsame Basis.',
    inScope: 'Zuschnitt, Stanzen, Pulverbeschichtung, Wareneingang, Endkontrolle, Verpackung.', outScope: 'Montage beim Kunden, Antriebstechnik (eigene Design-FMEA).',
    sources: ['Prozessflussdiagramm', 'Qualitätshistorie (Reklamationen, Ausschuss, 8D)', 'Kundenspezifische Anforderungen'], lessons: 'Lessons Learned aus 8D-2026-001 (Kratzer Sichtfläche) und 8D-2026-002 (Lochbild).',
    customer: 'Interne Kunden / OEM', product: 'Getriebegehäuse GG-200', start: iso(45).slice(0, 10), end: iso(-30).slice(0, 10), sourceReportIds: ['r1', 'r2'],
  };
  f1.team = team([['A. Beispiel', 'QM (Moderation)', 'moderator'], ['M. Muster', 'Produktionsleitung', 'projektleiter'], ['M. Exempel', 'Beschichtung', 'experte'], ['L. Test', 'Logistik / Versand', 'experte'], ['K. Kopie', 'Instandhaltung', 'experte']]);
  const n = (id: string, parent: string | null, name: string, kind: string): FmeaNode => ({ id, parentId: parent, name, kind });
  f1.nodes = [
    n('n0', null, 'Getriebegehäuse-Fertigung', 'Prozess (Prozesselement)'),
    n('n1', 'n0', 'Ablegen am Ablagetisch (Zuschnitt)', 'Prozessschritt'), n('n2', 'n0', 'Stanzen Lochbild C1', 'Prozessschritt'),
    n('n3', 'n0', 'Trocknen / Einbrennen Pulverbeschichtung', 'Prozessschritt'), n('n4', 'n0', 'Wareneingang Coil / Profile', 'Prozessschritt'),
    n('n5', 'n0', 'Endkontrolle Maßprüfung', 'Prozessschritt'), n('n6', 'n0', 'Verpacken und Versand', 'Prozessschritt'),
    n('n2a', 'n2', 'Stanzwerkzeug (Maschine)', 'Ursachenelement (4M)'),
  ];
  const fn = (id: string, nodeId: string, text: string, requirement: string): FmeaFunction => ({ id, nodeId, text, requirement });
  f1.functions = [
    fn('fn1', 'n1', 'Zuschnitt kratzerfrei ablegen', 'Sichtfläche ohne Kratzer (Prüflicht)'), fn('fn2', 'n2', 'Lochbild stanzen', 'Lochabstand ±0,2 mm, gratfrei'),
    fn('fn3', 'n3', 'Pulverlack einbrennen', 'Objekttemperatur 180 °C ±5 °C, 12 min'), fn('fn4', 'n4', 'Lieferung auf Materialgüte prüfen', 'Prüfzeugnis 3.1, Werkstoff laut Bestellung'),
    fn('fn5', 'n5', 'Maße gemäß Prüfplan prüfen', 'Alle Prüfmerkmale, Messmittel kalibriert'), fn('fn6', 'n6', 'Ware transportsicher verpacken', 'Schutzfolie und Zwischenlagen laut VA-31'),
    fn('fn2a', 'n2a', 'Schneidwerkzeug führt Stempel spielfrei', 'Führungsspiel ≤ 0,05 mm'),
  ];
  f1.review = { '1.1': { score: 4, note: 'Team interdisziplinär, Moderation durch QM' }, '1.2': { score: 4, note: '' }, '2.1': { score: 5, note: 'Prozessflussdiagramm hinterlegt' }, '4.1': { score: 3, note: 'Folgen für Endnutzer teils ergänzen' } };
  f1.summary = 'Die Familien-FMEA deckt die komplette Getriebegehäuse-Fertigung ab. Höchste Prioritäten: Stanzen (Verschleiß Führungsleiste) und Pulverbeschichtung (Ofenverweilzeit).';
  f1.conclusion = 'Nach Umsetzung der Maßnahmen (Wartungsplan nach Hubzahl, Ofenprofil nach Taktänderung) ist das Restrisiko vertretbar. Wareneingang (B = 9) ist durch das Prüfzeugnis 3.1 und Härtestichproben abgesichert.';
  f1.rev = 1;

  // ---- F2: Variante aus Familie ----
  const f2 = mk('fd2', 'FMEA-2026-002', P1, 'pfmea', 'Variante Getriebegehäuse GG-210 (aus Familie)', 'variante', 'fd1');
  f2.createdAt = iso(10);
  f2.scope = { ...emptyScope(), goal: 'Variante der Familien-FMEA für Getriebegehäuse GG-210 (längere Ausführung, geändertes Lochbild).', inScope: 'Stanzen, Beschichtung, Zuschnitt (variantenspezifisch).', customer: 'OEM', product: 'Getriebegehäuse GG-210', start: iso(10).slice(0, 10), end: iso(-20).slice(0, 10), sourceReportIds: [] };
  f2.team = team([['A. Beispiel', 'QM (Moderation)', 'moderator'], ['M. Muster', 'Produktionsleitung', 'projektleiter']]);
  f2.nodes = f1.nodes.filter((x) => ['n0', 'n1', 'n2', 'n3'].includes(x.id)).map((x) => ({ ...x, id: 'v' + x.id, parentId: x.parentId ? 'v' + x.parentId : null }));
  f2.functions = f1.functions.filter((x) => ['n1', 'n2', 'n3'].includes(x.nodeId)).map((x) => ({ ...x, id: 'v' + x.id, nodeId: 'v' + x.nodeId }));

  // ---- F3: Design-FMEA ----
  const f3 = mk('fd3', 'FMEA-2026-003', P2, 'dfmea', 'Design-FMEA Parkbrems-Aktuator EPB-200', 'standard', null);
  f3.createdAt = iso(18);
  f3.scope = { ...emptyScope(), goal: 'Absicherung der Neuentwicklung Parkbrems-Aktuator EPB-200 (Funktion, Zuverlässigkeit, Herstellbarkeit).', inScope: 'Motor, Getriebe, Wellenanbindung, Steuerung.', outScope: 'Bremssattel (Zukaufteil), Fahrzeugsteuergerät des OEM.', sources: ['Pflichtenheft / Spezifikation', 'Zeichnung / Stückliste', 'Gefahrenanalysen / Risikobeurteilungen'], customer: 'OEM, Endnutzer', product: 'Parkbrems-Aktuator EPB-200', start: iso(18).slice(0, 10), end: iso(-60).slice(0, 10), sourceReportIds: [] };
  f3.team = team([['R. Normal', 'Entwicklung (Projektleiter)', 'projektleiter'], ['A. Beispiel', 'QM (Moderation)', 'moderator'], ['P. Modell', 'Elektronik', 'experte']]);
  f3.nodes = [n('d0', null, 'Parkbrems-Aktuator EPB-200', 'System'), n('d1', 'd0', 'Getriebe', 'Subsystem / Baugruppe'), n('d2', 'd0', 'Elektromotor', 'Subsystem / Baugruppe'), n('d3', 'd1', 'Abtriebswelle', 'Komponente / Bauteil')];
  f3.functions = [fn('dfn1', 'd3', 'Spannkraft auf den Bremskolben übertragen', 'Nennmoment 20 Nm, 15 000 Zyklen'), fn('dfn2', 'd2', 'Elektrische Energie in Drehbewegung wandeln', 'Drehzahl 17 min⁻¹ ±5 %')];

  const docs = [f1, f2, f3];

  // ---- Zeilen den Dokumenten zuordnen ----
  const modes = ['Zuschnitt wird zerkratzt', 'Lochbild außerhalb Toleranz', 'Blasen / Kocher in der Beschichtung', 'Falsche Materialgüte freigegeben', 'Fehlerhaftes Teil als i.O. freigegeben', 'Transportschaden'];
  const prev = ['Kunststoffauflage und Reinigungsplan RP-07', 'Wartungsplan Stanzwerkzeug (Standzeit)', 'Taktzeit-Freigabeprozess', 'Chargenkennzeichnung, Wareneingangs-Checkliste', 'Kalibrierplan', 'Verpackungsanweisung VA-31'];
  const els = ['Methode', 'Maschine', 'Methode', 'Methode', 'Messung', 'Methode'];
  const nodeOf = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6'];
  const fnOf = ['fn1', 'fn2', 'fn3', 'fn4', 'fn5', 'fn6'];
  const base: FmeaRow[] = s.fmea.map((r, i) => ({
    ...rowDefaults('fd1'), ...r, docId: 'fd1', nodeId: nodeOf[i] ?? null, functionId: fnOf[i] ?? null, failureMode: modes[i] ?? '', prevention: prev[i] ?? '', causeElement: els[i] ?? '',
    effectOwn: i === 1 ? 'Ausschuss ganzes Los, Sortieraufwand' : i === 2 ? 'Nacharbeit, Ausschuss' : '', effectCustomer: r.effect, effectUser: '', rev: i === 1 ? 2 : 1,
    justification: i === 3 ? 'Wareneingangsprüfung (Zeugnis 3.1 + Härte-Stichprobe) wirksam; Restrisiko nach Bewertung vertretbar.' : '',
    special: i === 3 ? 'sicherheit' : '',
  }));
  const variants: FmeaRow[] = [0, 1, 2].map((i) => {
    const b = base[i];
    return { ...b, id: `fv${i + 1}`, nr: `P-${pad(7 + i)}`, docId: 'fd2', nodeId: 'v' + (b.nodeId as string), functionId: 'v' + (b.functionId as string), status: 'in_arbeit', measure: '', owner: '', due: '', baseRowId: b.id, baseRev: 1, rev: 1, sourceReportId: null,
      ...(i === 1 ? { a: 6, effectOwn: 'Ausschuss ganzes Los (GG-210 – neues Lochbild)' } : {}) } as FmeaRow;
  });
  const d: FmeaRow[] = [
    { ...rowDefaults('fd3'), id: 'fd3r1', nr: 'P-010', step: 'Abtriebswelle', effect: 'Parkbremse spannt nicht', cause: 'Wellensicherung falsch dimensioniert (Toleranzkette)', controls: 'Dauerlauftest 15 000 Zyklen', b: 8, a: 4, e: 4, measure: '', owner: '', due: '', status: 'in_arbeit', sourceReportId: null, createdAt: iso(5),
      nodeId: 'd3', functionId: 'dfn1', failureMode: 'Kein Drehmoment an der Welle', effectCustomer: 'Reklamation Antrieb', effectUser: 'Parkbremse spannt nicht (Hauptfunktion verloren)', causeElement: 'Material', prevention: 'Toleranzberechnung, Design-Standard Wellenverbindung' } as FmeaRow,
  ];
  const all = [...base, ...variants, ...d];
  return { ...s, fmeaProjects: projects, fmeaDocs: docs, fmeaBlocks: blocks, fmea: all, counters: { ...s.counters, fmea: Math.max(s.counters.fmea, 10), fmeaDoc: 3, fmeaProject: 2 } };
}
