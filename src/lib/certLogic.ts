// Zeugnisprüfung Stufe 1 (Paket 3.2): reine Regeln ohne Store, React oder Server-Importe – läuft auch unter `node --test`.
// Spiegel der Datenbankfunktionen cert_parse_value / cert_unit_exp / cert_row_eval (Migration *_zeugnispruefung.sql);
// certLogic.test.ts und der PG16-Test Y1 prüfen dieselben Vektoren. Der Server rechnet beim Speichern selbst nach und
// vertraut keinem Wert der Oberfläche (Umrechnung, Urteil).
//
// Grundsätze:
//   · Gerechnet wird exakt (Dezimalzahlen, kein Gleitkomma); gerundet wird nie vor dem Vergleich, nur für die Anzeige.
//   · Urteil je Zeile: io | nio | unklar. „unklar“ (nicht lesbar, Einheit nicht umrechenbar, „<“-Wert reicht nicht zum Beweis,
//     Text-Merkmal ohne ausdrückliche Entscheidung) blockiert die Freigabe, es wird nie still als i.O. durchgelassen.
//   · Gesamturteil: n.i.O., sobald eine Zeile n.i.O. ist; sonst „unklar“, wenn eine Zeile unklar ist; sonst i.O.
//     „Sonderfreigabe“ ist kein Rechenurteil, sondern die bewusste Entscheidung über ein n.i.O. (Pflichtgrund, Freigabe-Recht).
//   · Es gibt keine Norm- oder Werkstofftabellen: die Firma hinterlegt die Sollwerte selbst.

export type CertVerdict = 'io' | 'nio' | 'unklar';
export type CertCmp = '=' | '<' | '<=' | '>' | '>=';
export type SpecKind = 'range' | 'min' | 'max' | 'text';

export interface SpecItem { id: string; name: string; unit: string; kind: SpecKind; min?: string; max?: string; expect?: string }

// ---------- exakte Dezimalzahlen ----------
export interface Dec { n: bigint; s: number }   // Wert = n / 10^s, s >= 0
const P10 = (e: number): bigint => 10n ** BigInt(e);
export function decParse(t: string): Dec | null {
  const m = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(t.trim());
  if (!m) return null;
  const frac = m[3] ?? '';
  const e = m[4] ? parseInt(m[4], 10) : 0;
  if (Math.abs(e) > 60 || m[2].length + frac.length > 40) return null;
  let n = BigInt(m[2] + frac);
  if (m[1] === '-') n = -n;
  let s = frac.length - e;
  if (s < 0) { n *= P10(-s); s = 0; }
  return { n, s };
}
export const decCmp = (a: Dec, b: Dec): number => {
  const s = Math.max(a.s, b.s);
  const x = a.n * P10(s - a.s), y = b.n * P10(s - b.s);
  return x < y ? -1 : x > y ? 1 : 0;
};
/** Mit 10^e malnehmen (e darf negativ sein) – exakt */
export function decShift(a: Dec, e: number): Dec {
  let s = a.s - e, n = a.n;
  if (s < 0) { n *= P10(-s); s = 0; }
  return { n, s };
}
export function decStr(a: Dec): string {
  const neg = a.n < 0n;
  let d = (neg ? -a.n : a.n).toString();
  if (a.s > 0) {
    d = d.padStart(a.s + 1, '0');
    d = d.slice(0, d.length - a.s) + '.' + d.slice(d.length - a.s);
    d = d.replace(/0+$/, '').replace(/\.$/, '');
  }
  return (neg && d !== '0' ? '-' : '') + d;
}

