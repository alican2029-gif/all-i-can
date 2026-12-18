// Werker-Prüfkarte (Inhaltsart 'pruefkarte' einer Prüfanweisung) – reine Logik ohne Seiteneffekte:
// Kataloge, Grenzwerte, mehrere Prüfmerkmale, Arbeitsplatz-Stammdaten, Freigabe-Prüfung (Poka-Yoke),
// Auswertung der Prüfergebnisse (Verlauf, Cp/Cpk) und regelbasierte KI-Hinweise.
import { type AppState, type Dokument, type PkIntervall, type PkMark, type PkMerkmal, type PkMittel, type PkMittelId, type PkPruefmittel, type PkPsa, type PkReaktion, type PkRecord, type Pruefkarte, type Workplace } from '../types';
import { lookupTol } from './pruefLogic';
import { daysBetween, todayISO, uid } from './util';
import { activeItems, pickOptions } from './picklists';

export const PK_MITTEL_LABEL: Record<PkMittel, string> = {
  messschieber: 'Messschieber', massband: 'Maßband', messuhr: 'Messuhr', hoehenmess: 'Höhenmessgerät', winkelmesser: 'Winkelmesser', lehre: 'Lehre', sicht: 'Sichtprüfung',
};
/** Kleinster ablesbarer Schritt (Auflösung) – für die Eignungsprüfung „Toleranz ≥ 10 × Auflösung“ */
const RESOLUTION: Partial<Record<PkMittel, { mm?: number; deg?: number }>> = {
  messschieber: { mm: 0.01 }, massband: { mm: 1 }, messuhr: { mm: 0.01 }, hoehenmess: { mm: 0.01 }, winkelmesser: { deg: 0.1 },
};
/** Eingebautes Prüfmittel? (sonst id eines eigenen aus den Stammdaten) */
export const isBuiltinMittel = (id: string): id is PkMittel => Object.prototype.hasOwnProperty.call(PK_MITTEL_LABEL, id);
export const customMittel = (s: Pick<AppState, 'pruefmittel'>, id: string): PkPruefmittel | undefined => (s.pruefmittel ?? []).find((p) => p.id === id);
/** Anzeigename eines Prüfmittels (eingebaut oder eigenes) */
export const mittelLabel = (s: Pick<AppState, 'pruefmittel'>, id: PkMittelId): string => (isBuiltinMittel(id) ? PK_MITTEL_LABEL[id] : customMittel(s, id)?.name ?? 'Prüfmittel (unbekannt)');
/** Auflösung in mm/° – eingebaut aus der Tabelle, eigene aus den Stammdaten */
export const mittelResolution = (s: Pick<AppState, 'pruefmittel'>, id: PkMittelId): { mm?: number; deg?: number } | undefined => {
  if (isBuiltinMittel(id)) return RESOLUTION[id];
  const r = customMittel(s, id)?.resolutionMm;
  return r && r > 0 ? { mm: r } : undefined;
};
/** Wo wird ein Prüfmittel verwendet? released = in einer freigegebenen oder archivierten Fassung (dann sind Name/Symbol/Bild eingefroren) */
export function mittelUsage(s: Pick<AppState, 'dokumente'>, id: string): { cards: number; released: boolean } {
  let cards = 0, released = false;
  for (const d of s.dokumente ?? []) {
    let hit = false;
    for (const r of d.revisions) {
      if (!r.card?.merkmale.some((m) => m.mittel === id)) continue;
      hit = true;
      if (r.status !== 'entwurf' && r.status !== 'in_pruefung') released = true;
    }
    if (hit) cards++;
  }
  return { cards, released };
}
export const PK_PSA_LABEL: Record<PkPsa, string> = { handschuhe: 'Schutzhandschuhe', brille: 'Schutzbrille', gehoer: 'Gehörschutz', schuhe: 'Sicherheitsschuhe', helm: 'Schutzhelm', kleidung: 'Schutzkleidung' };
export const PK_REAKTION_LABEL: Record<PkReaktion, string> = { stopp: 'Maschine stoppen', schichtleiter: 'Schichtleiter rufen', sperren: 'Teil sperren', aussortieren: 'Aussortieren' };
export const PK_REAKTION_TEXT: Record<PkReaktion, string> = { stopp: 'STOPP – Maschine aus!', schichtleiter: 'STOPP – Schichtleiter!', sperren: 'Teil sperren!', aussortieren: 'Aussortieren!' };
export const PK_INTERVALL_LABEL: Record<PkIntervall, string> = { jedes: 'Jedes Teil (100 %)', erstes: 'Erstes Teil (Erstteilprüfung)', n: 'Jedes n. Teil', schicht: 'Einmal pro Schicht', frei: 'Eigener Text' };
/** Maßeinheiten aus der Auswahlliste der Firma (plus die gespeicherte, falls inzwischen deaktiviert) */
export const pkEinheiten = (current?: string) => pickOptions('einheiten', current);
export const MAX_AKTION_WORTE = 3;
/** Mehr Merkmale passen nicht lesbar auf eine Karte an der Maschine – dann besser eine zweite Karte */
export const MAX_MERKMALE = 6;

