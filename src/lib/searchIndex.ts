// Globale Suche (AP 5a) – reine Logik ohne Store und React, auch unter `node --test`.
//   · Schreibweisen: Groß/Klein egal, ä = ae = a, ö = oe = o, ü = ue = u, ß = ss, Akzente egal,
//     Satzzeichen in Nummern egal („mp2026005“ findet „MP-2026-005“).
//   · Mehrere Wörter: alle müssen vorkommen (in beliebigen Feldern eines Treffers).
//   · Rangfolge: Treffer im ersten Feld (Nummer/Name) vor Treffern in Beschreibungen; exakte Nummer ganz oben.
//   · Gruppen: „Werkzeug“ immer zuerst, danach die Arten nach ihrem besten Treffer.
export interface SearchItem {
  kind: string;
  title: string;
  sub: string;
  to: string;
  /** Durchsuchte Texte – das erste Feld ist der Schlüssel (Nummer, Name) und zählt am meisten */
  fields: (string | null | undefined)[];
}
export interface Hit { kind: string; title: string; sub: string; to: string; score: number }
export interface HitGroup { kind: string; hits: Hit[]; total: number; best: number }
export interface ToolEntry { area: string; to: string; label: string }

export const TOOL_KIND = 'Werkzeug';
/** Zusätzliche Suchwörter je Werkzeug (Alltagsbegriffe, Abkürzungen) */
export const TOOL_WORDS: Record<string, string> = {
  start: 'Startseite Übersicht',
  dashboard: 'Kennzahlen KPI Dashboard Auswertung',
  fsk: 'Fehlersammelkarte Heatmap Trend Schicht',
  aufgaben: 'Meine Aufgaben To-do OPL Fristen',
  pareto: 'Produkt-Pareto Quartal Reklamationsquote Liefermengen',
  fehler: 'Fehleraufnahme Fehlermeldung Reklamation Meldung Sperre',
  sfm: 'Shopfloor Meeting OPL offene Punkte Rundgang',
  pruef: 'Prüf-Routing Wareneingangsprüfung Wareneingang WE Prüfauftrag',
  karten: 'Prüfkarten Werker Maschine Arbeitsplatz Tablet',
  anlagen: 'Anlagen Maschinen Instandhaltung Wartung',
  pruefmittel: 'Prüfmittel Kalibrierung Messmittel',
  mass: 'Maßprotokoll Messprotokoll Zeichnung DXF Erstmuster',
  analyse: '5W 5-Why Ishikawa Ursachenanalyse',
  '8d': '8D Report Reklamation',
  capa: 'Maßnahmen Cockpit CAPA',
  kosten: 'Fehlerkosten Einsparungen Kosten Weiterbelastung',
  uebergabe: 'Schichtübergabe Logbuch Rotes Buch Schicht Übergabe Übernahme Störung',
  fmea: 'FMEA Aufgabenpriorität AP RPZ Risikoanalyse',
  projekte: 'Projekte Lastenheft Pflichtenheft Gantt',
  struktur: 'Prozesslandkarte Organigramm Prozesse Rollen',
  risiken: 'Risiken Chancen Risikomatrix',
  managementbewertung: 'Managementbewertung Management Review',
  audit: 'Audits Auditprogramm Checkliste',
  termine: 'Termine Fristen Zertifizierung Kalender',
  schulungen: 'Schulungen Qualifikationen Kompetenzmatrix Unterweisung Mitarbeiter Mitarbeitende Personal',
  dokumente: 'Dokumente Dokumentensteuerung Dokumentenlenkung Arbeitsanweisung Verfahrensanweisung Lesebestätigung',
  normen: 'Toleranztabellen ISO 2768 Toleranzen',
  fehlerbilder: 'Fehlerbild-Katalog Fehlerbilder',
  pruefregeln: 'Prüfregeln Lagerplätze Prüfkategorie',
  artikel: 'Artikelstamm Artikel Produkte Varianten Zeichnungsnummer',
  lieferanten: 'Lieferanten Lieferantenbewertung Scorecard PPM Lieferantenaudit',
  auswahllisten: 'Auswahllisten Stammdaten Schichten Dokumentarten Branche',
  verwaltung: 'Verwaltung Benutzer Rechte Firma',
};

