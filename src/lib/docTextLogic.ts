// Textschicht hochgeladener PDFs (Paket 3.1): reine Logik ohne pdf.js und ohne Store – auch unter `node --test`.
//   · Zeilen aus Textstücken (Sortierung nach Y/X, damit Spalten und Tabellen keine Schein-Unterschiede erzeugen)
//   · vorsichtige Normalisierung (Trennstrich am Zeilenende nur vor Kleinbuchstabe)
//   · Ergebnisstatus mit ehrlichen Meldungen (nie stilles „0 Änderungen“, wenn nichts lesbar war)
//   · deterministischer Vergleich zweier Fassungen (Zeilen-Unterschiede je Seite, „geändert“ nur bei klar ähnlichen Zeilen, Zahlen markiert)
//   · einfache Wortsuche für den lokalen Prototyp-Modus (Supabase sucht serverseitig mit tsvector „german“)

/** Grenzen je Revision (der Server prüft 200000 Zeichen und 1000 Seiten nochmals hart) */
export const MAX_PAGES_READ = 300;
export const MAX_CHARS = 200_000;
export const MAX_PAGES_TOTAL = 1000;
/** Lesezeit für das Auslesen im Browser; danach Abbruch ohne Speichern */
export const READ_TIMEOUT_MS = 60_000;

export type DocTextStatus = 'ok' | 'teilweise' | 'leer' | 'geschuetzt' | 'zu_gross';

/** Textstück in Ansichtskoordinaten (x nach rechts, y nach unten, Punkte) */
export interface RawItem { str: string; x: number; y: number; h: number; w?: number }

/** Mindestens drei Buchstaben oder Ziffern: sonst gilt die Seite als „ohne Text“ */
export const pageHasText = (t: string): boolean => (t.match(/[\p{L}\p{N}]/gu) ?? []).length >= 3;

/** Textstücke einer Seite → Zeilen in Leserichtung (oben nach unten, links nach rechts) */
export function pageLines(items: RawItem[]): string[] {
  const its = items.filter((i) => i.str && Number.isFinite(i.x) && Number.isFinite(i.y));
  its.sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: RawItem[][] = [];
  let rowY = 0, rowH = 1;
  for (const it of its) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(it.y - rowY) <= Math.max(rowH, 4) * 0.55) last.push(it);
    else { rows.push([it]); rowY = it.y; rowH = Math.max(it.h, 1); }
  }
  return rows.map((r) => {
    r.sort((a, b) => a.x - b.x);
    let s = '';
    r.forEach((it, i) => {
      if (i > 0) {
        const p = r[i - 1];
        const gap = it.x - (p.x + (p.w ?? 0));
        if (p.w === undefined || gap > 0.2 * Math.max(it.h, 1)) s += ' ';
      }
      s += it.str;
    });
    return s;
  });
}

const CONTINUES = /^(und|oder|bzw\.?|sowie)\b/i;
/**
 * Zeilen einer Seite → Text. Trennstrich am Zeilenende wird nur zusammengezogen, wenn davor ein Kleinbuchstabe und danach ein
 * Kleinbuchstabe steht („Dich-“ + „tung“). Teilenummern („AB-“ + „12“), Kürzel („ISO-“ + „norm“), negative Zahlen und „Be- und Entladen“ bleiben.
 */