export const emptyMerkmal = (p: Partial<PkMerkmal> = {}): PkMerkmal => ({
  id: uid(), art: 'mess', merkmal: '', soll: 0, plus: 0.1, minus: -0.1, einheit: 'mm', stellen: 1, kriterium: '', mittel: 'messschieber', intervall: 'jedes', n: 10, intervallText: '', ...p,
});
export const emptyCard = (part = '', machine = '', team = ''): Pruefkarte => ({
  team, machine, article: '', part, photo: null, photoW: 1600, photoH: 1000, marks: [], merkmale: [emptyMerkmal()], psa: [], reaktion: 'stopp', aktion: PK_REAKTION_TEXT.stopp,
});

/** Ältere Karten (ein Merkmal direkt an der Karte) und Beispieldaten in die aktuelle Form bringen */
type LegacyCard = Partial<Pruefkarte> & Partial<Omit<PkMerkmal, 'id'>>;
export function normCard(raw: LegacyCard, team = ''): Pruefkarte {
  const base = emptyCard();
  const legacy = !Array.isArray(raw.merkmale);
  const first: PkMerkmal | null = legacy ? emptyMerkmal({
    id: 'mk1', art: raw.art ?? 'mess', merkmal: raw.merkmal ?? '', soll: raw.soll ?? 0, plus: raw.plus ?? 0, minus: raw.minus ?? 0, einheit: raw.einheit ?? 'mm', stellen: raw.stellen ?? 1,
    kriterium: raw.kriterium ?? '', mittel: raw.mittel ?? 'messschieber', intervall: raw.intervall ?? 'jedes', n: raw.n ?? 10, intervallText: raw.intervallText ?? '',
  }) : null;
  const merkmale = legacy ? [first!] : (raw.merkmale as PkMerkmal[]).map((m) => ({ ...emptyMerkmal(), ...m }));
  const one = merkmale.length === 1 ? merkmale[0].id : undefined;
  // Bei einem einzigen Merkmal gehören Pfeil und Markierung automatisch dazu (Nullpunkt bleibt allgemein)
  const marks: PkMark[] = (raw.marks ?? []).map((m) => ({ ...m, m: m.m ?? (legacy && one && m.typ !== 'nullpunkt' ? one : m.m) }));
  return {
    team: raw.team ?? team, machine: raw.machine ?? '', article: raw.article ?? '', part: raw.part ?? '', photo: raw.photo ?? null, photoW: raw.photoW ?? base.photoW, photoH: raw.photoH ?? base.photoH,
    marks, merkmale, psa: raw.psa ?? [], reaktion: raw.reaktion ?? 'stopp', aktion: raw.aktion ?? PK_REAKTION_TEXT.stopp,
  };
}
/** Karte kopieren. Neue Revision: Merkmal-IDs bleiben gleich, damit der Verlauf der Prüfergebnisse weiterläuft. Neue Karte (Vorlage): neue IDs. */
export const cloneCard = (c: Pruefkarte, newIds = false): Pruefkarte => {
  const ids = new Map(c.merkmale.map((m) => [m.id, newIds ? uid() : m.id]));
  return { ...c, psa: [...c.psa], merkmale: c.merkmale.map(({ fmea: _f, ...m0 }) => ({ ...m0, id: ids.get(m0.id)!, ...(_f && !newIds ? { fmea: _f.map((x) => ({ ...x })) } : {}) })), marks: c.marks.map((m) => ({ ...m, id: uid(), m: m.m ? ids.get(m.m) : undefined })) };
};
/** Nummer des Merkmals (1 …) – null, wenn es nicht (mehr) existiert */
export const mNr = (c: Pruefkarte, id?: string) => { const i = id ? c.merkmale.findIndex((m) => m.id === id) : -1; return i >= 0 ? i + 1 : null; };

