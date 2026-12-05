// Was ist neu in einer Fassung? (AP 5b) – reine Logik ohne Store, auch unter `node --test`.
// Vergleicht die gültige Fassung mit der vorherigen: Texte zeilenweise (längste gemeinsame Folge), Ablauf-Schritte über ihre ID
// (neu / geändert / entfernt / verschoben), Prozessmodell, Prüfkarte, Bildanleitung und Datei als „geändert“.
import type { DokRevision, DokStep } from '../types';

export type DiffKind = 'neu' | 'geaendert' | 'entfernt';
export interface DiffItem { area: string; kind: DiffKind; text: string }

const lines = (t: string) => t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
/** Zeilen-Unterschied zweier Texte: hinzugekommene und weggefallene Zeilen (Reihenfolge wie im neuen bzw. alten Text) */
export function lineDiff(a: string, b: string): { added: string[]; removed: string[] } {
  const x = lines(a), y = lines(b);
  const n = x.length, m = y.length;
  const L = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const added: string[] = [], removed: string[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) removed.push(x[i++]); else added.push(y[j++]);
  }
  while (i < n) removed.push(x[i++]);
  while (j < m) added.push(y[j++]);
  return { added, removed };
}

const stepText = (st: DokStep) => `${st.text.trim()}${st.who.trim() ? ` (${st.who.trim()})` : ''}`;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Unterschiede von `prev` (vorherige Fassung) zu `cur` (neue Fassung); ohne Vorgänger leer */
export function revDiff(prev: DokRevision | undefined, cur: DokRevision): DiffItem[] {
  if (!prev) return [];
  const out: DiffItem[] = [];
  const text = (area: string, a: string, b: string) => {
    const d = lineDiff(a ?? '', b ?? '');
    d.removed.forEach((t) => out.push({ area, kind: 'entfernt', text: t }));
    d.added.forEach((t) => out.push({ area, kind: 'neu', text: t }));
  };
  text('Zweck', prev.purpose, cur.purpose);
  text('Geltungsbereich', prev.scope, cur.scope);
  // Ablauf: über die ID der Schritte
  const old = new Map(prev.steps.map((s, i) => [s.id, { s, i }]));
  const now = new Set(cur.steps.map((s) => s.id));
  cur.steps.forEach((s, i) => {
    const o = old.get(s.id);
    if (!o) out.push({ area: 'Ablauf', kind: 'neu', text: `Schritt ${i + 1}: ${stepText(s)}` });
    else if (stepText(o.s) !== stepText(s) || o.s.note.trim() !== s.note.trim()) out.push({ area: 'Ablauf', kind: 'geaendert', text: `Schritt ${i + 1}: ${stepText(s)}${s.note.trim() ? ` – ${s.note.trim()}` : ''}` });
    else if (o.i !== i) out.push({ area: 'Ablauf', kind: 'geaendert', text: `Schritt ${i + 1} (vorher ${o.i + 1}): ${stepText(s)}` });
  });
  prev.steps.forEach((s, i) => { if (!now.has(s.id)) out.push({ area: 'Ablauf', kind: 'entfernt', text: `Schritt ${i + 1}: ${stepText(s)}` }); });
  text('Weitere Festlegungen', prev.body, cur.body);
  text('Mitgeltende Unterlagen', prev.related, cur.related);
  if (!same(prev.flow, cur.flow)) out.push({ area: 'Prozess', kind: 'geaendert', text: 'Flussdiagramm bzw. Zuständigkeiten (RACI) geändert' });
  if (!same(prev.card, cur.card)) out.push({ area: 'Prüfkarte', kind: 'geaendert', text: 'Prüfmerkmale, Foto oder Vorgaben der Prüfkarte geändert' });
  // Bildanleitung (AP 5c/5d): Arbeitsplatz, Schutzausrüstung und Schritte über ihre ID
  const ga = prev.guide, gb = cur.guide;
  if (ga && gb) {
    if (ga.machine !== gb.machine) out.push({ area: 'Bildanleitung', kind: 'geaendert', text: `Arbeitsplatz: ${gb.machine || '(keiner)'}` });
    if (!same(ga.psa, gb.psa)) out.push({ area: 'Bildanleitung', kind: 'geaendert', text: 'Schutzausrüstung geändert' });
    const og = new Map(ga.steps.map((x, i) => [x.id, { x, i }]));
    const ng = new Set(gb.steps.map((x) => x.id));
    gb.steps.forEach((x, i) => {
      const o = og.get(x.id);
      if (!o) out.push({ area: 'Bildanleitung', kind: 'neu', text: `Schritt ${i + 1}: ${x.title}` });
      else {
        const what = [o.x.title !== x.title && 'Titel', o.x.hint !== x.hint && 'Hinweis', o.x.level !== x.level && 'Stufe', !same(o.x.pictos, x.pictos) && 'Piktogramme', (o.x.photo?.sha256 ?? '') !== (x.photo?.sha256 ?? '') && 'Foto', !same(o.x.marks, x.marks) && 'Markierungen', o.x.confirm !== x.confirm && 'Antippen', (o.x.video?.sha256 ?? '') !== (x.video?.sha256 ?? '') && 'Video'].filter(Boolean);
        if (what.length) out.push({ area: 'Bildanleitung', kind: 'geaendert', text: `Schritt ${i + 1}: ${x.title} (${what.join(', ')})` });
        else if (o.i !== i) out.push({ area: 'Bildanleitung', kind: 'geaendert', text: `Schritt ${i + 1} (vorher ${o.i + 1}): ${x.title}` });
      }
    });
    ga.steps.forEach((x, i) => { if (!ng.has(x.id)) out.push({ area: 'Bildanleitung', kind: 'entfernt', text: `Schritt ${i + 1}: ${x.title}` }); });
  } else if (!same(ga, gb)) out.push({ area: 'Bildanleitung', kind: 'geaendert', text: 'Bildanleitung geändert' });
  if ((prev.file?.sha256 ?? '') !== (cur.file?.sha256 ?? '')) out.push({ area: 'Datei', kind: cur.file ? (prev.file ? 'geaendert' : 'neu') : 'entfernt', text: cur.file ? `Neue Datei: ${cur.file.name}` : 'Datei entfernt' });
  return out;
}
