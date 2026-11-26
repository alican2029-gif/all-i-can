// Einheitliches Branding für Ausdrucke und Exporte: ALL I CAN + Organisation aus der Verwaltung, keine Fremd-Formularnummern.
import type JSZip from 'jszip';
import { getState } from './store';
import { currentName } from './auth';
import { fmtDate, todayISO } from './util';

export const APP = 'ALL I CAN';
export const org = () => { const c = getState().company; return { name: c?.name || '', site: c?.site || '', address: c?.address || '' }; };
export const orgLine = () => { const o = org(); return [o.name, o.site, o.address].filter(Boolean).join(' · '); };
/** Sichere Dateinamen: ALL-I-CAN_<Dokumentart>_<Kennung>.xlsx */
export const fileName = (kind: string, ...parts: (string | number | undefined | null | false)[]) =>
  ['ALL-I-CAN', kind, ...parts].filter((x) => x !== undefined && x !== null && x !== false && String(x) !== '').map((x) => String(x).replace(/[^\wäöüÄÖÜß.-]+/g, '-')).join('_');

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Text für Excel-Kopf-/Fußzeilen: „&“ muss als „&&“ stehen, danach XML-escapen */
const hf = (s: string) => xmlEsc(s.replace(/&/g, '&&'));

/**
 * Ersetzt in einer Excel-Vorlage alle Formular-Kennungen der Ursprungsvorlage durch die ALL-I-CAN-Dokumentkennung,
 * setzt Ersteller/Datum in Kopf-/Fußzeilen und schreibt die Dokumenteigenschaften (Titel, Autor, Organisation) neu.
 */
export async function brandWorkbook(zip: JSZip, o: { formIds: string[]; docLabel: string; title: string; createdLabel?: [RegExp, string] }) {
  const who = currentName() ?? APP;
  const date = fmtDate(todayISO());
  const targets = Object.keys(zip.files).filter((n) => /^xl\/(worksheets\/sheet\d+|charts\/chart\d+)\.xml$/.test(n));
  for (const n of targets) {
    let x = await zip.file(n)!.async('string');
    for (const id of o.formIds) x = x.split(id).join(hf(o.docLabel));
    x = x.replace(/&amp;R\d{2}\.\d{2}\.\d{4}/g, `&amp;R${hf(date)}`);
    x = x.replace(/&amp;LErst\.:\s*QM/g, `&amp;LErstellt: ${hf(who)}&amp;R${hf(org().name || APP)}`);
    if (o.createdLabel) x = x.replace(o.createdLabel[0], o.createdLabel[1].replace('{who}', hf(who)).replace('{date}', hf(date)));
    zip.file(n, x);
  }
  const core = zip.file('docProps/core.xml');
  if (core) {
    let c = await core.async('string');
    c = c.replace(/<cp:lastModifiedBy>[^<]*<\/cp:lastModifiedBy>/, `<cp:lastModifiedBy>${xmlEsc(who)}</cp:lastModifiedBy>`);
    c = /<dc:title>/.test(c) ? c.replace(/<dc:title>[^<]*<\/dc:title>/, `<dc:title>${xmlEsc(o.title)}</dc:title>`) : c.replace('</cp:coreProperties>', `<dc:title>${xmlEsc(o.title)}</dc:title></cp:coreProperties>`);
    c = c.replace(/<dcterms:modified([^>]*)>[^<]*<\/dcterms:modified>/, `<dcterms:modified$1>${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:modified>`);
    zip.file('docProps/core.xml', c);
  }
  const app = zip.file('docProps/app.xml');
  if (app) zip.file('docProps/app.xml', (await app.async('string')).replace(/<Company>[^<]*<\/Company>/, `<Company>${xmlEsc(org().name || APP)}</Company>`));
}