// ---------- Zahlen und Zeugniswerte lesen ----------
/** Eine Zahl aus Text: Dezimalkomma oder -punkt, Tausendertrennung, Exponent. Gibt die kanonische Schreibweise (Punkt) oder null. */
export function parseNumberText(raw: string): string | null {
  let t = raw.trim().replace(/−/g, '-');
  let sign = '';
  if (t[0] === '+') t = t.slice(1).trim();
  else if (t[0] === '-') { sign = '-'; t = t.slice(1).trim(); }
  let exp = '';
  const em = /^(.*?)\s*[eE]([+-]?\d{1,3})$/.exec(t);
  if (em) { t = em[1]; exp = 'e' + em[2]; }
  if (/^\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/.test(t)) t = t.replace(/ /g, '');
  if (!/^\d+(?:[.,]\d+)*$/.test(t) && !/^\d{1,3}(?:[.,]\d{3})+[.,]\d+$/.test(t)) return null;
  if (/^\d+$/.test(t)) return sign + t + exp;
  const kinds = new Set(t.match(/[.,]/g));
  const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  let out: string;
  if (kinds.size === 2) {
    const dec = t[last], th = dec === '.' ? ',' : '.';
    const re = new RegExp('^\\d{1,3}(?:\\' + th + '\\d{3})+\\' + dec + '\\d+$');
    if (!re.test(t)) return null;
    out = t.split(th).join('').replace(dec, '.');
  } else {
    const c = t[last];
    const count = t.split(c).length - 1;
    if (count === 1) out = t.replace(c, '.');
    else {
      const re = new RegExp('^\\d{1,3}(?:\\' + c + '\\d{3})+$');
      if (!re.test(t)) return null;
      out = t.split(c).join('');
    }
  }
  return decParse(out + exp) ? sign + out + exp : null;
}

export interface ParsedValue { ok: true; cmp: CertCmp; lo: string; hi: string | null }
export type ParseResult = ParsedValue | { ok: false; error: string };
const RANGE_SEP = /\s*(?:–|—|…|\.\.|\sbis\s|\s-\s)\s*/;
/** Zeugniswert: „12,5“, „< 0,05“, „>= 520“, „520–540“ (Messspanne: kleinster und größter gemessener Wert). */
export function parseCertValue(raw: string): ParseResult {
  let t = raw.trim().replace(/−/g, '-').replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/\s+/g, ' ');
  if (!t) return { ok: false, error: 'Wert fehlt' };
  const cm = /^(<=|>=|<|>|=)\s*(.*)$/.exec(t);
  const cmp = (cm ? cm[1] : '=') as CertCmp;
  if (cm) t = cm[2];
  if (!cm && /^\d+(?:[.,]\d+)?-\d/.test(t)) return { ok: false, error: 'Spanne bitte mit „–“ oder „bis“ schreiben (ein Minus ohne Leerzeichen ist nicht eindeutig)' };
  const parts = !cm ? t.split(RANGE_SEP) : [t];
  if (parts.length === 2) {
    const a = parseNumberText(parts[0]), b = parseNumberText(parts[1]);
    if (a === null || b === null) return { ok: false, error: 'Spanne nicht lesbar' };
    const da = decParse(a)!, db = decParse(b)!;
    if (decCmp(da, db) > 0) return { ok: false, error: 'Spanne: der erste Wert ist größer als der zweite' };
    return { ok: true, cmp: '=', lo: a, hi: b };
  }
  if (parts.length > 2) return { ok: false, error: 'Wert nicht lesbar' };
  const v = parseNumberText(t);
  if (v === null) return { ok: false, error: 'Wert nicht lesbar (Zahl erwartet)' };
  return { ok: true, cmp, lo: v, hi: null };
}

// ---------- Einheiten ----------
// Familie + Zehnerpotenz relativ zur Basiseinheit. Nur echte, verlustfreie Umrechnungen; Härteskalen (HB, HV …) sind je eigene Familie.
export const UNIT_TABLE: Record<string, readonly [string, number]> = {
  'mpa': ['festigkeit', 0], 'n/mm²': ['festigkeit', 0], 'n/mm2': ['festigkeit', 0], 'gpa': ['festigkeit', 3], 'kpa': ['festigkeit', -3], 'pa': ['festigkeit', -6], 'bar': ['festigkeit', -1],
  'mm': ['laenge', 0], 'µm': ['laenge', -3], 'um': ['laenge', -3], 'cm': ['laenge', 1], 'm': ['laenge', 3],
  'g': ['masse', 0], 'kg': ['masse', 3], 'mg': ['masse', -3],
  '%': ['anteil', 0], '‰': ['anteil', -1], 'ppm': ['anteil', -4],
  'j': ['energie', 0], 'kj': ['energie', 3],
  '°c': ['temperatur', 0],
  'hb': ['haerte_hb', 0], 'hv': ['haerte_hv', 0], 'hrc': ['haerte_hrc', 0], 'hrb': ['haerte_hrb', 0],
};
export const unitKey = (u: string): string => u.trim().toLowerCase().replace(/\s+/g, '').replace(/μ/g, 'µ');
/** Zehnerpotenz, mit der ein Wert in `from` auf `to` umgerechnet wird (Wert × 10^e); null = nicht umrechenbar. Gleiche Schreibweise = 0. */
export function unitShift(from: string, to: string): number | null {
  const a = unitKey(from), b = unitKey(to);
  if (a === b) return 0;
  const x = UNIT_TABLE[a], y = UNIT_TABLE[b];
  if (!x || !y || x[0] !== y[0]) return null;
  return x[1] - y[1];
}

