// Prozess- & SOP-Generator – reine Logik: eine Datenstruktur (ProcFlow), daraus Anordnung, Nummerierung, RACI-Regeln, Wächter und KI-Helfer.
import type { ProcEdge, ProcFlow, ProcKind, ProcNode, ProcRole, Raci } from '../types';
import { uid } from './util.ts';

export const isActivity = (k: ProcKind) => k === 'step' || k === 'decision' || k === 'sub';
export const outEdges = (f: ProcFlow, id: string) => f.edges.filter((e) => e.from === id);
export const inEdges = (f: ProcFlow, id: string) => f.edges.filter((e) => e.to === id);
export const nodeOf = (f: ProcFlow, id: string) => f.nodes.find((n) => n.id === id);
export const cloneFlow = (f: ProcFlow): ProcFlow => ({ roles: f.roles.map((r) => ({ ...r })), nodes: f.nodes.map((n) => ({ ...n, raci: { ...n.raci } })), edges: f.edges.map((e) => ({ ...e })) });
export const newNode = (kind: ProcKind, title = '', extra: Partial<ProcNode> = {}): ProcNode => ({ id: uid(), kind, title, text: '', input: '', output: '', raci: {}, ...extra });
const edge = (from: string, to: string, label: ProcEdge['label'] = ''): ProcEdge => ({ id: uid(), from, to, label });
const DEFAULT_TITLE: Record<ProcKind, string> = { start: 'Start', end: 'Ende', step: 'Neuer Schritt', decision: 'Entscheidung?', doc: 'Dokument', data: 'Daten', sub: 'Teilprozess' };

// ---------- Rollen ----------
const SHORT: Record<string, string> = { wareneingang: 'WE', qualitätssicherung: 'QS', einkauf: 'EK', produktion: 'PR', 'qm-leitung': 'QML', vertrieb: 'VT', lager: 'LG', technik: 'TE', montage: 'MO', logistik: 'LO', geschäftsführung: 'GF', ersteller: 'ER', fachabteilung: 'FA', bearbeiter: 'BE', zielgruppe: 'ZG', 'verantwortliche person': 'VP' };
export function shortFor(name: string, taken: string[]): string {
  const clean = name.trim();
  let s = SHORT[clean.toLowerCase()] ?? (clean.split(/[\s/-]+/).filter(Boolean).length > 1 ? clean.split(/[\s/-]+/).filter(Boolean).map((w) => w[0]).join('') : clean.slice(0, 2)).toUpperCase().slice(0, 4);
  if (!s) s = 'R';
  const base = s;
  let i = 2;
  while (taken.map((t) => t.toUpperCase()).includes(s.toUpperCase())) s = `${base}${i++}`;
  return s;
}
export const newRole = (f: ProcFlow, name: string): ProcRole => ({ id: uid(), name: name.trim(), short: shortFor(name, f.roles.map((r) => r.short)) });
/** Rolle über den Namen finden oder anlegen (verändert f) */
function roleId(f: ProcFlow, name: string): string {
  const n = name.trim();
  const hit = f.roles.find((r) => r.name.toLowerCase() === n.toLowerCase() || r.short.toLowerCase() === n.toLowerCase());
  if (hit) return hit.id;
  const r = newRole(f, n);
  f.roles.push(r);
  return r.id;
}

// ---------- RACI ----------
export const RACI_CYCLE: ('' | Raci)[] = ['', 'R', 'A', 'RA', 'C', 'I'];
export const RACI_LABEL: Record<Raci, string> = { R: 'R – führt aus', A: 'A – verantwortet / entscheidet', RA: 'R + A – führt aus und verantwortet', C: 'C – wirkt mit, wird gefragt', I: 'I – wird informiert' };
export const hasR = (v?: Raci) => v === 'R' || v === 'RA';
export const hasA = (v?: Raci) => v === 'A' || v === 'RA';
export const rolesWith = (f: ProcFlow, n: ProcNode, test: (v?: Raci) => boolean) => f.roles.filter((r) => test(n.raci[r.id]));
/** RACI setzen und die 1-A-Regel erzwingen: Ein neues A nimmt allen anderen Rollen des Schritts das A weg. */
export function setRaci(f: ProcFlow, nodeId: string, roleIdent: string, v: '' | Raci): { flow: ProcFlow; displaced: string[] } {
  const g = cloneFlow(f);
  const n = g.nodes.find((x) => x.id === nodeId);
  const displaced: string[] = [];
  if (!n) return { flow: g, displaced };
  if (hasA(v || undefined)) {
    for (const r of g.roles) {
      if (r.id === roleIdent || !hasA(n.raci[r.id])) continue;
      displaced.push(r.name);
      if (n.raci[r.id] === 'RA') n.raci[r.id] = 'R'; else delete n.raci[r.id];
    }
  }
  if (v) n.raci[roleIdent] = v; else delete n.raci[roleIdent];
  return { flow: g, displaced };
}

