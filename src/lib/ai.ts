// KI-Helfer: n8n-Webhook oder lokaler Simulationsmodus mit QM-Fachwissen.
// WICHTIG (Haftung): Alles, was hier zurückkommt, ist ein ungeprüfter Entwurf und wird erst nach Klick übernommen.
import type { Analysis, Defect, FmeaRow, M7Cat, Report8D } from '../types';
import { checklistSuggestions } from './checklistAi';
import { addDays, fmtDate, uid } from './util';
import { aiMode, remoteAi, type AiMode } from './aiBackend';

export type AiAction =
  | 'defect_text' | 'defect_sperre'
  | 'why_causes' | 'ishikawa_7m'
  | 'd3_containment' | 'd5_actions' | 'd6_check' | 'd7_prevention'
  | 'fmea_risks' | 'fmea_detection'
  | 'checklist_items' | 'lpa_actions';

export interface Suggestion {
  id: string;
  title: string;
  text: string;
  target: string;
  extra?: Record<string, string | number | boolean>;
}

export interface AiContext {
  defect?: Pick<Defect, 'nr' | 'article' | 'batch' | 'errorType' | 'location' | 'blocked' | 'qty' | 'description'>;
  analysis?: Pick<Analysis, 'nr' | 'problem' | 'whys' | 'rootCause'>;
  report?: Pick<Report8D, 'nr' | 'd3Containment' | 'd4RootCause'>;
  checklist?: { title: string; kind: string; description: string; items: string[] };
  lpa?: { title: string; findings: { itemId: string; question: string; note: string }[] };
  fmea?: { topErrorTypes: string[]; topRow?: Pick<FmeaRow, 'id' | 'nr' | 'step' | 'effect' | 'cause' | 'controls' | 'b' | 'a' | 'e'> };
}

export interface AiResult {
  suggestions: Suggestion[];
  mode: AiMode;
  note?: string;
}

// ---------------------------------------------------------------------------------------
interface Family {
  whys: string[];
  m7: Partial<Record<M7Cat, string[]>>;
  contain: string[];
  actions: { phase: 'D5' | 'D7'; title: string }[];
  check: string;
  fmea: { step: string; effect: string; cause: string; controls: string; b: number; a: number; e: number }[];
  detect: string[];
}