const LOCALE = 'de-AT';
export const fmtZahl = (v: number, stellen: number) => new Intl.NumberFormat(LOCALE, { minimumFractionDigits: stellen, maximumFractionDigits: stellen }).format(v);
export const fmtAbmass = (v: number, stellen: number) => (v > 0 ? '+' : v < 0 ? '−' : '±') + fmtZahl(Math.abs(v), stellen);
type Tol = Pick<PkMerkmal, 'soll' | 'plus' | 'minus'>;
export const grenzen = (m: Tol) => ({ usg: round6(m.soll + m.minus), osg: round6(m.soll + m.plus) });
const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
const dez = (v: number) => (String(round6(v)).split('.')[1]?.length ?? 0);
/** Anzeige-Stellen: nie weniger als Sollwert und Toleranzen tatsächlich haben – Grenzwerte dürfen nie gerundet erscheinen (±0,15 nicht als ±0,2) */
export const stellen = (m: Pick<PkMerkmal, 'stellen' | 'soll' | 'plus' | 'minus'>) => Math.min(4, Math.max(m.stellen, dez(m.soll), dez(m.plus), dez(m.minus)));
export const intervallText = (m: PkMerkmal) =>
  m.intervall === 'jedes' ? 'JEDES TEIL' : m.intervall === 'erstes' ? 'ERSTES TEIL' : m.intervall === 'n' ? `JEDES ${m.n}. TEIL` : m.intervall === 'schicht' ? '1× PRO SCHICHT' : m.intervallText.trim().toUpperCase();
export const wortAnzahl = (t: string) => t.split(/\s+/).map((w) => w.replace(/[–—\-!?.:,]/g, '')).filter(Boolean).length;
export const sollText = (m: PkMerkmal) => (m.art === 'mess' ? `${fmtZahl(m.soll, stellen(m))} ${fmtAbmass(m.plus, stellen(m))} / ${fmtAbmass(m.minus, stellen(m))} ${m.einheit}` : m.kriterium || '–');

/** Poka-Yoke vor dem Einreichen / Freigeben */
export function cardBlockers(c: Pruefkarte | null | undefined): string[] {
  if (!c) return ['Die Prüfkarte ist noch leer'];
  const b: string[] = [];
  if (!c.team.trim()) b.push('Produktionsteam fehlt – danach wird gefiltert');
  if (!c.machine.trim()) b.push('Arbeitsplatz / Maschine fehlt – danach findet der Werker seine Karten');
  if (!c.article.trim()) b.push('Artikelnummer fehlt');
  if (!c.part.trim()) b.push('Bezeichnung des Bauteils fehlt');
  if (!c.photo) b.push('Prüfbild fehlt (Foto des Bauteils)');
  if (!c.merkmale.length) b.push('Mindestens ein Prüfmerkmal anlegen');
  if (c.merkmale.length > MAX_MERKMALE) b.push(`Höchstens ${MAX_MERKMALE} Prüfmerkmale je Karte – sonst ist sie an der Maschine nicht mehr auf einen Blick lesbar. Weitere Merkmale auf eine zweite Karte.`);
  const multi = c.merkmale.length > 1;
  c.merkmale.forEach((m, i) => {
    const p = multi ? `Merkmal ${i + 1}${m.merkmal.trim() ? ` (${m.merkmal.trim()})` : ''}: ` : '';
    if (!m.merkmal.trim()) b.push(`${p}Bezeichnung des Prüfmerkmals fehlt (z. B. „Länge“)`);
    if (m.art === 'mess') {
      if (!(m.plus > m.minus)) b.push(`${p}Obere Toleranz muss größer als die untere sein`);
      if (m.mittel === 'sicht') b.push(`${p}Für einen Messwert ist „Sichtprüfung“ kein passendes Prüfmittel`);
    } else if (!m.kriterium.trim()) b.push(`${p}i.O.-Kriterium fehlt (z. B. „Keine Kratzer“)`);
    if (m.intervall === 'n' && !(m.n >= 2)) b.push(`${p}Intervall: n muss mindestens 2 sein`);
    if (m.intervall === 'frei' && !m.intervallText.trim()) b.push(`${p}Intervall: eigener Text fehlt`);
    if (multi && c.photo && !c.marks.some((k) => k.m === m.id)) b.push(`${p}im Prüfbild nicht markiert – bei mehreren Merkmalen braucht jedes seine Nummer im Bild`);
  });
  const w = wortAnzahl(c.aktion);
  if (!w) b.push('Text für die Reaktion bei n.i.O. fehlt');
  if (w > MAX_AKTION_WORTE) b.push(`Reaktion bei n.i.O.: höchstens ${MAX_AKTION_WORTE} Worte (jetzt ${w}) – an der Maschine muss es auf einen Blick lesbar sein`);
  return b;
}

