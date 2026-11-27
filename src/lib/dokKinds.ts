// Dokumentarten je Firma (Paket 3e): Die 6 Arten (QH, VA, AA, PA, FB, EXT) und ihr Verhalten bleiben fest; einstellbar
// sind Bezeichnung, Kürzel (fest, sobald ein Dokument dieser Art existiert – auch Entwurf oder zurückgezogen) und das
// Nummernformat (Präfix + Stellen). Neue Einstellungen gelten nur für neue Nummern; bestehende Nummern bleiben, der
// Zähler je Art läuft bei geändertem Präfix einfach weiter. Supabase: org_settings.doc_kinds in stammdaten.sql.
import { DOK_KIND_LABEL, type AppState, type DokKind, type DokKindCfg } from '../types';
import { background, stammdatenCloud } from './cloudWrite';
import { commit, getState, setSlices } from './store';

export const DOK_KINDS: DokKind[] = ['QH', 'VA', 'AA', 'PA', 'FB', 'EXT'];
export const defaultCfg = (k: DokKind): DokKindCfg => ({ label: DOK_KIND_LABEL[k], short: k, prefix: `${k}-`, digits: 3 });
export const DIGITS_MIN = 2, DIGITS_MAX = 6;

type S = Pick<AppState, 'dokKinds'>;
const st = (): S => getState();
export const kindCfg = (k: DokKind, s: S = st()): DokKindCfg => ({ ...defaultCfg(k), ...(s.dokKinds?.[k] ?? {}) });
export const allKindCfg = (s: S = st()): Record<DokKind, DokKindCfg> => Object.fromEntries(DOK_KINDS.map((k) => [k, kindCfg(k, s)])) as Record<DokKind, DokKindCfg>;
/** Anzeige-Name („Arbeitsanweisung“) */
export const kindLabel = (k: DokKind, s: S = st()) => kindCfg(k, s).label;
/** Kürzel („AA“) */
export const kindShort = (k: DokKind, s: S = st()) => kindCfg(k, s).short;
/** „AA – Arbeitsanweisung“ für Auswahlfelder */
export const kindOption = (k: DokKind, s: S = st()) => `${kindShort(k, s)} – ${kindLabel(k, s)}`;

/** Nummer aus Präfix + Laufnummer mit Stellen, z. B. „AA-014“ */
export const fmtNrWith = (c: Pick<DokKindCfg, 'prefix' | 'digits'>, n: number) => `${c.prefix}${String(n).padStart(c.digits, '0')}`;
export const fmtNr = (k: DokKind, n: number, s: S = st()) => fmtNrWith(kindCfg(k, s), n);
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
/** Passt eine Nummer zum aktuellen Nummernkreis der Art? Liefert die Laufnummer (für den Zähler) oder null */
export function nrSeq(k: DokKind, nr: string, s: S = st()): number | null {
  const m = new RegExp(`^${esc(kindCfg(k, s).prefix)}(\\d+)$`, 'i').exec(nr.trim());
  return m ? Number(m[1]) : null;
}

/** Wie viele Dokumente dieser Art gibt es (inkl. Entwürfe und zurückgezogene)? Ab 1 ist das Kürzel fest. */
export const kindUsage = (k: DokKind, s: Pick<AppState, 'dokumente'> = getState()) => (s.dokumente ?? []).filter((d) => d.kind === k).length;