/** Die vier Felder am Schritt, von oben nach unten */
export type RaciRow = 'R' | 'A' | 'C' | 'I';
export const RACI_ROWS: RaciRow[] = ['R', 'A', 'C', 'I'];
export const RACI_ROW_LABEL: Record<RaciRow, string> = { R: 'Durchführender', A: 'Entscheider', C: 'Mitwirkender', I: 'Informiert' };
export const inRow = (row: RaciRow, v?: Raci) => (row === 'R' ? hasR(v) : row === 'A' ? hasA(v) : v === row);
/** Rolle in einem der vier Felder an- oder abwählen. „Entscheider“ ist Einfachauswahl (1-A-Regel), die anderen drei erlauben mehrere Rollen. */
export function toggleRow(f: ProcFlow, nodeId: string, roleIdent: string, row: RaciRow): { flow: ProcFlow; displaced: string[] } {
  const cur = nodeOf(f, nodeId)?.raci[roleIdent];
  const on = inRow(row, cur);
  let next: '' | Raci;
  if (row === 'R') next = on ? (cur === 'RA' ? 'A' : '') : cur === 'A' ? 'RA' : 'R';
  else if (row === 'A') next = on ? (cur === 'RA' ? 'R' : '') : cur === 'R' ? 'RA' : 'A';
  else next = on ? '' : row;
  return setRaci(f, nodeId, roleIdent, next);
}

// ---------- Anordnung (automatisch): Hauptweg in der ersten Spalte, Abzweigungen rechts daneben ----------
/** Schritt = Haupt-Box (MAIN_W) + rechts bündig angedockt vier RACI-Felder (RACI_W). x ist die Mitte der Haupt-Box, damit Pfeile senkrecht durch die Boxen laufen. */
export const MAIN_W = 156, RACI_W = 126, NODE_W = MAIN_W, NODE_H = 72, COL_W = MAIN_W + RACI_W + 52, ROW_H = 132, PAD_L = 64, PAD_T = 26;
export interface Placed { col: number; row: number; x: number; y: number; w: number; h: number; /** Breite der angedockten RACI-Felder (0 = keine) */ rw: number }
export interface Layout {
  pos: Record<string, Placed>; main: string[]; order: string[]; back: Set<string>; unreachable: Set<string>; numbers: Record<string, string>;
  width: number; height: number; cols: number; rows: number;
}
const sizeOf = (k: ProcKind) => ({ w: MAIN_W, h: k === 'decision' ? 88 : k === 'start' || k === 'end' ? 48 : k === 'doc' || k === 'data' ? 62 : NODE_H, rw: isActivity(k) ? RACI_W : 0 });

export function layoutFlow(f: ProcFlow): Layout {
  const ids = f.nodes.map((n) => n.id);
  const start = f.nodes.find((n) => n.kind === 'start') ?? f.nodes[0];
  const succ = (id: string) => outEdges(f, id).filter((e) => ids.includes(e.to));
  // 1) Rücksprünge erkennen (Kante zu einem Knoten, der im Tiefendurchlauf gerade „offen“ ist)
  const back = new Set<string>();
  const state: Record<string, 0 | 1 | 2> = {};
  const reach: string[] = [];
  const dfs = (id: string) => {
    state[id] = 1; reach.push(id);
    for (const e of succ(id)) { if (state[e.to] === 1) back.add(e.id); else if (!state[e.to]) dfs(e.to); }
    state[id] = 2;
  };
  if (start) dfs(start.id);
  const unreachable = new Set(ids.filter((id) => !reach.includes(id)));
  const fwd = (id: string) => succ(id).filter((e) => !back.has(e.id));
  // 2) Restlänge bis zum Ende – der längste Weg wird der Hauptweg
  const depth: Record<string, number> = {};
  const dep = (id: string): number => depth[id] ?? (depth[id] = 1 + Math.max(0, ...fwd(id).map((e) => dep(e.to))));
  reach.forEach(dep);
  const main: string[] = [];
  for (let cur = start?.id; cur && !main.includes(cur);) {
    main.push(cur);
    const nx = fwd(cur).slice().sort((a, b) => dep(b.to) - dep(a.to) || (a.label === 'Ja' ? -1 : b.label === 'Ja' ? 1 : 0))[0];
    cur = nx?.to;
  }
  // 3) Zeile = längster Weg vom Start
  const row: Record<string, number> = {};
  const topo: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => { if (seen.has(id)) return; seen.add(id); fwd(id).forEach((e) => visit(e.to)); topo.unshift(id); };
  if (start) visit(start.id);
  topo.forEach((id) => { row[id] = row[id] ?? 0; fwd(id).forEach((e) => { row[e.to] = Math.max(row[e.to] ?? 0, row[id] + 1); }); });
  let maxRow = Math.max(0, ...topo.map((id) => row[id]));
  [...unreachable].forEach((id) => { row[id] = ++maxRow; });
  // 4) Spalte: Hauptweg 0, Abzweigungen ab 1 (Ketten bleiben in ihrer Spalte)
  const col: Record<string, number> = {};
  const used = new Set<string>();
  main.forEach((id) => { col[id] = 0; used.add(`0/${row[id]}`); });
  const rest = ids.filter((id) => !main.includes(id)).sort((a, b) => row[a] - row[b]);
  for (const id of rest) {
    const pred = inEdges(f, id).filter((e) => !back.has(e.id)).map((e) => e.from).find((p) => col[p] !== undefined && col[p] > 0);
    let c = unreachable.has(id) ? 1 : pred !== undefined ? col[pred] : 1;
    while (used.has(`${c}/${row[id]}`)) c++;
    col[id] = c; used.add(`${c}/${row[id]}`);
  }
  const cols = Math.max(1, ...ids.map((id) => col[id] + 1));
  const pos: Record<string, Placed> = {};
  f.nodes.forEach((n) => { const s = sizeOf(n.kind); pos[n.id] = { col: col[n.id], row: row[n.id], x: PAD_L + col[n.id] * COL_W + MAIN_W / 2, y: PAD_T + row[n.id] * ROW_H + ROW_H / 2, ...s }; });
  const order = ids.slice().sort((a, b) => row[a] - row[b] || col[a] - col[b]);
  // 5) Nummern: Hauptweg 1.0, 2.0 …; Abzweigungen hängen an ihrem Ursprung (2.1, 2.2 …)
  const numbers: Record<string, string> = {};
  const major: Record<string, number> = {};
  let n = 0;
  main.forEach((id) => { const k = nodeOf(f, id)!.kind; if (isActivity(k)) { n++; numbers[id] = `${n}.0`; } major[id] = n; });
  const minor: Record<number, number> = {};
  for (const id of order) {
    if (main.includes(id) || unreachable.has(id)) continue;
    // Ursprung: rückwärts bis zum Hauptweg
    let anchor = 0; const q = [id]; const done = new Set<string>();
    while (q.length) { const c = q.shift()!; if (done.has(c)) continue; done.add(c); if (major[c] !== undefined) { anchor = major[c]; break; } inEdges(f, c).filter((e) => !back.has(e.id)).forEach((e) => q.push(e.from)); }
    major[id] = anchor;
    if (isActivity(nodeOf(f, id)!.kind)) { minor[anchor] = (minor[anchor] ?? 0) + 1; numbers[id] = `${anchor}.${minor[anchor]}`; }
  }
  return { pos, main, order, back, unreachable, numbers, cols, rows: maxRow + 1, width: PAD_L + cols * COL_W - 12, height: PAD_T * 2 + (maxRow + 1) * ROW_H };
}

