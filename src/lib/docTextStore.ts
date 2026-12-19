// Textschicht der Dokument-Dateien (Paket 3.1): auslesen, speichern, abrufen, durchsuchen.
//   Supabase (Bereich „dokumente“): Server-Funktionen document_text_save / document_text_pages / document_search (src/lib/db/doktexte.ts).
//   Lokaler Prototyp-Modus: Text im Zwischenspeicher dieses Geräts (IndexedDB), Suche als einfache Wortsuche.
// Grundsatz: Die Datei ist längst gespeichert, bevor der Text gelesen wird. Ein Fehler beim Auslesen verhindert nie den Upload; er wird nur gemeldet.
import { useSyncExternalStore } from 'react';
import type { DokFile } from '../types';
import { cacheGet, cachePut, getFile } from './fileStore';
import { searchPagesLocal, type DocTextResult, type DocTextStatus } from './docTextLogic';

export interface DocTextMeta { docId: string; rev: number; fileSha: string; status: DocTextStatus; pagesTotal: number; pagesRead: number; pagesEmpty: number; chars: number; truncatedFrom: number | null }
export interface DocTextData extends DocTextMeta { pages: string[] }
export interface DocSearchHit { docId: string; nr: string; title: string; rev: number; revStatus: string; page: number; snippet: string }
export interface SearchCandidate { docId: string; nr: string; title: string; rev: number; revStatus: string; fileSha: string }

export interface DocTextCloud {
  active(): boolean;
  save(docId: string, rev: number, fileSha: string, r: DocTextResult): Promise<DocTextMeta>;
  metas(docId: string): Promise<DocTextMeta[]>;
  pages(docId: string, rev: number): Promise<DocTextData | null>;
  search(query: string, includeOld: boolean): Promise<DocSearchHit[]>;
  /** Wartet, bis ausstehende Speichervorgänge des Dokument-Bereichs (Revision mit neuer Datei) beim Server angekommen sind */
  settled(): Promise<unknown>;
}
let cloud: DocTextCloud | null = null;
export const registerDocTextCloud = (c: DocTextCloud) => { cloud = c; };
const cl = () => (cloud?.active() ? cloud : null);

// ---------- Beobachter für die Oberfläche ----------
let version = 0;
const subs = new Set<() => void>();
const bump = () => { version++; subs.forEach((f) => f()); };
export const useDocTextVersion = (): number => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => version, () => 0);
const running = new Map<string, Promise<ReadOutcome>>();
export const isReading = (docId: string, rev: number): boolean => running.has(`${docId}:${rev}`);

// ---------- lokal (IndexedDB) ----------
const lkey = (docId: string, rev: number) => `doctext:${docId}:${rev}`;
async function localGet(docId: string, rev: number): Promise<DocTextData | null> {
  const b = await cacheGet(lkey(docId, rev));
  if (!b) return null;
  try { return JSON.parse(await b.text()) as DocTextData; } catch { return null; }
}
const localPut = (d: DocTextData) => cachePut(lkey(d.docId, d.rev), new Blob([JSON.stringify(d)], { type: 'application/json' }));
const toMeta = (d: DocTextData): DocTextMeta => ({ docId: d.docId, rev: d.rev, fileSha: d.fileSha, status: d.status, pagesTotal: d.pagesTotal, pagesRead: d.pagesRead, pagesEmpty: d.pagesEmpty, chars: d.chars, truncatedFrom: d.truncatedFrom });

/** Metadaten der Texte aller angegebenen Revisionen (ohne Seitentexte) */
export async function loadMetas(docId: string, revs: number[]): Promise<Map<number, DocTextMeta>> {
  const out = new Map<number, DocTextMeta>();
  const c = cl();
  if (c) (await c.metas(docId)).forEach((m) => out.set(m.rev, m));
  else for (const r of revs) { const d = await localGet(docId, r); if (d) out.set(r, toMeta(d)); }
  return out;
}
/** Seitentexte einer Revision (für den Vergleich) – null: kein Text oder Text passt nicht zur Datei */
export async function loadPages(docId: string, rev: number): Promise<DocTextData | null> {
  const c = cl();
  return c ? c.pages(docId, rev) : localGet(docId, rev);
}

export type ReadOutcome =
  | { ok: true; meta: DocTextMeta }
  | { ok: false; kind: 'nicht_pdf' | 'fehlt' | 'unlesbar' | 'timeout' | 'gesperrt' | 'speichern'; message: string };