// ---------- Urteil je Zeile ----------
export interface RowInput { raw: string; unit: string; textOk?: boolean | null; textValue?: string }
export interface RowEval { verdict: CertVerdict; note: string; cmp: CertCmp | null; lo: string | null; hi: string | null; shift: number | null; loNorm: string | null; hiNorm: string | null }
const empty = (verdict: CertVerdict, note: string): RowEval => ({ verdict, note, cmp: null, lo: null, hi: null, shift: null, loNorm: null, hiNorm: null });

const maxCheck = (cmp: CertCmp, lo: Dec, hi: Dec | null, M: Dec): CertVerdict => {
  if (cmp === '=') return decCmp(hi ?? lo, M) <= 0 ? 'io' : 'nio';
  if (cmp === '<' || cmp === '<=') return decCmp(lo, M) <= 0 ? 'io' : 'unklar';
  if (cmp === '>') return decCmp(lo, M) >= 0 ? 'nio' : 'unklar';
  return decCmp(lo, M) > 0 ? 'nio' : 'unklar';
};
const minCheck = (cmp: CertCmp, lo: Dec, m: Dec): CertVerdict => {
  if (cmp === '=') return decCmp(lo, m) >= 0 ? 'io' : 'nio';
  if (cmp === '>' || cmp === '>=') return decCmp(lo, m) >= 0 ? 'io' : 'unklar';
  if (cmp === '<') return decCmp(lo, m) <= 0 ? 'nio' : 'unklar';
  return decCmp(lo, m) < 0 ? 'nio' : 'unklar';
};
const mix = (a: CertVerdict, b: CertVerdict): CertVerdict => (a === 'nio' || b === 'nio' ? 'nio' : a === 'unklar' || b === 'unklar' ? 'unklar' : 'io');

export function evalRow(item: SpecItem, inp: RowInput): RowEval {
  if (item.kind === 'text') {
    if (!inp.textValue?.trim()) return empty('unklar', 'Angabe des Zeugnisses fehlt');
    if (inp.textOk === true) return empty('io', 'Vom Prüfer als erfüllt bestätigt');
    if (inp.textOk === false) return empty('nio', 'Vom Prüfer als nicht erfüllt bewertet');
    return empty('unklar', 'Entscheidung des Prüfers fehlt');
  }
  const p = parseCertValue(inp.raw);
  if (!p.ok) return empty('unklar', p.error);
  const shift = unitShift(inp.unit, item.unit);
  const base = { cmp: p.cmp, lo: p.lo, hi: p.hi, shift };
  if (shift === null) return { ...base, verdict: 'unklar', note: `Einheit „${inp.unit.trim() || '–'}“ ist nicht in „${item.unit.trim() || '–'}“ umrechenbar`, loNorm: null, hiNorm: null };
  const lo = decShift(decParse(p.lo)!, shift), hi = p.hi === null ? null : decShift(decParse(p.hi)!, shift);
  let v: CertVerdict = 'io';
  if (item.kind === 'max' || item.kind === 'range') { const M = decParse(item.max ?? ''); if (!M) return { ...base, verdict: 'unklar', note: 'Obergrenze der Vorgabe fehlt', loNorm: decStr(lo), hiNorm: hi ? decStr(hi) : null }; v = mix(v, maxCheck(p.cmp, lo, hi, M)); }
  if (item.kind === 'min' || item.kind === 'range') { const m = decParse(item.min ?? ''); if (!m) return { ...base, verdict: 'unklar', note: 'Untergrenze der Vorgabe fehlt', loNorm: decStr(lo), hiNorm: hi ? decStr(hi) : null }; v = mix(v, minCheck(p.cmp, lo, m)); }
  const note = v === 'io' ? '' : v === 'nio' ? 'Außerhalb der Vorgabe' : 'Der Wert („' + p.cmp + '“) reicht nicht, um die Vorgabe zu belegen';
  return { ...base, verdict: v, note, loNorm: decStr(lo), hiNorm: hi ? decStr(hi) : null };
}