const stripMarks = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Vergleichsformen eines Textes: Umlaut als „ae“, Umlaut als „a“ und ohne Satzzeichen/Leerzeichen */
export function forms(text: string): string[] {
  const l = text.toLowerCase().replace(/ß/g, 'ss');
  const ae = stripMarks(l.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue'));
  const a = stripMarks(l);
  const out = [ae];
  if (a !== ae) out.push(a);
  const compact = ae.replace(/[^a-z0-9]/g, '');
  if (compact && compact !== ae) out.push(compact);
  return out;
}
/** Suchbegriff in Wörter zerlegen (Leerzeichen trennen, leere Teile weg) */
export const queryTokens = (q: string) => q.trim().split(/\s+/).filter(Boolean);
/** Ein Wort passt zu einem Text, wenn eine seiner Formen in einer Form des Textes vorkommt */
function tokenIn(tokForms: string[], textForms: string[], mode: 'starts' | 'includes'): boolean {
  return tokForms.some((t) => t && textForms.some((x) => (mode === 'starts' ? x.startsWith(t) : x.includes(t))));
}
/** Punkte eines Eintrags für den Suchbegriff; 0 = kein Treffer (ein Wort fehlt) */
export function scoreItem(q: string, fields: (string | null | undefined)[]): number {
  const toks = queryTokens(q);
  if (!toks.length) return 0;
  const f = fields.map((x) => (x ? forms(String(x)) : []));
  const key = f[0] ?? [];
  let score = 0;
  for (const t of toks) {
    const tf = forms(t);
    if (tokenIn(tf, key, 'starts')) score += 3;
    else if (tokenIn(tf, key, 'includes')) score += 2;
    else if (f.slice(1).some((x) => tokenIn(tf, x, 'includes'))) score += 1;
    else return 0;
  }
  // Ganzer Begriff = ganze Nummer/Name (ohne Satzzeichen) → ganz nach oben
  const whole = forms(q.trim()).at(-1) ?? '';
  const keyCompact = key.at(-1) ?? '';
  if (whole && keyCompact === whole) score += 6;
  return score;
}

/** Werkzeuge als Suchziele (Name, Bereich, Alltagsbegriffe) */
export const toolItems = (tools: ToolEntry[]): SearchItem[] =>
  tools.map((t) => ({ kind: TOOL_KIND, title: t.label, sub: 'Werkzeug öffnen', to: t.to, fields: [t.label, t.area, TOOL_WORDS[t.area]] }));

/** Treffer suchen und nach Art gruppieren. Mindestens 2 Zeichen; je Gruppe `perGroup` Treffer, außer der Gruppe `expanded`. */
export function search(items: SearchItem[], q: string, opts: { perGroup?: number; expanded?: string | null } = {}): HitGroup[] {
  if (q.trim().length < 2) return [];
  const per = opts.perGroup ?? 5;
  const by = new Map<string, Hit[]>();
  const seen = new Set<string>();
  for (const it of items) {
    const sc = scoreItem(q, it.fields);
    if (!sc) continue;
    const id = it.kind + '|' + it.to + '|' + it.title;
    if (seen.has(id)) continue;
    seen.add(id);
    const arr = by.get(it.kind) ?? [];
    arr.push({ kind: it.kind, title: it.title, sub: it.sub, to: it.to, score: sc });
    by.set(it.kind, arr);
  }
  const groups: HitGroup[] = [];
  by.forEach((hits, kind) => {
    hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'de', { numeric: true }));
    groups.push({ kind, hits: kind === opts.expanded ? hits : hits.slice(0, per), total: hits.length, best: hits[0].score });
  });
  return groups.sort((a, b) => (a.kind === TOOL_KIND ? -1 : b.kind === TOOL_KIND ? 1 : b.best - a.best || a.kind.localeCompare(b.kind, 'de')));
}
/** Alle angezeigten Treffer in Reihenfolge (für die Pfeiltasten) */
export const flatHits = (groups: HitGroup[]) => groups.flatMap((g) => g.hits);