export function normalizeLines(lines: string[]): string {
  const clean = lines
    .map((l) => l.normalize('NFC').replace(/­(?=\s*$)/g, '-').replace(/­/g, '').replace(/[\u0000-\u001f\u007f  -​ 　]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < clean.length; i++) {
    let cur = clean[i];
    while (/\p{Ll}-$/u.test(cur) && i + 1 < clean.length && /^\p{Ll}/u.test(clean[i + 1]) && !CONTINUES.test(clean[i + 1])) {
      cur = cur.slice(0, -1) + clean[i + 1];
      i++;
    }
    out.push(cur);
  }
  return out.join('\n');
}

export interface DocTextResult {
  status: DocTextStatus;
  /** Text je Seite (Index 0 = Seite 1), nur die gespeicherten Seiten */
  pages: string[];
  pagesTotal: number; pagesRead: number; pagesEmpty: number;
  chars: number;
  /** ab dieser Seite gekürzt (nur bei „teilweise“) */
  truncatedFrom: number | null;
}

const empty = (status: DocTextStatus, pagesTotal: number, pagesEmpty = 0): DocTextResult => ({ status, pages: [], pagesTotal, pagesRead: 0, pagesEmpty, chars: 0, truncatedFrom: null });
export const protectedResult = (): DocTextResult => empty('geschuetzt', 0);
export const tooBigResult = (pagesTotal: number): DocTextResult => empty('zu_gross', Math.max(0, Math.min(pagesTotal, 100000)));

/**
 * Seitentexte (in Seitenreihenfolge, so viele wie gelesen wurden) → Ergebnis.
 * ok = alle Seiten gelesen; teilweise = gekürzt ab Seite n (Seiten- oder Zeichenlimit); leer = keine Seite mit lesbarem Text;
 * zu_gross = mehr als MAX_PAGES_TOTAL Seiten oder schon die erste Textseite sprengt das Zeichenlimit (nichts gespeichert).
 */
export function buildDocText(pageTexts: string[], pagesTotal: number): DocTextResult {
  if (pagesTotal > MAX_PAGES_TOTAL) return tooBigResult(pagesTotal);
  const kept: string[] = [];
  let chars = 0, stop: number | null = null;
  for (let i = 0; i < pageTexts.length; i++) {
    const t = pageTexts[i];
    if (i >= MAX_PAGES_READ || chars + t.length > MAX_CHARS) { stop = i + 1; break; }
    kept.push(t); chars += t.length;
  }
  const withText = kept.filter(pageHasText).length;
  const pagesEmpty = kept.length - withText;
  if (stop === null && kept.length < pagesTotal) stop = kept.length + 1; // weniger Seiten übergeben als das Dokument hat
  if (withText === 0) {
    // Alle Seiten geprüft und kein Text: „leer“. Nur ein Teil geprüft: wir behaupten nichts über den Rest.
    return stop === null ? empty('leer', pagesTotal, pagesTotal) : tooBigResult(pagesTotal);
  }
  if (stop === null) return { status: 'ok', pages: kept, pagesTotal, pagesRead: kept.length, pagesEmpty, chars, truncatedFrom: null };
  return { status: 'teilweise', pages: kept, pagesTotal, pagesRead: kept.length, pagesEmpty, chars, truncatedFrom: kept.length + 1 };
}

export interface DocTextMetaLike { status: DocTextStatus; pagesTotal: number; pagesRead: number; pagesEmpty: number; chars: number; truncatedFrom: number | null }
export interface StatusText { tone: 'ok' | 'warn' | 'info'; title: string; detail: string }
const nf = (n: number) => n.toLocaleString('de-DE');
/** Meldung zum Ergebnis – ehrlich und ohne Raten, ob Scan oder Pfadschrift */
export function describeStatus(m: DocTextMetaLike | null | undefined): StatusText {
  if (!m) return { tone: 'info', title: 'Noch nicht ausgelesen', detail: 'Der Text dieser PDF wurde noch nicht gelesen. Suche und Textvergleich funktionieren erst danach.' };
  switch (m.status) {
    case 'ok': return { tone: 'ok', title: 'Text gelesen', detail: `${m.pagesRead} ${m.pagesRead === 1 ? 'Seite' : 'Seiten'}, ${nf(m.chars)} Zeichen${m.pagesEmpty ? `; ${m.pagesEmpty} ${m.pagesEmpty === 1 ? 'Seite' : 'Seiten'} ohne lesbaren Text` : ''}.` };
    case 'teilweise': return { tone: 'warn', title: 'Nur teilweise gelesen', detail: `Seiten 1–${m.pagesRead} von ${m.pagesTotal}, gekürzt ab Seite ${m.truncatedFrom ?? m.pagesRead + 1} (Grenze: ${MAX_PAGES_READ} Seiten und ${nf(MAX_CHARS)} Zeichen). Suche und Vergleich gelten nur für den gelesenen Teil.` };
    case 'leer': return { tone: 'warn', title: 'Keine lesbare Textschicht', detail: 'Vermutlich Scan oder Schrift als Pfade. Suche und Textvergleich sind für diese Datei nicht möglich; verglichen werden nur Prüfsumme und Seitenanzahl.' };
    case 'geschuetzt': return { tone: 'warn', title: 'Kennwortgeschützt', detail: 'Die PDF ist mit einem Kennwort geschützt, der Text kann nicht gelesen werden.' };
    case 'zu_gross': return { tone: 'warn', title: 'Zu umfangreich zum Auslesen', detail: `Mehr als ${MAX_PAGES_TOTAL} Seiten oder mehr Text als das Limit von ${nf(MAX_CHARS)} Zeichen erlaubt. Es wurde nichts gespeichert.` };
  }
}

// ---------------------------------------------------------------------------------------------------
// Vergleich
// ---------------------------------------------------------------------------------------------------
export interface Seg { t: string; n?: boolean }
export interface CompareItem { kind: 'neu' | 'entfernt' | 'geaendert'; text: string; /** nur bei geaendert */ old?: string; oldSegs?: Seg[]; newSegs?: Seg[]; numbersChanged?: boolean }
export interface PageChange { page: number; pageOld?: number; kind: 'geaendert' | 'neu' | 'entfernt' | 'verschoben'; items: CompareItem[]; coarse?: boolean }
export interface CompareSide { label: string; sha: string; data: { status: DocTextStatus; pagesTotal: number; pages: string[]; truncatedFrom: number | null } | null }
export interface CompareResult {
  /** false: kein Textvergleich möglich (Grund steht in `reason`) */
  comparable: boolean;
  reason: string;
  notes: string[];
  sameFile: boolean;
  pagesA: number | null; pagesB: number | null;
  counts: { neu: number; geaendert: number; entfernt: number; verschoben: number; zahlen: number };
  changes: PageChange[];
}

// Ohne Lookbehind (ältere Tablets): Gruppe 1 = Zeichen davor, Gruppe 2 = Zahl mit Vorzeichen („Ø12“ → 12, „10-5“ → 10 und 5)
const NUM = /(^|\D)([-−+±]?(?:\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?))/gu;
/** Zahl in Vergleichsform: deutsches Dezimalkomma und Tausenderpunkt, „12,50“ = „12.5“; führende Nullen (Teilenummern) bleiben */
export function canonNumber(raw: string): string {
  let s = raw.replace('−', '-').replace(/^\+/, '');
  const neg = s.startsWith('-') || s.startsWith('±');
  const sign = s.startsWith('±') ? '±' : neg ? '-' : '';
  s = s.replace(/^[-±]/, '');
  s = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(',', '.');
  if (/^0\d/.test(s)) return sign + s;
  const n = Number(s);
  return sign + (Number.isFinite(n) ? String(n) : s);
}
const numbersOf = (s: string) => Array.from(s.matchAll(NUM), (m) => ({ raw: m[2], at: (m.index ?? 0) + m[1].length, canon: canonNumber(m[2]) }));

/** Zahlen, die sich zwischen zwei Zeilen geändert haben, markiert (Wortlaut sonst gleich oder ähnlich) */
export function markNumbers(a: string, b: string): { oldSegs: Seg[]; newSegs: Seg[]; changed: boolean } {
  const na = numbersOf(a), nb = numbersOf(b);
  const flagA = new Array<boolean>(na.length).fill(false), flagB = new Array<boolean>(nb.length).fill(false);
  if (na.length === nb.length) na.forEach((x, i) => { if (x.canon !== nb[i].canon) { flagA[i] = true; flagB[i] = true; } });
  else {
    const rest = new Map<string, number>();
    nb.forEach((x) => rest.set(x.canon, (rest.get(x.canon) ?? 0) + 1));
    na.forEach((x, i) => { const c = rest.get(x.canon) ?? 0; if (c > 0) rest.set(x.canon, c - 1); else flagA[i] = true; });
    const rest2 = new Map<string, number>();
    na.forEach((x) => rest2.set(x.canon, (rest2.get(x.canon) ?? 0) + 1));
    nb.forEach((x, i) => { const c = rest2.get(x.canon) ?? 0; if (c > 0) rest2.set(x.canon, c - 1); else flagB[i] = true; });
  }
  const segs = (s: string, ns: { raw: string; at: number }[], fl: boolean[]): Seg[] => {
    const out: Seg[] = []; let p = 0;
    ns.forEach((x, i) => { if (!fl[i]) return; if (x.at > p) out.push({ t: s.slice(p, x.at) }); out.push({ t: x.raw, n: true }); p = x.at + x.raw.length; });
    if (p < s.length) out.push({ t: s.slice(p) });
    return out;
  };
  return { oldSegs: segs(a, na, flagA), newSegs: segs(b, nb, flagB), changed: flagA.some(Boolean) || flagB.some(Boolean) };
}

const words = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
const stripNums = (s: string) => s.replace(NUM, '$1#');
/** Ähnlichkeit 0..1 zweier Zeilen: nur Zahlen anders = 1, sonst Wortüberlappung */
export function lineSimilarity(a: string, b: string): number {
  if (stripNums(a) === stripNums(b)) return 1;
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let inter = 0;
  x.forEach((w) => { if (y.has(w)) inter++; });
  return inter / (x.size + y.size - inter);
}

type Op = { t: '=' | '-' | '+'; s: string };
const LCS_LIMIT = 2_000_000;
/** Zeilen-Unterschied (längste gemeinsame Folge); sehr große Seiten: grober Mengenvergleich, `coarse` = true */
export function diffLines(a: string[], b: string[]): { ops: Op[]; coarse: boolean } {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length, eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const x = a.slice(s, ea), y = b.slice(s, eb);
  const ops: Op[] = a.slice(0, s).map((t) => ({ t: '=' as const, s: t }));
  let coarse = false;
  if (x.length * y.length > LCS_LIMIT) {
    coarse = true;
    const cnt = new Map<string, number>();
    y.forEach((l) => cnt.set(l, (cnt.get(l) ?? 0) + 1));
    const rem: string[] = [];
    x.forEach((l) => { const c = cnt.get(l) ?? 0; if (c > 0) cnt.set(l, c - 1); else rem.push(l); });
    const cnt2 = new Map<string, number>();
    x.forEach((l) => cnt2.set(l, (cnt2.get(l) ?? 0) + 1));
    const add: string[] = [];
    y.forEach((l) => { const c = cnt2.get(l) ?? 0; if (c > 0) cnt2.set(l, c - 1); else add.push(l); });
    rem.forEach((l) => ops.push({ t: '-', s: l }));
    add.forEach((l) => ops.push({ t: '+', s: l }));
  } else {
    const n = x.length, m = y.length, w = m + 1;
    const L = new Int32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = x[i] === y[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (x[i] === y[j]) { ops.push({ t: '=', s: x[i] }); i++; j++; } else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) ops.push({ t: '-', s: x[i++] }); else ops.push({ t: '+', s: y[j++] });
    }
    while (i < n) ops.push({ t: '-', s: x[i++] });
    while (j < m) ops.push({ t: '+', s: y[j++] });
  }
  b.slice(eb).forEach((t) => ops.push({ t: '=', s: t }));
  return { ops, coarse };
}