/** Was in die SHA-256-Prüfsumme der Freigabe eingeht */
export const cardHashPart = (c: Pruefkarte | null | undefined) => (c ? {
  team: c.team, machine: c.machine, article: c.article, part: c.part, photo: c.photo ? c.photo.sha256 : null, marks: c.marks.map((m) => [m.typ, m.farbe, m.x1, m.y1, m.x2, m.y2, mNr(c, m.m)]),
  merkmale: c.merkmale.map((m) => [m.art, m.merkmal, m.soll, m.plus, m.minus, m.einheit, m.stellen, m.kriterium, m.mittel, intervallText(m)]),
  psa: c.psa, reaktion: c.reaktion, aktion: c.aktion,
} : null);

// ---------- Arbeitsplatz-Stammdaten ----------
/** Teams für Prüfkarten: Produktions-Teams aus dem Shopfloor-Meeting plus alle in den Stammdaten angelegten */
export function teamsOf(s: AppState): string[] {
  const base = activeItems('teams', s).filter((t) => t.flags?.includes('production')).map((t) => t.label);
  const extra = (s.workplaces ?? []).map((w) => w.team.trim()).filter(Boolean);
  return Array.from(new Set([...base, ...extra])).sort((a, b) => a.localeCompare(b, 'de'));
}
export const activeWorkplaces = (s: AppState, team?: string) => (s.workplaces ?? []).filter((w) => w.active && (!team || w.team === team)).sort((a, b) => a.team.localeCompare(b.team, 'de') || a.name.localeCompare(b.name, 'de', { numeric: true }));
export const wpKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
export const findWorkplace = (s: AppState, name: string) => (s.workplaces ?? []).find((w) => wpKey(w.name) === wpKey(name));
/** Stammdaten aus vorhandenen Karten ergänzen (Migration): jeder genutzte Arbeitsplatz wird einmal angelegt */
export function workplacesFromCards(s: AppState): Workplace[] {
  const out = [...(s.workplaces ?? [])];
  (s.dokumente ?? []).forEach((d) => d.revisions.forEach((r) => {
    const c = r.card;
    if (!c?.machine.trim() || out.some((w) => wpKey(w.name) === wpKey(c.machine))) return;
    out.push({ id: uid(), team: c.team || d.process || '', name: c.machine.trim(), active: true });
  }));
  return out;
}

