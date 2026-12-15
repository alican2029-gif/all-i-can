import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { IMPORT_GUIDE_MAX_CHARS, IMPORT_MAX_CHARS, importTooLong } from './aiProxyLogic.ts';
import { ImportError, checkImportItems, checkImportSteps, dateKind, excelDate, limitText, readImportFile, ruleImportItems, ruleImportSteps } from './importLogic.ts';

const zip = async (files: Record<string, string>) => {
  const z = new JSZip();
  for (const [k, v] of Object.entries(files)) z.file(k, v);
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
};
const bytes = (s: string) => new TextEncoder().encode(s);
const fails = (name: string, data: Uint8Array, msg: RegExp) => assert.rejects(readImportFile(name, data), (e: Error) => e instanceof ImportError && msg.test(e.message));

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const p = (t: string, pr = '') => `<w:p>${pr}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;

test('Word: sichtbarer Text mit Listen und Tabellen, ohne Metadaten, Kommentare, Gelöschtes, Ausgeblendetes, Kopfzeile', async () => {
  const doc = `<?xml version="1.0"?><w:document ${W}><w:body>
    ${p('Teil einlegen &amp; spannen')}
    ${p('Sichtprüfung', '<w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr>')}
    <w:p><w:r><w:t>Maß </w:t></w:r><w:del w:author="Erika Geheim"><w:r><w:delText>alt</w:delText></w:r></w:del><w:ins w:author="Erika Geheim"><w:r><w:t>neu</w:t></w:r></w:ins><w:r><w:rPr><w:vanish/></w:rPr><w:t>unsichtbar</w:t></w:r><w:r><w:instrText>AUTHOR</w:instrText></w:r></w:p>
    <w:tbl><w:tr><w:tc>${p('Nr')}</w:tc><w:tc>${p('Frage')}</w:tc></w:tr><w:tr><w:trPr><w:del/></w:trPr><w:tc>${p('gestrichen')}</w:tc></w:tr></w:tbl>
  </w:body></w:document>`;
  const data = await zip({
    'word/document.xml': doc,
    'word/comments.xml': `<w:comments ${W}>${p('Kommentar geheim')}</w:comments>`,
    'word/header1.xml': `<w:hdr ${W}>${p('Kopfzeile Max Muster')}</w:hdr>`,
    'docProps/core.xml': '<cp:coreProperties><dc:creator>Erika Geheim</dc:creator></cp:coreProperties>',
  });
  const r = await readImportFile('Anweisung.DOCX', data);
  assert.equal(r.kind, 'docx');
  assert.equal(r.text, 'Teil einlegen & spannen\n- Sichtprüfung\nMaß neu\nNr | Frage');
});

test('Excel: nur sichtbare Blätter, Zeilen und Spalten; Datumsformate als TT.MM.JJJJ', async () => {
  const sheet = (rows: string, cols = '') => `<worksheet>${cols}<sheetData>${rows}</sheetData></worksheet>`;
  const s = (ref: string, i: number) => `<c r="${ref}" t="s"><v>${i}</v></c>`;
  const data = await zip({
    'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Plan" sheetId="1" r:id="rId1"/><sheet name="Intern" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Sehr" sheetId="3" state="veryHidden" r:id="rId3"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Target="/xl/worksheets/sheet3.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Spannkraft prüfen</t></si><si><r><t>Öl </t></r><r><t>nachfüllen</t></r><rPh><t>x</t></rPh></si><si><t>versteckt</t></si></sst>',
    'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy\\ hh:mm"/><numFmt numFmtId="165" formatCode="0.00&quot; mm&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': sheet(
      `<row r="1">${s('A1', 0)}<c r="B1" s="1"><v>46370</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" s="2"><v>46370.5</v></c></row>
       <row r="2" hidden="1">${s('A2', 2)}</row>
       <row r="3">${s('A3', 1)}<c r="B3" s="3"><v>0.30000000000000004</v></c><c r="D3" t="inlineStr"><is><t>ok</t></is></c></row>`,
      '<cols><col min="3" max="3" hidden="1"/></cols>'),
    'xl/worksheets/sheet2.xml': sheet(`<row r="1"><c r="A1" t="inlineStr"><is><t>versteckt</t></is></c></row>`),
    'xl/worksheets/sheet3.xml': sheet(`<row r="1"><c r="A1" t="inlineStr"><is><t>versteckt</t></is></c></row>`),
    'xl/comments1.xml': '<comments><t>Kommentar</t></comments>',
  });
  const r = await readImportFile('plan.xlsx', data);
  assert.equal(r.text, 'Spannkraft prüfen | 14.12.2026 | 14.12.2026 12:00\nÖl nachfüllen | 0,3 | ok');
});

test('Datumsformate', () => {
  assert.equal(dateKind(14), 'd');
  assert.equal(dateKind(20), 't');
  assert.equal(dateKind(164, 'd. mmmm yyyy'), 'd');
  assert.equal(dateKind(164, 'hh:mm'), 't');
  assert.equal(dateKind(2), null);
  assert.equal(dateKind(164, '#,##0.00 "Stk"'), null);
  assert.equal(dateKind(164, '[Red]0.0'), null);
  assert.equal(excelDate(1, 'd'), '01.01.1900');
  assert.equal(excelDate(61, 'd'), '01.03.1900');
  assert.equal(excelDate(0.25, 't'), '06:00');
  assert.equal(excelDate(0, 'd', true), '01.01.1904');
});

test('CSV und Text: Trennzeichen, Windows-1252, E-Mail und Telefon entfernt', async () => {
  assert.equal((await readImportFile('a.csv', bytes('Nr;Frage\n1;"Sauber; geordnet?"\n;;\n'))).text, 'Nr | Frage\n1 | Sauber; geordnet?');
  assert.equal((await readImportFile('a.txt', new Uint8Array([0x50, 0x72, 0xfc, 0x66, 0x65, 0x6e]))).text, 'Prüfen');
  assert.equal((await readImportFile('a.txt', bytes('Rückfragen: x@muster.at\r\n\r\n\r\n\r\nTel. 4711\n'))).text, 'Rückfragen: [E-Mail entfernt]\n\nTel. [Telefon entfernt]');
});

test('Fehlerfälle: leer, falsches Format, alt, geschützt, beschädigt, zu groß', async () => {
  await fails('a.txt', new Uint8Array(), /leer/);
  await fails('a.txt', bytes('  \n '), /kein lesbarer Text/);
  await fails('a.pdf', bytes('%PDF'), /Format/);
  await fails('a.xls', bytes('x'), /alte Format/);
  await fails('a.docx', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1]), /kennwortgeschützt/);
  await fails('a.docx', bytes('kein zip'), /beschädigt/);
  await fails('a.xlsx', await zip({ 'irgendwas.txt': 'x' }), /beschädigt/);
  await fails('a.docx', await zip({ 'word/document.xml': `<w:document ${W}><w:body><w:p/></w:body></w:document>` }), /kein lesbarer Text/);
  await fails('a.txt', new Uint8Array(5 * 1024 * 1024 + 1), /5 MB/);
  await fails('a.txt', new Uint8Array([65, 0, 66]), /keine Textdatei/);
});

test('Zeichengrenze: am Zeilenende kürzen', () => {
  assert.deepEqual(limitText('kurz', 10), { text: 'kurz', total: 4, cut: false });
  const r = limitText(`${'a'.repeat(9)}\n${'b'.repeat(20)}`, 10);
  assert.deepEqual([r.text, r.total, r.cut], ['a'.repeat(9), 30, true]);
  assert.equal(limitText('x'.repeat(30), 10).text.length, 10);
  assert.ok(IMPORT_GUIDE_MAX_CHARS < IMPORT_MAX_CHARS);
});

test('Server-Grenze nur für den Import', () => {
  assert.equal(importTooLong('import_checklist', { context: { text: 'x'.repeat(IMPORT_MAX_CHARS) } }), false);
  assert.equal(importTooLong('import_process', { context: { text: 'x'.repeat(IMPORT_MAX_CHARS + 1) } }), true);
  assert.equal(importTooLong('import_process', { context: {} }), true);
  assert.equal(importTooLong('proc_text', {}), false);
});

test('KI-Antwort prüfen', () => {
  const items = checkImportItems({ items: [{ text: 'Ist der Platz sauber?', hint: 'Sichtkontrolle' }, { text: 'ist der platz sauber?' }, { text: 'ja' }, null, 'Schutz vorhanden?'] });
  assert.deepEqual(items, [{ text: 'Ist der Platz sauber?', hint: 'Sichtkontrolle' }, { text: 'Schutz vorhanden?', hint: '' }]);
  assert.equal(checkImportItems({ punkte: Array.from({ length: 150 }, (_, i) => `Punkt ${i}`) }).length, 100);
  assert.deepEqual(checkImportItems({ antwort: 'nein' }), []);
  const steps = checkImportSteps({ schritte: [{ titel: 'Ware annehmen', role: 'Lager' }, { title: '' }, ...Array.from({ length: 40 }, () => ({ title: 'x'.repeat(200) }))] });
  assert.equal(steps.length, 30);
  assert.deepEqual([steps[0].title, steps[0].rolle, steps[1].title.length], ['Ware annehmen', 'Lager', 90]);
});

test('Regeln ohne KI', () => {
  const text = '## Blatt: Plan\n- Teil einlegen\n2) Spannen\n2,5 mm Spalt prüfen\nx\n' + 'Wort '.repeat(30);
  const items = ruleImportItems(text);
  assert.deepEqual(items.slice(0, 3).map((i) => i.text), ['Teil einlegen', 'Spannen', '2,5 mm Spalt prüfen']);
  const steps = ruleImportSteps(text);
  assert.ok(steps[3].title.length <= 90 && steps[3].text!.length > 90);
});

// ---------- PDF (D7a) ----------
import { PDF_MAX_PAGES, pdfPageLines, pdfPagesText, type PdfLine } from './importLogic.ts';
const L = (text: string, x: number, y: number, h = 10): PdfLine => ({ text, x, y, h });
const long = 'Sichtprüfung der Teile vor dem Einlegen durchführen';

test('PDF: Lesereihenfolge von oben nach unten und links nach rechts, Zeile aus Teilstücken', () => {
  const r = pdfPageLines({ n: 1, w: 600, h: 800, lines: [L('zweite', 50, 500), L('Zeile', 120, 501), L('erste', 50, 600)] });
  assert.deepEqual(r.map((l) => l.text), ['erste', 'zweite Zeile']);
});

test('PDF: Text außerhalb der Seite und winziger Text bleibt weg', () => {
  const r = pdfPageLines({ n: 1, w: 600, h: 800, lines: [L('sichtbar', 50, 400), L('draußen', 900, 400), L('unter', 50, -300), L('winzig', 50, 300, 0.5)] });
  assert.deepEqual(r.map((l) => l.text), ['sichtbar']);
});

test('PDF: wiederkehrende Kopf-, Fuß- und Seitenzeilen werden entfernt, Inhalt bleibt', () => {
  const page = (n: number, body: string): { n: number; w: number; h: number; lines: PdfLine[] } => ({
    n, w: 600, h: 800, lines: [L('Muster Fertigung GmbH – Erstellt von Max Muster', 50, 780), L(body, 50, 400), L(`Seite ${n} von 3`, 50, 20)],
  });
  const r = pdfPagesText([page(1, long + ' eins'), page(2, long + ' zwei'), page(3, long + ' drei')]);
  assert.deepEqual(r.read, [1, 2, 3]);
  assert.ok(!/Max Muster|Seite \d/.test(r.text));
  assert.match(r.text, /eins[\s\S]*zwei[\s\S]*drei/);
});

test('PDF: eine einzelne Seite behält ihre Kopfzeile nicht zwingend, aber ihren Inhalt', () => {
  const r = pdfPagesText([{ n: 1, w: 600, h: 800, lines: [L('Titel', 50, 780), L(long, 50, 400)] }]);
  assert.match(r.text, /Sichtprüfung/);
});

test('PDF: Seiten ohne Text werden gemeldet, reiner Scan liefert leeren Text, Kürzung wird erkannt', () => {
  const r = pdfPagesText([{ n: 1, w: 600, h: 800, lines: [L(long, 50, 400)] }, { n: 2, w: 600, h: 800, lines: [] }, { n: 3, w: 600, h: 800, lines: [L('ab', 50, 400)] }], 14);
  assert.deepEqual(r.read, [1]); assert.deepEqual(r.noText, [2, 3]); assert.equal(r.cut, true); assert.equal(r.pages, 14);
  assert.equal(pdfPagesText([{ n: 1, w: 600, h: 800, lines: [] }]).text, '');
  assert.equal(PDF_MAX_PAGES, 10);
});