const SIMILAR = 0.5;
/** Unterschiede einer Seite: Zeilenabschnitte, in denen eine Zeile durch eine ähnliche ersetzt wurde, zählen als „geändert“ */
export function pageItems(oldText: string, newText: string): { items: CompareItem[]; coarse: boolean } {
  const { ops, coarse } = diffLines(oldText.split('\n').filter(Boolean), newText.split('\n').filter(Boolean));
  const items: CompareItem[] = [];
  for (let k = 0; k < ops.length;) {
    if (ops[k].t === '=') { k++; continue; }
    const dels: string[] = [], adds: string[] = [];
    while (k < ops.length && ops[k].t !== '=') { (ops[k].t === '-' ? dels : adds).push(ops[k].s); k++; }
    let ptr = 0;
    const paired = new Map<number, number>();
    dels.forEach((d, di) => {
      for (let j = ptr; j < adds.length; j++) if (lineSimilarity(d, adds[j]) >= SIMILAR) { paired.set(di, j); ptr = j + 1; return; }
    });
    const pairedAdds = new Set(paired.values());
    let nextAdd = 0;
    dels.forEach((d, di) => {
      const j = paired.get(di);
      if (j === undefined) { items.push({ kind: 'entfernt', text: d }); return; }
      for (; nextAdd < j; nextAdd++) if (!pairedAdds.has(nextAdd)) items.push({ kind: 'neu', text: adds[nextAdd] });
      nextAdd = j + 1;
      const mk = markNumbers(d, adds[j]);
      items.push({ kind: 'geaendert', text: adds[j], old: d, oldSegs: mk.oldSegs, newSegs: mk.newSegs, numbersChanged: mk.changed });
    });
    for (; nextAdd < adds.length; nextAdd++) if (!pairedAdds.has(nextAdd)) items.push({ kind: 'neu', text: adds[nextAdd] });
  }
  return { items, coarse };
}

