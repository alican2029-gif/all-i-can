// Datei-Import (Phase D, 6a-1): Word, Excel, CSV und Text im Browser auslesen, KI-Antworten prüfen und der Regel-Ersatz
// ohne KI. Reine Logik, auch unter `node --test`. Gelesen wird nur der sichtbare Inhalt – nie Metadaten (Autor,
// Bearbeiter), Kommentare, Kopf-/Fußzeilen, gelöschte Änderungen, ausgeblendeter Text oder ausgeblendete Blätter.
import JSZip from 'jszip';
import { CL_MAX } from './checklistLogic.ts';
import { redactPersonal } from './liveAiLogic.ts';
import { parseCsv } from './pruefLogic.ts';
import type { AiStep } from './procLogic.ts';

export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
/** Größte entpackte Teildatei in docx/xlsx – darüber wird abgebrochen (Speicher) */
const PART_MAX_BYTES = 20 * 1024 * 1024;
export const IMPORT_MAX = { items: 100, steps: 30, stepTitle: 90, stepText: 900 } as const;
export const IMPORT_ACCEPT = '.docx,.xlsx,.csv,.txt,.pdf';
/** PDF (D7a): höchstens so viele Seiten werden gelesen, der Rest fehlt (sichtbarer Hinweis) */
export const PDF_MAX_PAGES = 10;

export type FileKind = 'docx' | 'xlsx' | 'csv' | 'txt' | 'pdf' | 'scan';
export interface FileText { text: string; kind: FileKind }
/** Meldung für die Oberfläche */
export class ImportError extends Error {}
/** PDF ohne auslesbare Textebene (reiner Scan): die Oberfläche bietet den Scan-Weg an */
export class ScanPdfError extends ImportError { pages = 0 }

const BROKEN = 'Die Datei ist beschädigt oder keine gültige Word- bzw. Excel-Datei.';
const PROTECTED = 'Die Datei ist kennwortgeschützt. Bitte ohne Kennwort speichern und erneut wählen.';
const EMPTY = 'In der Datei wurde kein lesbarer Text gefunden.';