// ---------- Werker-Ansicht ----------
/** Gültige Prüfkarten (nur freigegebene Fassungen), sortiert nach Dokument-Nr. */
export function shopfloorCards(s: AppState) {
  return (s.dokumente ?? []).flatMap((d) => {
    const v = d.mode === 'pruefkarte' ? d.revisions.find((r) => r.status === 'gueltig') : undefined;
    return v?.card ? [{ d, r: v, c: v.card }] : [];
  }).sort((a, b) => a.d.nr.localeCompare(b.d.nr, 'de', { numeric: true }));
}
/** Gültige Bildanleitungen (AP 5d) mit Arbeitsplatz – erscheinen in der Werker-Ansicht neben den Prüfkarten */
export function shopfloorGuides(s: AppState) {
  return (s.dokumente ?? []).flatMap((d) => {
    const v = d.mode === 'anleitung' ? d.revisions.find((r) => r.status === 'gueltig') : undefined;
    return v?.guide && v.guide.machine.trim() ? [{ d, r: v, g: v.guide }] : [];
  }).sort((a, b) => a.d.nr.localeCompare(b.d.nr, 'de', { numeric: true }));
}
/** Arbeitsplätze mit gültigen Karten oder Bildanleitungen, gruppiert nach Team (n = Prüfkarten, g = Bildanleitungen) */
export function teamsWithMachines(s: AppState) {
  const g = new Map<string, Map<string, { n: number; g: number }>>();
  const add = (machine: string, team: string, kind: 'n' | 'g') => {
    const m = machine.trim();
    if (!m) return;
    const t = team.trim() || findWorkplace(s, m)?.team || 'Ohne Team';
    if (!g.has(t)) g.set(t, new Map());
    const cur = g.get(t)!.get(m) ?? { n: 0, g: 0 };
    cur[kind] += 1;
    g.get(t)!.set(m, cur);
  };
  shopfloorCards(s).forEach(({ c }) => add(c.machine, c.team, 'n'));
  shopfloorGuides(s).forEach(({ g: x }) => add(x.machine, (x.workplaceId ? (s.workplaces ?? []).find((w) => w.id === x.workplaceId)?.team : '') ?? '', 'g'));
  return [...g].map(([team, ms]) => ({ team, machines: [...ms].map(([machine, c]) => ({ machine, n: c.n, g: c.g })).sort((a, b) => a.machine.localeCompare(b.machine, 'de', { numeric: true })) }))
    .sort((a, b) => a.team.localeCompare(b.team, 'de'));
}
export function machinesOf(s: AppState) { return teamsWithMachines(s).flatMap((t) => t.machines); }

// ---------- Prüfergebnisse ----------
/** i.O.? Grenzwerte gehören zum Gut-Bereich (USG ≤ x ≤ OSG) */
export const inTol = (m: Tol, v: number) => { const { usg, osg } = grenzen(m); return v >= usg - 1e-9 && v <= osg + 1e-9; };
export interface MStats { n: number; nok: number; mean: number | null; sd: number | null; min: number | null; max: number | null; cp: number | null; cpk: number | null; last: PkRecord | null }
/** Kennzahlen je Merkmal: Cp/Cpk erst ab 25 Messwerten (darunter nicht aussagekräftig) */
export function mStats(recs: PkRecord[]): MStats {
  const all = recs.slice().sort((a, b) => a.at.localeCompare(b.at));
  const vals = all.filter((r) => r.value !== null).map((r) => r.value as number);
  const n = all.length, nok = all.filter((r) => !r.ok).length;
  if (!vals.length) return { n, nok, mean: null, sd: null, min: null, max: null, cp: null, cpk: null, last: all[n - 1] ?? null };
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = vals.length > 1 ? Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length - 1)) : null;
  const l = all[n - 1];
  let cp: number | null = null, cpk: number | null = null;
  if (vals.length >= 25 && sd && sd > 0 && l.usg !== null && l.osg !== null) { cp = (l.osg - l.usg) / (6 * sd); cpk = Math.min(l.osg - mean, mean - l.usg) / (3 * sd); }
  return { n, nok, mean, sd, min: Math.min(...vals), max: Math.max(...vals), cp, cpk, last: l };
}
export const recordsOf = (s: AppState, dokId: string) => (s.pkRecords ?? []).filter((r) => r.dokId === dokId);
/** Werte für einen Fehlerort der Fehleraufnahme aus Team / Arbeitsplatz ableiten */
export function fehlerortFor(team: string, machine: string): string {
  const t = `${team} ${machine}`.toLowerCase();
  if (/säge|saege|zuschnitt/.test(t)) return 'Zuschnitt / Sägen';
  if (/stanz/.test(t)) return 'Stanzerei';
  if (/bieg|umform|press/.test(t)) return 'Umformung';
  if (/beschicht|lack/.test(t)) return 'Beschichtung / Lackierung';
  if (/versand|verpack|logistik/.test(t)) return 'Verpackung / Versand';
  if (/endkontrolle/.test(t)) return 'Endkontrolle';
  return 'Montage';
}

// ---------- KI-Helfer (regelbasiert, immer Vorschlag) ----------
export interface PkHint { id: string; title: string; text: string; apply?: Partial<Pruefkarte> }

const LAUT = /säge|saege|stanz|press|schleif|fräs|fraes|richt|schlag|hammer/i;
const SPAN = /säge|saege|fräs|fraes|dreh|bohr|schleif|entgrat|stanz|bieg|schneid|zuschnitt/i;
/** Nur Längeneinheiten lassen sich in mm umrechnen – sonst kein ISO-2768-Vorschlag */
const toMm = (v: number, e: string): number | null => (e === 'mm' ? v : e === 'm' ? v * 1000 : e === 'cm' ? v * 10 : e === 'µm' ? v / 1000 : null);