const noText = (s: CompareSide) => !s.data || s.data.status === 'leer' || s.data.status === 'geschuetzt' || s.data.status === 'zu_gross';
/** Deterministischer Textvergleich zweier Fassungen (a = älter, b = neuer). Ohne lesbaren Text: klare Meldung statt „0 Änderungen“. */
export function compareDocTexts(a: CompareSide, b: CompareSide): CompareResult {
  const base: CompareResult = { comparable: false, reason: '', notes: [], sameFile: a.sha === b.sha, pagesA: a.data?.pagesTotal || null, pagesB: b.data?.pagesTotal || null, counts: { neu: 0, geaendert: 0, entfernt: 0, verschoben: 0, zahlen: 0 }, changes: [] };
  if (base.sameFile) return { ...base, comparable: true, reason: 'Beide Fassungen enthalten dieselbe Datei (gleiche Prüfsumme) – es gibt keinen Unterschied.' };
  if (noText(a) || noText(b)) {
    const who = [a, b].filter(noText).map((s) => s.label).join(' und ');
    const facts: string[] = ['Die Dateien sind nicht identisch (unterschiedliche Prüfsumme).'];
    if (base.pagesA && base.pagesB) facts.push(base.pagesA === base.pagesB ? `Beide haben ${base.pagesA} Seiten.` : `Seitenanzahl: ${base.pagesA} → ${base.pagesB}.`);
    const why = [a, b].filter(noText).map((s) => `${s.label}: ${describeStatus(s.data ? { status: s.data.status, pagesTotal: s.data.pagesTotal, pagesRead: 0, pagesEmpty: 0, chars: 0, truncatedFrom: null } : null).title}`).join('; ');
    return { ...base, reason: `Kein Textvergleich möglich: für ${who} liegt keine lesbare Textschicht vor (${why}). ${facts.join(' ')}`, notes: [] };
  }
  const A = a.data!, B = b.data!;
  const notes: string[] = [];
  if (A.truncatedFrom || B.truncatedFrom) notes.push(`Gekürzt gelesen (${[A.truncatedFrom ? `${a.label} ab Seite ${A.truncatedFrom}` : '', B.truncatedFrom ? `${b.label} ab Seite ${B.truncatedFrom}` : ''].filter(Boolean).join(', ')}): verglichen wird nur der gelesene Teil.`);
  if (A.pagesTotal !== B.pagesTotal) notes.push(`Seitenanzahl: ${A.pagesTotal} → ${B.pagesTotal}.`);
  // Seiten mit ganz gleichem Text, die ihre Nummer gewechselt haben, sind „verschoben“; der Rest wird der Reihe nach verglichen
  const na = A.pages.length, nb = B.pages.length;
  const usedA = new Set<number>(), usedB = new Set<number>();
  const changes: PageChange[] = [];
  for (let i = 0; i < Math.min(na, nb); i++) if (A.pages[i] === B.pages[i]) { usedA.add(i); usedB.add(i); }
  const free = new Map<string, number[]>();
  B.pages.forEach((t, j) => { if (!usedB.has(j) && pageHasText(t)) free.set(t, [...(free.get(t) ?? []), j]); });
  A.pages.forEach((t, i) => {
    if (usedA.has(i) || !pageHasText(t)) return;
    const js = free.get(t);
    if (js?.length) { const j = js.shift()!; usedA.add(i); usedB.add(j); changes.push({ page: j + 1, pageOld: i + 1, kind: 'verschoben', items: [] }); }
  });
  const restA = A.pages.map((_, i) => i).filter((i) => !usedA.has(i));
  const restB = B.pages.map((_, j) => j).filter((j) => !usedB.has(j));
  for (let k = 0; k < Math.max(restA.length, restB.length); k++) {
    const i = restA[k], j = restB[k];
    if (i !== undefined && j !== undefined) {
      const { items, coarse } = pageItems(A.pages[i], B.pages[j]);
      if (items.length) changes.push({ page: j + 1, pageOld: i !== j ? i + 1 : undefined, kind: 'geaendert', items, coarse });
    } else if (j !== undefined) {
      if (B.truncatedFrom && j + 1 >= B.truncatedFrom) continue;
      const items = B.pages[j].split('\n').filter(Boolean).map((t): CompareItem => ({ kind: 'neu', text: t }));
      changes.push({ page: j + 1, kind: 'neu', items });
    } else if (i !== undefined) {
      const items = A.pages[i].split('\n').filter(Boolean).map((t): CompareItem => ({ kind: 'entfernt', text: t }));
      changes.push({ page: i + 1, kind: 'entfernt', items });
    }
  }
  changes.sort((x, y) => x.page - y.page);
  const counts = { neu: 0, geaendert: 0, entfernt: 0, verschoben: 0, zahlen: 0 };
  changes.forEach((c) => { if (c.kind === 'verschoben') counts.verschoben++; c.items.forEach((it) => { counts[it.kind]++; if (it.numbersChanged) counts.zahlen++; }); });
  if (changes.some((c) => c.coarse)) notes.push('Sehr große Seite: grober Vergleich (Zeilen werden nicht der Reihenfolge nach abgeglichen).');
  return { ...base, comparable: true, notes, counts, changes, reason: changes.length ? '' : 'Im gelesenen Text wurden keine Unterschiede gefunden.' };
}

