// Export Produkt-Pareto in die Excel-Vorlage – 3 Blätter: Pareto, Liefermenge, Produktgruppen. Branding ALL I CAN.
// Formeln, Diagramme, Kommentare, bedingte Formatierung und Auswahllisten der Vorlage bleiben erhalten.
import JSZip from 'jszip';
import { brandWorkbook } from './brand';
import type { Delivery, ParetoSheet, ProductGroup } from '../types';
import { PERIOD_LABEL, type CountMode, type ParetoResult, type Period } from './paretoLogic';
import { fmtDate, todayISO } from './util';

type Val = string | number | null | { cache: number | string }; // null = Zelle leeren · cache = Formel behalten, Ergebnis setzen
const DIV0 = '#DIV/0!';
const div = (a: number, b: number): number | string => (b ? (a * 100) / b : DIV0);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rowOf = (ref: string) => Number(ref.replace(/^[A-Z]+/, ''));

/** Setzt viele Zellen in einem Durchlauf (schnell auch bei großen Blättern). Nur vorhandene Zellen der Vorlage. */
function fill(xml: string, values: Record<string, Val>): { xml: string; missing: string[] } {
  const byRow = new Map<number, [string, Val][]>();
  Object.entries(values).forEach(([ref, v]) => { const r = rowOf(ref); byRow.set(r, [...(byRow.get(r) ?? []), [ref, v]]); });
  const done = new Set<string>();
  const out = xml.replace(/<row r="(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g, (rowXml, rn) => {
    const cells = byRow.get(Number(rn));
    if (!cells) return rowXml;
    let r = rowXml;
    for (const [ref, v] of cells) {
      r = r.replace(new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>[\\s\\S]*?</c>)`), (_m, attrs: string) => {
        done.add(ref);
        const a = attrs.replace(/\st="[^"]*"/, '');
        if (v !== null && typeof v === 'object') {
          const f = _m.match(/<f[^>]*?(?:\/>|>[\s\S]*?<\/f>)/)?.[0];
          if (!f) return _m;
          const c = v.cache;
          if (typeof c === 'number') return `<c r="${ref}"${a}>${f}<v>${Math.round(c * 1e9) / 1e9}</v></c>`;
          return `<c r="${ref}"${a} t="${c === DIV0 ? 'e' : 'str'}">${f}<v>${esc(c)}</v></c>`;
        }
        if (v === null || v === '') return `<c r="${ref}"${a}/>`;
        return typeof v === 'number' ? `<c r="${ref}"${a}><v>${v}</v></c>` : `<c r="${ref}"${a} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      });
    }
    return r;
  });
  return { xml: out, missing: Object.keys(values).filter((k) => !done.has(k)) };
}

export interface FormPa01Input {
  year: number; period: Period; group: string; groupName: string; res: ParetoResult; sheet?: ParetoSheet;
  deliveries: Delivery[]; groups: ProductGroup[]; mode: CountMode; draft: boolean;
  release?: { version: number; by: string; at: string; hash: string };
}

const SLOTS = 35; // Zeilen 4–38 der Vorlage

