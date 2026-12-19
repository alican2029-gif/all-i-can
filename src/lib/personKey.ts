// Eine Definition des Personenschlüssels für Client und Datenbank (ohne Importe, damit auch Tests und Server-Code sie laden).
// Gleiche Regel wie audit_person_key / audit_norm in supabase/migrations/20261218180000_audit_team_durchfuehrung.sql:
//   lower(btrim(regexp_replace(split_part(name, '(', 1), '\s+', ' ', 'g')))
// Wichtig für die Parität: PostgreSQL (glibc) zählt als Leerraum Tab, Zeilenumbruch, Leerzeichen, U+1680, U+2000–U+200A
// (außer U+2007), U+2028, U+2029, U+205F, U+3000 – NICHT aber U+00A0 (geschütztes Leerzeichen), U+2007, U+202F, U+0085, U+FEFF
// und U+200B. JavaScripts `\s` zählt diese zusätzlichen Zeichen mit; deshalb hier eine eigene Zeichenklasse.
// Das geschützte Leerzeichen bleibt also im Schlüssel (wie am Server) – erkennbar gemacht wird es über `looseKey`.

const PG_SPACE = /[\t\n\v\f\r \u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000]+/g;

/** Wie audit_norm: Leerraum zusammengefasst, Ränder gekürzt, kleingeschrieben */
export const pgNorm = (s: string | null | undefined): string => (s ?? '').replace(PG_SPACE, ' ').replace(/^ +| +$/g, '').toLowerCase();

/** Namensteil vor der ersten Klammer, normalisiert – gleich zu audit_person_key */
export const personKey = (name: string | null | undefined): string => pgNorm((name ?? '').split('(')[0]);

/** Klammerzusatz in Kleinschreibung („QS“ aus „A. Meier (QS)“), leer wenn keiner */
export const personSuffix = (name: string | null | undefined): string => {
  const m = /\(([^)]*)/.exec(name ?? '');
  return m ? m[1].replace(PG_SPACE, ' ').trim().toLowerCase() : '';
};

/**
 * Großzügiger Vergleichsschlüssel nur für die Prüfung „Schreibweise“ (nie zum Zuordnen):
 * alle Leerraum- und Unsichtbar-Zeichen, Punkte und Bindestriche einheitlich, Umlaute gefaltet.
 * Zwei Namen mit gleichem looseKey, aber verschiedenem personKey sind sehr wahrscheinlich dieselbe Person in anderer Schreibweise.
 */
export const looseKey = (name: string | null | undefined): string =>
  personKey((name ?? '').replace(/[\u00a0\u0085\u2007\u202f\ufeff\u200b\u180e]/g, ' '))
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[.\-–]/g, ' ').replace(/\s+/g, ' ').trim();

export type KeyIssue =
  /** gleicher Schlüssel, mindestens zwei verschiedene Klammerzusätze („A. Meier (QS)“ / „A. Meier (Produktion)“): wird als eine Person gezählt */
  | { kind: 'klammer'; key: string; names: string[] }
  /** verschiedene Schlüssel, die nur in der Schreibweise abweichen („A. Meier“ / „A Meier“ / „A.  Meier“) */
  | { kind: 'schreibweise'; key: string; names: string[] };

/** Findet Namen, die sich beim Zuordnen verwechseln oder verfehlen können. `names` = Namen aus Personenliste und offenen Einträgen. */
export function keyIssues(names: (string | null | undefined)[]): KeyIssue[] {
  const byKey = new Map<string, Set<string>>();
  const loose = new Map<string, Set<string>>();
  for (const n of names) {
    const t = (n ?? '').trim(); const k = personKey(t);
    if (!k) continue;
    (byKey.get(k) ?? byKey.set(k, new Set()).get(k)!).add(t);
    const l = looseKey(t);
    (loose.get(l) ?? loose.set(l, new Set()).get(l)!).add(k);
  }
  const out: KeyIssue[] = [];
  for (const [k, set] of byKey) {
    // ein Name ganz ohne Zusatz ist keine Kollision, nur zwei verschiedene Zusätze
    const suf = new Set(Array.from(set).map(personSuffix).filter(Boolean));
    if (suf.size > 1) out.push({ kind: 'klammer', key: k, names: Array.from(set).sort((a, b) => a.localeCompare(b, 'de')) });
  }
  for (const [l, keys] of loose) {
    if (keys.size > 1) {
      const ks = Array.from(keys).sort();
      const nm = ks.flatMap((k) => Array.from(byKey.get(k) ?? [])).sort((a, b) => a.localeCompare(b, 'de'));
      out.push({ kind: 'schreibweise', key: l, names: nm });
    }
  }
  return out.sort((a, b) => a.key.localeCompare(b.key, 'de') || a.kind.localeCompare(b.kind));
}
