// Prozesslandkarte & Organigramm – Aktionen. Jede Änderung mit Audit-Trail; Löschen gibt es nicht (deaktivieren, Historie bleibt).
import type { MapProcess, MapProcType, MapRelease, OrgRole, OrgUnit } from '../types';
import { TYPE_SHORT, activeProcs, activeRoles, activeUnits, mapHints, procsOfType, structureHash, type MapTemplate } from './mapLogic';
import { commit, getState } from './store';
import { me } from './pruefStore';
import { permsFor } from './perm';
import { clip, uid } from './util';
import { toast } from './toast';

const now = () => new Date().toISOString();
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const perm = () => { const s = getState(); return permsFor(s.role, s.userLevel); };
const deny = (txt = 'Das dürfen Bearbeiter und QM-Leitung.') => { toast(txt, 'warn'); return false as const; };
const log = (id: string, ref: string, text: string) => ({ entityType: 'struktur' as const, entityId: id, ref, text });
const roleTitle = (id: string | null) => (id ? (getState().orgRoles ?? []).find((r) => r.id === id)?.title ?? id : '');
const unitName = (id: string | null) => (id ? (getState().orgUnits ?? []).find((u) => u.id === id)?.name ?? id : '');

// ---------- Prozesse ----------
export type ProcDraft = Pick<MapProcess, 'name' | 'type' | 'ownerRoleId' | 'purpose' | 'input' | 'output' | 'kpi' | 'docIds' | 'locations' | 'teams' | 'auditAreas'>;
export const emptyProc = (type: MapProcType = 'kern'): ProcDraft => ({ name: '', type, ownerRoleId: null, purpose: '', input: '', output: '', kpi: '', docIds: [], locations: [], teams: [], auditAreas: [] });
export function procBlockers(d: ProcDraft, exceptId?: string): string[] {
  const out: string[] = [];
  if (d.name.trim().length < 3) out.push('Prozessname (mind. 3 Zeichen)');
  if (activeProcs(getState()).some((p) => p.id !== exceptId && p.name.trim().toLowerCase() === d.name.trim().toLowerCase())) out.push('Diesen Prozess gibt es schon');
  if (!d.ownerRoleId) out.push('Prozessverantwortliche Rolle');
  return out;
}
const PROC_LABEL: Partial<Record<keyof ProcDraft, string>> = { name: 'Name', type: 'Art', ownerRoleId: 'Verantwortung', purpose: 'Zweck', input: 'Input', output: 'Output', kpi: 'Kennzahl', auditAreas: 'Fragen-Bereiche im Systemaudit' };

// ---------- Rollen ----------
export type RoleDraft = Pick<OrgRole, 'title' | 'unitId' | 'reportsTo' | 'holder' | 'deputy' | 'staff'>;
export const emptyRole = (reportsTo: string | null = null): RoleDraft => ({ title: '', unitId: null, reportsTo, holder: '', deputy: '', staff: false });
/** Alle (direkt und indirekt) Unterstellten – darf nicht Vorgesetzte werden (sonst Kreis) */
export function descendants(roleId: string): Set<string> {
  const roles = activeRoles(getState());
  const out = new Set<string>();
  const walk = (id: string) => roles.filter((r) => r.reportsTo === id && !out.has(r.id)).forEach((r) => { out.add(r.id); walk(r.id); });
  walk(roleId);
  return out;
}
export function roleBlockers(d: RoleDraft, exceptId?: string): string[] {
  const out: string[] = [];
  if (d.title.trim().length < 2) out.push('Bezeichnung der Rolle');
  if (exceptId && d.reportsTo === exceptId) out.push('Eine Rolle kann nicht an sich selbst berichten');
  if (exceptId && d.reportsTo && descendants(exceptId).has(d.reportsTo)) out.push('Vorgesetzte Rolle ist eine unterstellte Rolle (Kreis)');
  if (d.staff && !d.reportsTo) out.push('Eine Stabsstelle braucht eine vorgesetzte Rolle');
  if (d.holder.trim() && d.deputy.trim() && d.holder.trim().toLowerCase() === d.deputy.trim().toLowerCase()) out.push('Vertretung muss eine andere Person sein');
  return out;
}
const ROLE_LABEL: Record<keyof RoleDraft, string> = { title: 'Bezeichnung', unitId: 'Abteilung', reportsTo: 'berichtet an', holder: 'Inhaber', deputy: 'Vertretung', staff: 'Stabsstelle' };