export const isPdfFile = (f: Pick<DokFile, 'name' | 'type'> | null | undefined): boolean => !!f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name));

/**
 * Textschicht der Datei einer Revision lesen und speichern. Wirft nie: das Ergebnis sagt, was geschehen ist.
 * revStatus: lokal nötig, um die Sperre ab „in Prüfung“ gleich wie am Server einzuhalten.
 */
export function readAndStoreDocText(a: { docId: string; rev: number; revStatus: string; file: DokFile }): Promise<ReadOutcome> {
  const key = `${a.docId}:${a.rev}`;
  const have = running.get(key);
  if (have) return have;
  const p = (async (): Promise<ReadOutcome> => {
    if (!isPdfFile(a.file)) return { ok: false, kind: 'nicht_pdf', message: 'Nur PDF-Dateien haben eine auslesbare Textschicht.' };
    try {
      const blob = await getFile(`dok:${a.file.id}`);
      if (!blob) return { ok: false, kind: 'fehlt', message: 'Die Datei ist auf diesem Gerät nicht verfügbar und konnte nicht geladen werden.' };
      const { readPdfText, TextReadError } = await import('./pdf/textLayer').then((m) => ({ readPdfText: m.readPdfText, TextReadError: m.TextReadError }));
      let r: DocTextResult;
      try { r = await readPdfText(new Uint8Array(await blob.arrayBuffer())); }
      catch (e) {
        if (e instanceof TextReadError) return e.code === 'timeout'
          ? { ok: false, kind: 'timeout', message: 'Zeitüberschreitung beim Lesen. Die Datei ist gespeichert; der Text kann später erneut gelesen werden.' }
          : { ok: false, kind: 'unlesbar', message: 'Die PDF konnte nicht gelesen werden (Datei defekt?). Die Datei ist gespeichert; der Text kann später erneut gelesen werden.' };
        throw e;
      }
      const c = cl();
      if (c) {
        await c.settled().catch(() => undefined);
        try { return { ok: true, meta: await c.save(a.docId, a.rev, a.file.sha256, r) }; }
        catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (/andere Prüfsumme/.test(msg)) { await new Promise((res) => setTimeout(res, 2500)); await c.settled().catch(() => undefined); return { ok: true, meta: await c.save(a.docId, a.rev, a.file.sha256, r) }; }
          throw e;
        }
      }
      const old = await localGet(a.docId, a.rev);
      if (old && a.revStatus !== 'entwurf') return { ok: false, kind: 'gesperrt', message: `Rev. ${a.rev} ist nicht mehr im Entwurf – der Text ist unveränderlich.` };
      const d: DocTextData = { docId: a.docId, rev: a.rev, fileSha: a.file.sha256, status: r.status, pagesTotal: r.pagesTotal, pagesRead: r.pagesRead, pagesEmpty: r.pagesEmpty, chars: r.chars, truncatedFrom: r.truncatedFrom, pages: r.pages };
      await localPut(d);
      return { ok: true, meta: toMeta(d) };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return { ok: false, kind: /unveränderlich/.test(msg) ? 'gesperrt' : 'speichern', message: /unveränderlich/.test(msg) ? msg : `Der Text konnte nicht gespeichert werden: ${msg}` };
    }
  })().finally(() => { running.delete(key); bump(); });
  running.set(key, p);
  bump();
  return p;
}

/** Volltextsuche. Supabase: serverseitig mit Index; lokal: einfache Wortsuche über die angegebenen Revisionen. */
export async function searchDocTexts(query: string, includeOld: boolean, local: SearchCandidate[]): Promise<DocSearchHit[]> {
  const c = cl();
  if (c) return c.search(query, includeOld);
  const hits: DocSearchHit[] = [];
  for (const k of local) {
    if (!includeOld && k.revStatus !== 'gueltig') continue;
    const d = await localGet(k.docId, k.rev);
    if (!d || d.fileSha !== k.fileSha) continue;
    for (const h of searchPagesLocal(d.pages, query)) hits.push({ docId: k.docId, nr: k.nr, title: k.title, rev: k.rev, revStatus: k.revStatus, page: h.page, snippet: h.snippet });
  }
  return hits.sort((a, b) => a.nr.localeCompare(b.nr, 'de', { numeric: true }) || b.rev - a.rev || a.page - b.page).slice(0, 90);
}