const FAMILIES: Record<string, Family> = {
  scratch: {
    whys: [
      'Teile erhalten beim Ablegen bzw. Transport Kontakt mit harten oder verschmutzten Flächen (Auflage, Rollen).',
      'Späne oder Schmutz zwischen Teil und Auflage wirken wie Schleifmittel.',
      'Zwischenlagen bzw. Schutzfolie fehlen beim Stapeln und Verpacken.',
      'Reinigung der Kontaktflächen ist nicht im Reinigungs- bzw. Wartungsplan geregelt.',
      'Handhabungsvorgaben (Handschuhe, Stapelhöhe, Abstand) sind nicht verbindlich festgelegt oder geschult.',
    ],
    m7: {
      Mensch: ['Handhabung ohne Handschuhe / Teile werden geschleift statt gehoben'],
      Maschine: ['Auflageschienen und Förderrollen metallisch, ohne Kunststoffauflage', 'Grate an Transportvorrichtungen'],
      Methode: ['Reinigungsintervall für Ablageflächen nicht definiert', 'Keine Stapelvorgabe (Höhe, Zwischenlagen)'],
      Material: ['Oberfläche ohne Schutzfolie geliefert bzw. verarbeitet'],
      Mitwelt: ['Späne- und Staubbelastung im Arbeitsbereich'],
      Messung: ['Sichtprüfung ohne definiertes Prüflicht und Grenzmuster'],
      Management: ['Änderungen an Anlage/Ablauf werden nicht auf Qualitätsauswirkung bewertet'],
    },
    contain: [
      'Betroffene Charge sperren, kennzeichnen und gesondert lagern; 100 %-Sichtprüfung unter Prüflicht.',
      'Ablage-/Kontaktflächen sofort reinigen; Auflagen auf Grate und Späne kontrollieren.',
      'Folgeaufträge bis zum Wirksamkeitsnachweis mit zusätzlicher Sichtprüfung am Entstehungsort freigeben.',
    ],
    actions: [
      { phase: 'D5', title: 'Kontaktflächen mit Kunststoff-/Filzauflage ausrüsten' },
      { phase: 'D5', title: 'Reinigungsintervall der Ablageflächen im Reinigungsplan festlegen' },
      { phase: 'D5', title: 'Zwischenlagen / Schutzfolie in Verpackungsanweisung aufnehmen' },
      { phase: 'D7', title: 'Handhabungsunterweisung für alle Schichten durchführen und dokumentieren' },
      { phase: 'D7', title: 'Prüflicht und Grenzmuster für Sichtprüfung am Arbeitsplatz einführen' },
    ],
    check: 'Sichtprüfung unter Prüflicht an den nächsten 5 Folgeaufträgen (Stichprobe je Los nach Plan), wöchentliche Kontrolle der Kontaktflächen über 6 Wochen. Wirksam, wenn keine Kratzer > Grenzmuster auftreten.',
    fmea: [
      { step: 'Ablegen / Handhaben Sichtteile', effect: 'Kratzer auf Sichtfläche, Reklamation', cause: 'Späne auf Auflage, keine Schutzauflage', controls: 'Reinigungsplan, Sichtprüfung', b: 7, a: 4, e: 4 },
      { step: 'Verpacken und Versand', effect: 'Transportschäden an Oberfläche', cause: 'Zwischenlagen fehlen', controls: 'Verpackungsanweisung, Stichprobe', b: 6, a: 5, e: 4 },
    ],
    detect: ['Sichtprüfung unter definiertem Prüflicht mit Grenzmuster am Arbeitsplatz', 'Erstteil- und Zwischenprüfung nach Los-/Schichtwechsel', 'Foto-Dokumentation Gutmuster pro Auftrag'],
  },
  dim: {
    whys: [
      'Werkzeug bzw. Vorrichtung fertigt außerhalb der Toleranz (Versatz / Verschleiß).',
      'Führungselemente oder Schneidteile sind verschlissen.',
      'Standmenge bzw. Hubzahl wird nicht überwacht.',
      'Wartungsintervall ist nur zeitbasiert und nicht an die tatsächliche Nutzung gekoppelt.',
      'Wartungsplan wurde nicht an Losgrößen / Auslastung angepasst.',
    ],
    m7: {
      Mensch: ['Einrichter erkennt Verschleiß am Stanz-/Schnittbild nicht'],
      Maschine: ['Führungsleisten / Schneidplatte verschlissen', 'Pressenparallelität nicht geprüft'],
      Methode: ['Wartung nur kalenderbasiert, nicht nach Hubzahl', 'Erstteilfreigabe ohne Messung aller kritischen Maße'],
      Material: ['Coil-Dicke / Härte am Toleranzrand'],
      Mitwelt: ['Temperaturschwankungen in der Halle beeinflussen Messung und Maß'],
      Messung: ['Stichprobenintervall zu grob', 'Messmittel nicht fähig (MSA / Messmittelfähigkeit fehlt)'],
      Management: ['Keine Werkzeug-Lebenszyklusplanung / Instandhaltungsbudget'],
    },
    contain: [
      'Betroffenes Los sperren; 100 %-Prüfung des Merkmals mit Prüflehre bzw. Messmaschine.',
      'Werkzeug anhalten, Verschleiß prüfen und vor Wiederanlauf Erstteil mit vollständiger Maßprüfung freigeben.',
      'Bereits ausgelieferte Lose rückverfolgen (Chargen-/Coilnummer) und Kunden informieren, falls betroffen.',
    ],
    actions: [
      { phase: 'D5', title: 'Verschleißteile (Führungsleisten, Stempel) tauschen und Werkzeug neu einstellen' },
      { phase: 'D5', title: 'Hubzähler installieren und Wartung nach Hubzahl auslösen' },
      { phase: 'D5', title: 'Stichprobenplan für kritische Maße anpassen (Intervall verkürzen)' },
      { phase: 'D7', title: 'Wartungsplan aller Folgeverbundwerkzeuge auf Hubzahl umstellen' },
      { phase: 'D7', title: 'Messmittelfähigkeit (MSA) für kritisches Maß nachweisen' },
    ],
    check: 'Cpk-Nachweis (≥ 1,33) an 3 Folgelosen mit je 50 Teilen; Hubzahl- und Wartungsprotokoll nach 8 Wochen auditieren.',
    fmea: [
      { step: 'Stanzen / Umformen kritisches Maß', effect: 'Maßabweichung, Montage nicht möglich', cause: 'Werkzeugverschleiß, Hubzahl nicht überwacht', controls: 'Erstteilfreigabe, Stichprobe', b: 8, a: 5, e: 4 },
      { step: 'Endkontrolle Maßprüfung', effect: 'Fehlerhafte Teile erreichen Kunden', cause: 'Messmittel nicht kalibriert', controls: 'Kalibrierplan', b: 8, a: 3, e: 3 },
    ],
    detect: ['Automatische Hubzähler-Warnung vor Erreichen der Standmenge', 'Statistische Prozessregelung (SPC) mit Regelkarte am kritischen Maß', 'Poka-Yoke-Lehre am Werkzeug / Prüfstation (Gut-/Schlecht-Lehre)'],
  },
  coat: {
    whys: [
      'Feuchtigkeit, Öl oder Staub auf der Oberfläche beim Beschichten bzw. Einbrennen.',
      'Vorbehandlung / Trocknung vor der Beschichtung unzureichend.',
      'Verweilzeit oder Temperatur im Ofen passt nicht zum Teil (Massenverteilung, Taktzeit).',
      'Prozessparameter sind nicht gegen Taktzeit- oder Teileänderungen abgesichert.',
      'Ofenprofil wird zu selten gemessen und nicht bei Änderungen wiederholt.',
    ],
    m7: {
      Mensch: ['Taktzeit wird bei Termindruck ohne Freigabe erhöht'],
      Maschine: ['Ofenzone regelt träge, Temperaturgefälle im Ofen', 'Düsen / Pulverpistole verschmutzt (Schichtdickenstreuung)'],
      Methode: ['Kein Prozessfenster für Taktzeit / Aufheizzeit festgelegt', 'Vorbehandlung (Entfetten, Trocknen) nicht standardisiert'],
      Material: ['Pulver-Charge feucht / abgelaufen', 'Ölrückstände aus vorgelagertem Prozess'],
      Mitwelt: ['Hohe Luftfeuchte / Druckluft mit Wasser oder Öl'],
      Messung: ['Schichtdicke nur stichprobenartig gemessen', 'Ofenprofil nur quartalsweise'],
      Management: ['Prozessänderungen ohne Freigabeprozess'],
    },
    contain: [
      'Betroffene Teile separieren und kennzeichnen; Haftfestigkeit (Gitterschnitt) und Schichtdicke an Rückstellmustern prüfen.',
      'Ofenprofil messen, Taktzeit auf freigegebenen Wert zurücksetzen; Druckluft auf Öl- und Wasserfreiheit prüfen.',
      'Nacharbeit (Anschleifen / Neubeschichtung) nur nach Freigabe durch QS; Folgelos mit Erstteilprüfung.',
    ],
    actions: [
      { phase: 'D5', title: 'Ofenprofil messen und Prozessfenster (Taktzeit / Verweilzeit) freigeben' },
      { phase: 'D5', title: 'Schichtdickenprüfung auf 100 % der Erstteile je Charge erweitern' },
      { phase: 'D5', title: 'Druckluftqualität (Öl / Wasser) prüfen und Filter wechseln' },
      { phase: 'D7', title: 'Ofenprofil nach jeder Taktzeit- oder Teileänderung verpflichtend messen' },
      { phase: 'D7', title: 'Änderungsfreigabe für Prozessparameter in der Beschichtung einführen' },
    ],
    check: 'Gitterschnitt (GT 0–1) und Schichtdicke (70–100 µm) an den nächsten 3 Chargen je 5 Teile; keine Blasen bei 100 %-Sicht über 4 Wochen.',
    fmea: [
      { step: 'Trocknen / Einbrennen Pulverbeschichtung', effect: 'Blasen / Kocher, Nacharbeit, Reklamation', cause: 'Verweilzeit Ofen zu kurz bei geänderter Taktzeit', controls: 'Ofenprofil quartalsweise', b: 7, a: 6, e: 5 },
      { step: 'Vorbehandlung / Entfetten', effect: 'Schlechte Haftung, Blasen', cause: 'Ölrückstände, Badkonzentration außerhalb Soll', controls: 'Badanalyse wöchentlich', b: 7, a: 4, e: 5 },
    ],
    detect: ['Ofen-Datenlogger bei jeder Taktzeitänderung mit Freigabe', 'Schichtdickenmessung inline bzw. Erstteil je Charge', 'Gitterschnitt- und Haftprüfung je Pulver-Charge'],
  },
  burr: {
    whys: [
      'Schneidspalt zwischen Stempel und Matrize zu groß bzw. ungleichmäßig.',
      'Schneidkanten sind stumpf oder ausgebrochen.',
      'Nachschleifintervall wurde überschritten.',
      'Standmenge der Schneidteile wird nicht verfolgt.',
      'Keine verbindliche Gratprüfung im Prozess definiert.',
    ],
    m7: {
      Mensch: ['Gratbildung wird beim Einrichten nicht beurteilt'],
      Maschine: ['Schneidkanten stumpf, Schneidspalt aufgeweitet'],
      Methode: ['Nachschleifintervall nicht an Hubzahl gekoppelt'],
      Material: ['Härte / Zugfestigkeit des Coils über Spezifikation'],
      Messung: ['Gratprüfung nur visuell ohne Messwert'],
      Management: ['Werkzeugbudget für rechtzeitiges Nachschleifen fehlt'],
    },
    contain: ['Betroffene Teile sperren; Entgraten nur nach Freigabe und mit Nachprüfung.', 'Werkzeug prüfen, Schneidkanten nachschleifen, Schneidspalt kontrollieren.'],
    actions: [
      { phase: 'D5', title: 'Schneidteile nachschleifen / tauschen und Schneidspalt prüfen' },
      { phase: 'D7', title: 'Nachschleifintervall nach Hubzahl im Wartungsplan festlegen' },
    ],
    check: 'Gratmessung (max. 0,1 mm) an 5 Folgelosen mit je 20 Teilen; Standmengen-Protokoll nach 6 Wochen.',
    fmea: [{ step: 'Stanzen Außenkontur', effect: 'Grat, Verletzungsgefahr, Montageprobleme', cause: 'Stumpfe Schneidkanten', controls: 'Sichtprüfung, Stichprobe', b: 6, a: 5, e: 4 }],
    detect: ['Gratlehre / Grenzmuster am Arbeitsplatz', 'Regelmäßige Schnittbildkontrolle mit Lupe'],
  },
  generic: {
    whys: [
      'Der Prozessschritt wurde nicht innerhalb der festgelegten Parameter durchgeführt.',
      'Die Arbeitsanweisung ist unvollständig bzw. nicht eindeutig.',
      'Die Abweichung wurde im Prozess nicht rechtzeitig erkannt.',
      'Die Prüfung ist nicht im Prüfplan enthalten oder nicht wirksam.',
      'Eine Änderung im Prozess wurde nicht auf Qualitätsauswirkung bewertet.',
    ],
    m7: {
      Mensch: ['Unterweisung / Qualifikation nicht nachgewiesen'],
      Maschine: ['Verschleiß oder Einstellfehler an Anlage / Werkzeug'],
      Methode: ['Arbeits- oder Prüfanweisung unklar bzw. nicht aktuell'],
      Material: ['Rohmaterial oder Zukaufteil mit Abweichung'],
      Mitwelt: ['Umgebungsbedingungen (Temperatur, Sauberkeit) nicht geregelt'],
      Messung: ['Prüfmittel nicht fähig oder nicht kalibriert'],
      Management: ['Änderungsmanagement und Verantwortlichkeiten nicht klar geregelt'],
    },
    contain: ['Betroffene Ware sperren, kennzeichnen und gesondert lagern.', '100 %-Prüfung des betroffenen Merkmals bis zum Wirksamkeitsnachweis.', 'Verwandte Lose / Chargen auf gleiche Abweichung prüfen (Rückverfolgung).'],
    actions: [
      { phase: 'D5', title: 'Arbeits- und Prüfanweisung überarbeiten und Mitarbeiter unterweisen' },
      { phase: 'D5', title: 'Zusätzlichen Prüfschritt im Prüfplan verankern' },
      { phase: 'D7', title: 'Änderungsbewertung (Qualitätsauswirkung) als Pflichtschritt einführen' },
    ],
    check: 'Stichprobenprüfung an den nächsten 5 Folgelosen und Auditierung der Maßnahme nach 6 Wochen; wirksam, wenn keine Wiederholung auftritt.',
    fmea: [{ step: 'Prozessschritt (bitte konkretisieren)', effect: 'Abweichung erreicht den Kunden', cause: 'Prüfung nicht wirksam', controls: 'Prüfplan', b: 7, a: 4, e: 5 }],
    detect: ['Prüfschritt direkt nach dem kritischen Prozessschritt (Selbstprüfung + Stichprobe)', 'Poka-Yoke / Gut-Schlecht-Lehre zur Fehlererkennung'],
  },
};

