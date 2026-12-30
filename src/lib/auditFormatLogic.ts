// Stufe B2a – Audit-Trail lesbar anzeigen: reine Anzeige-Logik ohne Store/React. Die gespeicherten Einträge (Text, Prüfsumme, Kette)
// bleiben unberührt; hier wird nur der ANGEZEIGTE Text in Zeilen zerlegt und rohe technische Fragmente verständlich gemacht.
// Sicherheitsregel: nichts fällt weg. Was nicht erkannt wird, bleibt als Text stehen (Schlüssel + Wert), nur sauber umbrochen.
// Der Rückgabewert sind reine Textzeilen – React schreibt sie als Text, HTML in Einträgen bleibt wirkungsloser Text.

export type FlagLabel = (key: string) => string | undefined;

/** Technische Feldnamen (snake_case) → Anzeigename; unbekannte Namen bleiben unverändert stehen */
export const KEY_LABEL: Record<string, string> = {
  feature_flags: 'Module & Funktionen', status: 'Status', direction: 'Richtung', origin: 'Herkunft', active: 'Aktiv', blocked: 'Sofort-Sperre',
  owner: 'Verantwortlich', responsible: 'Verantwortlich', assignee: 'Zuständig', reviewer: 'Prüfer', approved_by: 'Freigegeben durch',
  supplier_id: 'Lieferant', customer: 'Kunde', qty: 'Menge', description: 'Beschreibung', erp_name: 'ERP-System', security: 'Sicherheitsregeln',
  doc_kinds: 'Dokumentarten', industry: 'Branche', timezone: 'Zeitzone', claim: 'Claim', ai_live_content: 'KI darf Live-Inhalte auswerten', ai_asset_chat: 'Anlagen-KI am Tablet',
};
const STATUS: Record<string, string> = { offen: 'Offen', in_arbeit: 'In Arbeit', in_pruefung: 'In Prüfung', freigegeben: 'Freigegeben', angefordert: 'Angefordert', eingegangen: 'Eingegangen', nachbesserung: 'Nachbesserung', akzeptiert: 'Akzeptiert', storniert: 'Storniert' };
const DIRECTION: Record<string, string> = { intern: 'Intern', kunde: 'Kunde', lieferant: 'Lieferant' };
const ORIGIN: Record<string, string> = { intern: 'Intern', reklamation: 'Kundenreklamation' };
const ENUM_BY_KEY: Record<string, Record<string, string>> = { status: STATUS, direction: DIRECTION, origin: ORIGIN };

const SNAKE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
const EMPTY = '(leer)';

/** Wert eines Feldes für Menschen: Schalter, Aufzählungen, leer; alles andere bleibt wörtlich */
export function humanValue(key: string, v: unknown, ctx: { flag?: boolean } = {}): string {
  if (v === null || v === undefined || v === '') return EMPTY;
  if (typeof v === 'boolean') return ctx.flag ? (v ? 'ein' : 'aus') : key === 'active' ? (v ? 'aktiv' : 'inaktiv') : v ? 'Ja' : 'Nein';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') {
    const raw = v.trim();
    if (raw === 'true' || raw === 'false') return humanValue(key, raw === 'true', ctx);
    if (raw === 'null' || raw === 'undefined') return EMPTY;
    return ENUM_BY_KEY[key]?.[raw] ?? v;
  }
  return flatten(key, v).map(([p, x]) => `${p}: ${x}`).join('; ') || EMPTY;
}