const SHORT_RE = /^[A-Z0-9]{1,6}$/;
const PREFIX_RE = /^[A-Z0-9][A-Z0-9./-]{0,11}$/;
/** Was verhindert das Speichern? (leer = gültig) */
export function kindProblems(next: Record<DokKind, DokKindCfg>, s: Pick<AppState, 'dokumente' | 'dokKinds'> = getState()): string[] {
  const out: string[] = [];
  const cur = allKindCfg(s);
  const dup = (f: (c: DokKindCfg) => string, what: string) => {
    const m = new Map<string, DokKind[]>();
    DOK_KINDS.forEach((k) => { const v = f(next[k]).toLowerCase(); if (v) m.set(v, [...(m.get(v) ?? []), k]); });
    [...m.values()].filter((ks) => ks.length > 1).forEach((ks) => out.push(`${what} „${f(next[ks[0]])}“ ist bei ${ks.map((k) => kindLabel(k, s)).join(' und ')} gleich`));
  };
  DOK_KINDS.forEach((k) => {
    const c = next[k], name = cur[k].label;
    const l = c.label.trim();
    if (!l) out.push(`${name}: Bezeichnung fehlt`);
    else if (l.length > 40) out.push(`${name}: Bezeichnung zu lang (höchstens 40 Zeichen)`);
    if (!SHORT_RE.test(c.short)) out.push(`${name}: Kürzel nur 1–6 Großbuchstaben oder Ziffern`);
    if (c.short !== cur[k].short && kindUsage(k, s)) out.push(`${name}: Kürzel ist fest, weil schon ${kindUsage(k, s)} Dokument${kindUsage(k, s) === 1 ? '' : 'e'} dieser Art existieren`);
    if (!PREFIX_RE.test(c.prefix)) out.push(`${name}: Präfix 1–12 Zeichen (A–Z, 0–9, - / .), beginnt mit Buchstabe oder Ziffer`);
    if (!Number.isInteger(c.digits) || c.digits < DIGITS_MIN || c.digits > DIGITS_MAX) out.push(`${name}: Stellen ${DIGITS_MIN}–${DIGITS_MAX}`);
  });
  dup((c) => c.label.trim(), 'Bezeichnung');
  dup((c) => c.short, 'Kürzel');
  dup((c) => c.prefix, 'Präfix');
  // Ein Präfix darf nicht mit einem anderen + Ziffern verwechselbar sein (z. B. „A-“ und „A-1“)
  DOK_KINDS.forEach((a) => DOK_KINDS.forEach((b) => {
    const pa = next[a].prefix.toLowerCase(), pb = next[b].prefix.toLowerCase();
    if (a !== b && pa && pb && pa !== pb && pb.startsWith(pa) && /^\d/.test(pb.slice(pa.length))) out.push(`Präfix „${next[b].prefix}“ (${kindLabel(b, s)}) beginnt wie eine Nummer von „${next[a].prefix}“ (${kindLabel(a, s)})`);
  }));
  return out;
}

/** Normalisiert Eingaben: Kürzel und Präfix in Großbuchstaben, ohne Leerzeichen */
export const cleanCfg = (c: DokKindCfg): DokKindCfg => ({ label: c.label.trim(), short: c.short.trim().toUpperCase(), prefix: c.prefix.trim().toUpperCase(), digits: Number(c.digits) });

export const actDokKinds = {
  /** Speichert alle Arten auf einmal (nie ein halb gültiger Zustand); false bei Fehlern oder fehlenden Rechten */
  save(input: Record<DokKind, DokKindCfg>): boolean {
    const s = getState();
    if (s.role !== 'leitung') return false;
    const next = Object.fromEntries(DOK_KINDS.map((k) => [k, cleanCfg(input[k])])) as Record<DokKind, DokKindCfg>;
    if (kindProblems(next, s).length) return false;
    const cur = allKindCfg(s);
    const lines: string[] = [];
    DOK_KINDS.forEach((k) => {
      const o = cur[k], n = next[k];
      if (o.label !== n.label) lines.push(`Dokumentart ${o.short}: Bezeichnung „${o.label}“ → „${n.label}“`);
      if (o.short !== n.short) lines.push(`Dokumentart ${n.label}: Kürzel ${o.short} → ${n.short}`);
      if (o.prefix !== n.prefix || o.digits !== n.digits) lines.push(`Dokumentart ${n.label}: Nummernformat ${fmtNrWith(o, 1)} → ${fmtNrWith(n, 1)} (gilt für neue Nummern, Zähler läuft weiter)`);
    });
    if (!lines.length) return true;
    // Nur Abweichungen vom Standard speichern
    const stored = Object.fromEntries(DOK_KINDS.filter((k) => JSON.stringify(next[k]) !== JSON.stringify(defaultCfg(k))).map((k) => [k, next[k]]));
    const cloud = stammdatenCloud();
    if (cloud) { setSlices({ dokKinds: stored }); background(cloud.saveDokKinds(stored)); return true; }
    commit((x) => ({ ...x, dokKinds: stored }), lines.map((text) => ({ entityType: 'system' as const, entityId: 'dokKinds', ref: 'Dokumentarten', text })));
    return true;
  },
};