/** Linienzug einer Verbindung (rechtwinklig) plus Platz für Beschriftung und „+“ */
export function routeEdge(f: ProcFlow, L: Layout, e: ProcEdge): { pts: [number, number][]; label: [number, number]; plus: [number, number] } {
  const a = L.pos[e.from], b = L.pos[e.to];
  const src = nodeOf(f, e.from)!;
  let pts: [number, number][];
  const blocked = (c: number, r1: number, r2: number) => Object.values(L.pos).some((p) => p.col === c && p.row > r1 && p.row < r2);
  if (L.back.has(e.id) || b.row <= a.row) {
    // Rücksprung: unten heraus, links außen hoch, von links in das Ziel
    const gx = PAD_L - 34 - (a.col > 0 ? 8 : 0);
    const y1 = a.y + a.h / 2 + 16;
    pts = [[a.x, a.y + a.h / 2], [a.x, y1], [gx, y1], [gx, b.y], [b.x - b.w / 2, b.y]];
  } else if (a.col === b.col && !blocked(a.col, a.row, b.row)) {
    pts = [[a.x, a.y + a.h / 2], [b.x, b.y - b.h / 2]];
  } else if (a.col === b.col) {
    // gleiche Spalte, aber etwas steht dazwischen: seitlich vorbei
    const lx = a.x + MAIN_W / 2 + RACI_W + 24;
    pts = [[a.x + a.w / 2 + a.rw, a.y], [lx, a.y], [lx, b.y - b.h / 2 - 18], [b.x, b.y - b.h / 2 - 18], [b.x, b.y - b.h / 2]];
  } else if (src.kind === 'decision' && e.label === 'Nein' || (src.kind === 'decision' && outEdges(f, e.from).some((o) => o.id !== e.id && L.pos[o.to]?.col === a.col && L.pos[o.to].row > a.row))) {
    // Abzweig einer Entscheidung: seitlich heraus, dann von oben in das Ziel
    const side = b.col > a.col ? 1 : -1;
    pts = [[side > 0 ? a.x + a.w / 2 + a.rw : a.x - a.w / 2, a.y], [b.x, a.y], [b.x, b.y - b.h / 2]];
  } else {
    // Zusammenführung: unten heraus, über dem Ziel quer, von oben hinein
    const y = b.y - b.h / 2 - 20;
    pts = [[a.x, a.y + a.h / 2], [a.x, y], [b.x, y], [b.x, b.y - b.h / 2]];
  }
  // längstes Teilstück trägt das „+“
  let best = 0, len = -1;
  for (let i = 0; i < pts.length - 1; i++) { const l = Math.abs(pts[i + 1][0] - pts[i][0]) + Math.abs(pts[i + 1][1] - pts[i][1]); if (l > len) { len = l; best = i; } }
  const plus: [number, number] = [(pts[best][0] + pts[best + 1][0]) / 2, (pts[best][1] + pts[best + 1][1]) / 2];
  const dx = Math.sign(pts[1][0] - pts[0][0]), dy = Math.sign(pts[1][1] - pts[0][1]);
  const label: [number, number] = [pts[0][0] + dx * 20 + (dy ? 16 : 0), pts[0][1] + dy * 14 + (dx ? -7 : 0)];
  return { pts, label, plus };
}