export async function exportFormPa01(p: FormPa01Input): Promise<Blob> {
  const { FORM_PA01_B64 } = await import('./formPa01');
  const zip = await JSZip.loadAsync(FORM_PA01_B64, { base64: true });
  const items = p.sheet?.items ?? {};

  // ---------- Blatt 1: Pareto ----------
  const v: Record<string, Val> = {};
  v.A1 = `Pareto ${p.groupName}; ${p.year}${p.period !== 'J' ? ` – ${PERIOD_LABEL[p.period]}` : ''}`;
  v.C1 = `Folgetermin ${p.sheet?.followUp ? fmtDate(p.sheet.followUp) : 'xx.xx.xxxx'}`;
  v.E1 = `Kommentar: ${p.release ? `Freigegeben V${p.release.version} am ${fmtDate(p.release.at)} von ${p.release.by} · SHA-256 ${p.release.hash.slice(0, 16)}… ` : ''}${p.draft ? 'ENTWURF – nicht freigegeben. ' : ''}${p.sheet?.comment ?? ''}${p.mode === 'anzahl' ? ' (Zählweise: Anzahl Meldungen)' : ''}`;
  v.L1 = fmtDate(todayISO());
  const ranked = p.res.rows.slice(0, SLOTS);
  const overflow = p.res.rows.slice(SLOTS);
  ranked.forEach((r, i) => {
    const n = 4 + i; const it = items[r.key];
    v[`B${n}`] = r.key; v[`C${n}`] = r.n;
    if (it) { v[`F${n}`] = it.measure || null; v[`J${n}`] = it.improvement ?? null; v[`K${n}`] = it.cause || null; v[`L${n}`] = it.status || null; }
  });
  const restN = (p.res.rest?.n ?? 0) + overflow.reduce((a, r) => a + r.n, 0);
  if (restN) {
    v.C41 = restN;
    const it = p.res.rest ? items[p.res.rest.key] : undefined;
    if (it) { v.F41 = it.measure || null; v.J41 = it.improvement ?? null; v.K41 = it.cause || null; v.L41 = it.status || null; }
    if (overflow.length) v.F41 = `inkl. ${overflow.length} weiterer Fehlerbilder (Rang > 35): ${overflow.map((r) => r.key).join(', ')}`.slice(0, 250);
  }
  if (p.res.kCharged) v.C42 = p.res.kCharged.n;
  if (p.res.kGoodwill) v.C43 = p.res.kGoodwill.n;
  // Quartalsblock: Reklamationen je Quartal (Kommissionen / Stück); Liefermengen kommen per Formel aus Blatt 2
  const cols = ['D', 'E', 'F', 'G'];
  p.res.quarters.forEach((q, i) => { v[`${cols[i]}49`] = q.kom; v[`${cols[i]}50`] = q.stk; });
  if (p.sheet?.limit != null) v.G75 = p.sheet.limit;
  if (p.sheet?.comment) v.I73 = `Kommentar:\n${p.sheet.comment}`;

  // Ergebnisse der Vorlagen-Formeln mitschreiben (gleiche Formeln) – damit jedes Programm sofort richtige Werte zeigt
  const num = (ref: string) => (typeof v[ref] === 'number' ? (v[ref] as number) : 0);
  const J0: Record<number, number> = { 42: 0, 43: 0 };
  let cum = 0; const C: number[] = []; let o44 = 0;
  for (let n = 4; n <= 43; n++) { C[n] = num(`C${n}`); }
  const c44 = C.slice(4).reduce((a, x) => a + (x || 0), 0);
  for (let n = 4; n <= 43; n++) {
    cum += C[n]; v[`D${n}`] = { cache: cum }; v[`E${n}`] = { cache: div(cum, c44) };
    const j = typeof v[`J${n}`] === 'number' ? (v[`J${n}`] as number) : J0[n] ?? 0;
    const o = ((100 - j) * C[n]) / 100; o44 += o; v[`O${n}`] = { cache: o };
  }
  v.C44 = { cache: c44 }; v.O44 = { cache: o44 };
  const qd = ([1, 2, 3, 4] as const).map((q) => { const l = p.deliveries.filter((d) => d.q === q).slice(0, 3400); return { n: l.length, s: l.reduce((a, d) => a + d.qty, 0) }; });
  const r49 = p.res.quarters.map((q) => q.kom); const r50 = p.res.quarters.map((q) => q.stk);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  cols.forEach((c, i) => {
    v[`${c}47`] = { cache: qd[i].n }; v[`${c}48`] = { cache: qd[i].s };
    v[`${c}51`] = { cache: div(r49[i], qd[i].n) }; v[`${c}52`] = { cache: div(r50[i], qd[i].s) };
  });
  const c47 = sum(qd.map((x) => x.n)); const c48 = sum(qd.map((x) => x.s)); const c49 = sum(r49); const c50 = sum(r50);
  v.C47 = { cache: c47 }; v.C48 = { cache: c48 }; v.C49 = { cache: c49 }; v.C50 = { cache: c50 };
  const c51 = div(c49, c47); const c52 = div(c50, c48);
  v.C51 = { cache: c51 }; v.C52 = { cache: c52 };
  const o46 = c44 - c50; v.O46 = { cache: o46 };
  v.G73 = { cache: c51 }; v.G74 = { cache: c52 };
  const g77 = div(o44 - o46, c48); v.G77 = { cache: g77 };
  v.G79 = { cache: typeof c52 === 'number' && typeof g77 === 'number' ? c52 - g77 : DIV0 };
  const s1 = 'xl/worksheets/sheet1.xml';
  zip.file(s1, fill(await zip.file(s1)!.async('string'), v).xml);

  // ---------- Blatt 2: Liefermenge (je Quartal 3 Spalten ab Zeile 6) ----------
  const qc: Record<number, [string, string, string]> = { 1: ['A', 'B', 'C'], 2: ['E', 'F', 'G'], 3: ['I', 'J', 'K'], 4: ['M', 'N', 'O'] };
  const lv: Record<string, Val> = {};
  ([1, 2, 3, 4] as const).forEach((q) => {
    p.deliveries.filter((d) => d.q === q).slice(0, 3400).forEach((d, i) => {
      const r = 6 + i; const [a, b, c] = qc[q];
      lv[`${a}${r}`] = /^\d+$/.test(d.aufnr) ? Number(d.aufnr) : d.aufnr;
      lv[`${b}${r}`] = d.qty;
      lv[`${c}${r}`] = /^\d+$/.test(d.artnr) ? Number(d.artnr) : d.artnr;
    });
  });
  ([1, 2, 3, 4] as const).forEach((q) => {
    const l = p.deliveries.filter((d) => d.q === q).slice(0, 3400); const b = qc[q][1];
    lv[`${b}2`] = { cache: l.length }; lv[`${b}3`] = { cache: l.reduce((a, d) => a + d.qty, 0) };
  });
  const s2 = 'xl/worksheets/sheet2.xml';
  zip.file(s2, fill(await zip.file(s2)!.async('string'), lv).xml);

  // ---------- Blatt 3: Produktgruppen (Vorlagenliste ersetzen) ----------
  const gv: Record<string, Val> = {};
  for (let r = 3; r <= 84; r++) { gv[`A${r}`] = null; gv[`B${r}`] = null; }
  p.groups.slice(0, 82).forEach((g, i) => { gv[`A${3 + i}`] = g.name; gv[`B${3 + i}`] = g.code; });
  const s3 = 'xl/worksheets/sheet3.xml';
  zip.file(s3, fill(await zip.file(s3)!.async('string'), gv).xml);

  // ---------- Diagramm „Top 5“: Kumulativ-Linie der Vorlage zeigt um eine Zeile versetzt (B5:B9/E5:E9) → korrigiert
  const c1 = 'xl/charts/chart1.xml';
  zip.file(c1, (await zip.file(c1)!.async('string')).replace(/Pareto!\$B\$5:\$B\$9/g, 'Pareto!$B$4:$B$8').replace(/Pareto!\$E\$5:\$E\$9/g, 'Pareto!$E$4:$E$8'));

  // Formeln der Vorlage sind sprachneutral → beim Öffnen neu berechnen lassen (inkl. Diagramme)
  let wb = await zip.file('xl/workbook.xml')!.async('string');
  wb = wb.replace(/<calcPr([^/]*)\/>/, '<calcPr$1 fullCalcOnLoad="1"/>');
  zip.file('xl/workbook.xml', wb);
  zip.remove('xl/calcChain.xml');
  const ct = await zip.file('[Content_Types].xml')!.async('string');
  zip.file('[Content_Types].xml', ct.replace(/<Override PartName="\/xl\/calcChain.xml"[^>]*\/>/, ''));
  const rels = await zip.file('xl/_rels/workbook.xml.rels')!.async('string');
  zip.file('xl/_rels/workbook.xml.rels', rels.replace(/<Relationship [^>]*calcChain[^>]*\/>/, ''));
  await brandWorkbook(zip, { formIds: ['FB-PA-01'], docLabel: `ALL I CAN · Produkt-Pareto ${p.group} ${p.year}${p.period !== 'J' ? ' ' + p.period : ''}${p.release ? ` · V${p.release.version}` : ' · ENTWURF'}`, title: `Produkt-Pareto ${p.groupName} ${p.year}` });
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', compression: 'DEFLATE' });
}