export const compareHeadline = (c: CompareResult): string => {
  const p = [c.counts.neu && `${c.counts.neu} neu`, c.counts.geaendert && `${c.counts.geaendert} geändert`, c.counts.entfernt && `${c.counts.entfernt} entfernt`, c.counts.verschoben && `${c.counts.verschoben} ${c.counts.verschoben === 1 ? 'Seite verschoben' : 'Seiten verschoben'}`].filter(Boolean);
  return p.length ? p.join(', ') : 'Keine Unterschiede im Text';
};

// ---------------------------------------------------------------------------------------------------
// Einfache Wortsuche (lokaler Prototyp-Modus)
// ---------------------------------------------------------------------------------------------------
export interface LocalHit { page: number; snippet: string }
const SNIP = 60;
function snippetOf(text: string, from: number, len: number): string {
  const a = Math.max(0, from - SNIP), b = Math.min(text.length, from + len + SNIP);
  const flat = (s: string) => s.replace(/\s+/g, ' ');
  return `${a > 0 ? '… ' : ''}${flat(text.slice(a, from))}«${flat(text.slice(from, from + len))}»${flat(text.slice(from + len, b))}${b < text.length ? ' …' : ''}`;
}
/** Suchbegriffe: Wörter (UND), "Satz" in Anführungszeichen, -Ausschluss. Wortanfang genügt (grobe Wortformen: gleiche ersten Buchstaben). */
export function parseQuery(q: string): { words: string[]; phrases: string[]; not: string[] } {
  const phrases = Array.from(q.matchAll(/"([^"]+)"/g), (m) => m[1].toLowerCase().trim()).filter(Boolean);
  const rest = q.replace(/"[^"]*"/g, ' ');
  const words: string[] = [], not: string[] = [];
  rest.split(/\s+/).filter(Boolean).forEach((w) => {
    const neg = w.startsWith('-');
    const t = w.replace(/^-/, '').toLowerCase().replace(/[^\p{L}\p{N}.,]+/gu, '');
    if (t.length < 2) return;
    (neg ? not : words).push(t);
  });
  return { words, phrases, not };
}
const stem = (w: string) => (w.length >= 7 ? w.slice(0, w.length - 2) : w.length >= 5 ? w.slice(0, w.length - 1) : w);
/** Seiten einer Revision, die zur Suche passen (leer = Revision passt nicht). Alle Wörter müssen in der Revision vorkommen. */
export function searchPagesLocal(pages: string[], query: string): LocalHit[] {
  const q = parseQuery(query);
  if (!q.words.length && !q.phrases.length) return [];
  const lower = pages.map((p) => p.toLowerCase());
  const all = lower.join('\n');
  const has = (t: string, w: string) => t.includes(stem(w));
  if (q.not.some((w) => has(all, w))) return [];
  if (!q.words.every((w) => has(all, w)) || !q.phrases.every((p) => all.includes(p))) return [];
  const terms = [...q.words.map(stem), ...q.phrases];
  const hits: LocalHit[] = [];
  lower.forEach((t, i) => {
    const pos = terms.map((w) => t.indexOf(w)).filter((x) => x >= 0).sort((a, b) => a - b);
    if (!pos.length) return;
    const w = terms.find((x) => t.indexOf(x) === pos[0]) ?? terms[0];
    const len = Math.max(w.length, /^[\p{L}\p{N}]+/u.exec(pages[i].slice(pos[0]))?.[0].length ?? w.length);
    hits.push({ page: i + 1, snippet: snippetOf(pages[i], pos[0], q.phrases.includes(w) ? w.length : len) });
  });
  return hits.slice(0, 3);
}