export const familyOf = (txt: string): keyof typeof FAMILIES => {
  const t = txt.toLowerCase();
  if (/kratzer|oberfl/.test(t)) return 'scratch';
  if (/maß|mass|toleranz|abmess/.test(t)) return 'dim';
  if (/beschicht|lack|pulver|blase|kocher/.test(t)) return 'coat';
  if (/grat|kante|verform|verzug/.test(t)) return 'burr';
  return 'generic';
};

const sug = (title: string, text: string, target: string, extra?: Suggestion['extra']): Suggestion => ({ id: uid(), title, text, target, extra });

// ---------------------------------------------------------------------------------------
function simulate(action: AiAction, ctx: AiContext): Suggestion[] {
  const d = ctx.defect;
  const fam = FAMILIES[familyOf(`${d?.errorType ?? ''} ${d?.description ?? ''} ${ctx.fmea?.topErrorTypes?.[0] ?? ''}`)];

  switch (action) {
    case 'defect_text': {
      const what = d?.errorType || 'Abweichung';
      const where = d?.location ? `im Bereich „${d.location}“` : 'im Prozess';
      return [
        sug('Beschreibung (kurz & sachlich)', `${what} an ${d?.article || 'Bauteil'} festgestellt ${where}${d?.batch ? ` (${d.batch})` : ''}. Betroffene Menge: ${d?.qty ?? '__'} Stk. Ausprägung: __ (Position / Größe / Häufigkeit). Feststellung durch: __ am ${fmtDate(new Date().toISOString())}.`, 'description'),
        sug('Beschreibung mit Soll-Ist', `Soll: __ (Spezifikation / Zeichnung / Grenzmuster). Ist: ${what.toLowerCase()} – __ . Anzahl geprüft: __ , davon fehlerhaft: __ . Fehler ist reproduzierbar: ja / nein.`, 'description'),
      ];
    }
    case 'defect_sperre': {
      const sperre = !!d && (/maß|oberfl|kratzer|beschicht|kennzeichn/i.test(d.errorType) || (d.qty ?? 0) >= 50);
      return [
        sug(
          sperre ? 'Empfehlung: Sofort-Sperre „Ja“' : 'Empfehlung: Sperre nach Sichtung entscheiden',
          sperre
            ? `Empfohlen wird die Sperre der betroffenen Ware (${d?.batch || 'Charge'}), da die Abweichung (${d?.errorType || 'Fehler'}) den Kunden / Folgeprozess beeinträchtigen kann. Sperrkennzeichnung anbringen, Ware gesondert lagern, QS informieren.`
            : 'Ware vorläufig kennzeichnen und QS zur Sichtung hinzuziehen. Bei Bestätigung der Abweichung Sperre nachträglich setzen.',
          'blocked',
          { value: sperre },
        ),
      ];
    }
    case 'why_causes':
      return fam.whys.map((w, i) => sug(`Mögliche technische Ursache ${i + 1}`, w, 'why'));
    case 'ishikawa_7m': {
      const out: Suggestion[] = [];
      (Object.keys(fam.m7) as M7Cat[]).forEach((c) => fam.m7[c]!.slice(0, 2).forEach((t) => out.push(sug(`Ishikawa · ${c}`, t, 'ishikawa', { category: c }))));
      return out;
    }
    case 'd3_containment': {
      const lines = [...fam.contain];
      if (d?.blocked) lines[0] = `Betroffene Ware (${d.qty ?? '?'} Stk., ${d.batch}) ist gesperrt und gekennzeichnet. ` + lines[0].replace(/^Betroffene (Charge|Ware|Teile|Lose?)\s*(sperren,?\s*)?/i, '');
      const customer = `Sehr geehrte Damen und Herren,\n\nwir haben Ihre Meldung zu ${d?.article || 'dem Artikel'} (${d?.batch || 'Charge'}) geprüft und bestätigen die Abweichung: ${d?.errorType || 'Qualitätsabweichung'}${d?.qty ? ` an ${d.qty} Stück` : ''}.\n\nSofortmaßnahmen: Die betroffene Ware wurde ${d?.blocked ? 'gesperrt und ' : ''}aussortiert, die Lieferung wird durch geprüfte Ware ersetzt. Parallel läuft die Ursachenanalyse.\n\nDen vollständigen 8D-Bericht erhalten Sie bis zum ${fmtDate(addDays(14))}.\n\nMit freundlichen Grüßen\nQualitätsmanagement`;
      return [
        sug('D3 · Sofortmaßnahmen', lines.join(' '), 'd3Containment'),
        sug('D3 · Kunden-Stellungnahme (Entwurf)', customer, 'd3Customer'),
      ];
    }
    case 'd5_actions':
      return fam.actions.filter((a) => a.phase === 'D5').map((a) => sug('D5 · Abstellmaßnahme', a.title, 'measureDraft', { phase: 'D5' }));
    case 'd6_check':
      return [sug('D6 · Wirksamkeitsprüfung', fam.check, 'd6Method')];
    case 'd7_prevention': {
      const out: Suggestion[] = [
        sug('D7 · Vorbeugung (Text)', `Übertragung der Erkenntnisse auf ähnliche Prozesse/Artikel; ${fam.actions.filter((a) => a.phase === 'D7').map((a) => a.title).join('; ')}. FMEA-Zeile aktualisieren bzw. neu anlegen (siehe Verweis).`, 'd7Text'),
        ...fam.actions.filter((a) => a.phase === 'D7').map((a) => sug('D7 · Vorbeugemaßnahme', a.title, 'measureDraft', { phase: 'D7' })),
      ];
      const f = fam.fmea[0];
      out.push(sug('FMEA-Zeile anlegen', `${f.step} | ${f.effect} | Ursache: ${f.cause} | B${f.b} A${f.a} E${f.e}`, 'fmeaRow', { ...f }));
      return out;
    }
    case 'fmea_risks': {
      const fams = new Set<string>();
      (ctx.fmea?.topErrorTypes ?? []).forEach((t) => fams.add(familyOf(t)));
      if (!fams.size) fams.add('generic');
      const out: Suggestion[] = [];
      fams.forEach((k) => FAMILIES[k].fmea.forEach((f) => out.push(sug(`Fehlerrisiko · ${f.step}`, `Folge: ${f.effect} · Ursache: ${f.cause} · Entdeckung: ${f.controls} · B${f.b} × A${f.a} × E${f.e} = ${f.b * f.a * f.e}`, 'fmeaRow', { ...f }))));
      return out;
    }
    case 'checklist_items':
      return checklistSuggestions(ctx.checklist).map((t) => sug('Prüfpunkt', t, 'checklistItem'));
    case 'lpa_actions':
      return (ctx.lpa?.findings ?? []).map((f) => sug('Maßnahme zur Abweichung', `${f.note ? `${f.note}: ` : ''}Ursache klären und „${f.question}“ dauerhaft sicherstellen (Standard prüfen, Team unterweisen).`, 'lpaMeasure', { itemId: f.itemId }));
    case 'fmea_detection': {
      const row = ctx.fmea?.topRow;
      const f = FAMILIES[familyOf(`${row?.step ?? ''} ${row?.effect ?? ''} ${row?.cause ?? ''}`)];
      return f.detect.map((t) => sug(`Entdeckungsmaßnahme${row ? ` für ${row.nr}` : ''}`, t, 'fmeaControls', { rowId: row?.id ?? '' }));
    }
  }
}