// ---------- Gesamturteil und Prüfung der Vorgabe ----------
export function overallVerdict(items: SpecItem[], rows: { itemId: string; verdict: CertVerdict }[]): CertVerdict {
  const by = new Map(rows.map((r) => [r.itemId, r.verdict]));
  let out: CertVerdict = 'io';
  for (const it of items) {
    const v = by.get(it.id) ?? 'unklar';
    out = mix(out, v);
  }
  return items.length === 0 ? 'unklar' : out;
}

const NUM = (s: string | undefined) => (s !== undefined && s !== '' ? decParse(s) : null);
/** Vorgabe prüfen (wie cert_items_error in der Datenbank); null = gültig */
export function specItemsError(items: SpecItem[]): string | null {
  if (!Array.isArray(items) || items.length === 0) return 'Mindestens ein Kennwert nötig.';
  if (items.length > 60) return 'Höchstens 60 Kennwerte je Vorgabe.';
  const ids = new Set<string>();
  for (const it of items) {
    if (!it.id || it.id.length > 40 || ids.has(it.id)) return 'Kennwert ohne eindeutige Kennung.';
    ids.add(it.id);
    if (!it.name.trim() || it.name.length > 100) return 'Kennwert: Name 1 bis 100 Zeichen.';
    if (it.unit.length > 20) return `„${it.name}“: Einheit höchstens 20 Zeichen.`;
    if (!['range', 'min', 'max', 'text'].includes(it.kind)) return `„${it.name}“: Art unbekannt.`;
    if (it.kind === 'text') { if ((it.expect ?? '').length > 300) return `„${it.name}“: Erwartung höchstens 300 Zeichen.`; continue; }
    const mn = NUM(it.min), mx = NUM(it.max);
    if ((it.kind === 'range' || it.kind === 'min') && !mn) return `„${it.name}“: Mindestwert fehlt.`;
    if ((it.kind === 'range' || it.kind === 'max') && !mx) return `„${it.name}“: Höchstwert fehlt.`;
    if (it.kind === 'min' && it.max) return `„${it.name}“: nur ein Mindestwert erlaubt.`;
    if (it.kind === 'max' && it.min) return `„${it.name}“: nur ein Höchstwert erlaubt.`;
    if (mn && mx && decCmp(mn, mx) > 0) return `„${it.name}“: Mindestwert größer als Höchstwert.`;
  }
  return null;
}
/** Kanonische Zahlenschreibweise für Eingabefelder (Dezimalkomma ok); leer bleibt leer, ungültig = null */
export const canonNumber = (t: string): string | null => (t.trim() === '' ? '' : parseNumberText(t));

/** Anzeige: Dezimalkomma, bis zu `digits` Nachkommastellen – nur für die Oberfläche, nie für Vergleiche */
export function showNum(canon: string | null | undefined, digits = 6): string {
  if (!canon) return '–';
  const d = decParse(canon);
  if (!d) return canon;
  if (d.s > digits) {
    const f = P10(d.s - digits);
    const half = f / 2n;
    const n = d.n >= 0n ? (d.n + half) / f : -((-d.n + half) / f);
    return decStr({ n, s: digits }).replace('.', ',');
  }
  return decStr(d).replace('.', ',');
}

// ---------- Ersatzzeugnis, Status, Rechte ----------
export type CertStatus = 'entwurf' | 'geprueft' | 'freigegeben' | 'ersetzt' | 'ungueltig';
export const CERT_STATUS_LABEL: Record<CertStatus, string> = { entwurf: 'Entwurf', geprueft: 'Geprüft', freigegeben: 'Freigegeben', ersetzt: 'Ersetzt', ungueltig: 'Ungültig' };
export const CERT_RESULT_LABEL: Record<'io' | 'nio' | 'sonder', string> = { io: 'i.O.', nio: 'n.i.O.', sonder: 'Sonderfreigabe' };
/** Zeugnisarten als Vorschlag (frei erweiterbar) – bewusst ohne Normnummern */
export const CERT_KIND_SUGGEST: readonly string[] = ['Werkszeugnis', 'Abnahmeprüfzeugnis', 'Herstellerbescheinigung', 'Konformitätserklärung', 'Sonstiges'];
export const MIN_REASON = 15;
export const reasonOk = (r: string | undefined | null): boolean => (r ?? '').trim().length >= MIN_REASON;