// ---------- Änderungen (liefern immer eine neue Struktur) ----------
/** Neues Element auf einer Verbindung einfügen */
export function insertOnEdge(f: ProcFlow, edgeId: string, kind: ProcKind): { flow: ProcFlow; id: string } {
  const g = cloneFlow(f);
  const e = g.edges.find((x) => x.id === edgeId)!;
  const n = newNode(kind, DEFAULT_TITLE[kind]);
  g.nodes.push(n);
  const to = e.to;
  e.to = n.id;
  if (kind !== 'end') g.edges.push(edge(n.id, to, kind === 'decision' ? 'Ja' : ''));
  return { flow: g, id: n.id };
}
/** Neues Element an einen freien Ausgang hängen */
export function appendAfter(f: ProcFlow, nodeId: string, kind: ProcKind, label: ProcEdge['label'] = ''): { flow: ProcFlow; id: string } {
  const g = cloneFlow(f);
  const n = newNode(kind, DEFAULT_TITLE[kind]);
  g.nodes.push(n);
  g.edges.push(edge(nodeId, n.id, label));
  return { flow: g, id: n.id };
}
/** Element entfernen; der Durchgang wird wieder verbunden */
export function removeNode(f: ProcFlow, id: string): ProcFlow {
  const g = cloneFlow(f);
  const outs = g.edges.filter((e) => e.from === id);
  const ins = g.edges.filter((e) => e.to === id);
  g.edges = g.edges.filter((e) => e.from !== id && e.to !== id);
  // Durchgang wieder schließen; bei einer Entscheidung läuft es über den Ja-Weg weiter (der Nein-Zweig wird als „nicht verbunden“ sichtbar)
  const cont = outs.length === 1 ? outs[0] : outs.find((e) => e.label === 'Ja');
  if (cont && cont.to !== id) for (const i of ins) if (i.from !== cont.to && !g.edges.some((e) => e.from === i.from && e.label === i.label)) g.edges.push(edge(i.from, cont.to, i.label));
  g.nodes = g.nodes.filter((n) => n.id !== id);
  return g;
}
/** Ausgang eines Elements neu verbinden ('' = Verbindung lösen) */
export function setTarget(f: ProcFlow, nodeId: string, label: ProcEdge['label'], target: string): ProcFlow {
  const g = cloneFlow(f);
  g.edges = g.edges.filter((e) => !(e.from === nodeId && e.label === label));
  if (target && target !== nodeId) g.edges.push(edge(nodeId, target, label));
  return g;
}
export function setKind(f: ProcFlow, nodeId: string, kind: ProcKind): ProcFlow {
  const g = cloneFlow(f);
  const n = g.nodes.find((x) => x.id === nodeId);
  if (!n || n.kind === kind) return g;
  const outs = g.edges.filter((e) => e.from === nodeId);
  if (kind === 'decision') { const first = outs.find((e) => e.label !== 'Nein'); if (first) first.label = 'Ja'; }
  else {
    const keep = outs.find((e) => e.label === 'Ja') ?? outs[0];
    g.edges = g.edges.filter((e) => e.from !== nodeId || (kind !== 'end' && e.id === keep?.id));
    if (keep) keep.label = '';
  }
  if (kind === 'start') g.edges = g.edges.filter((e) => e.to !== nodeId);
  if (!isActivity(kind)) n.raci = kind === 'doc' || kind === 'data' ? n.raci : {};
  n.kind = kind;
  return g;
}
export const patchNode = (f: ProcFlow, id: string, p: Partial<Pick<ProcNode, 'title' | 'text' | 'input' | 'output'>>): ProcFlow => ({ ...f, nodes: f.nodes.map((n) => (n.id === id ? { ...n, ...p } : n)) });
export function removeRole(f: ProcFlow, id: string): ProcFlow {
  const g = cloneFlow(f);
  g.roles = g.roles.filter((r) => r.id !== id);
  g.nodes.forEach((n) => { delete n.raci[id]; });
  return g;
}

/** Leeres Gerüst für ein neues Prozess-Dokument */
export function emptyFlow(roleNames: string[] = []): ProcFlow {
  const f: ProcFlow = { roles: [], nodes: [], edges: [] };
  roleNames.forEach((n) => roleId(f, n));
  const a = newNode('start', 'Start'), b = newNode('step', 'Erster Schritt'), c = newNode('end', 'Ende');
  f.nodes.push(a, b, c);
  f.edges.push(edge(a.id, b.id), edge(b.id, c.id));
  return f;
}