/** Hinweise und Vorschläge zur Prüfkarte – nichts wird automatisch geändert */
export function cardHints(s: AppState, d: Dokument, c: Pruefkarte): PkHint[] {
  const out: PkHint[] = [];
  const add = (title: string, text: string, apply?: Partial<Pruefkarte>) => out.push({ id: uid(), title, text, apply });
  const where = `${c.team} ${c.machine} ${d.title} ${d.process}`;
  const setM = (id: string, p: Partial<PkMerkmal>): Partial<Pruefkarte> => ({ merkmale: c.merkmale.map((m) => (m.id === id ? { ...m, ...p } : m)) });
  const multi = c.merkmale.length > 1;

  c.merkmale.forEach((m, i) => {
    const pre = multi ? `Merkmal ${i + 1}: ` : '';
    // 1) Toleranz fehlt → Allgemeintoleranz aus den Toleranztabellen (ISO 2768)
    const mm = toMm(m.soll, m.einheit);
    if (m.art === 'mess' && mm !== null && m.plus === 0 && m.minus === 0 && m.soll > 0) {
      for (const cls of ['m', 'f']) {
        const hit = lookupTol(s.norms ?? [], `ISO 2768-${cls}`, 'linear', mm, null, null);
        if ('plus' in hit) add(`${pre}Toleranz aus ISO 2768-${cls}`, `Bei „${m.merkmal || 'Merkmal'}“ steht keine Toleranz. Laut Toleranztabellen gilt ${hit.ref}. Nur übernehmen, wenn die Zeichnung diese Allgemeintoleranz angibt.`, setM(m.id, { plus: hit.plus, minus: hit.minus, stellen: Math.max(m.stellen, dez(hit.plus), dez(hit.minus)) }));
      }
    }
    // 2) Prüfmittel-Eignung: Toleranzfeld mindestens 10 × Auflösung (Faustregel der Messtechnik)
    if (m.art === 'mess' && m.plus > m.minus) {
      const res = mittelResolution(s, m.mittel);
      const feld = m.plus - m.minus;
      if (customMittel(s, m.mittel)?.art === 'attr') { /* Hinweis unten */ }
      else if (m.einheit === '°' && isBuiltinMittel(m.mittel) && m.mittel !== 'winkelmesser' && m.mittel !== 'lehre') add(`${pre}Prüfmittel passt nicht zum Winkel`, `Ein Winkel wird nicht mit ${PK_MITTEL_LABEL[m.mittel]} gemessen.`, setM(m.id, { mittel: 'winkelmesser' }));
      else if (res?.mm && toMm(feld, m.einheit) !== null && toMm(feld, m.einheit)! < res.mm * 10) {
        const better: PkMittel = toMm(feld, m.einheit)! >= 0.1 ? 'messschieber' : 'messuhr';
        add(`${pre}Prüfmittel zu ungenau`, `Toleranzfeld ${fmtZahl(feld, stellen(m))} ${m.einheit}, ${mittelLabel(s, m.mittel)} zeigt nur ${String(res.mm).replace('.', ',')} mm an. Faustregel: Das Toleranzfeld sollte mindestens 10-mal so groß sein wie der kleinste Ablesewert.`, better !== m.mittel ? setM(m.id, { mittel: better }) : undefined);
      }
    }
    const cmA = customMittel(s, m.mittel);
    if (m.art === 'mess' && cmA?.art === 'attr') add(`${pre}Prüfmittel passt nicht`, `„${cmA.name}“ ist als i.O./n.i.O.-Prüfmittel angelegt – für einen Messwert ein messendes Prüfmittel wählen.`);
    if (m.art === 'attr' && (cmA ? cmA.art === 'mess' : m.mittel !== 'sicht' && m.mittel !== 'lehre')) add(`${pre}Prüfmittel passt nicht`, `Für eine i.O./n.i.O.-Bewertung ist „${mittelLabel(s, m.mittel)}“ ungewöhnlich – meist Sichtprüfung oder eine Lehre.`, setM(m.id, { mittel: 'sicht' }));
    // 3) Prüfstelle im Bild nicht markiert
    if (multi && c.photo && !c.marks.some((k) => k.m === m.id)) add(`${pre}nicht im Bild markiert`, `Zeichne für „${m.merkmal || 'Merkmal ' + (i + 1)}“ einen Pfeil oder eine Markierung – sie bekommt automatisch die Nummer ${i + 1}.`);
    // 4) Prüfergebnisse: Prozess fähig?
    const st = mStats(recordsOf(s, d.id).filter((r) => r.merkmalId === m.id));
    if (st.cpk !== null && st.cpk < 1.33) add(`${pre}Prozess nicht fähig (Cpk ${fmtZahl(st.cpk, 2)})`, `Aus ${st.n} Messwerten ergibt sich Cpk ${fmtZahl(st.cpk, 2)} – üblich gefordert sind mindestens 1,33. Ursache klären (Maschine, Werkzeug, Spannung) und bis dahin das Prüfintervall verdichten.`, m.intervall === 'n' && m.n > 2 ? setM(m.id, { n: Math.max(2, Math.floor(m.n / 2)) }) : undefined);
    else if (st.n >= 3 && st.nok / st.n > 0.05) add(`${pre}viele n.i.O.-Ergebnisse`, `${st.nok} von ${st.n} Prüfungen waren n.i.O. (${Math.round((st.nok / st.n) * 100)} %). Prüfintervall verdichten und Ursache analysieren.`, m.intervall === 'n' && m.n > 2 ? setM(m.id, { n: Math.max(2, Math.floor(m.n / 2)) }) : undefined);
  });

  // 5) Arbeitssicherheit nach Art des Arbeitsplatzes
  const psa = new Set(c.psa);
  const need: PkPsa[] = [];
  if (SPAN.test(where)) need.push('handschuhe', 'brille');
  if (LAUT.test(where)) need.push('gehoer');
  const missing = need.filter((p) => !psa.has(p));
  if (missing.length) add('Schutzausrüstung ergänzen?', `An „${c.machine || d.title}“ ist üblicherweise vorgeschrieben: ${missing.map((p) => PK_PSA_LABEL[p]).join(', ')}. Bitte mit der Gefährdungsbeurteilung abgleichen.`, { psa: [...c.psa, ...missing] });
  // 6) Reaktion bei n.i.O. kurz halten
  if (wortAnzahl(c.aktion) > MAX_AKTION_WORTE) add('Reaktion zu lang', `„${c.aktion}“ hat ${wortAnzahl(c.aktion)} Worte. An der Maschine zählt ein Blick – höchstens ${MAX_AKTION_WORTE}.`, { aktion: PK_REAKTION_TEXT[c.reaktion] });
  // 7) Prüfstelle im Bild markiert?
  if (c.photo && !c.marks.length) add('Prüfstelle nicht markiert', 'Im Foto ist noch nichts eingezeichnet. Ein Pfeil zur Messstelle und die Anlagekante (Nullpunkt) verhindern Messfehler – auch ohne Sprachkenntnisse.');
  // 8) Daten aus der Fehleraufnahme: Häufen sich Meldungen zu diesem Artikel?
  const art = c.article.trim().toLowerCase();
  if (art) {
    const recent = (s.defects ?? []).filter((x) => x.article.trim().toLowerCase().includes(art) && daysBetween(x.createdAt.slice(0, 10), todayISO()) <= 90);
    if (recent.length >= 2) {
      const dense = c.merkmale.find((m) => m.intervall === 'n' && m.n > 2);
      add('Fehlermeldungen zu diesem Artikel', `In den letzten 90 Tagen gab es ${recent.length} Fehlermeldungen zu ${c.article} (${recent.slice(0, 3).map((x) => x.nr).join(', ')}${recent.length > 3 ? ' …' : ''}). ${dense ? `Prüfintervall von „${dense.merkmal}“ vorübergehend verdichten: jedes ${Math.max(2, Math.floor(dense.n / 2))}. statt jedes ${dense.n}. Teil?` : 'Prüfintervall und Merkmale überprüfen.'}`, dense ? setM(dense.id, { n: Math.max(2, Math.floor(dense.n / 2)) }) : undefined);
    }
  }
  if (!out.length) add('Keine Auffälligkeiten', 'Pflichtangaben vollständig, Prüfmittel passen zur Toleranz, Schutzausrüstung und Reaktion sind festgelegt. Die fachliche Prüfung bleibt bei dir.');
  return out;
}