// ---------- Siegel (Inhalt) ----------
export interface SealRow { itemId: string; name: string; kind: SpecKind; unit: string; min: string | null; max: string | null; raw: string; unitCert: string; textValue: string; textOk: boolean | null; ev: RowEval }
/** Siegelinhalt – zeigt Umrechnung (Zehnerpotenz) und umgerechnete Werte; gleiche Felder wie cert_check_body in der Datenbank (lokal nur Prototyp) */
export function sealBody(h: { nr: string; supplierId: string; supplierName: string; batch: string; certNo: string; certKind: string; certDate: string; fileSha: string; specKey: string; specRev: number; specHash: string; verdict: string; reason: string; by: string; at: string; replaces: string }, rows: SealRow[]): string {
  return JSON.stringify({ ...h, rows: rows.map((r) => ({ item: r.itemId, name: r.name, kind: r.kind, unit: r.unit, min: r.min, max: r.max, raw: r.raw, unitCert: r.unitCert, textValue: r.textValue, textOk: r.textOk,
    cmp: r.ev.cmp, lo: r.ev.lo, hi: r.ev.hi, shift: r.ev.shift, loNorm: r.ev.loNorm, hiNorm: r.ev.hiNorm, verdict: r.ev.verdict })) });
}

// ---------- Lieferanten-Kennzahl (nur aus Zeugnissen) ----------
export const KPI_MIN_CERTS = 5;
export const KPI_MONTHS = 12;
export interface KpiCert { supplierId: string; status: CertStatus; verdict: string; releasedAt: string }
export interface KpiOrder { id: string; supplierId?: string; supplierText: string; certRequired: boolean; certException: string; stage: string; createdAt: string }
export interface CertKpi {
  n: number; io: number; nio: number; sonder: number;
  /** Anteil i.O. – nur ab KPI_MIN_CERTS, sonst null */
  rate: number | null; basis: string;
  required: number; withCert: number; exceptions: number; viaName: number;
}
/** Zeugniskennzahl eines Lieferanten für die letzten `months` Monate. Aufträge ohne supplier_id werden über den Namen zugeordnet (gezählt als „über Namen“),
 *  sonst als „nicht zuordenbar“ ausgewiesen (nie still weggelassen). `matchByName(text)` = true, wenn der Freitext zu diesem Lieferanten gehört. */
export function certKpi(supplierId: string, certs: KpiCert[], orders: KpiOrder[], certOrderIds: Set<string>, today: string, matchByName: (text: string) => boolean, months = KPI_MONTHS): CertKpi {
  const from = (() => { const d = new Date(today + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - months); return d.toISOString().slice(0, 10); })();
  const mine = certs.filter((c) => c.supplierId === supplierId && c.status === 'freigegeben' && c.releasedAt.slice(0, 10) >= from && c.releasedAt.slice(0, 10) <= today);
  const io = mine.filter((c) => c.verdict === 'io').length, nio = mine.filter((c) => c.verdict === 'nio').length, sonder = mine.filter((c) => c.verdict === 'sonder').length;
  const n = mine.length;
  let required = 0, withCert = 0, exceptions = 0, viaName = 0;
  for (const o of orders) {
    if (!o.certRequired || o.createdAt.slice(0, 10) < from) continue;
    const own = o.supplierId === supplierId, byName = !o.supplierId && !!o.supplierText && matchByName(o.supplierText);
    if (!own && !byName) continue;
    required++; if (byName) viaName++;
    if (certOrderIds.has(o.id)) withCert++;
    else if (o.certException) exceptions++;
  }
  const parts = `${io} i.O.${nio ? `, ${nio} n.i.O.` : ''}${sonder ? `, ${sonder} Sonderfreigabe` : ''}`;
  const enough = n >= KPI_MIN_CERTS;
  return {
    n, io, nio, sonder, rate: enough ? io / n : null,
    basis: n === 0 ? `Basis: keine freigegebenen Zeugnisse in den letzten ${months} Monaten` : `Basis: ${n} Zeugnis${n === 1 ? '' : 'se'} (${parts})${enough ? '' : ' – zu wenige für eine belastbare Quote'}`,
    required, withCert, exceptions, viaName,
  };
}
/** Pflichtzeugnis-Aufträge ohne jeden Lieferantenbezug (weder Verweis noch passender Name) – ehrlich ausweisen statt weglassen */
export function unassignedRequired(orders: KpiOrder[], hasMatch: (text: string) => boolean, today: string, months = KPI_MONTHS): number {
  const from = (() => { const d = new Date(today + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - months); return d.toISOString().slice(0, 10); })();
  return orders.filter((o) => o.certRequired && o.createdAt.slice(0, 10) >= from && !o.supplierId && !hasMatch(o.supplierText)).length;
}