// ---------------------------------------------------------------------------------------
const DEFAULT_TARGET: Record<AiAction, string> = {
  defect_text: 'description', defect_sperre: 'blocked', why_causes: 'why', ishikawa_7m: 'ishikawa', d3_containment: 'd3Containment',
  d5_actions: 'measureDraft', d6_check: 'd6Method', d7_prevention: 'd7Text', fmea_risks: 'fmeaRow', fmea_detection: 'fmeaControls',
  checklist_items: 'checklistItem', lpa_actions: 'lpaMeasure',
};

function normalize(action: AiAction, data: unknown): Suggestion[] {
  const arr = (data as { suggestions?: unknown })?.suggestions;
  if (Array.isArray(arr)) {
    return arr.map((x) => {
      const o = x as Partial<Suggestion> & { content?: string };
      return sug(o.title || 'KI-Vorschlag', String(o.text ?? o.content ?? ''), o.target || DEFAULT_TARGET[action], o.extra);
    }).filter((s) => s.text);
  }
  const txt = typeof data === 'string' ? data : (data as { text?: string; output?: string })?.text ?? (data as { output?: string })?.output;
  return txt ? [sug('KI-Vorschlag (n8n)', String(txt), DEFAULT_TARGET[action])] : [];
}

export async function runAi(action: AiAction, ctx: AiContext, _webhookUrl?: string): Promise<AiResult> {
  const mode = aiMode();
  if (mode !== 'sim') {
    try {
      const data = await remoteAi({ app: 'ALL I CAN – QM & QS Suite', version: 1, action, context: ctx, language: 'de' }, mode === 'ollama' ? 120000 : 25000);
      const out = normalize(action, data);
      if (!out.length) throw new Error('Antwort ohne verwertbare Vorschläge');
      return { suggestions: out, mode };
    } catch (e) {
      const why = mode === 'ollama' ? 'Lokale KI (Ollama) nicht erreichbar oder Antwort unbrauchbar' : 'n8n-Webhook nicht erreichbar';
      return { suggestions: simulate(action, ctx), mode: 'sim', note: `${why} (${(e as Error).message}). Es wird die eingebaute Simulation verwendet.${mode === 'n8n' ? ' Häufige Ursache: fehlende CORS-Freigabe im n8n-Webhook.' : ''}` };
    }
  }
  await new Promise((r) => setTimeout(r, 450));
  return { suggestions: simulate(action, ctx), mode: 'sim' };
}

export async function pingWebhook(url: string): Promise<{ ok: boolean; msg: string }> {
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 10000);
    const res = await fetch(url.trim(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app: 'ALL I CAN', ping: true }), signal: ctl.signal });
    clearTimeout(to);
    return { ok: res.ok, msg: res.ok ? `Verbindung ok (HTTP ${res.status})` : `Server antwortet mit HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, msg: `Keine Verbindung: ${(e as Error).message}. Bei Browser-Aufrufen muss der n8n-Webhook CORS erlauben.` };
  }
}
