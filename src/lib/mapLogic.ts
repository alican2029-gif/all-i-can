// Prozesslandkarte & Organigramm – reine Logik (ohne React).
// Die Diagramme werden nie gezeichnet, sondern aus den Daten berechnet: layoutMap / layoutOrg liefern Knoten und Kanten
// im Datenformat von React Flow ({ id, type, position, data, width, height } / { id, source, target, type }).
// Die App zeichnet sie mit einem schlanken SVG-Renderer (components/MapCanvas.tsx). Wer später @xyflow/react installiert,
// kann dieselben nodes/edges direkt an <ReactFlow nodes={…} edges={…} nodesDraggable={false} /> übergeben (siehe README).
import { officialState } from './firstReviewLogic';
import type { AppState, Defect, Dokument, MapProcess, MapProcType, OrgRole, OrgUnit } from '../types';
import { assetAmpel } from './assetLogic';
import { activeEmployees, activeSkills, cellOf } from './skillLogic';
import { dokState, personKey } from './dokLogic';
import { sha256, todayISO } from './util';
import { defectLocKey, pickKey } from './picklists';

export const TYPE_LABEL: Record<MapProcType, string> = { fuehrung: 'Führungsprozesse', kern: 'Kernprozesse (Wertschöpfung)', unterstuetzung: 'Unterstützungsprozesse' };
export const TYPE_SHORT: Record<MapProcType, string> = { fuehrung: 'Führung', kern: 'Kern', unterstuetzung: 'Unterstützung' };
export const TYPE_PREFIX: Record<MapProcType, string> = { fuehrung: 'F', kern: 'K', unterstuetzung: 'U' };
export const TYPE_ORDER: MapProcType[] = ['fuehrung', 'kern', 'unterstuetzung'];

// ---------- Auswahl ----------
export const activeProcs = (s: Pick<AppState, 'mapProcesses'>) => (s.mapProcesses ?? []).filter((p) => p.active);
export const procsOfType = (s: Pick<AppState, 'mapProcesses'>, t: MapProcType) => activeProcs(s).filter((p) => p.type === t).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'de'));
export const activeRoles = (s: Pick<AppState, 'orgRoles'>) => (s.orgRoles ?? []).filter((r) => r.active);
export const activeUnits = (s: Pick<AppState, 'orgUnits'>) => (s.orgUnits ?? []).filter((u) => u.active);
/** Nummer aus Art + Position: F1, K3, U2 … (keine gespeicherte Nummer, die beim Umsortieren veraltet) */
export function procNr(s: Pick<AppState, 'mapProcesses'>, p: MapProcess): string {
  const i = procsOfType(s, p.type).findIndex((x) => x.id === p.id);
  return `${TYPE_PREFIX[p.type]}${i < 0 ? '–' : i + 1}`;
}
export const roleOf = (s: Pick<AppState, 'orgRoles'>, id: string | null) => (id ? (s.orgRoles ?? []).find((r) => r.id === id) : undefined);
export const unitOf = (s: Pick<AppState, 'orgUnits'>, id: string | null) => (id ? (s.orgUnits ?? []).find((u) => u.id === id) : undefined);
/** „Einkauf | K. Vorlage“ – die Zeile unter dem Prozessnamen */
export function ownerLabel(s: Pick<AppState, 'orgRoles'>, p: MapProcess): { role: string; holder: string } {
  const r = roleOf(s, p.ownerRoleId);
  if (!r || !r.active) return { role: 'Verantwortung fehlt', holder: '' };
  return { role: r.title, holder: r.holder.trim() || 'unbesetzt' };
}
export const processesOfRole = (s: Pick<AppState, 'mapProcesses'>, roleId: string) => activeProcs(s).filter((p) => p.ownerRoleId === roleId);