// ---------- Wächter: methodische Regeln ----------
export interface ProcIssue { level: 'err' | 'warn'; text: string; node?: string }
export function checkFlow(f: ProcFlow, L: Layout = layoutFlow(f)): ProcIssue[] {
  const out: ProcIssue[] = [];
  const name = (n: ProcNode) => `${L.numbers[n.id] ? L.numbers[n.id] + ' ' : ''}„${n.title.trim() || '(ohne Titel)'}“`;
  const starts = f.nodes.filter((n) => n.kind === 'start'), ends = f.nodes.filter((n) => n.kind === 'end');
  if (starts.length !== 1) out.push({ level: 'err', text: starts.length ? 'Es gibt mehr als einen Start – ein Prozess beginnt an genau einer Stelle.' : 'Der Prozess hat keinen Start.' });
  if (!ends.length) out.push({ level: 'err', text: 'Der Prozess hat kein Ende.' });
  if (!f.nodes.some((n) => isActivity(n.kind))) out.push({ level: 'err', text: 'Der Prozess enthält noch keinen Schritt.' });
  if (!f.roles.length) out.push({ level: 'err', text: 'Es ist noch keine Rolle angelegt (Reiter „RACI-Matrix“).' });
  // Von jedem Element muss das Ende erreichbar sein – sonst Sackgasse oder Endlosschleife
  const canEnd = new Set(ends.map((n) => n.id));
  for (let changed = true; changed;) { changed = false; for (const e of f.edges) if (canEnd.has(e.to) && !canEnd.has(e.from)) { canEnd.add(e.from); changed = true; } }
  for (const n of f.nodes) {
    const outs = outEdges(f, n.id);
    if (L.unreachable.has(n.id)) { out.push({ level: 'err', text: `${name(n)} ist nicht mit dem Ablauf verbunden.`, node: n.id }); continue; }
    if (!n.title.trim()) out.push({ level: 'err', text: `Ein Element (${n.kind === 'decision' ? 'Entscheidung' : 'Schritt'}) hat keinen Titel.`, node: n.id });
    if (n.kind === 'end') { if (outs.length) out.push({ level: 'err', text: `Nach ${name(n)} darf nichts mehr folgen.`, node: n.id }); continue; }
    if (n.kind === 'decision') {
      const ja = outs.filter((e) => e.label === 'Ja').length, nein = outs.filter((e) => e.label === 'Nein').length;
      if (ja !== 1 || nein !== 1) out.push({ level: 'err', text: `Entscheidung ${name(n)}: ${!ja && !nein ? 'beide Ausgänge fehlen' : !ja ? 'der Ja-Ausgang fehlt' : !nein ? 'der Nein-Ausgang fehlt' : 'zu viele Ausgänge'}.`, node: n.id });
      else if (outs[0].to === outs[1].to) out.push({ level: 'warn', text: `Entscheidung ${name(n)}: Ja und Nein führen zum selben Schritt – dann braucht es keine Entscheidung.`, node: n.id });
      if (n.title.trim() && !n.title.trim().endsWith('?')) out.push({ level: 'warn', text: `Entscheidung ${name(n)} sollte als Frage formuliert sein (mit „?“), die mit Ja oder Nein beantwortet wird.`, node: n.id });
    } else if (outs.length === 0) out.push({ level: 'err', text: `${name(n)} hat keinen Nachfolger (Sackgasse).`, node: n.id });
    else if (outs.length > 1) out.push({ level: 'err', text: `${name(n)} hat mehrere Nachfolger – eine Verzweigung braucht eine Entscheidung.`, node: n.id });
    if (outs.length && !canEnd.has(n.id) && ends.length) out.push({ level: 'err', text: `Von ${name(n)} aus wird das Ende nie erreicht (Endlosschleife).`, node: n.id });
    if (isActivity(n.kind) && f.roles.length) {
      const r = rolesWith(f, n, hasR).length, a = rolesWith(f, n, hasA).length;
      if (!r) out.push({ level: 'err', text: `${name(n)}: Es fehlt, wer ausführt (mindestens ein R).`, node: n.id });
      if (a > 1) out.push({ level: 'err', text: `${name(n)}: ${a} Rollen tragen ein A – es darf nur eine verantworten (1-A-Regel).`, node: n.id });
      if (!a) out.push({ level: 'warn', text: `${name(n)}: Niemand verantwortet den Schritt (kein A).`, node: n.id });
    }
  }
  return out;
}

/** Prozess-Review: Wächter plus Hinweise zur Qualität der Beschreibung */
const VAGUE = /\b(ggf\.?|gegebenenfalls|bei bedarf|möglichst|zeitnah|regelmäßig|ausreichend|angemessen|sorgfältig|in der regel|etc\.?|usw\.?)\b/i;
export function reviewFlow(f: ProcFlow): ProcIssue[] {
  const L = layoutFlow(f);
  const out = checkFlow(f, L);
  const act = f.nodes.filter((n) => isActivity(n.kind) && !L.unreachable.has(n.id));
  const nm = (n: ProcNode) => `${L.numbers[n.id] ?? ''} „${n.title}“`.trim();
  act.filter((n) => n.kind !== 'decision' && n.text.trim().length < 20).forEach((n) => out.push({ level: 'warn', text: `${nm(n)}: Die Arbeitsanweisung fehlt oder ist sehr kurz.`, node: n.id }));
  act.forEach((n) => { const m = VAGUE.exec(`${n.title} ${n.text}`); if (m) out.push({ level: 'warn', text: `${nm(n)}: „${m[0]}“ ist unklar – besser eine feste Regel (wann, wie oft, welcher Grenzwert).`, node: n.id }); });
  act.filter((n) => n.text.includes('__') || n.title.includes('__')).forEach((n) => out.push({ level: 'warn', text: `${nm(n)}: Es sind noch Lücken („__“) auszufüllen.`, node: n.id }));
  if (L.back.size) out.push({ level: 'warn', text: `${L.back.size === 1 ? 'Der Prozess enthält einen Rücksprung' : `Der Prozess enthält ${L.back.size} Rücksprünge`} (Schleife). Prüfe, ob es eine Grenze braucht – z. B. „nach der zweiten Nachbesserung eskalieren“.` });
  if (act.length > 3 && !f.nodes.some((n) => n.kind === 'decision')) out.push({ level: 'warn', text: 'Kein Entscheidungspunkt: Was passiert, wenn ein Ergebnis nicht in Ordnung ist?' });
  if (act.length > 12) out.push({ level: 'warn', text: `${act.length} Schritte – ab etwa 12 wird ein Prozess unübersichtlich. Teile ihn in Teilprozesse.` });
  const dup = act.find((n, i) => act.findIndex((m) => m.title.trim().toLowerCase() === n.title.trim().toLowerCase()) !== i);
  if (dup) out.push({ level: 'warn', text: `Der Titel „${dup.title}“ kommt mehrfach vor – eindeutige Titel vermeiden Verwechslungen.`, node: dup.id });
  f.roles.filter((r) => !f.nodes.some((n) => n.raci[r.id])).forEach((r) => out.push({ level: 'warn', text: `Die Rolle „${r.name}“ ist in keinem Schritt eingetragen.` }));
  return out;
}