/** Verschachtelte Werte als Liste [Pfad, Wert]; sehr tiefe Äste bleiben als kompakter Text erhalten */
export function flatten(prefix: string, v: unknown, depth = 0): [string, string][] {
  if (v === null || v === undefined || typeof v !== 'object') return [[prefix, humanValue(prefix.split(/[.[]/).pop() ?? prefix, v)]];
  if (depth >= 4) return [[prefix, JSON.stringify(v)]];
  if (Array.isArray(v)) {
    if (!v.length) return [[prefix, EMPTY]];
    if (v.every((x) => x === null || typeof x !== 'object')) return [[prefix, v.map((x) => humanValue(prefix, x)).join(', ')]];
    return v.flatMap((x, i) => flatten(`${prefix}[${i + 1}]`, x, depth + 1));
  }
  const entries = Object.entries(v as Record<string, unknown>);
  if (!entries.length) return [[prefix, EMPTY]];
  return entries.flatMap(([k, x]) => flatten(prefix ? `${prefix}.${k}` : k, x, depth + 1));
}

// ---------- JSON-Fragmente im Text finden ----------
interface Frag { start: number; end: number; value: unknown }
/** Erstes vollständiges, gültiges JSON-Objekt/-Array ab Position `from` (Klammern, Zeichenketten und Escapes werden beachtet) */
function nextJson(text: string, from: number): Frag | null {
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c !== '{' && c !== '[') continue;
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < text.length; j++) {
      const d = text[j];
      if (inStr) { if (esc) esc = false; else if (d === '\\') esc = true; else if (d === '"') inStr = false; continue; }
      if (d === '"') inStr = true;
      else if (d === '{' || d === '[') depth++;
      else if (d === '}' || d === ']') { depth--; if (depth === 0) { try { return { start: i, end: j + 1, value: JSON.parse(text.slice(i, j + 1)) }; } catch { break; } } }
    }
  }
  return null;
}
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** `schluessel: {alt} → {neu}` für Schalter-Listen und andere Objekte: ein Zeile je geänderten Eintrag */
function diffLines(label: string, key: string, a: Record<string, unknown>, b: Record<string, unknown>, flagLabel?: FlagLabel): string[] {
  const isFlags = key === 'feature_flags' || Object.values({ ...a, ...b }).every((x) => typeof x === 'boolean');
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  const out: string[] = [];
  for (const k of keys) {
    if (JSON.stringify(a[k]) === JSON.stringify(b[k])) continue;
    const name = (isFlags ? flagLabel?.(k) : undefined) ?? k;
    const left = k in a ? humanValue(k, a[k], { flag: isFlags }) : '(nicht gesetzt)';
    const right = k in b ? humanValue(k, b[k], { flag: isFlags }) : '(entfernt)';
    out.push(`${label} – ${name}: ${left} → ${right}`);
  }
  return out.length ? out : [`${label}: unverändert`];
}

/** Ersetzt JSON-Fragmente (einzeln oder als `{alt} → {neu}`) durch Zeilen; übrige Textteile bleiben wörtlich stehen */
function expandJson(text: string, flagLabel?: FlagLabel): string {
  let out = '', i = 0;
  for (;;) {
    const f = nextJson(text, i);
    if (!f) { out += text.slice(i); break; }
    let head = text.slice(i, f.start);
    const km = /([A-Za-z][A-Za-z0-9_]*): $/.exec(head);
    const key = km && SNAKE.test(km[1]) ? km[1] : '';
    if (key && km) head = head.slice(0, km.index);
    const label = key ? (KEY_LABEL[key] ?? key) : '';
    let end = f.end;
    let lines: string[];
    const arrow = text.startsWith(' → ', f.end) ? nextJson(text, f.end + 3) : null;
    if (arrow && arrow.start === f.end + 3 && isObj(f.value) && isObj(arrow.value)) {
      lines = diffLines(label || 'Änderung', key, f.value, arrow.value, flagLabel);
      end = arrow.end;
    } else {
      const flags = isObj(f.value) && Object.values(f.value).every((x) => typeof x === 'boolean');
      lines = flatten('', f.value).map(([p, x]) => {
        const name = flags && p ? (flagLabel?.(p) ?? p) : p;
        const value = flags ? humanValue(p, x === 'true' || x === 'Ja' ? true : x === 'false' || x === 'Nein' ? false : x, { flag: true }) : x;
        return label ? (name ? `${label} – ${name}: ${value}` : `${label}: ${value}`) : (name ? `${name}: ${value}` : value);
      });
    }
    const sep = out || head.trim() ? '\n' : '';
    out += head.replace(/[,;]\s*$/, '').replace(/\s+$/, '') + sep + lines.join('\n');
    i = end;
    // nach dem Fragment: führendes „, “ trennt die nächste Angabe
    if (/^\s*[,;]\s*/.test(text.slice(i))) { out += '\n'; i += text.slice(i).match(/^\s*[,;]\s*/)![0].length; }
  }
  return out;
}

/** Eine Zeile `schluessel: alt → neu` mit rohem Feldnamen verständlich machen; alles andere unverändert */
function humanizeSegment(seg: string): string {
  const m = /^([a-z][a-z0-9_]*): (.*)$/s.exec(seg);
  if (!m || !SNAKE.test(m[1])) return seg;
  const [, key, rest] = m;
  const label = KEY_LABEL[key] ?? key;
  const pair = /^(.*?) → (.*)$/s.exec(rest);
  return pair ? `${label}: ${humanValue(key, pair[1])} → ${humanValue(key, pair[2])}` : `${label}: ${humanValue(key, rest)}`;
}

/** Zerlegt den Eintragstext in lesbare Zeilen. Leere Zeilen entfallen, Inhalt nie. */
export function formatAuditText(raw: unknown, flagLabel?: FlagLabel): string[] {
  const text = (typeof raw === 'string' ? raw : raw === null || raw === undefined ? '' : String(raw)).replace(/\r\n?/g, '\n');
  if (!text.trim()) return [EMPTY];
  const expanded = expandJson(text, flagLabel);
  const parts = expanded.split(/\n| · |, (?=[a-z][a-z0-9_]*: )/).map((s) => s.trim()).filter(Boolean);
  return (parts.length ? parts : [text.trim()]).map(humanizeSegment);
}