// ---------- kleines XML-Lesen (Office-Dateien) ----------
interface XNode { n: string; a: Record<string, string>; c: XNode[]; t: string }
const unescapeXml = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, e: string) => {
  if (e[0] !== '#') return ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()];
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n <= 0x10ffff ? String.fromCodePoint(n) : m;
});
const local = (name: string) => name.slice(name.indexOf(':') + 1);
/** Baum ohne Namensraum-Präfixe; Attribute unter dem lokalen Namen (r:id → id) */
export function parseXml(src: string): XNode {
  const root: XNode = { n: '', a: {}, c: [], t: '' };
  const stack = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[?!][^>]*>|<(\/)?([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?>|([^<]+)/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const [, cdata, close, name, attrs, self, text] = m;
    const top = stack[stack.length - 1];
    if (cdata !== undefined || text !== undefined) { top.c.push({ n: '#', a: {}, c: [], t: cdata ?? unescapeXml(text) }); continue; }
    if (!name) continue;
    if (close) { if (stack.length > 1) stack.pop(); continue; }
    const a: Record<string, string> = {};
    for (const at of (attrs ?? '').matchAll(/([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) if (!at[1].startsWith('xmlns')) a[local(at[1])] = unescapeXml(at[2] ?? at[3] ?? '');
    const node: XNode = { n: local(name), a, c: [], t: '' };
    top.c.push(node);
    if (!self) stack.push(node);
  }
  return root;
}
const kid = (x: XNode | undefined, n: string) => x?.c.find((c) => c.n === n);
const kids = (x: XNode | undefined, n: string) => x?.c.filter((c) => c.n === n) ?? [];
const textOf = (x: XNode): string => (x.n === '#' ? x.t : x.c.map(textOf).join(''));
const find = (x: XNode, n: string): XNode | undefined => { if (x.n === n) return x; for (const c of x.c) { const r = find(c, n); if (r) return r; } return undefined; };
const isOff = (v: string | undefined) => v === '0' || v === 'false' || v === 'off';

async function part(zip: JSZip, path: string): Promise<XNode | null> {
  const f = zip.file(path);
  if (!f) return null;
  const size = (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
  if (size > PART_MAX_BYTES) throw new ImportError('Der Inhalt ist zu groß. Bitte nur den benötigten Teil in eine neue Datei speichern.');
  return parseXml(await f.async('string'));
}

// ---------- Word ----------
const DOCX_SKIP = new Set(['del', 'moveFrom', 'delText', 'instrText', 'fldData', 'Fallback', 'pPr', 'rPr', 'tblPr', 'tblGrid', 'trPr', 'tcPr', 'sectPr', 'sdtPr', '#']);
function docxInline(x: XNode, boxes: XNode[]): string {
  let out = '';
  for (const c of x.c) {
    if (c.n === 'r') { const v = kid(kid(c, 'rPr'), 'vanish'); if (!v || isOff(v.a.val)) out += docxInline(c, boxes); }
    else if (c.n === 't') out += textOf(c);
    else if (c.n === 'tab') out += ' ';
    else if (c.n === 'br' || c.n === 'cr') out += '\n';
    else if (c.n === 'noBreakHyphen') out += '-';
    else if (c.n === 'txbxContent') boxes.push(c);
    else if (!DOCX_SKIP.has(c.n)) out += docxInline(c, boxes);
  }
  return out;
}
function docxBlocks(x: XNode, out: string[]): void {
  for (const c of x.c) {
    if (c.n === 'p') {
      const boxes: XNode[] = [];
      const t = docxInline(c, boxes).trim();
      if (t) out.push(kid(kid(c, 'pPr'), 'numPr') ? `- ${t}` : t);
      boxes.forEach((b) => docxBlocks(b, out));
    } else if (c.n === 'tbl') {
      for (const tr of kids(c, 'tr')) {
        const pr = kid(tr, 'trPr');
        if (kid(pr, 'del') || kid(pr, 'hidden')) continue;
        const cells = kids(tr, 'tc').map((tc) => { const l: string[] = []; docxBlocks(tc, l); return l.join(' ').replace(/\n/g, ' '); }).filter(Boolean);
        if (cells.length) out.push(cells.join(' | '));
      }
    } else if (!DOCX_SKIP.has(c.n)) docxBlocks(c, out);
  }
}
async function docxText(zip: JSZip): Promise<string> {
  const rels = await part(zip, '_rels/.rels');
  const main = kids(find(rels ?? parseXml(''), 'Relationships'), 'Relationship').find((r) => r.a.Type?.endsWith('/officeDocument'))?.a.Target?.replace(/^\//, '');
  const doc = await part(zip, main || 'word/document.xml');
  const body = doc && find(doc, 'body');
  if (!body) throw new ImportError(BROKEN);
  const out: string[] = [];
  docxBlocks(body, out);
  return out.join('\n');
}

// ---------- Excel ----------
type DateKind = 'd' | 't' | 'dt' | null;
export function dateKind(id: number, code = ''): DateKind {
  if (id === 22) return 'dt';
  if ((id >= 14 && id <= 17) || (id >= 27 && id <= 36) || (id >= 50 && id <= 58)) return 'd';
  if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) return 't';
  const s = code.split(';')[0].replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '').replace(/[_*]./g, '');
  const d = /[yd]/i.test(s) || /mmm/i.test(s), t = /[hs]/i.test(s);
  return d ? (t ? 'dt' : 'd') : t ? 't' : null;
}
/** Excel-Seriennummer → TT.MM.JJJJ [HH:MM] */
export function excelDate(v: number, kind: Exclude<DateKind, null>, date1904 = false): string {
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const day = !date1904 && v < 60 ? v + 1 : v;   // Excel zählt den 29.02.1900 mit, den es nicht gab
  const d = new Date(base + Math.round(day * 1440) * 60000);
  const p = (n: number) => String(n).padStart(2, '0');
  const date = `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
  const time = `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  return kind === 'd' ? date : kind === 't' ? time : `${date} ${time}`;
}
const colOf = (ref: string) => [...ref.replace(/[^A-Z]/gi, '').toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
/** Text eines Zell- oder Sharedstring-Eintrags ohne Lautschrift */
const richText = (x: XNode | undefined): string => (x ? x.c.map((c) => (c.n === 't' ? textOf(c) : c.n === 'r' ? richText(c) : '')).join('') : '');

async function xlsxText(zip: JSZip): Promise<string> {
  const wb = await part(zip, 'xl/workbook.xml');
  if (!wb) throw new ImportError(BROKEN);
  const workbook = find(wb, 'workbook');
  const date1904 = ['1', 'true'].includes(kid(workbook, 'workbookPr')?.a.date1904 ?? '');
  const relRoot = await part(zip, 'xl/_rels/workbook.xml.rels');
  const rels = new Map(kids(relRoot ? find(relRoot, 'Relationships') : undefined, 'Relationship').map((r) => [r.a.Id, r.a.Target ?? '']));
  const sst = await part(zip, 'xl/sharedStrings.xml');
  const shared = kids(sst ? find(sst, 'sst') : undefined, 'si').map(richText);
  const styles = await part(zip, 'xl/styles.xml');
  const sheetStyles = styles ? find(styles, 'styleSheet') : undefined;
  const codes = new Map(kids(kid(sheetStyles, 'numFmts'), 'numFmt').map((f) => [Number(f.a.numFmtId), f.a.formatCode ?? '']));
  const formats = kids(kid(sheetStyles, 'cellXfs'), 'xf').map((x) => dateKind(Number(x.a.numFmtId), codes.get(Number(x.a.numFmtId))));

  const visible = kids(kid(workbook, 'sheets'), 'sheet').filter((s) => !s.a.state || s.a.state === 'visible');
  const sheets: { name: string; lines: string[] }[] = [];
  for (const s of visible) {
    const target = rels.get(s.a.id);
    if (!target) continue;
    const xml = await part(zip, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    const ws = xml && find(xml, 'worksheet');
    if (!ws) continue;   // z. B. Diagrammblatt
    const hidden = kids(kid(ws, 'cols'), 'col').filter((c) => ['1', 'true'].includes(c.a.hidden ?? '')).map((c) => [Number(c.a.min), Number(c.a.max)]);
    const lines: string[] = [];
    for (const row of kids(kid(ws, 'sheetData'), 'row')) {
      if (['1', 'true'].includes(row.a.hidden ?? '')) continue;
      const cells: string[] = [];
      let col = 0;
      for (const c of kids(row, 'c')) {
        col = c.a.r ? colOf(c.a.r) : col + 1;
        if (hidden.some(([a, b]) => col >= a && col <= b)) continue;
        const type = c.a.t ?? 'n';
        const raw = kid(c, 'v');
        let v = '';
        if (type === 'inlineStr') v = richText(kid(c, 'is'));
        else if (!raw) continue;
        else if (type === 's') v = shared[Number(textOf(raw))] ?? '';
        else if (type === 'str' || type === 'd') v = textOf(raw);
        else if (type === 'b') v = textOf(raw) === '1' ? 'WAHR' : 'FALSCH';
        else if (type === 'n') {
          const n = Number(textOf(raw));
          if (!Number.isFinite(n)) continue;
          const kind = formats[Number(c.a.s ?? 0)];
          v = kind && n >= 0 && n < 2958466 ? excelDate(n, kind, date1904) : String(Number(n.toPrecision(12))).replace('.', ',');
        }
        v = v.replace(/\s+/g, ' ').trim();
        if (v) cells.push(v);
      }
      if (cells.length) lines.push(cells.join(' | '));
    }
    if (lines.length) sheets.push({ name: s.a.name ?? '', lines });
  }
  return sheets.map((s) => [...(sheets.length > 1 ? [`## Blatt: ${s.name}`] : []), ...s.lines].join('\n')).join('\n\n');
}

// ---------- alle Formate ----------
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  let t: string;
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { t = new TextDecoder('windows-1252').decode(bytes); }
  if (t.includes('\u0000')) throw new ImportError('Das ist keine Textdatei.');
  return t;
}
/** Steuerzeichen, Leerraum und Leerzeilen aufräumen; E-Mail-Adressen und Telefonnummern entfernen (nur Zusatzschutz) */
export const cleanImportText = (t: string) => t.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g, '')
  .split('\n').map((l) => redactPersonal(l.replace(/\s+/g, ' ').trim())).join('\n').replace(/\n{3,}/g, '\n\n').trim();

// ---------- PDF (D7a) ----------
/** Textzeile einer PDF-Seite in Seiten-Punkten (Ursprung links unten, y nach oben) */
export interface PdfLine { text: string; x: number; y: number; h: number }
export interface PdfPageInput { n: number; w: number; h: number; lines: PdfLine[] }
export interface PdfTextResult { text: string; pages: number; read: number[]; noText: number[]; cut: boolean }
/** Seiten mit weniger lesbaren Zeichen gelten als Scan ohne Textebene */
export const PDF_MIN_CHARS = 30;
const normLine = (t: string) => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();

/** Zeilen einer Seite in Lesereihenfolge: außerhalb der Seite liegender und winziger Text bleibt weg */
export function pdfPageLines(p: PdfPageInput): PdfLine[] {
  const vis = p.lines.filter((l) => l.text.trim() && l.h >= 2 && l.x >= -1 && l.x <= p.w + 1 && l.y >= -1 && l.y <= p.h + 1);
  vis.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: PdfLine[][] = [];
  for (const l of vis) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(r[0].y - l.y) <= 0.5 * Math.max(r[0].h, l.h)) r.push(l); else rows.push([l]);
  }
  return rows.map((r) => {
    r.sort((a, b) => a.x - b.x);
    return { text: r.map((l) => l.text).join(' ').replace(/\s+/g, ' ').trim(), x: r[0].x, y: r[0].y, h: Math.max(...r.map((l) => l.h)) };
  });
}

/** Alle gelesenen Seiten zu einem Text. Zeilen oben/unten, die auf mindestens der Hälfte der Seiten wiederkehren
 *  (Kopf-, Fußzeile, Seitenzahl), werden entfernt – sie enthalten oft Namen. */
export function pdfPagesText(pages: PdfPageInput[], total = pages.length): PdfTextResult {
  const per = pages.map((p) => ({ n: p.n, h: p.h, lines: pdfPageLines(p) }));
  const edge = (p: { h: number }, l: PdfLine) => l.y > p.h * 0.9 || l.y < p.h * 0.1;
  const count = new Map<string, number>();
  for (const p of per) for (const k of new Set(p.lines.filter((l) => edge(p, l)).map((l) => normLine(l.text)))) count.set(k, (count.get(k) ?? 0) + 1);
  const repeated = (k: string) => per.length >= 2 && (count.get(k) ?? 0) >= Math.ceil(per.length / 2);
  const read: number[] = [], noText: number[] = [], out: string[] = [];
  for (const p of per) {
    const keep = p.lines.filter((l) => !(edge(p, l) && repeated(normLine(l.text))));
    const chars = keep.reduce((n, l) => n + l.text.replace(/\s/g, '').length, 0);
    if (chars < PDF_MIN_CHARS) { noText.push(p.n); continue; }
    read.push(p.n);
    out.push(keep.map((l) => l.text).join('\n'));
  }
  return { text: out.join('\n\n'), pages: total, read, noText, cut: total > pages.length };
}

export async function readImportFile(name: string, bytes: Uint8Array): Promise<FileText> {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'doc' || ext === 'xls') throw new ImportError(`Das alte Format .${ext} wird nicht gelesen. Bitte als .${ext}x speichern.`);
  if (!['docx', 'xlsx', 'csv', 'txt'].includes(ext)) throw new ImportError('Bitte eine Datei im Format .docx, .xlsx, .csv oder .txt wählen.');
  const kind = ext as FileKind;
  if (!bytes.length) throw new ImportError('Die Datei ist leer.');
  if (bytes.length > IMPORT_MAX_BYTES) throw new ImportError('Die Datei ist größer als 5 MB.');
  let text: string;
  if (kind === 'docx' || kind === 'xlsx') {
    // Kennwortgeschützte Office-Dateien sind keine ZIP-Dateien, sondern „Compound Files“
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) throw new ImportError(PROTECTED);
    try {
      const zip = await JSZip.loadAsync(bytes);
      text = kind === 'docx' ? await docxText(zip) : await xlsxText(zip);
    } catch (e) {
      if (e instanceof ImportError) throw e;
      throw new ImportError(/encrypted/i.test((e as Error).message) ? PROTECTED : BROKEN);
    }
  } else {
    const raw = decode(bytes);
    text = kind === 'csv' ? parseCsv(raw).map((r) => r.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ')).join('\n') : raw;
  }
  text = cleanImportText(text);
  if (!text) throw new ImportError(EMPTY);
  return { text, kind };
}

/** Feste Zeichengrenze: möglichst am Zeilenende kürzen */
export function limitText(text: string, max: number): { text: string; total: number; cut: boolean } {
  if (text.length <= max) return { text, total: text.length, cut: false };
  const nl = text.lastIndexOf('\n', max);
  return { text: text.slice(0, nl > max * 0.8 ? nl : max).trimEnd(), total: text.length, cut: true };
}

// ---------- KI-Antwort prüfen ----------
type Obj = Record<string, unknown>;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const listOf = (data: unknown, keys: string[]): unknown[] => {
  if (Array.isArray(data)) return data;
  const d = (data ?? {}) as Obj;
  for (const k of keys) if (Array.isArray(d[k])) return d[k] as unknown[];
  return [];
};
export interface ImportItem { text: string; hint: string }
/** Prüfpunkte: 3–300 Zeichen, ohne Doppelte, höchstens 100 – alles Weitere wird verworfen */
export function checkImportItems(data: unknown): ImportItem[] {
  const seen = new Set<string>();
  return listOf(data, ['items', 'punkte', 'suggestions']).flatMap((x) => {
    const o = (typeof x === 'string' ? { text: x } : (x ?? {})) as Obj;
    const text = str(o.text ?? o.title ?? o.frage, CL_MAX.text);
    const key = text.toLocaleLowerCase('de');
    if (text.length < 3 || seen.has(key)) return [];
    seen.add(key);
    return [{ text, hint: str(o.hint ?? o.hinweis, CL_MAX.hint) }];
  }).slice(0, IMPORT_MAX.items);
}
/** Prozessschritte im Format von flowFromSteps */
export function checkImportSteps(data: unknown): AiStep[] {
  return listOf(data, ['steps', 'schritte', 'suggestions']).flatMap((x) => {
    const o = (typeof x === 'string' ? { title: x } : (x ?? {})) as Obj;
    const title = str(o.title ?? o.titel, IMPORT_MAX.stepTitle);
    if (title.length < 3) return [];
    return [{ title, type: str(o.type ?? o.typ, 30), rolle: str(o.rolle ?? o.role, 40), text: str(o.text, IMPORT_MAX.stepText), ja: str(o.ja, IMPORT_MAX.stepTitle), nein: str(o.nein, IMPORT_MAX.stepTitle), danach: str(o.danach, IMPORT_MAX.stepTitle) }];
  }).slice(0, IMPORT_MAX.steps);
}

// ---------- Regel-Ersatz ohne KI ----------
const lines = (text: string) => text.split('\n').filter((l) => !/^## Blatt: /.test(l))
  .map((l) => l.replace(/^\s*(?:[-–•*·]|\d+[.)](?!\d)|[a-z]\))\s*/i, '').trim()).filter((l) => l.length >= 3);
/** Jede Zeile (Listenpunkt, Tabellenzeile) wird ein Prüfpunkt */
export const ruleImportItems = (text: string): ImportItem[] => checkImportItems(lines(text).map((l) => ({ text: l })));
/** Jede Zeile wird ein Schritt; was nicht in den Titel passt, steht in der Arbeitsanweisung */
export const ruleImportSteps = (text: string): AiStep[] => checkImportSteps(lines(text).map((l) => {
  if (l.length <= IMPORT_MAX.stepTitle) return { title: l };
  const cut = l.lastIndexOf(' ', IMPORT_MAX.stepTitle);
  return { title: l.slice(0, cut > 20 ? cut : IMPORT_MAX.stepTitle), text: l };
}));