// ---------- Drill-down: alles, was zu einem Prozess gehört ----------
const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9äöüß]+/g, ' ').trim();
const words = (x: string) => norm(x).split(' ').filter((w) => w.length >= 4);
/** Gehört ein gelenktes Dokument zum Prozess? Ausdrücklich verknüpft oder Prozess-Feld des Dokuments passt zu Name/Fehlerort/Team. */
export function docMatches(p: MapProcess, d: Dokument): boolean {
  if (p.docIds.includes(d.id)) return true;
  const proc = norm(d.process || '');
  if (!proc) return false;
  const keys = [p.name, ...p.locations, ...p.teams].map(norm).filter(Boolean);
  if (keys.some((k) => proc === k || proc.includes(k) || k.includes(proc))) return true;
  const pw = new Set(words(d.process));
  return words(p.name).some((w) => pw.has(w));
}
export interface ProcLinks {
  docs: Dokument[]; karten: Dokument[]; defects: Defect[]; defects30: number; openDefects: number;
  audits: AppState['audits']; assets: NonNullable<AppState['assets']>; assetsRed: number;
  employees: NonNullable<AppState['employees']>; skillGaps: number; openMeasures: AppState['measures']; overdueMeasures: number;
}
export function processLinks(s: AppState, p: MapProcess, today = todayISO()): ProcLinks {
  const all = (s.dokumente ?? []).filter((d) => dokState(d) !== 'zurueckgezogen');
  const karten = all.filter((d) => d.mode === 'pruefkarte' && d.revisions.some((r) => r.card && p.teams.includes(r.card.team)));
  const docs = all.filter((d) => d.mode !== 'pruefkarte' && docMatches(p, d));
  // Fehlerorte der Prozesse über die stabile id zuordnen – umbenannte Orte bleiben verknüpft
  const loc = new Set(p.locations.map((l) => pickKey('fehlerorte', l, null, s)));
  const defects = officialState(s).defects.filter((d) => loc.has(defectLocKey(d, s))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const since = new Date(today + 'T00:00:00'); since.setDate(since.getDate() - 30);
  const defects30 = defects.filter((d) => new Date(d.createdAt) >= since).length;
  const openDefects = defects.filter((d) => d.status !== 'freigegeben').length;
  const audits = s.audits.filter((a) => a.processId === p.id).sort((a, b) => b.date.localeCompare(a.date));
  const wpTeam = new Map((s.workplaces ?? []).map((w) => [w.id, w.team]));
  const assets = (s.assets ?? []).filter((a) => a.active && a.workplaceId && p.teams.includes(wpTeam.get(a.workplaceId) ?? ''));
  const assetsRed = assets.filter((a) => assetAmpel(a, today).ampel === 'rot').length;
  const employees = activeEmployees(s).filter((e) => p.teams.includes(e.team));
  const skills = activeSkills(s);
  const skillGaps = employees.reduce((n, e) => n + skills.filter((k) => cellOf(s, e, k, today).ampel === 'rot').length, 0);
  const defIds = new Set(defects.map((d) => d.id));
  const repIds = new Set(s.reports.filter((r) => defIds.has(r.defectId)).map((r) => r.id));
  const anaIds = new Set(s.analyses.filter((a) => defIds.has(a.defectId)).map((a) => a.id));
  const openMeasures = s.measures.filter((m) => !m.done && ((m.refType === '8d' && repIds.has(m.refId)) || (m.refType === 'analysis' && anaIds.has(m.refId))));
  const overdueMeasures = openMeasures.filter((m) => m.due && m.due < today).length;
  return { docs, karten, defects, defects30, openDefects, audits, assets, assetsRed, employees, skillGaps, openMeasures, overdueMeasures };
}
/** Ampel je Prozess für die Kennzahlen-Ansicht: Rot = überfällige Maßnahmen oder ≥ 3 Meldungen in 30 Tagen; Gelb = offene Meldungen/Lücken; Grün sonst */
export function procAmpel(l: ProcLinks): 'rot' | 'gelb' | 'gruen' {
  if (l.overdueMeasures > 0 || l.defects30 >= 3 || l.assetsRed > 0) return 'rot';
  if (l.openDefects > 0 || l.skillGaps > 0 || l.openMeasures.length > 0) return 'gelb';
  return 'gruen';
}

// =====================================================================================================
// Layout im React-Flow-Format
// =====================================================================================================
export interface RFNode<D = Record<string, unknown>> { id: string; type: string; position: { x: number; y: number }; width: number; height: number; data: D; draggable: false; selectable: boolean }
export interface RFEdge<D = Record<string, unknown>> { id: string; source: string; target: string; type: 'smoothstep' | 'step' | 'straight'; label?: string; animated?: boolean; data?: D }
export interface Graph { nodes: RFNode[]; edges: RFEdge[]; width: number; height: number }

export interface ProcNodeData extends Record<string, unknown> { procId: string; nr: string; name: string; procType: MapProcType; role: string; holder: string; first: boolean; last: boolean; ampel?: 'rot' | 'gelb' | 'gruen'; badges?: { defects30: number; docs: number; overdue: number; assetsRed: number } }
export interface LaneData extends Record<string, unknown> { procType: MapProcType; label: string; count: number }

/** Maße der Landkarte (in px des SVG-Koordinatensystems) */
export const MAP = { pad: 16, side: 70, gap: 18, laneHead: 32, laneGap: 50, boxW: 196, boxH: 108, chevW: 212, chevH: 126, notch: 22, colGap: 14, minInner: 720 } as const;

/**
 * ISO-9001-Prozesslandkarte: drei waagrechte Bahnen (Führung oben, Kern in der Mitte als Pfeilkette, Unterstützung unten),
 * links „Anforderungen der Kunden & interessierten Parteien“, rechts „Kundenzufriedenheit“. Alle Pfeile sind berechnet:
 * Kunde → erster Kernprozess, letzter Kernprozess → Kunde, Führung ↓ Kern (lenkt), Unterstützung ↑ Kern (stellt bereit),
 * Rückmeldung Kunde → Führung (Regelkreis / PDCA). Optional „+“-Kacheln am Ende jeder Bahn zum Anlegen.
 */
export function layoutMap(input: { fuehrung: MapProcess[]; kern: MapProcess[]; unterstuetzung: MapProcess[] }, opts: { nr: (p: MapProcess) => string; owner: (p: MapProcess) => { role: string; holder: string }; extra?: (p: MapProcess) => Partial<ProcNodeData>; addTiles?: boolean }): Graph {
  const { pad, side, gap, laneHead, laneGap, boxW, boxH, chevW, chevH, notch, colGap, minInner } = MAP;
  const add = opts.addTiles ? 1 : 0;
  const nK = input.kern.length;
  // Viele Kernprozesse → schmalere Pfeile, damit die Kette lesbar auf eine Seite passt
  const cw = nK <= 4 ? chevW : nK <= 6 ? chevW - 22 : chevW - 36;
  // Kernprozesse überlappen um die Kerbe – so wirkt die Kette wie ein durchgehender Wertstrom
  const kernW = nK ? nK * cw - (nK - 1) * (notch - 6) : 0;
  const boxRow = (n: number) => (n ? n * boxW + (n - 1) * colGap : 0);
  const inner = Math.max(minInner, kernW, boxRow(input.fuehrung.length), boxRow(input.unterstuetzung.length)) + 2 * 18;
  const x0 = pad + side + gap;
  const width = x0 + inner + gap + side + pad;
  const laneH = { fuehrung: laneHead + boxH + 28, kern: laneHead + chevH + 30, unterstuetzung: laneHead + boxH + 28 };
  const yF = pad, yK = yF + laneH.fuehrung + laneGap, yU = yK + laneH.kern + laneGap;
  const height = yU + laneH.unterstuetzung + pad;
  const nodes: RFNode[] = [];
  const edges: RFEdge[] = [];
  const laneY: Record<MapProcType, number> = { fuehrung: yF, kern: yK, unterstuetzung: yU };
  for (const t of TYPE_ORDER) nodes.push({ id: `lane-${t}`, type: 'lane', position: { x: x0, y: laneY[t] }, width: inner, height: laneH[t], data: { procType: t, label: TYPE_LABEL[t], count: input[t].length } satisfies LaneData, draggable: false, selectable: false });
  const barH = height - 2 * pad;
  nodes.push({ id: 'kunde-in', type: 'customer', position: { x: pad, y: pad }, width: side, height: barH, data: { side: 'in', label: 'Kunden & interessierte Parteien', sub: 'Anforderungen' }, draggable: false, selectable: false });
  nodes.push({ id: 'kunde-out', type: 'customer', position: { x: width - pad - side, y: pad }, width: side, height: barH, data: { side: 'out', label: 'Kunden & interessierte Parteien', sub: 'Zufriedenheit' }, draggable: false, selectable: false });
  const proc = (p: MapProcess, i: number, n: number, x: number, y: number, w: number, h: number, type: string) => nodes.push({
    id: p.id, type, position: { x, y }, width: w, height: h, draggable: false, selectable: true,
    data: { procId: p.id, nr: opts.nr(p), name: p.name, procType: p.type, ...opts.owner(p), first: i === 0, last: i === n - 1, ...(opts.extra?.(p) ?? {}) } satisfies ProcNodeData,
  });
  // Kern: Pfeilkette, mittig
  let x = x0 + (inner - kernW) / 2;
  const yc = yK + laneHead + 12;
  input.kern.forEach((p, i) => { proc(p, i, input.kern.length, x, yc, cw, chevH, 'chevron'); x += cw - (notch - 6); });
  // Führung / Unterstützung: Kästen, mittig
  for (const t of ['fuehrung', 'unterstuetzung'] as const) {
    const list = input[t];
    let bx = x0 + (inner - boxRow(list.length)) / 2;
    const by = laneY[t] + laneHead + 10;
    list.forEach((p, i) => { proc(p, i, list.length, bx, by, boxW, boxH, 'box'); bx += boxW + colGap; });
  }
  // „+ Prozess“ als kleine Schaltfläche rechts in der Kopfzeile jeder Bahn (kostet keine Breite)
  if (add) for (const t of TYPE_ORDER) nodes.push({ id: `add-${t}`, type: 'add', position: { x: x0 + inner - 122, y: laneY[t] + 6 }, width: 112, height: 22, data: { procType: t }, draggable: false, selectable: true });
  // Berechnete Pfeile
  const firstK = input.kern[0], lastK = input.kern[input.kern.length - 1];
  if (firstK) edges.push({ id: 'e-in', source: 'kunde-in', target: firstK.id, type: 'straight', label: 'Anforderungen', data: { kind: 'customer' } });
  if (lastK) edges.push({ id: 'e-out', source: lastK.id, target: 'kunde-out', type: 'straight', label: 'Produkt / Leistung', data: { kind: 'customer' } });
  input.kern.slice(1).forEach((p, i) => edges.push({ id: `e-k${i}`, source: input.kern[i].id, target: p.id, type: 'straight', data: { kind: 'chain', implicit: true } }));
  edges.push({ id: 'e-lenkt', source: 'lane-fuehrung', target: 'lane-kern', type: 'straight', label: 'lenkt · bewertet · verbessert', data: { kind: 'band' } });
  edges.push({ id: 'e-stuetzt', source: 'lane-unterstuetzung', target: 'lane-kern', type: 'straight', label: 'stellt Ressourcen bereit', data: { kind: 'band' } });
  edges.push({ id: 'e-feedback', source: 'kunde-out', target: 'lane-fuehrung', type: 'smoothstep', label: 'Rückmeldung · Zufriedenheit', data: { kind: 'feedback' } });
  return { nodes, edges, width, height };
}

/** Landkarte direkt aus dem App-Zustand (mit Nummern, Verantwortlichen und optional Kennzahlen) */
export function mapGraph(s: AppState, o: { addTiles?: boolean; badges?: boolean } = {}): Graph {
  const today = todayISO();
  return layoutMap({ fuehrung: procsOfType(s, 'fuehrung'), kern: procsOfType(s, 'kern'), unterstuetzung: procsOfType(s, 'unterstuetzung') }, {
    nr: (p) => procNr(s, p), owner: (p) => ownerLabel(s, p), addTiles: o.addTiles,
    extra: o.badges ? (p) => { const l = processLinks(s, p, today); return { ampel: procAmpel(l), badges: { defects30: l.defects30, docs: l.docs.length + l.karten.length, overdue: l.overdueMeasures, assetsRed: l.assetsRed } }; } : undefined,
  });
}

// ---------- Organigramm (Baum, oben → unten) ----------
export interface OrgNodeData extends Record<string, unknown> { roleId: string; title: string; holder: string; deputy: string; unit: string; unitIdx: number; staff: boolean; procs: number; vacant: boolean }
export const ORG = { w: 212, h: 78, hGap: 26, vGap: 58, stackIndent: 26, stackGap: 12, staffGap: 30, pad: 24 } as const;
/** Ab so vielen direkten Unterstellten ohne eigene Unterstellte werden sie untereinander gestapelt (spart Breite, wie in gedruckten Organigrammen) */
export const STACK_FROM = 4;

/**
 * Baum-Layout: Eltern mittig über den Kindern; Stabsstellen seitlich zwischen Eltern- und Kind-Ebene;
 * viele Blatt-Rollen werden als Liste gestapelt. Kanten als Winkel (step) mit vorberechneten Punkten in data.points.
 */
export function layoutOrg(roles: OrgRole[], units: OrgUnit[], procCount: (roleId: string) => number = () => 0): Graph {
  const { w, h, hGap, vGap, stackIndent, stackGap, staffGap, pad } = ORG;
  const act = roles.filter((r) => r.active);
  const ids = new Set(act.map((r) => r.id));
  const unitIdx = new Map(units.map((u, i) => [u.id, i]));
  const kids = new Map<string, OrgRole[]>();
  const roots: OrgRole[] = [];
  // Schutz vor Zyklen (A berichtet an B, B an A): ein Knoten, dessen Kette sich schließt, wird Wurzel
  const cyc = (r: OrgRole) => { const seen = new Set<string>(); let c: OrgRole | undefined = r; while (c?.reportsTo && ids.has(c.reportsTo)) { if (seen.has(c.id)) return true; seen.add(c.id); c = act.find((x) => x.id === c!.reportsTo); } return false; };
  for (const r of act) {
    if (r.reportsTo && ids.has(r.reportsTo) && r.reportsTo !== r.id && !cyc(r)) { const l = kids.get(r.reportsTo) ?? []; l.push(r); kids.set(r.reportsTo, l); } else roots.push(r);
  }
  const sortR = (a: OrgRole, b: OrgRole) => Number(a.staff) - Number(b.staff) || (unitIdx.get(a.unitId ?? '') ?? 99) - (unitIdx.get(b.unitId ?? '') ?? 99) || a.title.localeCompare(b.title, 'de');
  kids.forEach((l) => l.sort(sortR));
  roots.sort(sortR);
  const line = (r: OrgRole) => kids.get(r.id)?.filter((k) => !k.staff) ?? [];
  const staffOf = (r: OrgRole) => kids.get(r.id)?.filter((k) => k.staff) ?? [];
  const isStack = (r: OrgRole) => { const l = line(r); return l.length >= STACK_FROM && l.every((k) => !kids.get(k.id)?.length); };
  const staffBlock = (r: OrgRole) => (staffOf(r).length ? h + staffGap : 0);
  const sizeMemo = new Map<string, number>();
  const size = (r: OrgRole): number => {
    if (sizeMemo.has(r.id)) return sizeMemo.get(r.id)!;
    const l = line(r);
    const st = staffOf(r).length;
    const staffW = st ? w / 2 + 24 + st * w + (st - 1) * hGap : 0;
    let cw = isStack(r) ? stackIndent + w : l.reduce((a, k) => a + size(k), 0) + Math.max(0, l.length - 1) * hGap;
    cw = Math.max(w, cw, staffW * 2 - w);
    sizeMemo.set(r.id, cw);
    return cw;
  };
  const nodes: RFNode[] = [];
  const edges: RFEdge[] = [];
  const pos = new Map<string, { x: number; y: number }>();
  const data = (r: OrgRole): OrgNodeData => {
    const u = units.find((x) => x.id === r.unitId);
    return { roleId: r.id, title: r.title, holder: r.holder.trim(), deputy: r.deputy.trim(), unit: u ? u.short || u.name : '', unitIdx: unitIdx.get(r.unitId ?? '') ?? -1, staff: r.staff, procs: procCount(r.id), vacant: !r.holder.trim() };
  };
  const place = (r: OrgRole, left: number, y: number) => {
    const sw = size(r);
    const cx = left + sw / 2;
    const x = cx - w / 2;
    pos.set(r.id, { x, y });
    nodes.push({ id: r.id, type: 'role', position: { x, y }, width: w, height: h, data: data(r), draggable: false, selectable: true });
    // Stabsstellen rechts neben dem Stamm, zwischen den Ebenen
    const st = staffOf(r);
    const sy = y + h + staffGap / 2 + 4;
    st.forEach((k, i) => {
      const kx = cx + 24 + i * (w + hGap);
      pos.set(k.id, { x: kx, y: sy });
      nodes.push({ id: k.id, type: 'role', position: { x: kx, y: sy }, width: w, height: h, data: data(k), draggable: false, selectable: true });
      edges.push({ id: `o-${r.id}-${k.id}`, source: r.id, target: k.id, type: 'step', data: { staff: true, points: [[cx, y + h], [cx, sy + h / 2], [kx, sy + h / 2]] } });
      // Unterstellte einer Stabsstelle (selten) werden nicht weiter aufgefächert, nur gelistet
      (kids.get(k.id) ?? []).forEach((g, j) => {
        const gy = sy + h + stackGap + j * (h + stackGap), gx = kx + stackIndent;
        pos.set(g.id, { x: gx, y: gy });
        nodes.push({ id: g.id, type: 'role', position: { x: gx, y: gy }, width: w, height: h, data: data(g), draggable: false, selectable: true });
        edges.push({ id: `o-${k.id}-${g.id}`, source: k.id, target: g.id, type: 'step', data: { points: [[kx + 12, sy + h], [kx + 12, gy + h / 2], [gx, gy + h / 2]] } });
      });
    });
    const l = line(r);
    if (!l.length) return;
    const cy = y + h + vGap + staffBlock(r) + (st.some((k) => kids.get(k.id)?.length) ? Math.max(...st.map((k) => (kids.get(k.id)?.length ?? 0))) * (h + stackGap) : 0);
    if (isStack(r)) {
      const sx = cx - w / 2 + stackIndent;
      const trunk = cx - w / 2 + 12;
      l.forEach((k, i) => {
        const ky = cy + i * (h + stackGap);
        pos.set(k.id, { x: sx, y: ky });
        nodes.push({ id: k.id, type: 'role', position: { x: sx, y: ky }, width: w, height: h, data: data(k), draggable: false, selectable: true });
        edges.push({ id: `o-${r.id}-${k.id}`, source: r.id, target: k.id, type: 'step', data: { points: [[trunk, y + h], [trunk, ky + h / 2], [sx, ky + h / 2]] } });
      });
      return;
    }
    const total = l.reduce((a, k) => a + size(k), 0) + (l.length - 1) * hGap;
    let lx = cx - total / 2;
    const mid = cy - vGap / 2;
    for (const k of l) {
      const kw = size(k);
      place(k, lx, cy);
      const kc = lx + kw / 2;
      edges.push({ id: `o-${r.id}-${k.id}`, source: r.id, target: k.id, type: 'step', data: { points: [[cx, y + h], [cx, mid], [kc, mid], [kc, cy]] } });
      lx += kw + hGap;
    }
  };
  let left = pad;
  for (const r of roots) { place(r, left, pad); left += size(r) + hGap * 2; }
  const maxX = Math.max(left - hGap * 2 + pad, ...nodes.map((n) => n.position.x + n.width + pad), 320);
  const maxY = Math.max(...nodes.map((n) => n.position.y + n.height + pad), 160);
  return { nodes, edges, width: maxX, height: maxY };
}
export const orgGraph = (s: AppState) => layoutOrg(activeRoles(s), activeUnits(s), (id) => processesOfRole(s, id).length);

// =====================================================================================================
// Freigabe (eingefrorener Stand) und Prüfungen
// =====================================================================================================
/** Prüfsumme über alles, was die Struktur ausmacht (ohne Zeitstempel) – ändert sich bei jeder fachlichen Änderung */
export function structureHash(s: AppState): string {
  const p = activeProcs(s).map((x) => [x.id, x.name, x.type, x.order, x.ownerRoleId, x.purpose, x.input, x.output, x.kpi]).sort();
  const r = activeRoles(s).map((x) => [x.id, x.title, x.unitId, x.reportsTo, x.holder, x.deputy, x.staff]).sort();
  const u = activeUnits(s).map((x) => [x.id, x.name, x.short, x.parentId]).sort();
  return sha256(JSON.stringify({ p, r, u }));
}
/** Aktuelle Prüfsumme: mit Supabase die des Servers (map_structure_hash), sonst die des Browsers */
export const currentStructureHash = (s: AppState): string => s.mapServer?.hash ?? structureHash(s);
export type MapState = 'keine' | 'geaendert' | 'aktuell';
export function mapState(s: AppState): { state: MapState; last?: NonNullable<AppState['mapReleases']>[number] } {
  const rel = [...(s.mapReleases ?? [])].sort((a, b) => b.version - a.version)[0];
  if (!rel) return { state: 'keine' };
  if (s.mapServer) return { state: s.mapServer.state === 'keine' ? 'geaendert' : s.mapServer.state, last: rel };
  return { state: rel.hash === structureHash(s) ? 'aktuell' : 'geaendert', last: rel };
}

export interface MapHint { id: string; level: 'kritisch' | 'warnung' | 'hinweis'; title: string; text: string; procId?: string; roleId?: string; /** Vorschlag zum Übernehmen: neuer Prozess */ add?: { name: string; type: MapProcType; purpose: string } }
/** Was eine Zertifizierungsstelle typischerweise in der Prozesslandschaft sucht – Stichworte, Vorschlag falls nichts passt */
const ISO_TOPICS: { key: string; re: RegExp; clause: string; add: { name: string; type: MapProcType; purpose: string } }[] = [
  { key: 'mgmt', re: /strateg|managementbewert|unternehmensf|führung|planung/i, clause: '5 / 9.3', add: { name: 'Strategie & Managementbewertung', type: 'fuehrung', purpose: 'Ziele festlegen, Kontext und Risiken bewerten, Managementbewertung durchführen' } },
  { key: 'audit', re: /audit|verbesser|korrektur|kvp/i, clause: '9.2 / 10', add: { name: 'Interne Audits & Verbesserung', type: 'fuehrung', purpose: 'Interne Audits planen und durchführen, Korrekturmaßnahmen verfolgen' } },
  { key: 'kunde', re: /vertrieb|auftrag|angebot|kunde|anfrage|aufnahme|anmeldung|beratung/i, clause: '8.2', add: { name: 'Vertrieb & Auftragsklärung', type: 'kern', purpose: 'Anforderungen klären, Angebot und Auftrag bestätigen' } },
  { key: 'einkauf', re: /einkauf|beschaff|lieferant|wareneingang/i, clause: '8.4', add: { name: 'Einkauf & Lieferantenmanagement', type: 'unterstuetzung', purpose: 'Lieferanten auswählen, bewerten und Material beschaffen' } },
  { key: 'personal', re: /personal|kompetenz|schulung|mitarbeiter|qualifikation/i, clause: '7.1.2 / 7.2', add: { name: 'Personal & Qualifikation', type: 'unterstuetzung', purpose: 'Personal einstellen, einarbeiten und schulen' } },
  { key: 'infra', re: /instandhalt|wartung|infrastruktur|anlage|prüfmittel|it\b|technik/i, clause: '7.1.3 / 7.1.5', add: { name: 'Instandhaltung & Prüfmittel', type: 'unterstuetzung', purpose: 'Anlagen und Prüfmittel betriebsbereit und geprüft halten' } },
  { key: 'doku', re: /dokument|lenkung|steuerung|information|wissen/i, clause: '7.5', add: { name: 'Steuerung dokumentierter Information', type: 'unterstuetzung', purpose: 'Dokumente erstellen, freigeben, verteilen und archivieren' } },
  { key: 'rekl', re: /reklamation|beschwerde|fehler|nichtkonform/i, clause: '8.7 / 10.2', add: { name: 'Reklamations- & Fehlermanagement', type: 'fuehrung', purpose: 'Fehler und Reklamationen erfassen, Ursachen abstellen' } },
];
export function mapHints(s: AppState): MapHint[] {
  const out: MapHint[] = [];
  const procs = activeProcs(s);
  const roles = activeRoles(s);
  if (!procs.length) { out.push({ id: 'leer', level: 'kritisch', title: 'Noch keine Prozesslandkarte', text: 'Beschreibe dein Unternehmen im KI-Vorlagen-Generator – die App schlägt eine fertige Landkarte vor.' }); return out; }
  for (const t of TYPE_ORDER) if (!procs.some((p) => p.type === t)) out.push({ id: 'lane-' + t, level: 'kritisch', title: `${TYPE_LABEL[t]} fehlen`, text: 'Eine ISO-9001-Landkarte zeigt Führung, Wertschöpfung und Unterstützung.' });
  procs.filter((p) => !roleOf(s, p.ownerRoleId)?.active).forEach((p) => out.push({ id: 'own-' + p.id, level: 'kritisch', title: `Ohne Prozessverantwortung: ${procNr(s, p)} ${p.name}`, text: 'ISO 9001, 5.3: Für jeden Prozess muss feststehen, wer verantwortlich ist.', procId: p.id }));
  // Viele gleichartige Lücken (z. B. direkt nach einer KI-Vorlage) als ein Sammelhinweis – sonst geht Wichtiges unter
  const vacProcs = procs.filter((p) => { const r = roleOf(s, p.ownerRoleId); return r?.active && !r.holder.trim(); });
  if (vacProcs.length > 3) out.push({ id: 'vac-all', level: 'warnung', title: `${vacProcs.length} Prozesse mit unbesetzter Verantwortung`, text: `Im Organigramm Stelleninhaber eintragen: ${[...new Set(vacProcs.map((p) => roleOf(s, p.ownerRoleId)!.title))].join(', ')}.`, roleId: vacProcs[0].ownerRoleId ?? undefined });
  else vacProcs.forEach((p) => out.push({ id: 'vac-' + p.id, level: 'warnung', title: `Verantwortliche Rolle unbesetzt: ${p.name}`, text: `„${roleOf(s, p.ownerRoleId)!.title}“ hat keinen Stelleninhaber.`, procId: p.id }));
  // Personen mit sehr vielen Prozessen
  const load = new Map<string, number>();
  procs.forEach((p) => { const r = roleOf(s, p.ownerRoleId); if (r?.holder.trim()) load.set(personKey(r.holder), (load.get(personKey(r.holder)) ?? 0) + 1); });
  load.forEach((n, k) => { if (n >= 4) { const name = roles.find((r) => personKey(r.holder) === k)?.holder ?? k; out.push({ id: 'load-' + k, level: 'hinweis', title: `${name} verantwortet ${n} Prozesse`, text: 'Vertretung und Auslastung prüfen – oder Verantwortung auf weitere Rollen verteilen.' }); } });
  const vacRoles = roles.filter((r) => !r.holder.trim());
  if (vacRoles.length > 3) out.push({ id: 'role-all', level: 'hinweis', title: `${vacRoles.length} Stellen unbesetzt`, text: `${vacRoles.slice(0, 6).map((r) => r.title).join(', ')}${vacRoles.length > 6 ? ' …' : ''} – Inhaber eintragen oder Rollen auflösen.`, roleId: vacRoles[0].id });
  else vacRoles.forEach((r) => out.push({ id: 'role-' + r.id, level: 'hinweis', title: `Stelle unbesetzt: ${r.title}`, text: 'Inhaber eintragen oder die Rolle deaktivieren.', roleId: r.id }));
  roles.filter((r) => r.holder.trim() && !r.deputy.trim() && processesOfRole(s, r.id).length > 0).slice(0, 3).forEach((r) => out.push({ id: 'dep-' + r.id, level: 'hinweis', title: `Keine Vertretung: ${r.title}`, text: 'Wer übernimmt die Prozessverantwortung bei Abwesenheit?', roleId: r.id }));
  // ISO-Themen, die in keinem Prozess vorkommen
  const text = procs.map((p) => `${p.name} ${p.purpose}`).join(' | ');
  ISO_TOPICS.filter((t) => !t.re.test(text)).forEach((t) => out.push({ id: 'iso-' + t.key, level: 'warnung', title: `Nicht abgebildet: ${t.add.name} (ISO ${t.clause})`, text: 'Kein Prozess deckt dieses Thema ab. Vorschlag übernehmen oder einem bestehenden Prozess zuordnen (Zweck ergänzen).', add: t.add }));
  // Prozesse ohne Prozessbeschreibung
  procs.filter((p) => p.type === 'kern' && !(s.dokumente ?? []).some((d) => d.mode !== 'pruefkarte' && docMatches(p, d))).slice(0, 4).forEach((p) => out.push({ id: 'doc-' + p.id, level: 'hinweis', title: `Keine Prozessbeschreibung: ${p.name}`, text: 'Im Prozess- & SOP-Generator eine VA anlegen und hier verknüpfen.', procId: p.id }));
  const st = mapState(s);
  if (st.state === 'keine') out.push({ id: 'rel-none', level: 'warnung', title: 'Landkarte noch nicht freigegeben', text: 'Die QM-Leitung gibt den Stand frei – dann gilt er als gelenkte Information (ISO 9001, 7.5).' });
  else if (st.last && Date.now() - new Date(st.last.at).getTime() > 365 * 864e5) out.push({ id: 'rel-old', level: 'hinweis', title: 'Freigabe älter als 12 Monate', text: 'Landkarte in der Managementbewertung überprüfen und neu freigeben.' });
  const rank = { kritisch: 0, warnung: 1, hinweis: 2 } as const;
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

// =====================================================================================================
// KI-Vorlagen-Generator: Unternehmensbeschreibung → Struktur (JSON). Regelbasiert; eine angebundene KI liefert dasselbe Format.
// =====================================================================================================
export interface TplUnit { key: string; name: string; short: string; parent: string | null }
export interface TplRole { key: string; title: string; unit: string | null; reportsTo: string | null; staff?: boolean }
export interface TplProc { name: string; type: MapProcType; owner: string | null; purpose: string; input: string; output: string; kpi: string }
export interface MapTemplate { industry: string; size: 'klein' | 'mittel' | 'gross'; employees: number | null; units: TplUnit[]; roles: TplRole[]; processes: TplProc[]; notes: string[] }

type Ind = { key: string; label: string; re: RegExp; sales?: [string, string, string]; kern: [string, string, string, string, string][]; extraUnits?: [string, string][]; prodUnit: [string, string]; prodLead: string };
// [Name, Zweck, Input, Output, Kennzahl]
const P = (name: string, purpose: string, input: string, output: string, kpi: string): [string, string, string, string, string] => [name, purpose, input, output, kpi];
const INDUSTRIES: Ind[] = [
  { key: 'fertigung', label: 'Produktion / Fertigung', re: /metall|fertig|produktion|maschinenbau|kunststoff|stanz|blech|elektronik|möbel|holzverarbeitung|industrie|herstell/i, prodUnit: ['Produktion', 'PR'], prodLead: 'Leitung Produktion',
    kern: [P('Vertrieb & Auftragsabwicklung', 'Anfrage klären, Angebot erstellen, Auftrag bestätigen', 'Kundenanfrage', 'Auftragsbestätigung', 'Termintreue Angebot'), P('Entwicklung & Konstruktion', 'Produkt und Zeichnung nach Kundenanforderung festlegen', 'Lastenheft / Auftrag', 'Freigegebene Zeichnung, Stückliste', 'Änderungen nach Freigabe'), P('Arbeitsvorbereitung & Planung', 'Fertigung terminieren, Material und Kapazität planen', 'Auftrag, Stückliste', 'Fertigungsauftrag', 'Planerfüllung'), P('Fertigung', 'Teile nach Prüfplan herstellen', 'Fertigungsauftrag, Material', 'Geprüfte Teile', 'Ausschussquote (ppm)'), P('Montage & Endkontrolle', 'Montieren, prüfen, freigeben', 'Teile, Montageanleitung', 'Geprüftes Produkt', 'Fehler je 100 Einheiten'), P('Versand & Logistik', 'Verpacken, versenden, liefern', 'Freigegebenes Produkt', 'Lieferung beim Kunden', 'Liefertreue')] },
  { key: 'bau', label: 'Handwerk / Bau', re: /bau|handwerk|elektro|installat|tischler|maler|dach|sanitär|heizung|zimmer/i, prodUnit: ['Ausführung', 'AU'], prodLead: 'Bauleitung',
    kern: [P('Anfrage & Angebot', 'Bedarf vor Ort aufnehmen, Angebot kalkulieren', 'Kundenanfrage', 'Angebot', 'Angebotsquote'), P('Auftrag & Arbeitsplanung', 'Auftrag bestätigen, Termine und Material planen', 'Auftrag', 'Bauzeitplan', 'Termintreue'), P('Ausführung auf der Baustelle', 'Leistung nach Plan und Norm ausführen', 'Bauzeitplan, Material', 'Fertige Leistung', 'Nacharbeiten je Auftrag'), P('Abnahme & Übergabe', 'Leistung prüfen, dokumentieren, übergeben', 'Fertige Leistung', 'Abnahmeprotokoll', 'Mängel bei Abnahme'), P('Abrechnung & Gewährleistung', 'Rechnung stellen, Gewährleistung abwickeln', 'Abnahmeprotokoll', 'Rechnung / erledigte Gewährleistung', 'Gewährleistungsfälle')] },
  { key: 'lebensmittel', label: 'Lebensmittel', re: /lebensmittel|bäcker|fleisch|getränk|molkerei|konditor|gastronom|küche|catering/i, prodUnit: ['Produktion', 'PR'], prodLead: 'Leitung Produktion',
    kern: [P('Kundenauftrag & Rezeptur', 'Bestellung annehmen, Rezeptur und Kennzeichnung festlegen', 'Bestellung', 'Produktionsauftrag', 'Liefertreue'), P('Warenannahme & Lagerung', 'Rohware prüfen (Temperatur, MHD), richtig lagern', 'Lieferung', 'Freigegebene Rohware', 'Reklamationen an Lieferanten'), P('Herstellung (HACCP)', 'Herstellen mit Überwachung der kritischen Kontrollpunkte', 'Rohware, Rezeptur', 'Fertigware', 'CCP-Abweichungen'), P('Verpackung & Kennzeichnung', 'Verpacken, etikettieren, Allergene prüfen', 'Fertigware', 'Verkaufsfertige Ware', 'Kennzeichnungsfehler'), P('Auslieferung & Kühlkette', 'Kommissionieren, liefern, Kühlkette sichern', 'Verkaufsfertige Ware', 'Lieferung', 'Temperaturabweichungen')] },
  { key: 'it', label: 'IT / Software', re: /software|\bit\b|it-|agentur|saas|programm|digital|web|app-entwicklung/i, prodUnit: ['Entwicklung', 'EN'], prodLead: 'Leitung Entwicklung',
    kern: [P('Anforderungsaufnahme & Angebot', 'Anforderungen klären, Aufwand schätzen, anbieten', 'Kundenanfrage', 'Angebot / Lastenheft', 'Angebotsquote'), P('Konzeption & Planung', 'Lösung entwerfen, Sprints planen', 'Lastenheft', 'Pflichtenheft, Backlog', 'Planabweichung'), P('Entwicklung & Test', 'Umsetzen, Code-Review, automatisiert testen', 'Backlog', 'Getestete Version', 'Fehler nach Auslieferung'), P('Auslieferung & Inbetriebnahme', 'Bereitstellen, schulen, abnehmen lassen', 'Getestete Version', 'Abnahme', 'Rollbacks'), P('Betrieb & Support', 'Störungen und Anfragen bearbeiten', 'Ticket', 'Gelöstes Ticket', 'Lösungszeit')] },
  { key: 'handel', label: 'Handel / Logistik', re: /handel|shop|e-commerce|großhandel|vertrieb von|logistik|spedition|lager/i, prodUnit: ['Lager & Logistik', 'LO'], prodLead: 'Leitung Lager & Logistik',
    kern: [P('Sortiment & Einkauf', 'Sortiment planen, Ware disponieren', 'Absatzplanung', 'Bestellung', 'Verfügbarkeit'), P('Wareneingang & Lagerung', 'Ware prüfen, einlagern, Bestand führen', 'Lieferung', 'Lagerbestand', 'Inventurdifferenz'), P('Verkauf & Auftragsannahme', 'Beraten, Auftrag annehmen', 'Kundenanfrage', 'Auftrag', 'Auftragsquote'), P('Kommissionierung & Versand', 'Kommissionieren, verpacken, versenden', 'Auftrag', 'Lieferung', 'Fehlversand'), P('Retouren & Kundenservice', 'Retouren und Anfragen bearbeiten', 'Retoure / Anfrage', 'Gutschrift / Lösung', 'Retourenquote')] },
  { key: 'bildung', label: 'Bildung / Pädagogik', re: /kita|kindergarten|hort|pädagog|schule|freizeit|bildung|jugend|betreuung|nachmittagsbetreuung|träger/i, prodUnit: ['Pädagogik', 'PÄ'], prodLead: 'Pädagogische Leitung', sales: ['Verwaltung & Elternservice', 'VW', 'Leitung Verwaltung'],
    kern: [P('Anmeldung & Aufnahme', 'Platz vergeben, Vertrag schließen, Eingewöhnung planen', 'Anmeldung', 'Betreuungsvertrag', 'Wartezeit'), P('Pädagogische Planung', 'Angebote und Projekte nach Konzept planen', 'Pädagogisches Konzept', 'Wochen-/Jahresplan', 'Umsetzung der Planung'), P('Betreuung & Bildungsarbeit', 'Kinder betreuen, fördern, beobachten', 'Plan, Gruppe', 'Dokumentierte Entwicklung', 'Elternzufriedenheit'), P('Elternarbeit & Kommunikation', 'Gespräche, Informationen, Beschwerden', 'Anliegen der Eltern', 'Vereinbarung / Lösung', 'Beschwerden'), P('Austritt & Übergang', 'Übergang Schule bzw. Austritt begleiten', 'Kündigung / Schuleintritt', 'Abschluss', 'Übergänge mit Gespräch')] },
  { key: 'gesundheit', label: 'Gesundheit / Pflege', re: /pflege|arzt|praxis|klinik|labor|medizin|therapie|apotheke|ordination/i, prodUnit: ['Versorgung', 'VE'], prodLead: 'Leitung Versorgung', sales: ['Empfang & Verwaltung', 'EV', 'Leitung Empfang & Verwaltung'],
    kern: [P('Terminvergabe & Aufnahme', 'Termin vergeben, Daten aufnehmen, Einwilligung einholen', 'Anfrage', 'Aufnahme', 'Wartezeit auf Termin'), P('Anamnese & Diagnostik', 'Befund erheben, Untersuchungen veranlassen', 'Aufnahme', 'Befund', 'Wiederholungsuntersuchungen'), P('Behandlung & Pflege', 'Behandeln bzw. pflegen nach Plan', 'Befund, Plan', 'Durchgeführte Behandlung', 'Komplikationen'), P('Dokumentation & Abrechnung', 'Leistung dokumentieren und abrechnen', 'Behandlung', 'Dokumentation, Abrechnung', 'Korrekturen'), P('Entlassung & Nachsorge', 'Entlassen, Nachsorge organisieren', 'Behandlungsende', 'Entlassbrief', 'Wiederaufnahmen')] },
  { key: 'dienstleistung', label: 'Dienstleistung', re: /dienstleist|beratung|reinigung|ingenieur|büro|service|planung|kanzlei|versicherung|reise|hotel/i, prodUnit: ['Leistungserbringung', 'LE'], prodLead: 'Leitung Leistungserbringung',
    kern: [P('Anfrage & Angebot', 'Bedarf klären, Angebot erstellen', 'Kundenanfrage', 'Angebot', 'Angebotsquote'), P('Auftragsplanung', 'Auftrag bestätigen, Team und Termine planen', 'Auftrag', 'Einsatzplan', 'Termintreue'), P('Leistungserbringung', 'Leistung nach Vereinbarung erbringen', 'Einsatzplan', 'Erbrachte Leistung', 'Nacharbeit'), P('Abnahme & Abrechnung', 'Ergebnis übergeben, abrechnen', 'Erbrachte Leistung', 'Abnahme, Rechnung', 'Reklamationen'), P('Kundenbetreuung', 'Rückmeldungen und Folgeaufträge betreuen', 'Rückmeldung', 'Lösung / Folgeauftrag', 'Kundenzufriedenheit')] },
];

/** Anzahl Mitarbeitende aus Freitext („ca. 45 Mitarbeiter“, „120 MA“, „30 Personen“) */
export function parseEmployees(text: string): number | null {
  const m = text.match(/(\d{1,3}(?:[.\s]?\d{3})*|\d+)\s*(?:\+\s*)?(?:mitarbeiter|mitarbeitende|ma\b|beschäftigte|personen|leute|angestellte|köpfe|fte)/i);
  if (!m) return null;
  const n = parseInt(m[1].replace(/[.\s]/g, ''), 10);
  return Number.isFinite(n) && n > 0 && n < 1e6 ? n : null;
}

/** Regelbasierte Vorlage: Branche erkennen, Größe bestimmen, 3 Führungs-, 4–6 Kern-, 3–4 Unterstützungsprozesse + Organigramm */
export function templateFor(text: string): MapTemplate {
  const ind = INDUSTRIES.find((i) => i.re.test(text)) ?? INDUSTRIES[INDUSTRIES.length - 1];
  const n = parseEmployees(text);
  const size: MapTemplate['size'] = n === null ? 'mittel' : n < 20 ? 'klein' : n <= 250 ? 'mittel' : 'gross';
  const notes: string[] = [`Branche erkannt: ${ind.label}${INDUSTRIES.some((i) => i.re.test(text)) ? '' : ' (keine eindeutigen Stichworte – allgemeine Vorlage)'}.`, n ? `Größe: ${n} Mitarbeitende (${size}).` : 'Größe nicht angegeben – Vorlage für einen mittleren Betrieb.'];
  const units: TplUnit[] = [{ key: 'gf', name: 'Geschäftsführung', short: 'GF', parent: null }];
  const roles: TplRole[] = [{ key: 'gf', title: 'Geschäftsführung', unit: 'gf', reportsTo: null }];
  roles.push({ key: 'qmb', title: size === 'klein' ? 'QM-Beauftragte/r' : 'Leitung Qualitätsmanagement', unit: 'qm', reportsTo: 'gf', staff: true });
  units.push({ key: 'qm', name: 'Qualitätsmanagement', short: 'QM', parent: 'gf' });
  const prod = { key: 'prod', name: ind.prodUnit[0], short: ind.prodUnit[1], parent: 'gf' };
  const big = size === 'gross';
  if (size === 'klein') {
    units.push(prod, { key: 'vw', name: 'Verwaltung', short: 'VW', parent: 'gf' });
    roles.push({ key: 'prod', title: ind.prodLead, unit: 'prod', reportsTo: 'gf' }, { key: 'vw', title: 'Büro & Verwaltung', unit: 'vw', reportsTo: 'gf' }, { key: 'team', title: 'Mitarbeitende ' + ind.prodUnit[0], unit: 'prod', reportsTo: 'prod' });
  } else {
    units.push({ key: 'vt', name: ind.sales?.[0] ?? 'Vertrieb', short: ind.sales?.[1] ?? 'VT', parent: 'gf' }, prod, { key: 'ek', name: 'Einkauf', short: 'EK', parent: 'gf' }, { key: 'hr', name: 'Personal', short: 'HR', parent: 'gf' }, { key: 'te', name: ind.key === 'it' ? 'IT-Betrieb' : 'Technik & Instandhaltung', short: 'TE', parent: 'gf' });
    if (big) units.push({ key: 'kfm', name: 'Kaufmännischer Bereich', short: 'KB', parent: 'gf' }, { key: 'tech', name: 'Technischer Bereich', short: 'TB', parent: 'gf' });
    const top = (u: 'kfm' | 'tech') => (big ? u : 'gf');
    if (big) roles.push({ key: 'kfm', title: 'Bereichsleitung Kaufmännisch', unit: 'kfm', reportsTo: 'gf' }, { key: 'tech', title: 'Bereichsleitung Technik', unit: 'tech', reportsTo: 'gf' });
    roles.push(
      { key: 'vt', title: ind.sales?.[2] ?? 'Leitung Vertrieb', unit: 'vt', reportsTo: top('kfm') },
      { key: 'prod', title: ind.prodLead, unit: 'prod', reportsTo: top('tech') },
      { key: 'ek', title: 'Leitung Einkauf', unit: 'ek', reportsTo: top('kfm') },
      { key: 'hr', title: 'Personalleitung', unit: 'hr', reportsTo: top('kfm') },
      { key: 'te', title: ind.key === 'it' ? 'Leitung IT-Betrieb' : 'Leitung Technik & Instandhaltung', unit: 'te', reportsTo: top('tech') },
      { key: 'qs', title: ind.key === 'it' ? 'Qualitätssicherung / Test' : 'Qualitätssicherung', unit: 'qm', reportsTo: 'qmb' },
    );
    if (ind.key === 'fertigung') {
      units.push({ key: 'av', name: 'Arbeitsvorbereitung', short: 'AV', parent: big ? 'tech' : 'prod' }, { key: 'lo', name: 'Logistik', short: 'LO', parent: big ? 'tech' : 'prod' });
      roles.push({ key: 'ko', title: 'Leitung Konstruktion', unit: 'prod', reportsTo: top('tech') }, { key: 'av', title: 'Arbeitsvorbereitung', unit: 'av', reportsTo: 'prod' }, { key: 'lo', title: 'Leitung Logistik', unit: 'lo', reportsTo: 'prod' });
      for (const t of ['Zuschnitt', 'Montage', 'Endkontrolle']) roles.push({ key: 'm-' + t, title: 'Teamleitung ' + t, unit: 'prod', reportsTo: 'prod' });
    } else roles.push({ key: 'tl', title: 'Teamleitung ' + ind.prodUnit[0], unit: 'prod', reportsTo: 'prod' });
  }
  // Prozess-Verantwortung nach Stichwort der Rolle
  const has = (k: string) => roles.some((r) => r.key === k);
  const own = (...keys: string[]) => keys.find(has) ?? 'gf';
  const kernOwner = (name: string, i: number, all: number) => {
    if (/vertrieb|angebot|anfrage|anmeldung|termin|verkauf|sortiment|kundenauftrag/i.test(name)) return own('vt', 'vw', 'gf');
    if (/entwickl|konstruk|konzeption|rezeptur/i.test(name)) return own('ko', 'prod');
    if (/versand|logistik|auslieferung|kommission/i.test(name)) return own('lo', 'prod');
    if (/abrechnung|retour|gewährleist/i.test(name)) return own('vt', 'vw', 'gf');
    if (/arbeitsvorb|planung/i.test(name) && has('av')) return 'av';
    if (/endkontrolle|abnahme/i.test(name) && has('m-Endkontrolle')) return 'm-Endkontrolle';
    return i === all - 1 ? own('lo', 'prod') : own('prod');
  };
  const kernList = size === 'klein' ? ind.kern.slice(0, 4) : ind.kern;
  const processes: TplProc[] = [
    { name: 'Strategie & Managementbewertung', type: 'fuehrung', owner: 'gf', purpose: 'Ziele, Kontext, Risiken und Chancen festlegen; Managementbewertung', input: 'Kennzahlen, Auditergebnisse, Kontext', output: 'Ziele, Entscheidungen, Ressourcen', kpi: 'Zielerreichung' },
    { name: 'Qualitäts- & Risikomanagement', type: 'fuehrung', owner: 'qmb', purpose: 'Managementsystem pflegen, Risiken bewerten, Reklamationen steuern', input: 'Fehler, Reklamationen, Risiken', output: 'Maßnahmen, aktualisierte Vorgaben', kpi: 'Reklamationsquote' },
    { name: 'Interne Audits & Verbesserung', type: 'fuehrung', owner: 'qmb', purpose: 'Audits planen und durchführen, Korrekturmaßnahmen verfolgen (KVP)', input: 'Auditprogramm', output: 'Feststellungen, Maßnahmen', kpi: 'Maßnahmen termingerecht' },
    ...kernList.map(([name, purpose, input, output, kpi], i) => ({ name, type: 'kern' as const, owner: kernOwner(name, i, kernList.length), purpose, input, output, kpi })),
    { name: ind.key === 'handel' ? 'Lieferantenmanagement' : 'Einkauf & Lieferantenmanagement', type: 'unterstuetzung', owner: own('ek', 'vw', 'gf'), purpose: 'Lieferanten auswählen, bewerten, beschaffen', input: 'Bedarf', output: 'Bestellung, bewertete Lieferanten', kpi: 'Lieferantenbewertung' },
    { name: 'Personal & Qualifikation', type: 'unterstuetzung', owner: own('hr', 'vw', 'gf'), purpose: 'Personal einstellen, einarbeiten, schulen', input: 'Personalbedarf', output: 'Qualifizierte Mitarbeitende', kpi: 'Schulungsquote' },
    { name: ind.key === 'it' ? 'IT-Infrastruktur & Sicherheit' : ind.key === 'bildung' || ind.key === 'gesundheit' ? 'Gebäude, Ausstattung & Hygiene' : 'Instandhaltung & Prüfmittel', type: 'unterstuetzung', owner: own('te', 'prod'), purpose: 'Infrastruktur und Prüfmittel betriebsbereit halten', input: 'Wartungsplan, Störung', output: 'Verfügbare Anlagen / Geräte', kpi: 'Verfügbarkeit' },
  ];
  if (size !== 'klein') processes.push({ name: 'Steuerung dokumentierter Information & IT', type: 'unterstuetzung', owner: 'qmb', purpose: 'Dokumente steuern, Daten sichern, Wissen bewahren', input: 'Entwürfe, Änderungen', output: 'Gültige Dokumente', kpi: 'Überfällige Überprüfungen' });
  if (ind.key === 'lebensmittel') notes.push('Hinweis: Für Lebensmittel zusätzlich HACCP-Plan und ggf. IFS/BRC-Anforderungen prüfen.');
  if (ind.key === 'gesundheit') notes.push('Hinweis: Für Medizinprodukte gilt eher ISO 13485 – Prozesse entsprechend erweitern.');
  notes.push('Alle Namen von Rollen sind Platzhalter – Stelleninhaber trägst du nach der Übernahme ein.');
  return { industry: ind.label, size, employees: n, units, roles, processes, notes };
}

/** Antwort einer KI (oder Datei) in eine gültige Vorlage bringen. Unbrauchbares fliegt raus; ohne Kernprozess → null. */
export function checkTemplate(raw: unknown): MapTemplate | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  const str = (v: unknown, max = 80) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];
  const typeOf = (v: unknown): MapProcType | null => { const t = str(v).toLowerCase(); return /führ|fuehr|manage|leit/.test(t) ? 'fuehrung' : /kern|wert|haupt|core/.test(t) ? 'kern' : /unterst|support|stütz/.test(t) ? 'unterstuetzung' : null; };
  const units = arr(o.units ?? o.abteilungen).map((u, i) => ({ key: str(u.key ?? u.id, 30) || `u${i}`, name: str(u.name), short: str(u.short ?? u.kuerzel, 6) || str(u.name).slice(0, 2).toUpperCase(), parent: str(u.parent ?? u.parentKey, 30) || null })).filter((u) => u.name.length >= 2).slice(0, 30);
  const uKeys = new Set(units.map((u) => u.key));
  units.forEach((u) => { if (u.parent && !uKeys.has(u.parent)) u.parent = null; });
  const roles = arr(o.roles ?? o.rollen).map((r, i) => ({ key: str(r.key ?? r.id, 30) || `r${i}`, title: str(r.title ?? r.titel ?? r.name), unit: str(r.unit ?? r.abteilung, 30) || null, reportsTo: str(r.reportsTo ?? r.vorgesetzt, 30) || null, staff: r.staff === true || r.stab === true })).filter((r) => r.title.length >= 2).slice(0, 60);
  const rKeys = new Set(roles.map((r) => r.key));
  roles.forEach((r) => { if (r.unit && !uKeys.has(r.unit)) r.unit = null; if (r.reportsTo && (!rKeys.has(r.reportsTo) || r.reportsTo === r.key)) r.reportsTo = null; });
  const processes = arr(o.processes ?? o.prozesse).map((p) => ({ name: str(p.name, 70), type: typeOf(p.type ?? p.art), owner: str(p.owner ?? p.verantwortlich, 30) || null, purpose: str(p.purpose ?? p.zweck, 200), input: str(p.input, 120), output: str(p.output, 120), kpi: str(p.kpi ?? p.kennzahl, 80) }))
    .filter((p): p is TplProc => p.name.length >= 3 && p.type !== null).slice(0, 24);
  processes.forEach((p) => { if (p.owner && !rKeys.has(p.owner)) p.owner = roles.find((r) => r.title.toLowerCase() === p.owner!.toLowerCase())?.key ?? null; });
  // doppelte Namen raus
  const seen = new Set<string>();
  const uniq = processes.filter((p) => { const k = p.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  if (!uniq.some((p) => p.type === 'kern')) return null;
  const size = o.size === 'klein' || o.size === 'gross' ? o.size : 'mittel';
  return { industry: str(o.industry ?? o.branche) || 'KI-Vorschlag', size, employees: typeof o.employees === 'number' ? o.employees : null, units, roles, processes: uniq, notes: arr(o.notes).map((n) => str(n, 200)).filter(Boolean) };
}

/** Vorschau einer Vorlage ohne Speichern: dieselbe Landkarte wie im Echtbetrieb */
export function templateGraph(t: MapTemplate): Graph {
  const fake = (p: TplProc, i: number): MapProcess => ({ id: `tpl-${i}`, name: p.name, type: p.type, order: i, ownerRoleId: p.owner, purpose: p.purpose, input: p.input, output: p.output, kpi: p.kpi, docIds: [], locations: [], teams: [], auditAreas: [], active: true, createdAt: '', createdBy: '' });
  const all = t.processes.map(fake);
  const by = (ty: MapProcType) => all.filter((p) => p.type === ty);
  return layoutMap({ fuehrung: by('fuehrung'), kern: by('kern'), unterstuetzung: by('unterstuetzung') }, {
    nr: (p) => `${TYPE_PREFIX[p.type]}${by(p.type).indexOf(p) + 1}`,
    owner: (p) => ({ role: t.roles.find((r) => r.key === p.ownerRoleId)?.title ?? 'Verantwortung fehlt', holder: 'KI-Vorschlag' }),
  });
}