// ---------- Dokument: Zeilen der Ablaufbeschreibung ----------
export interface SopRow { node: ProcNode; nr: string; s: string; d: string; e: string; flowText: string }
export function sopRows(f: ProcFlow, L: Layout = layoutFlow(f)): SopRow[] {
  const ord = L.order.filter((id) => !L.unreachable.has(id));
  const ref = (id: string) => { const n = nodeOf(f, id)!; return `${L.numbers[id] ? L.numbers[id] + ' ' : ''}${n.title}`; };
  return ord.map((id, i) => {
    const n = nodeOf(f, id)!;
    const outs = outEdges(f, id);
    let flowText = '';
    if (n.kind === 'decision') flowText = (['Ja', 'Nein'] as const).map((l) => { const e = outs.find((x) => x.label === l); return e ? `${l} → ${ref(e.to)}` : ''; }).filter(Boolean).join(' · ');
    else if (outs[0] && outs[0].to !== ord[i + 1]) flowText = `${L.back.has(outs[0].id) ? 'Zurück zu' : 'Weiter mit'} ${ref(outs[0].to)}`;
    const codes = (test: (v?: Raci) => boolean) => rolesWith(f, n, test).map((r) => r.short).join(', ');
    const ci = f.roles.filter((r) => n.raci[r.id] === 'C' || n.raci[r.id] === 'I').map((r) => `${r.short} (${n.raci[r.id]})`).join(', ');
    return { node: n, nr: L.numbers[id] ?? '', s: codes(hasR), d: codes(hasA), e: ci, flowText };
  });
}

// ---------- KI-Helfer (eingebaute Regeln; eine angebundene KI liefert dasselbe Format) ----------
export interface AiStep { title: string; type?: string; rolle?: string; text?: string; ja?: string; nein?: string; danach?: string }
const ROLE_HINT: [RegExp, string][] = [
  [/freigabe|freigeben|genehmig|entscheid/i, 'QM-Leitung'], [/prüf|kontroll|mess|sperr|qualit|reklam|8d/i, 'Qualitätssicherung'], [/einkauf|bestell|lieferant/i, 'Einkauf'],
  [/annahme|anliefer|wareneingang|lieferschein|entlad/i, 'Wareneingang'], [/lager|einlager|umbuch|kommission/i, 'Lager'], [/montage|montier|biege|fertig|produ|rüst/i, 'Produktion'], [/kunde|angebot|auftrag|versand/i, 'Vertrieb'],
];
export const guessRole = (title: string) => ROLE_HINT.find(([re]) => re.test(title))?.[1] ?? 'Fachabteilung';
const POS = /\b(ok|okay|i\.?\s?o\.?|in ordnung|gut|bestanden|passt|vollständig|ja|freigegeben|konform|korrekt)\b/i;
const NEG = /\b(defekt|n\.?\s?i\.?\s?o\.?|nicht|fehler|fehlerhaft|schlecht|beschädigt|unvollständig|nein|abweichung|mangel|kaputt)\b/i;
const cap = (s: string) => s.trim().replace(/^./, (c) => c.toUpperCase());
const kindOf = (t?: string, title = ''): ProcKind => {
  const x = (t ?? '').toLowerCase();
  if (/entscheid|decision|raute/.test(x)) return 'decision';
  if (/dokument|document/.test(x)) return 'doc';
  if (/daten|data|datei/.test(x)) return 'data';
  if (/teil|sub|vordefin/.test(x) || /teilprozess|gemäß (va|aa)-?\s?\d+|siehe (va|aa)-?\s?\d+/i.test(title)) return 'sub';
  return 'step';
};

/** Stichworte → Schrittliste. Beispiel: „Warenannahme, Sichtkontrolle, wenn ok -> Lager, wenn defekt -> Sperrlager“ */
export function stepsFromKeywords(text: string): AiStep[] {
  const segs = text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
  const COND = /^(?:und\s+)?(?:wenn|falls|bei|sofern)\s+(.+?)\s*(?:->|→|=>|:|\bdann\b)\s*(.+)$/i;
  const ELSE = /^(?:sonst|andernfalls|ansonsten|wenn nicht)\s*(?:->|→|=>|:|\bdann\b)?\s*(.+)$/i;
  const out: AiStep[] = [];
  const tails: AiStep[] = [];
  let i = 0;
  while (i < segs.length) {
    const m = COND.exec(segs[i]);
    if (!m) {
      const el = ELSE.exec(segs[i]);
      if (el && out.length && out[out.length - 1].type === 'entscheidung' && !out[out.length - 1].nein) { const t = cap(el[1]); out[out.length - 1].nein = t; tails.push({ title: t, danach: 'Ende' }); i++; continue; }
      segs[i].split(/->|→|=>/).map((s) => s.trim()).filter(Boolean).forEach((t) => out.push({ title: cap(t) }));
      i++; continue;
    }
    const m2 = i + 1 < segs.length ? COND.exec(segs[i + 1]) ?? (ELSE.exec(segs[i + 1]) ? ['', 'sonst', ELSE.exec(segs[i + 1])![1]] : null) : null;
    const prev = out[out.length - 1];
    if (m2) {
      let a = { c: m[1], t: cap(m[2]) }, b = { c: m2[1], t: cap(m2[2]) };
      if (NEG.test(a.c) && !NEG.test(b.c)) [a, b] = [b, a];
      const title = POS.test(a.c) || NEG.test(b.c) ? `${prev ? prev.title : 'Ergebnis'} in Ordnung?` : `${cap(a.c)}?`;
      out.push({ title, type: 'entscheidung', ja: a.t, nein: b.t }, { title: a.t });
      tails.push({ title: b.t, danach: 'Ende' });
      i += 2;
    } else {
      const t = cap(m[2]);
      out.push({ title: `${cap(m[1])}?`, type: 'entscheidung', ja: t, nein: '' });
      tails.push({ title: t, danach: 'Ende' });
      i++;
    }
  }
  // offene Nein-Ausgänge einzelner Bedingungen führen zum nächsten Schritt des Hauptwegs
  out.forEach((s, k) => { if (s.type === 'entscheidung' && s.nein === '') s.nein = out.slice(k + 1).find((x) => x.title !== s.ja)?.title ?? 'Ende'; });
  return [...out, ...tails].map((s) => ({ ...s, rolle: s.rolle ?? guessRole(s.title) }));
}