// ---------- Abteilungen ----------
export type UnitDraft = Pick<OrgUnit, 'name' | 'short' | 'parentId'>;
export const emptyUnit = (): UnitDraft => ({ name: '', short: '', parentId: null });
export function unitBlockers(d: UnitDraft, exceptId?: string): string[] {
  const out: string[] = [];
  if (d.name.trim().length < 2) out.push('Name der Abteilung');
  if (activeUnits(getState()).some((u) => u.id !== exceptId && u.name.trim().toLowerCase() === d.name.trim().toLowerCase())) out.push('Diese Abteilung gibt es schon');
  if (exceptId && d.parentId === exceptId) out.push('Eine Abteilung kann nicht sich selbst übergeordnet sein');
  return out;
}

/** Was die Freigabe sperrt (Poka-Yoke) */
export function releaseBlockers(): string[] {
  const s = getState();
  return mapHints(s).filter((h) => h.level === 'kritisch').map((h) => h.title);
}

export const actM = {
  addProcess(d: ProcDraft): MapProcess | null {
    if (!perm().editDok) { deny(); return null; }
    const bl = procBlockers(d);
    if (bl.length) { toast(`Bitte prüfen: ${bl.join(', ')}`, 'warn'); return null; }
    const list = procsOfType(getState(), d.type);
    const p: MapProcess = { ...d, name: d.name.trim(), purpose: d.purpose.trim(), input: d.input.trim(), output: d.output.trim(), kpi: d.kpi.trim(), id: uid(), order: list.length ? Math.max(...list.map((x) => x.order)) + 1 : 0, active: true, createdAt: now(), createdBy: me() };
    commit((x) => ({ ...x, mapProcesses: [...(x.mapProcesses ?? []), p] }), log(p.id, p.name, `Prozess angelegt: ${p.name} · ${TYPE_SHORT[p.type]} · verantwortlich ${roleTitle(p.ownerRoleId)}`));
    return p;
  },
  updateProcess(id: string, patch: Partial<ProcDraft>): boolean {
    const p = (getState().mapProcesses ?? []).find((x) => x.id === id);
    if (!p) return false;
    if (!perm().editDok) return deny();
    const next = { ...p, ...patch };
    const bl = procBlockers(next, id);
    if (bl.length) { toast(`Bitte prüfen: ${bl.join(', ')}`, 'warn'); return false; }
    const changes = (Object.keys(patch) as (keyof ProcDraft)[]).filter((k) => JSON.stringify(p[k]) !== JSON.stringify(next[k]));
    if (!changes.length) return true;
    // Art gewechselt → ans Ende der neuen Bahn
    if (patch.type && patch.type !== p.type) { const l = procsOfType(getState(), patch.type); next.order = l.length ? Math.max(...l.map((x) => x.order)) + 1 : 0; }
    const txt = changes.map((k) => {
      if (k === 'ownerRoleId') return `Verantwortung: ${show(roleTitle(p.ownerRoleId))} → ${show(roleTitle(next.ownerRoleId))}`;
      if (k === 'type') return `Art: ${TYPE_SHORT[p.type]} → ${TYPE_SHORT[next.type]}`;
      if (k === 'auditAreas') return `${PROC_LABEL.auditAreas}: ${show(p.auditAreas.join(', '))} → ${show(next.auditAreas.join(', '))}`;
      if (k === 'docIds' || k === 'locations' || k === 'teams') return `Verknüpfung ${k === 'docIds' ? 'Dokumente' : k === 'locations' ? 'Fehlerorte' : 'Teams'}: ${(next[k] as string[]).length} Einträge`;
      return `${PROC_LABEL[k] ?? k}: ${show(p[k])} → ${show(next[k])}`;
    }).join(' · ');
    commit((x) => ({ ...x, mapProcesses: (x.mapProcesses ?? []).map((y) => (y.id === id ? next : y)) }), log(id, next.name, `Prozess geändert: ${txt}`));
    return true;
  },
  /** Reihenfolge innerhalb der Bahn: −1 nach links, +1 nach rechts */
  moveProcess(id: string, dir: -1 | 1): boolean {
    if (!perm().editDok) return deny();
    const p = (getState().mapProcesses ?? []).find((x) => x.id === id);
    if (!p) return false;
    const list = procsOfType(getState(), p.type);
    const i = list.findIndex((x) => x.id === id), j = i + dir;
    if (j < 0 || j >= list.length) return false;
    const reordered = [...list]; [reordered[i], reordered[j]] = [reordered[j], reordered[i]];
    const ord = new Map(reordered.map((x, k) => [x.id, k]));
    commit((x) => ({ ...x, mapProcesses: (x.mapProcesses ?? []).map((y) => (ord.has(y.id) ? { ...y, order: ord.get(y.id)! } : y)) }), log(id, p.name, `Reihenfolge: ${p.name} ${dir < 0 ? 'nach links' : 'nach rechts'} (jetzt Position ${j + 1})`));
    return true;
  },
  retireProcess(id: string, reason: string): boolean {
    if (!perm().editDok) return deny();
    const p = (getState().mapProcesses ?? []).find((x) => x.id === id);
    if (!p) return false;
    if (reason.trim().length < 10) { toast('Bitte einen Grund angeben (mind. 10 Zeichen).', 'warn'); return false; }
    commit((x) => ({ ...x, mapProcesses: (x.mapProcesses ?? []).map((y) => (y.id === id ? { ...y, active: false } : y)) }), log(id, p.name, `Prozess stillgelegt: ${p.name} – Grund: ${reason.trim()}`));
    return true;
  },

  addRole(d: RoleDraft): OrgRole | null {
    if (!perm().editDok) { deny(); return null; }
    const bl = roleBlockers(d);
    if (bl.length) { toast(`Bitte prüfen: ${bl.join(', ')}`, 'warn'); return null; }
    const r: OrgRole = { ...d, title: d.title.trim(), holder: d.holder.trim(), deputy: d.deputy.trim(), id: uid(), active: true, createdAt: now(), createdBy: me() };
    commit((x) => ({ ...x, orgRoles: [...(x.orgRoles ?? []), r] }), log(r.id, r.title, `Rolle angelegt: ${r.title}${r.staff ? ' (Stabsstelle)' : ''} · ${unitName(r.unitId) || 'ohne Abteilung'} · berichtet an ${roleTitle(r.reportsTo) || '–'} · Inhaber ${r.holder || 'unbesetzt'}`));
    return r;
  },
  updateRole(id: string, patch: Partial<RoleDraft>): boolean {
    const r = (getState().orgRoles ?? []).find((x) => x.id === id);
    if (!r) return false;
    if (!perm().editDok) return deny();
    const next = { ...r, ...patch };
    const bl = roleBlockers(next, id);
    if (bl.length) { toast(`Bitte prüfen: ${bl.join(', ')}`, 'warn'); return false; }
    const changes = (Object.keys(patch) as (keyof RoleDraft)[]).filter((k) => r[k] !== next[k]);
    if (!changes.length) return true;
    const txt = changes.map((k) => (k === 'reportsTo' ? `berichtet an: ${show(roleTitle(r.reportsTo))} → ${show(roleTitle(next.reportsTo))}` : k === 'unitId' ? `Abteilung: ${show(unitName(r.unitId))} → ${show(unitName(next.unitId))}` : k === 'staff' ? `Stabsstelle: ${r.staff ? 'ja' : 'nein'} → ${next.staff ? 'ja' : 'nein'}` : `${ROLE_LABEL[k]}: ${show(r[k])} → ${show(next[k])}`)).join(' · ');
    commit((x) => ({ ...x, orgRoles: (x.orgRoles ?? []).map((y) => (y.id === id ? next : y)) }), log(id, next.title, `Rolle geändert: ${txt}`));
    return true;
  },
  retireRole(id: string): boolean {
    if (!perm().editDok) return deny();
    const s = getState();
    const r = (s.orgRoles ?? []).find((x) => x.id === id);
    if (!r) return false;
    const kids = activeRoles(s).filter((x) => x.reportsTo === id);
    const procs = activeProcs(s).filter((p) => p.ownerRoleId === id);
    if (kids.length) { toast(`Zuerst die ${kids.length} unterstellte(n) Rolle(n) neu zuordnen.`, 'warn'); return false; }
    if (procs.length) { toast(`Die Rolle verantwortet noch ${procs.length} Prozess(e) – zuerst neu zuordnen.`, 'warn'); return false; }
    commit((x) => ({ ...x, orgRoles: (x.orgRoles ?? []).map((y) => (y.id === id ? { ...y, active: false } : y)) }), log(id, r.title, `Rolle aufgelöst: ${r.title}`));
    return true;
  },

  addUnit(d: UnitDraft): OrgUnit | null {
    if (!perm().editDok) { deny(); return null; }
    const bl = unitBlockers(d);
    if (bl.length) { toast(`Bitte prüfen: ${bl.join(', ')}`, 'warn'); return null; }
    const u: OrgUnit = { name: d.name.trim(), short: (d.short.trim() || d.name.trim().slice(0, 2)).toUpperCase().slice(0, 6), parentId: d.parentId, id: uid(), active: true, createdAt: now(), createdBy: me() };
    commit((x) => ({ ...x, orgUnits: [...(x.orgUnits ?? []), u] }), log(u.id, u.name, `Abteilung angelegt: ${u.name} (${u.short})${u.parentId ? ` unter ${unitName(u.parentId)}` : ''}`));
    return u;
  },
  updateUnit(id: string, patch: Partial<UnitDraft>): boolean {
    const u = (getState().orgUnits ?? []).find((x) => x.id === id);
    if (!u) return false;
    if (!perm().editDok) return deny();
    const next = { ...u, ...patch, short: (patch.short ?? u.short).toUpperCase().slice(0, 6) };
    const bl = unitBlockers(next, id);
    if (bl.length) { toast(`Bitte prüfen: ${bl.join(', ')}`, 'warn'); return false; }
    commit((x) => ({ ...x, orgUnits: (x.orgUnits ?? []).map((y) => (y.id === id ? next : y)) }), log(id, next.name, `Abteilung geändert: ${show(u.name)} (${u.short}) → ${show(next.name)} (${next.short})${u.parentId !== next.parentId ? ` · übergeordnet ${show(unitName(next.parentId))}` : ''}`));
    return true;
  },
  retireUnit(id: string): boolean {
    if (!perm().editDok) return deny();
    const s = getState();
    const u = (s.orgUnits ?? []).find((x) => x.id === id);
    if (!u) return false;
    if (activeRoles(s).some((r) => r.unitId === id) || activeUnits(s).some((x) => x.parentId === id)) { toast('Die Abteilung hat noch Rollen oder Unterabteilungen.', 'warn'); return false; }
    commit((x) => ({ ...x, orgUnits: (x.orgUnits ?? []).map((y) => (y.id === id ? { ...y, active: false } : y)) }), log(id, u.name, `Abteilung aufgelöst: ${u.name}`));
    return true;
  },

  /** QM-Leitung friert den Stand ein (SHA-256). Kritische Lücken sperren. */
  release(note: string): MapRelease | null {
    if (!perm().approve) { deny('Freigeben darf nur die QM-Leitung.'); return null; }
    const bl = releaseBlockers();
    if (bl.length) { toast(`Freigabe gesperrt: ${bl[0]}`, 'warn'); return null; }
    if (note.trim().length < 10) { toast('Bitte kurz beschreiben, was sich geändert hat (mind. 10 Zeichen).', 'warn'); return null; }
    const s = getState();
    const version = Math.max(0, ...(s.mapReleases ?? []).map((r) => r.version)) + 1;
    const rel: MapRelease = { id: uid(), version, at: now(), by: me(), hash: structureHash(s), note: note.trim(), processes: activeProcs(s).length, roles: activeRoles(s).length };
    commit((x) => ({ ...x, mapReleases: [...(x.mapReleases ?? []), rel] }), log(rel.id, `Stand ${version}`, `Prozesslandkarte & Organigramm freigegeben: Stand ${version} · ${rel.processes} Prozesse · ${rel.roles} Rollen · SHA-256 ${rel.hash.slice(0, 16)}… · ${rel.note}`));
    return rel;
  },

  /** KI-Vorlage übernehmen. „ersetzen“ legt alles Bisherige still (bleibt in der Historie), „ergaenzen“ fügt nur Neues hinzu. */
  applyTemplate(t: MapTemplate, mode: 'ersetzen' | 'ergaenzen'): { procs: number; roles: number; units: number } | null {
    if (!perm().editDok) { deny(); return null; }
    const s = getState();
    const by = me(), at = now();
    const keepU = mode === 'ergaenzen' ? activeUnits(s) : [];
    const keepR = mode === 'ergaenzen' ? activeRoles(s) : [];
    const keepP = mode === 'ergaenzen' ? activeProcs(s) : [];
    const lc = (x: string) => x.trim().toLowerCase();
    const uId = new Map<string, string>();
    const newU: OrgUnit[] = [];
    for (const u of t.units) { const ex = keepU.find((x) => lc(x.name) === lc(u.name)); if (ex) uId.set(u.key, ex.id); else { const id = uid(); uId.set(u.key, id); newU.push({ id, name: u.name, short: u.short.toUpperCase().slice(0, 6), parentId: null, active: true, createdAt: at, createdBy: by }); } }
    newU.forEach((u) => { const src = t.units.find((x) => uId.get(x.key) === u.id); u.parentId = src?.parent ? uId.get(src.parent) ?? null : null; });
    const rId = new Map<string, string>();
    const newR: OrgRole[] = [];
    for (const r of t.roles) { const ex = keepR.find((x) => lc(x.title) === lc(r.title)); if (ex) rId.set(r.key, ex.id); else { const id = uid(); rId.set(r.key, id); newR.push({ id, title: r.title, unitId: r.unit ? uId.get(r.unit) ?? null : null, reportsTo: null, holder: '', deputy: '', staff: !!r.staff, active: true, createdAt: at, createdBy: by }); } }
    newR.forEach((r) => { const src = t.roles.find((x) => rId.get(x.key) === r.id); r.reportsTo = src?.reportsTo ? rId.get(src.reportsTo) ?? null : null; if (r.staff && !r.reportsTo) r.staff = false; });
    const order: Record<string, number> = {};
    for (const ty of ['fuehrung', 'kern', 'unterstuetzung'] as const) order[ty] = Math.max(-1, ...keepP.filter((p) => p.type === ty).map((p) => p.order));
    const newP: MapProcess[] = t.processes.filter((p) => !keepP.some((x) => lc(x.name) === lc(p.name))).map((p) => ({
      id: uid(), name: p.name, type: p.type, order: (order[p.type] = order[p.type] + 1), ownerRoleId: p.owner ? rId.get(p.owner) ?? null : null,
      purpose: p.purpose, input: p.input, output: p.output, kpi: p.kpi, docIds: [], locations: [], teams: [], auditAreas: [], active: true, createdAt: at, createdBy: by,
    }));
    const retire = mode === 'ersetzen';
    commit((x) => ({
      ...x,
      orgUnits: [...(x.orgUnits ?? []).map((u) => (retire && u.active ? { ...u, active: false } : u)), ...newU],
      orgRoles: [...(x.orgRoles ?? []).map((r) => (retire && r.active ? { ...r, active: false } : r)), ...newR],
      mapProcesses: [...(x.mapProcesses ?? []).map((p) => (retire && p.active ? { ...p, active: false } : p)), ...newP],
    }), log('vorlage', t.industry, `KI-Vorlage übernommen (${mode === 'ersetzen' ? 'ersetzt – Bisheriges stillgelegt, bleibt in der Historie' : 'ergänzt'}): ${t.industry} · ${newP.length} Prozesse · ${newR.length} Rollen · ${newU.length} Abteilungen`));
    return { procs: newP.length, roles: newR.length, units: newU.length };
  },
};
