// Aktionen der Dokumentenlenkung. Jede Änderung über commit() → LocalStorage + Audit-Trail.
import { isPdfFile, readAndStoreDocText } from './docTextStore';
import { checkUpload } from './uploadAllow';
import { type Bildanleitung, type Dept, type DokFile, type GuideStep, type DokKind, type DokRevision, type DokStep, type DokRead, type Dokument, type PkMark, type PkMerkmal, type PkPruefmittel, type PkRecord, type ProcFlow, type Pruefkarte, type Workplace } from '../types';
import { kindLabel, nrSeq } from './dokKinds';
import { deptLabel } from './masterData';
import { cloneFlow, emptyFlow } from './procLogic';
import { MAX_MERKMALE, PK_INTERVALL_LABEL, PK_MITTEL_LABEL, PK_PSA_LABEL, mittelLabel, mittelUsage, PK_REAKTION_LABEL, cloneCard, emptyCard, emptyMerkmal, fehlerortFor, fmtAbmass, fmtZahl, grenzen, inTol, stellen, teamsOf, wpKey } from './pkLogic';
import { act, commit, getState } from './store';
import { me } from './pruefStore';
import { requiredLevelsNow } from './requiredStore';
import { addMonths, audienceLabel, downloadName, emptyRev, fmtSize, nextNr, nrTaken, openRev, pendingInstruction, personKey, releaseBlockers, revBody, revHash, revOf, validRev } from './dokLogic';
import { permsFor } from './perm';
import { cloneGuide, emptyGuide, GUIDE_PICTOS, LEVEL_LABEL } from './guideLogic';
import { delFile, getFile, putFile } from './fileStore';
import { clip, sha256, todayISO, uid, uuid } from './util';
import { background, dokumenteCloud, pruefkartenCloud as pkCloud } from './cloudWrite';
import { toast } from './toast';
import { seedBlob } from './dokSeed';
import { autoNumbered } from './dokDb';
import { addLink, confirmLink, removeLink } from './bridgeLogic';

const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const log = (d: Pick<Dokument, 'id' | 'nr'>, text: string) => ({ entityType: 'dok' as const, entityId: d.id, ref: d.nr, text });
const now = () => new Date().toISOString();
const setDoc = (id: string, f: (d: Dokument) => Dokument) => (s: ReturnType<typeof getState>) => ({ ...s, dokumente: s.dokumente.map((d) => (d.id === id ? { ...f(d), updatedAt: now() } : d)) });
const setRev = (d: Dokument, rev: number, f: (r: DokRevision) => DokRevision): Dokument => ({ ...d, revisions: d.revisions.map((r) => (r.rev === rev ? f(r) : r)) });
const find = (id: string) => getState().dokumente.find((d) => d.id === id);

/** Größte Datei, die der Browser-Speicher des Prototyps annimmt */
export const MAX_FILE = 25 * 1048576;

/** SHA-256 einer Datei: Web Crypto, wo verfügbar (HTTPS / localhost), sonst die eingebaute Rechnung */
export async function fileSha256(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  if (globalThis.crypto?.subtle) {
    const h = await globalThis.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return sha256(bin);
}

export interface NewDok { kind: DokKind; title: string; mode: Dokument['mode']; nr: string; process: string; owner: string; issuer: string; audience: string[]; reviewMonths: number }
type MetaPatch = Partial<Pick<Dokument, 'title' | 'kind' | 'process' | 'owner' | 'issuer' | 'audience' | 'reviewMonths'>>;
type RevPatch = Partial<Pick<DokRevision, 'purpose' | 'scope' | 'body' | 'related' | 'changeReason' | 'extVersion'>>;
const META_LBL: Record<keyof MetaPatch, string> = { title: 'Titel', kind: 'Dokumentart', process: 'Prozess / Bereich', owner: 'Verantwortlich', issuer: 'Herausgeber', audience: 'Zielgruppe', reviewMonths: 'Überprüfung alle (Monate)' };
const REV_LBL: Record<keyof RevPatch, string> = { purpose: 'Zweck', scope: 'Geltungsbereich', body: 'Weitere Festlegungen', related: 'Mitgeltende Unterlagen', changeReason: 'Änderungsgrund', extVersion: 'Ausgabe des Herausgebers' };

// ---------- Prüfkarte: Feldbezeichnungen für den Audit-Trail, Foto verkleinern ----------
const CARD_LBL: Partial<Record<keyof Pruefkarte, string>> = {
  team: 'Produktionsteam', machine: 'Arbeitsplatz / Maschine', article: 'Artikelnummer', part: 'Bezeichnung', psa: 'Schutzausrüstung', reaktion: 'Reaktion bei n.i.O.', aktion: 'Text im roten Kasten',
};
function cardVal(k: keyof Pruefkarte, c: Pruefkarte): string {
  switch (k) {
    case 'psa': return c.psa.length ? c.psa.map((p) => PK_PSA_LABEL[p]).join(', ') : 'keine';
    case 'reaktion': return PK_REAKTION_LABEL[c.reaktion];
    default: return String(c[k] ?? '');
  }
}
const M_LBL: Partial<Record<keyof PkMerkmal, string>> = {
  art: 'Art der Prüfung', merkmal: 'Bezeichnung', soll: 'Sollwert', plus: 'Obere Toleranz', minus: 'Untere Toleranz', einheit: 'Einheit', stellen: 'Nachkommastellen',
  kriterium: 'i.O.-Kriterium', mittel: 'Prüfmittel', intervall: 'Prüfintervall', n: 'Intervall n', intervallText: 'Intervall-Text',
};
function mVal(k: keyof PkMerkmal, m: PkMerkmal): string {
  switch (k) {
    case 'art': return m.art === 'mess' ? 'Messwert mit Toleranz' : 'i.O. / n.i.O.';
    case 'mittel': return mittelLabel(getState(), m.mittel);
    case 'intervall': return PK_INTERVALL_LABEL[m.intervall];
    case 'soll': return fmtZahl(m.soll, stellen(m));
    case 'plus': case 'minus': return fmtAbmass(m[k], stellen(m));
    default: return String(m[k] ?? '');
  }
}
/** Wird ein Prüfbild noch irgendwo verwendet (auch von einer Kopie in einem anderen Dokument)? */
const photoUsed = (fileId: string, exceptDoc: string, exceptRev: number) => getState().dokumente.some((d) => d.revisions.some((r) => !(d.id === exceptDoc && r.rev === exceptRev) && (r.card?.photo?.id === fileId || r.file?.id === fileId || !!r.guide?.steps.some((x) => x.photo?.id === fileId))));
/** Foto auf höchstens `max` Pixel Kantenlänge verkleinern (Handyfotos haben oft 12 MP) */
export function shrinkImage(file: Blob, max: number, quality: number): Promise<{ blob: Blob; w: number; h: number }> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? res({ blob: b, w, h }) : rej(new Error('toBlob'))), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Kein gültiges Bild')); };
    img.src = url;
  });
}