/** Schrittliste (aus Regeln oder von der KI) → Prozessmodell. Unbekannte Verweise enden im „Ende“, damit nichts in der Luft hängt. */
export function flowFromSteps(steps: AiStep[], baseRoles: ProcRole[] = []): ProcFlow {
  const f: ProcFlow = { roles: baseRoles.map((r) => ({ ...r })), nodes: [], edges: [] };
  const list = steps.filter((s) => s && String(s.title ?? '').trim()).slice(0, 30);
  const start = newNode('start', 'Start'), end = newNode('end', 'Ende');
  const nodes = list.map((s) => {
    const kind = s.ja || s.nein ? 'decision' : kindOf(s.type, s.title);
    const n = newNode(kind, String(s.title).trim().slice(0, 90), { text: String(s.text ?? '').trim() });
    const role = String(s.rolle ?? '').trim();
    if (role && role !== '__' && isActivity(kind)) n.raci[roleId(f, role.slice(0, 40))] = 'R';
    return n;
  });
  const byTitle = (t?: string) => { const x = String(t ?? '').trim().toLowerCase(); if (!x) return undefined; if (/^(ende|end|fertig|abschluss)$/.test(x)) return end; return nodes.find((n) => n.title.toLowerCase() === x) ?? nodes.find((n) => n.title.toLowerCase().includes(x) || x.includes(n.title.toLowerCase())); };
  // Ziele von Abzweigungen stehen nicht im Hauptweg: der „nächste Schritt“ überspringt sie
  const branchOnly = new Set<string>();
  list.forEach((s) => { if (String(s.danach ?? '').trim()) { const i = list.indexOf(s); branchOnly.add(nodes[i].id); } });
  const nextMain = (i: number) => nodes.slice(i + 1).find((n) => !branchOnly.has(n.id)) ?? end;
  f.nodes.push(start, ...nodes, end);
  if (nodes.length) f.edges.push(edge(start.id, nodes[0].id)); else f.edges.push(edge(start.id, end.id));
  list.forEach((s, i) => {
    const n = nodes[i];
    if (n.kind === 'decision') {
      const ja = byTitle(s.ja) ?? nextMain(i);
      let nein = byTitle(s.nein) ?? end;
      if (nein.id === ja.id) nein = end;
      f.edges.push(edge(n.id, ja.id === n.id ? end.id : ja.id, 'Ja'), edge(n.id, nein.id === n.id ? end.id : nein.id, 'Nein'));
    } else {
      const t = byTitle(s.danach) ?? nextMain(i);
      f.edges.push(edge(n.id, t.id === n.id ? end.id : t.id));
    }
  });
  if (!f.roles.length) roleId(f, 'Fachabteilung');
  return f;
}

