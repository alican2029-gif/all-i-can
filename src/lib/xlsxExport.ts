// Export Maßprotokoll in die Excel-Vorlage (Branding ALL I CAN). Layout, Logo, Kopf-/Fußzeile, Formeln F/G/H,
// bedingte Formatierung und Auswahllisten bleiben erhalten. Mehr als 29 Maße → Zeilen werden eingefügt.
import JSZip from 'jszip';
import { brandWorkbook } from './brand';
import type { MassProtokoll } from '../types';
import { FORM_MP01_B64 } from './formMp01';
import { evalRow } from './pruefLogic';
import { fmtDate } from './util';

const FIRST = 7;
const LAST = 35; // 29 Messzeilen in der Vorlage
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function setCell(xml: string, ref: string, val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === '') return xml;
  const re = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>[\\s\\S]*?</c>)`);
  return xml.replace(re, (_m, attrs: string) => {
    const a = attrs.replace(/\st="[^"]*"/, '');
    return typeof val === 'number'
      ? `<c r="${ref}"${a}><v>${val}</v></c>`
      : `<c r="${ref}"${a} t="inlineStr"><is><t xml:space="preserve">${esc(val)}</t></is></c>`;
  });
}
/** Ergebnis der Vorlagen-Formel als Cache-Wert setzen (falls das Programm nicht neu rechnet). */
function setCache(xml: string, ref: string, val: string | number): string {
  const re = new RegExp(`<c r="${ref}"([^>]*?)>(<f[^>]*?(?:/>|>[\\s\\S]*?</f>))<v>[\\s\\S]*?</v></c>|<c r="${ref}"([^>]*?)>(<f[^>]*?(?:/>|>[\\s\\S]*?</f>))<v/></c>`);
  return xml.replace(re, (_m, a1, f1, a2, f2) => {
    const attrs = String(a1 ?? a2).replace(/\st="[^"]*"/, '');
    const f = f1 ?? f2;
    return typeof val === 'number' ? `<c r="${ref}"${attrs}>${f}<v>${val}</v></c>` : `<c r="${ref}"${attrs} t="str">${f}<v>${esc(val)}</v></c>`;
  });
}

const FORMULA = {
  F: (r: number) => `IF(OR(B${r}="",E${r}="")=FALSE,E${r}-VALUE(SUBSTITUTE(B${r},".",",")),"")`,
  G: (r: number) => `IF(F${r}="","",IF(AND(VALUE(F${r})&lt;=VALUE(C${r}),VALUE(F${r})&gt;=VALUE(D${r}))=TRUE,"",IF(IF(VALUE(F${r})&gt;VALUE(C${r}),F${r}-C${r},)=0,IF(VALUE(F${r})&lt;VALUE(D${r}),F${r}-D${r},),IF(VALUE(F${r})&gt;VALUE(C${r}),F${r}-C${r},))))`,
  H: (r: number) => `IF(OR(E${r}="",B${r}=""),"",IF(G${r}="","CONFORM","NON-CONFORM"))`,
};

/** Fügt nach Zeile 35 weitere Messzeilen ein (Folgezeilen werden nach unten verschoben). */
function insertRows(xml: string, extra: number): string {
  if (extra <= 0) return xml;
  const shift = (n: number) => (n > LAST ? n + extra : n);
  // 1) bestehende Zeilen ab 36 verschieben
  xml = xml.replace(/<row r="(\d+)"/g, (_m, n) => `<row r="${shift(+n)}"`).replace(/<c r="([A-Z]+)(\d+)"/g, (_m, c, n) => `<c r="${c}${shift(+n)}"`);
  // 2) neue Zeilen nach dem Muster von Zeile 35 erzeugen
  const tpl = xml.match(new RegExp(`<row r="${LAST}"[^>]*>[\\s\\S]*?</row>`))![0];
  let add = '';
  for (let i = 1; i <= extra; i++) {
    const r = LAST + i;
    add += tpl
      .replace(`<row r="${LAST}"`, `<row r="${r}"`)
      .replace(/<c r="([A-Z]+)35"/g, `<c r="$1${r}"`)
      .replace(/<c r="F\d+"([^>]*)><f t="shared" si="0"\/><v\/><\/c>/, `<c r="F${r}"$1><f>${FORMULA.F(r)}</f><v/></c>`)
      .replace(/<c r="G\d+"([^>]*)><f t="shared" si="1"\/><v\/><\/c>/, `<c r="G${r}"$1><f>${FORMULA.G(r)}</f><v/></c>`)
      .replace(/<c r="H\d+"([^>]*)><f t="shared" si="2"\/><v\/><\/c>/, `<c r="H${r}"$1><f>${FORMULA.H(r)}</f><v/></c>`);
  }
  xml = xml.replace(tpl, tpl + add);
  // 3) Bereiche erweitern: verbundene Zellen J:L, bedingte Formatierung, Auswahlliste Freigabe
  const end = LAST + extra;
  const merges = Array.from({ length: extra }, (_v, i) => `<mergeCell ref="J${LAST + 1 + i}:L${LAST + 1 + i}"/>`).join('');
  xml = xml.replace(/<mergeCells count="(\d+)">/, (_m, c) => `<mergeCells count="${+c + extra}">${merges}`);
  xml = xml.replace('sqref="G7:G35"', `sqref="G7:G${end}"`).replace('sqref="F7:F35"', `sqref="F7:F${end}"`).replace('sqref="M7:M35"', `sqref="M7:M${end}"`);
  xml = xml.replace(/<dimension ref="A1:Q(\d+)"\/>/, (_m, n) => `<dimension ref="A1:Q${+n + extra}"/>`);
  return xml;
}

const REL: Record<string, string> = { io: 'JA', nio: 'NEIN', sonder: 'JA' };

export async function exportFormMp01(p: MassProtokoll): Promise<Blob> {
  const zip = await JSZip.loadAsync(FORM_MP01_B64, { base64: true });
  const path = 'xl/worksheets/sheet1.xml';
  let xml = await zip.file(path)!.async('string');
  const rows = p.rows.slice().sort((a, b) => a.nr - b.nr);
  const extra = Math.max(0, rows.length - (LAST - FIRST + 1));
  xml = insertRows(xml, extra);

  // Kopf
  xml = setCell(xml, 'C2', p.artBez);
  xml = setCell(xml, 'C3', p.artNr);
  xml = setCell(xml, 'C4', p.abteilung);
  xml = setCell(xml, 'J2', p.ersteller);
  xml = setCell(xml, 'J3', p.pruefling);
  xml = setCell(xml, 'J4', p.lieferant);
  xml = setCell(xml, 'L2', fmtDate(p.datum));
  xml = setCell(xml, 'L3', p.detail || p.nr);
  // Freies Feld K4/L4 der Vorlage: Zeichnung + Allgemeintoleranz (Grundlage der Toleranzen)
  if (p.drawingNo || p.generalTol) {
    xml = setCell(xml, 'K4', 'Zchg.:');
    xml = setCell(xml, 'L4', [p.drawingNo && `${p.drawingNo}${p.drawingRev ? ' ' + p.drawingRev : ''}`, p.generalTol.replace(/^ISO /, '')].filter(Boolean).join(' · '));
  }

  rows.forEach((r, i) => {
    const n = FIRST + i;
    const ev = evalRow(r);
    xml = setCell(xml, `A${n}`, r.nr);
    xml = setCell(xml, `B${n}`, r.nominal ?? '');
    xml = setCell(xml, `C${n}`, r.plus ?? '');
    xml = setCell(xml, `D${n}`, r.minus ?? '');
    xml = setCell(xml, `E${n}`, r.ist ?? '');
    xml = setCell(xml, `I${n}`, r.gauge);
    const remark = [r.feature, r.kind === 'winkel' ? '(°)' : '', r.fit && `Passung ${r.fit}`, r.special && `bes. Merkmal: ${r.special}`, r.remark, r.release === 'sonder' ? 'Sonderfreigabe QM-Leitung' : ''].filter(Boolean).join(' · ');
    xml = setCell(xml, `J${n}`, remark);
    xml = setCell(xml, `M${n}`, REL[r.release] ?? '');
    if (ev.dev != null) xml = setCache(xml, `F${n}`, ev.dev);
    if (ev.verdict) {
      xml = setCache(xml, `G${n}`, ev.over ?? '');
      xml = setCache(xml, `H${n}`, ev.verdict);
    }
  });
  zip.file(path, xml);

  // Druckbereich anpassen, calcChain entfernen (Excel baut sie neu).
  // Bewusst KEIN Neuberechnen beim Öffnen: Die Vorlagen-Formel VALUE(SUBSTITUTE(…;".";",")) funktioniert nur mit
  // deutschem Dezimalkomma – die Ergebnisse stehen deshalb bereits berechnet in den Zellen (identische Logik).
  let wb = await zip.file('xl/workbook.xml')!.async('string');
  wb = wb.replace(/Tabelle1!\$A\$1:\$M\$35/, `Tabelle1!$A$1:$M$${LAST + extra}`);
  zip.file('xl/workbook.xml', wb);
  zip.remove('xl/calcChain.xml');
  const ct = await zip.file('[Content_Types].xml')!.async('string');
  zip.file('[Content_Types].xml', ct.replace(/<Override PartName="\/xl\/calcChain.xml"[^>]*\/>/, ''));
  const rels = await zip.file('xl/_rels/workbook.xml.rels')!.async('string');
  zip.file('xl/_rels/workbook.xml.rels', rels.replace(/<Relationship [^>]*calcChain[^>]*\/>/, ''));
  await brandWorkbook(zip, { formIds: ['FB-MP-01'], docLabel: `ALL I CAN · Maßprotokoll ${p.nr}${p.status === 'freigegeben' ? '' : ' · ENTWURF'}`, title: `Maßprotokoll ${p.nr} ${p.artBez}`, createdLabel: [/Erst\.:QS \[\d{2}\.\d{2}\.\d{2}\]/, 'Erst.: {who} [{date}]'] });
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', compression: 'DEFLATE' });
}