export const actD = {
  create(p: NewDok): Dokument | null {
    const s0 = getState();
    const auto = nextNr(s0, p.kind);
    const nr = p.nr.trim() || auto.nr;
    if (nrTaken(s0, nr)) { toast(`Die Dokument-Nr. ${nr} ist schon vergeben.`, 'warn'); return null; }
    const d: Dokument = {
      id: uuid(), nr, kind: p.kind, title: p.title.trim(), mode: p.mode, process: p.process.trim(), owner: p.owner.trim(), issuer: p.issuer.trim(), audience: p.audience,
      reviewMonths: p.reviewMonths, nextReview: null, lastReviewAt: null, lastReviewBy: null, revisions: [{ ...emptyRev(1, me()), flow: p.mode === 'prozess' ? emptyFlow(p.audience.map((a) => deptLabel(a as Dept))) : null, card: p.mode === 'pruefkarte' ? emptyCard(p.title.trim().replace(/^Prüfkarte\s*/i, ''), '', teamsOf(s0).find((t) => t.toLowerCase() === p.process.trim().toLowerCase()) ?? '') : null, guide: p.mode === 'anleitung' ? emptyGuide() : null }], reads: [], createdAt: now(), updatedAt: now(), withdrawnAt: null, withdrawnBy: null, withdrawReason: '',
    };
    if (!p.nr.trim()) autoNumbered.add(d.id);
    // Zähler nur weiterdrehen, wenn die Nummer aus dem Nummernkreis stammt
    const q = nrSeq(p.kind, nr, s0);
    const n = q !== null ? Math.max(q, s0.counters.dok?.[p.kind] ?? 0) : s0.counters.dok?.[p.kind] ?? 0;
    commit((s) => ({ ...s, dokumente: [d, ...s.dokumente], counters: { ...s.counters, dok: { ...s.counters.dok, [p.kind]: n } } }),
      log(d, `Dokument angelegt: ${kindLabel(d.kind)} ${show(d.title)} – Rev. 1 als Entwurf, verantwortlich ${d.owner || '–'}, ${d.mode === 'datei' ? 'als Datei' : d.mode === 'prozess' ? 'als Prozess (Flussdiagramm + RACI)' : d.mode === 'pruefkarte' ? 'als Werker-Prüfkarte' : d.mode === 'anleitung' ? 'als Bildanleitung' : 'in der App geschrieben'}`));
    return d;
  },

  /** Stammdaten. Titel und Art gehören zum Inhalt und lassen sich nur ändern, solange ein Entwurf offen ist. */
  updateMeta(id: string, patch: MetaPatch) {
    const d = find(id);
    if (!d) return;
    const o = openRev(d);
    const p: MetaPatch = { ...patch };
    if ((p.title !== undefined || p.kind !== undefined) && o?.status !== 'entwurf') { toast('Titel und Art lassen sich nur in einem Entwurf ändern – bitte eine neue Revision beginnen.', 'warn'); delete p.title; delete p.kind; }
    const keys = (Object.keys(p) as (keyof MetaPatch)[]).filter((k) => JSON.stringify(d[k]) !== JSON.stringify(p[k]));
    if (!keys.length) return;
    const val = (k: keyof MetaPatch, x: Dokument | MetaPatch) => (k === 'audience' ? audienceLabel({ ...d, audience: (x.audience ?? []) as string[] }, getState()) : k === 'kind' ? kindLabel(x.kind as DokKind) : x[k]);
    // Geändertes Intervall verschiebt den nächsten Überprüfungstermin der gültigen Fassung
    const v = validRev(d);
    const next = p.reviewMonths !== undefined && v ? addMonths(d.lastReviewAt?.slice(0, 10) ?? v.validFrom ?? todayISO(), p.reviewMonths) : d.nextReview;
    commit(setDoc(id, (x) => ({ ...x, ...p, title: (p.title ?? x.title).trim(), nextReview: next })), keys.map((k) => log(d, `${META_LBL[k]}: ${show(val(k, d))} → ${show(val(k, p))}`)));
  },

  updateRev(id: string, patch: RevPatch) {
    const d = find(id);
    const o = d && openRev(d);
    if (!d || !o || o.status !== 'entwurf') return;
    const keys = (Object.keys(patch) as (keyof RevPatch)[]).filter((k) => o[k] !== patch[k]);
    if (!keys.length) return;
    commit(setDoc(id, (x) => setRev(x, o.rev, (r) => ({ ...r, ...patch }))), keys.map((k) => log(d, `Rev. ${o.rev} · ${REV_LBL[k]}: ${show(o[k])} → ${show(patch[k])}`)));
  },

  setSteps(id: string, steps: DokStep[], what: string) {
    const d = find(id);
    const o = d && openRev(d);
    if (!d || !o || o.status !== 'entwurf') return;
    commit(setDoc(id, (x) => setRev(x, o.rev, (r) => ({ ...r, steps }))), log(d, `Rev. ${o.rev} · Ablauf: ${what}`));
  },

  /** Prozessmodell des Entwurfs ersetzen – Diagramm, Matrix und Dokument lesen alle diese eine Struktur */
  setFlow(id: string, flow: ProcFlow, what: string) {
    const d = find(id);
    const o = d && openRev(d);
    if (!d || !o || o.status !== 'entwurf') return;
    commit(setDoc(id, (x) => setRev(x, o.rev, (r) => ({ ...r, flow }))), log(d, `Rev. ${o.rev} · Prozess: ${what}`));
  },

  /** Werker-Prüfkarte des Entwurfs ändern – jede Feldänderung landet lesbar im Audit-Trail */
  setCard(id: string, patch: Partial<Pruefkarte>, what?: string) {
    const d = find(id);
    const o = d && openRev(d);
    if (!d || !o || o.status !== 'entwurf' || !o.card) return;
    const c = o.card;
    const keys = (Object.keys(patch) as (keyof Pruefkarte)[]).filter((k) => JSON.stringify(c[k]) !== JSON.stringify(patch[k]));
    if (!keys.length) return;
    const next = { ...c, ...patch };
    const texts = what ? [what] : keys.filter((k) => CARD_LBL[k]).map((k) => `${CARD_LBL[k]}: ${show(cardVal(k, c))} → ${show(cardVal(k, next))}`);
    commit(setDoc(id, (x) => setRev(x, o.rev, (r) => ({ ...r, card: next }))), (texts.length ? texts : ['Prüfkarte geändert']).map((t) => log(d, `Rev. ${o.rev} · Prüfkarte · ${t}`)));
  },

  /** Bildanleitung des Entwurfs ändern (AP 5c) – Kopf, Schritte, Reihenfolge; jede Änderung lesbar im Audit-Trail */
  setGuide(id: string, next: Bildanleitung, what: string) {
    const d = find(id);
    const o = d && openRev(d);
    if (!d || !o || o.status !== 'entwurf' || !o.guide) return;
    if (JSON.stringify(o.guide) === JSON.stringify(next)) return;
    commit(setDoc(id, (x) => setRev(x, o.rev, (r) => ({ ...r, guide: next }))), log(d, `Rev. ${o.rev} · Bildanleitung · ${what}`));
  },
  /** Bildanleitung ändern auf Basis des aktuellen Stands (nie einer veralteten Kopie aus der Oberfläche) */
  updateGuide(id: string, f: (g: Bildanleitung) => Bildanleitung, what: string) {
    const d = find(id);
    const o = d && openRev(d);
    if (!o?.guide) return;
    actD.setGuide(id, f(o.guide), what);
  },
  /** Einen Schritt der Bildanleitung ändern – Feld für Feld im Audit-Trail */
  setGuideStep(id: string, stepId: string, patch: Partial<GuideStep>, what?: string) {
    const o = (() => { const d = find(id); return d && openRev(d); })();
    const g = o?.guide;
    const i = g ? g.steps.findIndex((x) => x.id === stepId) : -1;
    if (!g || i < 0) return;
    const old = g.steps[i];
    const nx = { ...old, ...patch };
    const lbl: Record<string, string> = { title: 'Titel', hint: 'Hinweis', level: 'Stufe', pictos: 'Piktogramme', confirm: 'Antippen nötig' };
    const val = (k: string, st: GuideStep) => (k === 'level' ? LEVEL_LABEL[st.level] : k === 'pictos' ? st.pictos.map((p) => GUIDE_PICTOS[p].label).join(', ') || '(keine)' : k === 'confirm' ? (st.confirm ? 'ja' : 'nein') : (st as unknown as Record<string, unknown>)[k]);
    const text = what ?? (Object.keys(patch).filter((k) => lbl[k] && JSON.stringify((old as unknown as Record<string, unknown>)[k]) !== JSON.stringify((nx as unknown as Record<string, unknown>)[k])).map((k) => `${lbl[k]}: ${show(val(k, old))} → ${show(val(k, nx))}`).join(' · '));
    if (!text) return;
    actD.setGuide(id, { ...g, steps: g.steps.map((x) => (x.id === stepId ? nx : x)) }, `Schritt ${i + 1} · ${text}`);
  },
  /** Foto eines Schritts: verkleinert, mit SHA-256 im Datei-Speicher (Markierungen des Schritts werden zurückgesetzt) */
  async attachGuidePhoto(id: string, stepId: string, file: File): Promise<boolean> {
    const d = find(id);
    const o = d && openRev(d);
    const g = o?.guide;
    const i = g ? g.steps.findIndex((x) => x.id === stepId) : -1;
    if (!d || !o || o.status !== 'entwurf' || !g || i < 0) return false;
    if (!file.type.startsWith('image/')) { toast('Bitte ein Foto (JPG, PNG, HEIC als JPG) wählen.', 'warn'); return false; }
    try {
      const { blob, w, h } = await shrinkImage(file, 1600, 0.82);
      const f: DokFile = { id: uid(), name: file.name.replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', size: blob.size, sha256: await fileSha256(blob) };
      await putFile(`dok:${f.id}`, blob);
      const old = g.steps[i].photo;
      if (old && !photoUsed(old.id, d.id, o.rev) && !g.steps.some((x, j) => j !== i && x.photo?.id === old.id)) void delFile(`dok:${old.id}`).catch(() => undefined);
      actD.setGuide(id, { ...g, steps: g.steps.map((x) => (x.id === stepId ? { ...x, photo: f, photoW: w, photoH: h, marks: [] } : x)) },
        `Schritt ${i + 1} · Foto ${old ? 'ersetzt' : 'hochgeladen'}: ${show(f.name)} (${w}×${h} px, ${fmtSize(f.size)}, SHA-256 ${f.sha256.slice(0, 16)}…)${old && g.steps[i].marks.length ? ' – Markierungen zurückgesetzt' : ''}`);
      return true;
    } catch {
      toast('Das Foto konnte nicht gespeichert werden (kein gültiges Bild oder Browser-Speicher voll).', 'err');
      return false;
    }
  },

  /** Markierungen im Prüfbild (Pfeil, Markierung, Anlagekante) */
  setMarks(id: string, marks: PkMark[], what: string) { actD.setCard(id, { marks }, what); },

  /** Ein Prüfmerkmal ändern – jede Feldänderung mit Merkmal-Nummer im Audit-Trail */
  setMerkmal(id: string, mid: string, patch: Partial<PkMerkmal>) {
    const d = find(id);
    const c = d && openRev(d)?.card;
    if (!d || !c) return;
    const i = c.merkmale.findIndex((m) => m.id === mid);
    if (i < 0) return;
    const old = c.merkmale[i];
    const next = { ...old, ...patch };
    const keys = (Object.keys(patch) as (keyof PkMerkmal)[]).filter((k) => JSON.stringify(old[k]) !== JSON.stringify(next[k]));
    if (!keys.length) return;
    actD.setCard(id, { merkmale: c.merkmale.map((m) => (m.id === mid ? next : m)) }, keys.filter((k) => M_LBL[k]).map((k) => `Merkmal ${i + 1} · ${M_LBL[k]}: ${show(mVal(k, old))} → ${show(mVal(k, next))}`).join(' · ') || `Merkmal ${i + 1} geändert`);
  },
  addMerkmal(id: string, copyOf?: string): string | null {
    const c = (() => { const d = find(id); return d && openRev(d)?.card; })();
    if (!c) return null;
    if (c.merkmale.length >= MAX_MERKMALE) { toast(`Höchstens ${MAX_MERKMALE} Prüfmerkmale je Karte – für weitere Merkmale bitte eine zweite Karte anlegen (z. B. über „Als Vorlage kopieren“).`, 'warn'); return null; }
    const src = copyOf ? c.merkmale.find((m) => m.id === copyOf) : undefined;
    const m = src ? { ...src, id: uid(), merkmal: `${src.merkmal} (Kopie)` } : emptyMerkmal();
    actD.setCard(id, { merkmale: [...c.merkmale, m] }, src ? `Merkmal ${c.merkmale.indexOf(src) + 1} kopiert → Merkmal ${c.merkmale.length + 1}` : `Merkmal ${c.merkmale.length + 1} hinzugefügt`);
    return m.id;
  },
  removeMerkmal(id: string, mid: string) {
    const c = (() => { const d = find(id); return d && openRev(d)?.card; })();
    if (!c || c.merkmale.length <= 1) return;
    const i = c.merkmale.findIndex((m) => m.id === mid);
    if (i < 0) return;
    const n = c.marks.filter((k) => k.m === mid).length;
    actD.setCard(id, { merkmale: c.merkmale.filter((m) => m.id !== mid), marks: c.marks.filter((k) => k.m !== mid) }, `Merkmal ${i + 1} „${c.merkmale[i].merkmal || '–'}“ entfernt${n ? ` (samt ${n} Markierung${n > 1 ? 'en' : ''} im Bild)` : ''} – die folgenden Nummern rücken nach`);
  },
  /** Paket 2.2: Prüfmerkmal mit einer FMEA-Zeile verknüpfen (nur im Entwurf; hält die FMEA-Revision als Planstand fest) */
  linkFmea(id: string, mid: string, rowId: string): boolean {
    const d = find(id);
    const c = d && openRev(d)?.card;
    const st = getState();
    const row = st.fmea.find((x) => x.id === rowId);
    const fdoc = row ? st.fmeaDocs.find((x) => x.id === row.docId) : undefined;
    const m = c?.merkmale.find((x) => x.id === mid);
    if (!d || !c || !m || !row || !fdoc) return false;
    const next = addLink(m, row, fdoc);
    if (!next) { toast('Diese FMEA-Zeile ist schon verknüpft.', 'warn'); return false; }
    actD.setCard(id, { merkmale: c.merkmale.map((x) => (x.id === mid ? next : x)) }, `Merkmal ${c.merkmale.indexOf(m) + 1} „${m.merkmal || '–'}“ · FMEA-Verweis gesetzt: ${fdoc.nr} / ${row.nr} (FMEA Rev. ${fdoc.rev})`);
    return true;
  },
  /** Verweis lösen (Soft-Unlink): nur im Entwurf; die gültige Fassung behält ihn bis zur Freigabe der neuen */
  unlinkFmea(id: string, mid: string, rowId: string) {
    const d = find(id);
    const c = d && openRev(d)?.card;
    const m = c?.merkmale.find((x) => x.id === mid);
    const l = m?.fmea?.find((x) => x.rowId === rowId);
    if (!d || !c || !m || !l) return;
    actD.setCard(id, { merkmale: c.merkmale.map((x) => (x.id === mid ? removeLink(x, rowId) : x)) }, `Merkmal ${c.merkmale.indexOf(m) + 1} „${m.merkmal || '–'}“ · FMEA-Verweis gelöst: ${l.label} (bleibt in früheren Revisionen)`);
  },
  /** „Karte gegen die neue FMEA-Revision geprüft“: Planstand des Verweises nachziehen (bewusst, mit Audit-Eintrag) */
  confirmFmeaLink(id: string, mid: string, rowId: string) {
    const d = find(id);
    const c = d && openRev(d)?.card;
    const m = c?.merkmale.find((x) => x.id === mid);
    const l = m?.fmea?.find((x) => x.rowId === rowId);
    const fdoc = l ? getState().fmeaDocs.find((x) => x.id === l.docId) : undefined;
    if (!d || !c || !m || !l || !fdoc || fdoc.rev === l.rev) return;
    actD.setCard(id, { merkmale: c.merkmale.map((x) => (x.id === mid ? confirmLink(x, rowId, fdoc.rev) : x)) }, `Merkmal ${c.merkmale.indexOf(m) + 1} „${m.merkmal || '–'}“ · Planstand ${l.label}: FMEA Rev. ${l.rev} → ${fdoc.rev} geprüft`);
  },
  moveMerkmal(id: string, mid: string, dir: -1 | 1) {
    const c = (() => { const d = find(id); return d && openRev(d)?.card; })();
    if (!c) return;
    const i = c.merkmale.findIndex((m) => m.id === mid), j = i + dir;
    if (i < 0 || j < 0 || j >= c.merkmale.length) return;
    const a = c.merkmale.slice(); [a[i], a[j]] = [a[j], a[i]];
    actD.setCard(id, { merkmale: a }, `Merkmal ${i + 1} wird Merkmal ${j + 1} (Nummern im Bild passen sich an)`);
  },

  /** Prüfkarte als Vorlage kopieren: neues Dokument (Entwurf) mit denselben Inhalten, neuem Artikel/Arbeitsplatz anpassbar */
  duplicateCard(id: string): Dokument | null {
    const d = find(id);
    const r = d && (openRev(d) ?? validRev(d) ?? d.revisions[d.revisions.length - 1]);
    if (!d || !r?.card) return null;
    const s0 = getState();
    const { nr } = nextNr(s0, d.kind);
    const nd: Dokument = {
      id: uuid(), nr, kind: d.kind, title: `${d.title} (Kopie)`, mode: 'pruefkarte', process: d.process, owner: me(), issuer: '', audience: [...d.audience], reviewMonths: d.reviewMonths,
      nextReview: null, lastReviewAt: null, lastReviewBy: null, revisions: [{ ...emptyRev(1, me()), purpose: r.purpose, card: cloneCard(r.card, true) }], reads: [], createdAt: now(), updatedAt: now(), withdrawnAt: null, withdrawnBy: null, withdrawReason: '',
    };
    autoNumbered.add(nd.id);
    const q = nrSeq(d.kind, nr, s0);
    commit((s) => ({ ...s, dokumente: [nd, ...s.dokumente], counters: { ...s.counters, dok: { ...s.counters.dok, [d.kind]: q !== null ? Math.max(q, s.counters.dok?.[d.kind] ?? 0) : s.counters.dok?.[d.kind] ?? 0 } } }), [
      log(nd, `Prüfkarte als Kopie von ${d.nr} Rev. ${r.rev} angelegt – Rev. 1 als Entwurf (Prüfbild, Merkmale, Markierungen übernommen)`),
      log(d, `Als Vorlage für ${nd.nr} kopiert`),
    ]);
    return nd;
  },

  // ---------- Arbeitsplatz-Stammdaten ----------
  addWorkplace(team: string, name: string): Workplace | null {
    const t = team.trim(), n = name.trim();
    if (!t || n.length < 2) { toast('Bitte Team und Bezeichnung angeben.', 'warn'); return null; }
    const ex = (getState().workplaces ?? []).find((w) => wpKey(w.name) === wpKey(n));
    if (ex) { if (!ex.active) actD.updateWorkplace(ex.id, { active: true }); else toast(`„${ex.name}“ gibt es schon (Team ${ex.team}).`, 'warn'); return ex; }
    const w: Workplace = { id: uuid(), team: t, name: n, active: true };
    commit((s) => ({ ...s, workplaces: [...(s.workplaces ?? []), w] }), pkCloud() ? [] : { entityType: 'system', entityId: w.id, ref: 'Arbeitsplätze', text: `Arbeitsplatz angelegt: ${show(n)} im Team ${show(t)}` });
    return w;
  },
  updateWorkplace(wid: string, patch: Partial<Pick<Workplace, 'team' | 'name' | 'active'>>) {
    const w = (getState().workplaces ?? []).find((x) => x.id === wid);
    if (!w) return;
    if (patch.name !== undefined && (getState().workplaces ?? []).some((x) => x.id !== wid && wpKey(x.name) === wpKey(patch.name!))) { toast('Diese Bezeichnung ist schon vergeben.', 'warn'); return; }
    const keys = (Object.keys(patch) as (keyof typeof patch)[]).filter((k) => w[k] !== patch[k]);
    if (!keys.length) return;
    const renamed = patch.name !== undefined && patch.name.trim() !== w.name ? patch.name.trim() : null;
    commit((s) => ({
      ...s,
      workplaces: (s.workplaces ?? []).map((x) => (x.id === wid ? { ...x, ...patch, name: (patch.name ?? x.name).trim() } : x)),
      // Umbenennen wirkt nur auf Entwürfe – freigegebene Fassungen bleiben, wie sie freigegeben wurden
      dokumente: renamed || patch.team ? s.dokumente.map((d) => ({ ...d, revisions: d.revisions.map((r) => (r.card && (r.status === 'entwurf') && wpKey(r.card.machine) === wpKey(w.name) ? { ...r, card: { ...r.card, machine: renamed ?? r.card.machine, team: patch.team ?? r.card.team } } : r)) })) : s.dokumente,
    }), pkCloud() ? [] : { entityType: 'system', entityId: wid, ref: 'Arbeitsplätze', text: `Arbeitsplatz ${show(w.name)}: ${keys.map((k) => (k === 'active' ? (patch.active ? 'wieder aktiv' : 'deaktiviert') : `${k === 'team' ? 'Team' : 'Bezeichnung'} ${show(w[k])} → ${show(patch[k])}`)).join(', ')}` });
  },

  // ---------- Eigene Prüfmittel (Stammdaten) ----------
  addPruefmittel(p: { name: string; icon: string; art: PkPruefmittel['art']; resolutionMm: number | null }): PkPruefmittel | null {
    const n = p.name.trim();
    if (n.length < 2) { toast('Bitte einen Namen für das Prüfmittel angeben.', 'warn'); return null; }
    const all = getState().pruefmittel ?? [];
    const ex = all.find((x) => wpKey(x.name) === wpKey(n)) ;
    if (ex || Object.values(PK_MITTEL_LABEL).some((b) => wpKey(b) === wpKey(n))) { toast(`„${n}“ gibt es schon.`, 'warn'); return ex && ex.active ? ex : null; }
    const pm: PkPruefmittel = { id: `pm-${uid()}`, name: n, icon: p.icon, image: null, resolutionMm: p.resolutionMm && p.resolutionMm > 0 ? p.resolutionMm : null, art: p.art, active: true, createdAt: now(), createdBy: me() };
    commit((s) => ({ ...s, pruefmittel: [...(s.pruefmittel ?? []), pm] }), pkCloud() ? [] : { entityType: 'system', entityId: pm.id, ref: 'Prüfmittel', text: `Prüfmittel angelegt: ${show(n)} (Symbol ${pm.icon}${pm.resolutionMm ? `, Auflösung ${String(pm.resolutionMm).replace('.', ',')} mm` : ''})` });
    return pm;
  },
  /** Name/Symbol/Bild nur, solange keine freigegebene Fassung das Prüfmittel nutzt (revisionssicher) – Aktivieren/Deaktivieren immer */
  updatePruefmittel(pid: string, patch: Partial<Pick<PkPruefmittel, 'name' | 'icon' | 'art' | 'resolutionMm' | 'active'>>): boolean {
    const st = getState();
    const p = (st.pruefmittel ?? []).find((x) => x.id === pid);
    if (!p) return false;
    const keys = (Object.keys(patch) as (keyof typeof patch)[]).filter((k) => p[k] !== patch[k]);
    if (!keys.length) return false;
    if (keys.some((k) => k !== 'active') && mittelUsage(st, pid).released) { toast('Dieses Prüfmittel steht auf einer freigegebenen Prüfkarte – ändern geht nicht mehr. Lege ein neues an und deaktiviere das alte.', 'warn'); return false; }
    if (patch.name !== undefined) {
      const n = patch.name.trim();
      if (n.length < 2 || (st.pruefmittel ?? []).some((x) => x.id !== pid && wpKey(x.name) === wpKey(n))) { toast('Bitte einen eindeutigen Namen angeben.', 'warn'); return false; }
      patch = { ...patch, name: n };
    }
    const lbl: Record<string, string> = { name: 'Name', icon: 'Symbol', art: 'Verwendung', resolutionMm: 'Auflösung (mm)' };
    commit((s) => ({ ...s, pruefmittel: (s.pruefmittel ?? []).map((x) => (x.id === pid ? { ...x, ...patch } : x)) }),
      pkCloud() ? [] : { entityType: 'system', entityId: pid, ref: 'Prüfmittel', text: `Prüfmittel ${show(p.name)}: ${keys.map((k) => (k === 'active' ? (patch.active ? 'wieder aktiv' : 'deaktiviert') : `${lbl[k]} ${show(String(p[k] ?? '–'))} → ${show(String(patch[k] ?? '–'))}`)).join(', ')}` });
    return true;
  },
  /** Eigenes Bild statt Piktogramm (quadratisch verkleinert, SHA-256 im Datei-Speicher). file = null entfernt das Bild. */
  async setPruefmittelImage(pid: string, file: File | null): Promise<boolean> {
    const st = getState();
    const p = (st.pruefmittel ?? []).find((x) => x.id === pid);
    if (!p) return false;
    if (mittelUsage(st, pid).released) { toast('Dieses Prüfmittel steht auf einer freigegebenen Prüfkarte – das Bild bleibt, wie es freigegeben wurde.', 'warn'); return false; }
    if (file && !file.type.startsWith('image/')) { toast('Bitte ein Bild (JPG oder PNG) wählen.', 'warn'); return false; }
    try {
      let f: DokFile | null = null;
      if (file) {
        const { blob } = await shrinkImage(file, 256, 0.9);
        f = { id: uid(), name: file.name.replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', size: blob.size, sha256: await fileSha256(blob) };
        await putFile(`dok:${f.id}`, blob);
      }
      if (p.image) void delFile(`dok:${p.image.id}`).catch(() => undefined);
      commit((s) => ({ ...s, pruefmittel: (s.pruefmittel ?? []).map((x) => (x.id === pid ? { ...x, image: f } : x)) }),
        pkCloud() ? [] : { entityType: 'system', entityId: pid, ref: 'Prüfmittel', text: f ? `Prüfmittel ${show(p.name)}: Bild ${p.image ? 'ersetzt' : 'hinterlegt'} ${show(f.name)} (SHA-256 ${f.sha256.slice(0, 16)}…)` : `Prüfmittel ${show(p.name)}: Bild entfernt – Piktogramm wird verwendet` });
      return true;
    } catch {
      toast('Das Bild konnte nicht gespeichert werden.', 'err');
      return false;
    }
  },

  // ---------- Prüfergebnisse an der Maschine (Nachweise) ----------
  /** Ergebnisse einer Prüfung speichern. Bei n.i.O. optional eine gesperrte Fehlermeldung anlegen. */
  recordResults(dokId: string, entries: { merkmalId: string; value: number | null; ok?: boolean; note?: string }[], batch: string, opts: { defect: boolean; qty: number | null; note: string }): { recs: PkRecord[]; defectId: string | null } {
    const d = find(dokId);
    const r = d && validRev(d);
    if (!d || !r?.card) return { recs: [], defectId: null };
    const c = r.card;
    const at = now(), by = me();
    const recs: PkRecord[] = entries.map((e) => {
      const i = c.merkmale.findIndex((m) => m.id === e.merkmalId);
      const m = c.merkmale[i];
      const g = m.art === 'mess' ? grenzen(m) : null;
      const ok = m.art === 'mess' ? e.value !== null && inTol(m, e.value) : !!e.ok;
      return { id: uuid(), at, by, dokId: d.id, nr: d.nr, rev: r.rev, team: c.team, machine: c.machine, article: c.article, batch: batch.trim(), merkmalId: m.id, merkmalNr: i + 1, merkmal: m.merkmal, art: m.art, value: m.art === 'mess' ? e.value : null, usg: g?.usg ?? null, osg: g?.osg ?? null, einheit: m.art === 'mess' ? m.einheit : '', ok, note: (e.note ?? '').trim(), defectId: null };
    });
    const bad = recs.filter((x) => !x.ok);
    let defectId: string | null = null;
    if (bad.length && opts.defect) {
      const def = act.addDefect({
        article: `${c.part} (${c.article})`, batch: batch.trim() || `Arbeitsplatz ${c.machine}`, errorType: bad.some((x) => x.art === 'mess') ? 'Maßabweichung' : 'Oberflächenfehler (Kratzer)', location: fehlerortFor(c.team, c.machine),
        blocked: true, qty: opts.qty, photos: [],
        description: `Prüfung an ${c.machine} (Team ${c.team || '–'}) nach ${d.nr} Rev. ${r.rev} n.i.O.: ` + bad.map((x) => `Merkmal ${x.merkmalNr} ${x.merkmal}${x.value !== null ? ` Ist ${fmtZahl(x.value, Math.max(1, String(x.value).split('.')[1]?.length ?? 0))} ${x.einheit} (Grenzen ${fmtZahl(x.usg!, 2)}–${fmtZahl(x.osg!, 2)})` : ' n.i.O.'}`).join('; ') + `. Reaktion laut Karte: ${c.aktion}.${opts.note.trim() ? ` Bemerkung: ${opts.note.trim()}` : ''}`,
      });
      defectId = def.id;
      bad.forEach((x) => { x.defectId = def.id; });
    }
    const pk = pkCloud();
    commit((s) => ({ ...s, pkRecords: [...recs, ...(s.pkRecords ?? [])] }), pk ? [] : log(d, `Prüfung erfasst an ${c.machine}${batch.trim() ? ` (${batch.trim()})` : ''}: ` + recs.map((x) => `M${x.merkmalNr} ${x.merkmal} ${x.value !== null ? `${String(x.value).replace('.', ',')} ${x.einheit} ` : ''}${x.ok ? 'i.O.' : 'n.i.O.'}`).join(' · ') + (defectId ? ' → gesperrte Fehlermeldung angelegt' : bad.length ? ' → ohne Fehlermeldung' : '')));
    // Supabase: Prüfer, Zeit und Audit-Eintrag an der Karte setzt pk_records_save
    if (pk) background(pk.saveRecords(d.id, { nr: d.nr, rev: r.rev, team: c.team, machine: c.machine, article: c.article }, batch.trim(), recs, defectId));
    return { recs, defectId };
  },

  /** Bauteil-Foto der Prüfkarte: verkleinert, mit SHA-256 im Datei-Speicher (wie hochgeladene Dateien) */
  async attachCardPhoto(id: string, file: File): Promise<boolean> {
    const d = find(id);
    const o = d && openRev(d);
    if (!d || !o || o.status !== 'entwurf' || !o.card) return false;
    if (!file.type.startsWith('image/')) { toast('Bitte ein Foto (JPG, PNG, HEIC als JPG) wählen.', 'warn'); return false; }
    try {
      const { blob, w, h } = await shrinkImage(file, 1800, 0.85);
      const f: DokFile = { id: uid(), name: file.name.replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', size: blob.size, sha256: await fileSha256(blob) };
      await putFile(`dok:${f.id}`, blob);
      const old = o.card.photo;
      if (old && !photoUsed(old.id, d.id, o.rev)) void delFile(`dok:${old.id}`).catch(() => undefined);
      commit(setDoc(id, (x) => setRev(x, o.rev, (r) => ({ ...r, card: r.card ? { ...r.card, photo: f, photoW: w, photoH: h, marks: [] } : r.card }))),
        log(d, `Rev. ${o.rev} · Prüfkarte · Prüfbild ${old ? 'ersetzt' : 'hochgeladen'}: ${show(f.name)} (${w}×${h} px, ${fmtSize(f.size)}, SHA-256 ${f.sha256.slice(0, 16)}…)${old && o.card.marks.length ? ' – Markierungen zurückgesetzt' : ''}`));
      return true;
    } catch {
      toast('Das Foto konnte nicht gespeichert werden (kein gültiges Bild oder Browser-Speicher voll).', 'err');
      return false;
    }
  },

  /** Datei in den Entwurf legen (ersetzt eine frühere Datei desselben Entwurfs) */
  async attachFile(id: string, file: File): Promise<boolean> {
    const d = find(id);
    const o = d && openRev(d);
    if (!d || !o || o.status !== 'entwurf') return false;
    if (file.size > MAX_FILE) { toast(`Die Datei ist ${fmtSize(file.size)} groß – möglich sind höchstens ${fmtSize(MAX_FILE)}.`, 'warn'); return false; }
    if (!file.size) { toast('Die Datei ist leer.', 'warn'); return false; }
    const c = await checkUpload(file);   // Endung, MIME-Typ und Dateianfang – nicht nur das accept des Browsers
    if (!c.ok) { toast(c.msg, 'warn'); return false; }
    try {
      const f: DokFile = { id: uid(), name: file.name, type: c.mime, size: c.blob.size, sha256: await fileSha256(c.blob) };
      await putFile(`dok:${f.id}`, c.blob);
      const old = o.file;
      // Die alte Datei nur löschen, wenn keine andere Revision sie noch verwendet (ein neuer Entwurf startet mit der gültigen Datei)
      if (old && !d.revisions.some((r) => r.rev !== o.rev && r.file?.id === old.id)) void delFile(`dok:${old.id}`).catch(() => undefined);
      commit(setDoc(id, (x) => setRev(x, o.rev, (r) => ({ ...r, file: f }))), log(d, `Rev. ${o.rev} · Datei ${old ? 'ersetzt' : 'hochgeladen'}: ${show(f.name)} (${fmtSize(f.size)}, SHA-256 ${f.sha256.slice(0, 16)}…)`));
      // Textschicht (Paket 3.1) erst NACH dem Speichern der Datei und unabhängig davon: ein Fehler hier lässt den Upload nie scheitern
      if (isPdfFile(f)) void readAndStoreDocText({ docId: d.id, rev: o.rev, revStatus: 'entwurf', file: f }).then((r) => { if (!r.ok) toast(`Datei gespeichert. ${r.message}`, 'warn'); });
      return true;
    } catch {
      toast('Die Datei konnte nicht gespeichert werden (Browser-Speicher voll oder gesperrt).', 'err');
      return false;
    }
  },

  submit(id: string): boolean {
    const d = find(id);
    const o = d && openRev(d);
    if (!d || !o || o.status !== 'entwurf') return false;
    const b = releaseBlockers(d, o, requiredLevelsNow('document'));
    if (b.length) { toast('Noch nicht einreichbar: ' + b[0], 'warn'); return false; }
    commit(setDoc(id, (x) => setRev(x, o.rev, (r) => ({ ...r, status: 'in_pruefung', submittedAt: now(), submittedBy: me() }))), log(d, `Rev. ${o.rev} zur Prüfung eingereicht`));
    // Supabase (AP 1i): Status, Zeitpunkt und Name setzt dok_submit
    const w = dokumenteCloud();
    if (w) background(w.submit(id));
    return true;
  },

  /** Zurück an den Ersteller: Korrektur nötig */
  reject(id: string, reason: string) {
    const d = find(id);
    const o = d && openRev(d);
    if (!d || !o || o.status !== 'in_pruefung' || reason.trim().length < 5) return;
    commit(setDoc(id, (x) => setRev(x, o.rev, (r) => ({ ...r, status: 'entwurf', submittedAt: null, submittedBy: null }))), log(d, `Rev. ${o.rev} zurück an den Ersteller – Korrektur nötig: ${show(reason)}`));
    const w = dokumenteCloud();
    if (w) background(w.reject(id, reason.trim()));
  },

  /** Freigabe: neue Fassung wird gültig, die bisherige wandert ins Archiv. selfOk = bewusste Freigabe des eigenen Dokuments. */
  approve(id: string, selfOk = false): boolean {
    const d = find(id);
    const o = d && openRev(d);
    if (!d || !o || o.status !== 'in_pruefung') return false;
    const b = releaseBlockers(d, o, requiredLevelsNow('document'));
    if (b.length) { toast('Freigabe nicht möglich: ' + b[0], 'warn'); return false; }
    const who = me();
    const self = personKey(who) === personKey(o.createdBy);
    if (self && !selfOk) { toast('Du hast diese Fassung selbst erstellt – bitte die Freigabe ohne Vier-Augen-Prinzip ausdrücklich bestätigen.', 'warn'); return false; }
    const at = now();
    const from = todayISO();
    const hash = revHash(d, o, who, at, from);
    // Supabase (AP 1i): Inhalt aus der App, Name, Zeitpunkt, Gültig-ab und Siegel vom Server (dok_approve, gleiche Formel)
    const w = dokumenteCloud();
    if (w) background(w.approve(id, revBody(d, o), self));
    const old = validRev(d);
    commit(setDoc(id, (x) => ({
      ...x, nextReview: addMonths(from, x.reviewMonths), lastReviewAt: null, lastReviewBy: null, withdrawnAt: null, withdrawnBy: null, withdrawReason: '',
      revisions: x.revisions.map((r) => (r.rev === o.rev ? { ...r, status: 'gueltig' as const, approvedAt: at, approvedBy: who, selfApproved: self, validFrom: from, hash } : r.status === 'gueltig' ? { ...r, status: 'ersetzt' as const, validUntil: from } : r)),
    })), [
      log(d, `Rev. ${o.rev} freigegeben und gültig ab ${from}${self ? ' (Freigabe durch den Ersteller, ohne Vier-Augen-Prinzip)' : ''} · SHA-256 ${hash.slice(0, 16)}… · nächste Überprüfung ${addMonths(from, d.reviewMonths)}`),
      ...(old ? [log(d, `Rev. ${old.rev} durch Rev. ${o.rev} ersetzt und ins Archiv verschoben (ungültig ab ${from})`)] : []),
    ]);
    return true;
  },

  /** Bearbeiten = neue Revision als Entwurf; die gültige Fassung bleibt bis zur Freigabe in Kraft. */
  newRevision(id: string, reason: string): boolean {
    const d = find(id);
    if (!d || openRev(d)) return false;
    if (reason.trim().length < 10) { toast('Bitte den Änderungsgrund angeben (mindestens 10 Zeichen).', 'warn'); return false; }
    const base = validRev(d) ?? d.revisions.reduce((m, r) => (r.rev > m.rev ? r : m), d.revisions[0]);
    const rev = Math.max(...d.revisions.map((r) => r.rev)) + 1;
    const r: DokRevision = { ...emptyRev(rev, me()), changeReason: reason.trim(), purpose: base.purpose, scope: base.scope, steps: base.steps.map((s) => ({ ...s, id: uid() })), body: base.body, related: base.related, extVersion: base.extVersion, file: base.file, flow: base.flow ? cloneFlow(base.flow) : null, card: base.card ? cloneCard(base.card) : null, guide: base.guide ? cloneGuide(base.guide) : null };
    commit(setDoc(id, (x) => ({ ...x, revisions: [...x.revisions, r] })), log(d, `Rev. ${rev} als Entwurf begonnen${d.mode === 'datei' ? ' (ausgecheckt)' : ''} – Änderungsgrund: ${show(reason)}${validRev(d) ? ` · Rev. ${base.rev} bleibt bis zur Freigabe gültig` : ''}`));
    return true;
  },

  /** Entwurf verwerfen. War es die einzige Fassung, wird das Dokument samt Nummer entfernt. */
  discardDraft(id: string): 'doc' | 'rev' | null {
    const d = find(id);
    const o = d && openRev(d);
    if (!d || !o || o.status !== 'entwurf') return null;
    const only = d.revisions.length === 1;
    const orphan = o.file && !d.revisions.some((r) => r.rev !== o.rev && r.file?.id === o.file!.id) ? o.file : null;
    if (orphan) void delFile(`dok:${orphan.id}`).catch(() => undefined);
    const photo = o.card?.photo;
    if (photo && !photoUsed(photo.id, d.id, o.rev)) void delFile(`dok:${photo.id}`).catch(() => undefined);
    // Supabase (AP 1i): nie löschen – dok_discard markiert den Entwurf als entfernt (bzw. das nie freigegebene Dokument als inaktiv)
    const w = dokumenteCloud();
    if (w) background(w.discard(id));
    if (only) commit((s) => ({ ...s, dokumente: s.dokumente.filter((x) => x.id !== id) }), log(d, `Entwurf verworfen – ${d.nr} ${show(d.title)} wurde nie freigegeben und ist entfernt`));
    else commit(setDoc(id, (x) => ({ ...x, revisions: x.revisions.filter((r) => r.rev !== o.rev) })), log(d, `Entwurf Rev. ${o.rev} verworfen – gültig bleibt Rev. ${validRev(d)?.rev ?? '–'}`));
    return only ? 'doc' : 'rev';
  },

  /** Zurückziehen: Dokument gilt nicht mehr, alle Fassungen stehen im Archiv */
  withdraw(id: string, reason: string): boolean {
    const d = find(id);
    const v = d && validRev(d);
    if (!d || !v) return false;
    if (reason.trim().length < 10) { toast('Bitte begründen, warum das Dokument zurückgezogen wird (mindestens 10 Zeichen).', 'warn'); return false; }
    if (openRev(d)) { toast('Es gibt noch einen offenen Entwurf – bitte zuerst freigeben oder verwerfen.', 'warn'); return false; }
    const day = todayISO();
    commit(setDoc(id, (x) => ({ ...setRev(x, v.rev, (r) => ({ ...r, status: 'zurueckgezogen', validUntil: day })), nextReview: null, withdrawnAt: now(), withdrawnBy: me(), withdrawReason: reason.trim() })),
      log(d, `Dokument zurückgezogen – Rev. ${v.rev} ungültig ab ${day} und im Archiv. Grund: ${show(reason)}`));
    const w = dokumenteCloud();
    if (w) background(w.withdraw(id, reason.trim()));
    return true;
  },

  /** Regelmäßige Überprüfung: Inhalt ist weiterhin richtig → Termin wird neu gesetzt */
  confirmReview(id: string, note: string) {
    const d = find(id);
    if (!d || !validRev(d)) return;
    const next = addMonths(todayISO(), d.reviewMonths);
    commit(setDoc(id, (x) => ({ ...x, nextReview: next, lastReviewAt: now(), lastReviewBy: me() })), log(d, `Überprüft: Rev. ${validRev(d)!.rev} ist unverändert gültig${note.trim() ? ` – ${show(note)}` : ''} · nächste Überprüfung ${next}`));
    const w = dokumenteCloud();
    if (w) background(w.confirmReview(id, note.trim()));
  },

  /** Lesebestätigung der angemeldeten Person für die gültige Fassung */
  confirmRead(id: string): boolean {
    const d = find(id);
    const v = d && validRev(d);
    const who = me();
    const emp = getState().meEmployeeId;   // Tablet (AP 5h): Werker per PIN angemeldet
    if (!d || !v || d.reads.some((r) => r.rev === v.rev && (emp ? r.employeeId === emp : personKey(r.user) === personKey(who)))) return false;
    const read: DokRead = emp ? { rev: v.rev, user: who, at: now(), method: 'tablet', employeeId: emp, by: who } : { rev: v.rev, user: who, at: now() };
    commit((s) => ({ ...s, dokumente: s.dokumente.map((x) => (x.id === id ? { ...x, reads: [...x.reads, read] } : x)) }), log(d, `Gelesen und verstanden${emp ? ' am Tablet' : ''}: Rev. ${v.rev}`));
    const w = dokumenteCloud();
    if (w) background(w.confirmRead(id));
    return true;
  },

  /** Unterweisung (AP 5b): Bearbeiter bestätigt für anwesende Mitarbeitende (Zielgruppe, ohne eigene Bestätigung) die gültige Fassung */
  confirmReadFor(id: string, employeeIds: string[], note: string): number {
    const s = getState();
    const d = find(id);
    const v = d && validRev(d);
    if (!d || !v) return 0;
    if (!permsFor(s.role, s.userLevel).editDok) { toast('Unterweisungen erfassen dürfen Bearbeiter und QM-Leitung.', 'warn'); return 0; }
    const open = new Map(pendingInstruction(s, d).map((r) => [r.employeeId as string, r]));
    const pick = [...new Set(employeeIds)].filter((x) => open.has(x));
    if (!pick.length) return 0;
    const by = me();
    const at = now();
    const n = note.trim().slice(0, 300);
    const reads = pick.map((eid) => ({ rev: v.rev, user: open.get(eid)!.name, at, method: 'unterwiesen' as const, employeeId: eid, by, ...(n ? { note: n } : {}) }));
    const names = pick.map((eid) => open.get(eid)!.name.split(' (')[0]);
    commit(setDoc(id, (x) => ({ ...x, reads: [...x.reads, ...reads] })),
      log(d, `Unterweisung Rev. ${v.rev}: ${pick.length} ${pick.length === 1 ? 'Person' : 'Personen'} bestätigt durch ${by} (${names.slice(0, 12).join(', ')}${names.length > 12 ? ' …' : ''})${n ? ` – „${n}“` : ''}`));
    const w = dokumenteCloud();
    if (w) background(w.confirmReadFor(id, pick, n));
    return pick.length;
  },

  /** Herunterladen einer Datei-Fassung – wird protokolliert, damit nachvollziehbar ist, wer welche Kopie hat */
  async download(id: string, rev: number): Promise<boolean> {
    const d = find(id);
    const r = d && revOf(d, rev);
    if (!d || !r?.file) return false;
    try {
      const blob = (await getFile(`dok:${r.file.id}`).catch(() => undefined)) ?? seedBlob(r.file.id);
      if (!blob) { toast('Die Datei ist weder im gesicherten Speicher noch in diesem Browser. Sie wurde vor dem Umzug in den Speicher auf einem anderen Gerät hochgeladen – dort einmal öffnen, dann wird sie übernommen.', 'warn'); return false; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = downloadName(d, r);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      const w = dokumenteCloud();
      if (w) { background(w.logDownload(d.id, r.rev)); return true; }
      commit((s) => s, log(d, `Datei heruntergeladen: Rev. ${r.rev}${r.status === 'gueltig' ? '' : r.status === 'entwurf' || r.status === 'in_pruefung' ? ' (Entwurf)' : ' (ungültige Fassung aus dem Archiv)'}`));
      return true;
    } catch {
      toast('Die Datei konnte nicht gelesen werden.', 'err');
      return false;
    }
  },
};