/** Arbeitsanweisung zu einem Schritt in 2–3 Sätzen (Lücken sind mit „__“ markiert) */
export function instructionFor(f: ProcFlow, n: ProcNode): string {
  const who = rolesWith(f, n, hasR).map((r) => r.name).join(' und ') || 'Die zuständige Stelle';
  const t = n.title.trim() || 'dieser Schritt';
  const next = (l: ProcEdge['label']) => { const e = outEdges(f, n.id).find((x) => x.label === l); return e ? nodeOf(f, e.to)?.title ?? '__' : '__'; };
  if (n.kind === 'decision') return `${who} entscheidet anhand des Kriteriums __ (Vorgabe: __). Bei Ja geht es weiter mit „${next('Ja')}“, bei Nein mit „${next('Nein')}“. Die Entscheidung wird in __ festgehalten.`;
  if (n.kind === 'sub') return `Dieser Schritt läuft nach dem eigenen Verfahren __ ab. ${who} stößt es an und übernimmt das Ergebnis (__) in diesen Ablauf.`;
  if (n.kind === 'doc') return `Das Dokument „${t}“ wird nach Vorlage __ erstellt bzw. ausgefüllt und unter __ abgelegt. Aufbewahrung: __.`;
  if (n.kind === 'data') return `Die Daten „${t}“ werden in __ erfasst bzw. von dort abgerufen. Zuständig für die Richtigkeit: __.`;
  if (/sperr/i.test(t)) return `${who} kennzeichnet die betroffene Ware als gesperrt und stellt sie auf den Sperrplatz __. In ALL I CAN wird eine Fehlermeldung mit Foto angelegt. Über die weitere Verwendung entscheidet __.`;
  if (/prüf|kontroll|mess/i.test(t)) return `${who} prüft anhand von __ (Prüfplan, Zeichnung oder Muster) die Merkmale __ im Umfang von __ Stück. Das Ergebnis wird im Prüfprotokoll __ eingetragen. Bei Abweichung wird die Ware gesperrt und eine Fehlermeldung angelegt.`;
  if (/annahme|anliefer|eingang/i.test(t)) return `${who} vergleicht den Lieferschein mit der Bestellung (Artikel, Menge, Lieferant) und prüft Verpackung und Ware auf Transportschäden. Schäden werden fotografiert und auf dem Lieferschein vermerkt. Abweichungen gehen sofort an __.`;
  if (/lager|umbuch/i.test(t)) return `${who} bringt die Ware auf den Lagerplatz __ und bucht sie im System um. Kennzeichnung und Charge müssen lesbar bleiben. Die Buchung wird mit __ belegt.`;
  if (/freigabe|freigeben|genehmig/i.test(t)) return `${who} gibt frei, wenn die Voraussetzungen __ erfüllt sind und die Nachweise __ vorliegen. Die Freigabe wird mit Datum und Namen in __ dokumentiert und an __ gemeldet.`;
  if (/meld|inform|benachricht/i.test(t)) return `${who} informiert __ innerhalb von __ über __. Die Meldung erfolgt über __ und wird in __ festgehalten.`;
  return `${who} führt „${t}“ nach der Vorgabe __ durch. Benötigt werden: __. Das Ergebnis ist __ und wird in __ festgehalten.`;
}

// ---------- Beispielprozess (fiktiv): Erstmuster prüfen und freigeben ----------
export function sampleFlow(): ProcFlow {
  const f: ProcFlow = { roles: [], nodes: [], edges: [] };
  const we = roleId(f, 'Wareneingang'), qs = roleId(f, 'Qualitätssicherung'), ek = roleId(f, 'Einkauf'), te = roleId(f, 'Technik'), ql = roleId(f, 'QM-Leitung');
  const N = (kind: ProcKind, title: string, x: Partial<ProcNode> = {}) => { const n = newNode(kind, title, x); f.nodes.push(n); return n; };
  const start = N('start', 'Erstmuster trifft ein');
  const a = N('step', 'Erstmuster und Unterlagen annehmen', { raci: { [we]: 'RA', [qs]: 'I' }, input: 'Erstmuster, Lieferschein, Prüfbericht des Lieferanten', output: 'Erstmuster am Prüfplatz', text: 'Der Wareneingang vergleicht Lieferschein und Bestellung und prüft, ob der Prüfbericht des Lieferanten beiliegt. Das Erstmuster wird als „Muster“ gekennzeichnet und auf den Prüfplatz gestellt.' });
  const b = N('step', 'Maße und Oberfläche prüfen', { raci: { [qs]: 'R', [ql]: 'A', [te]: 'C' }, input: 'Zeichnung, Prüfplan', output: 'Messwerte je Merkmal', text: 'Die Qualitätssicherung misst alle Merkmale der Zeichnung an __ Teilen und beurteilt die Oberfläche nach der Kundenspezifikation. Die Technik wird bei unklaren Merkmalen hinzugezogen.' });
  const doc = N('doc', 'Erstmusterprüfbericht', { text: 'Messwerte und Bewertung je Merkmal, abgelegt beim Artikel.' });
  const d = N('decision', 'Alle Merkmale in Ordnung?', { raci: { [qs]: 'R', [ql]: 'A' }, text: 'Kriterium: Jedes Merkmal liegt innerhalb der Toleranz. Ein Merkmal außerhalb genügt für „Nein“.' });
  const c = N('step', 'Erstmuster freigeben', { raci: { [ql]: 'RA', [ek]: 'I', [te]: 'I' }, output: 'Freigabe mit Datum und Namen', text: 'Die QM-Leitung gibt das Erstmuster frei und vermerkt die Freigabe im Erstmusterprüfbericht. Einkauf und Technik werden informiert.' });
  const e = N('step', 'Serienlieferung freischalten', { raci: { [ek]: 'RA', [we]: 'I' }, text: 'Der Einkauf hebt die Liefersperre für den Artikel auf und teilt dem Lieferanten die Freigabe mit.' });
  const end = N('end', 'Artikel für die Serie freigegeben');
  const g = N('step', 'Abweichung melden und Nachbemusterung anfordern', { raci: { [ek]: 'R', [qs]: 'C', [ql]: 'A' }, output: 'Abweichungsbericht an den Lieferanten', text: 'Der Einkauf sendet dem Lieferanten den Prüfbericht mit den Abweichungen und fordert ein neues Erstmuster bis __ an. Das abgelehnte Muster wird gesperrt.' });
  f.edges.push(edge(start.id, a.id), edge(a.id, b.id), edge(b.id, doc.id), edge(doc.id, d.id), edge(d.id, c.id, 'Ja'), edge(d.id, g.id, 'Nein'), edge(c.id, e.id), edge(e.id, end.id), edge(g.id, a.id));
  return f;
}
