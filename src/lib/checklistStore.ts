// Aktionen Checklisten-Editor (AP B1). Lokal: commit() mit Audit-Trail. Mit Supabase (Bereich „checklisten“): gleiche Prüfungen,
// dann insert/update bzw. RPC; Nummer, Name, Zeit und Prüfsumme kommen vom Server, den Audit-Eintrag schreibt die Datenbank.
import type { AppState, Checklist, ChecklistKind, ChecklistVersion } from '../types';
import { currentName } from './auth';
import { CL_MAX, cleanItems, headError, itemsError, releaseBlockers, versionContent } from './checklistLogic';
import { checklistCloud } from './cloudWrite';
import { canAccess } from './perm';
import { commit, getState, setSlices } from './store';
import { sha256, uuid } from './util';

export type Res = { ok: boolean; msg: string; id?: string };
const OK = (msg: string, id?: string): Res => ({ ok: true, msg, ...(id ? { id } : {}) });
const NO = (msg: string): Res => ({ ok: false, msg });
const st = () => getState();
export const checklistsOf = (s: Pick<AppState, 'checklists'> = st()) => s.checklists ?? [];
export const versionsOf = (s: Pick<AppState, 'checklistVersions'> = st()) => s.checklistVersions ?? [];
export const canEditChecklists = () => ['host', 'admin', 'freigabe', 'bearbeiten'].includes(st().userLevel ?? '') && canAccess(st().role, 'checklisten');
export const canReleaseChecklists = () => ['host', 'admin', 'freigabe'].includes(st().userLevel ?? '') && canAccess(st().role, 'checklisten');
const audit = (c: Checklist, text: string) => ({ entityType: 'checklist' as const, entityId: c.id, ref: c.nr, text });
const put = (c: Checklist) => { const l = checklistsOf(); setSlices({ checklists: l.some((x) => x.id === c.id) ? l.map((x) => (x.id === c.id ? c : x)) : [...l, c] }); };
const find = (id: string) => checklistsOf().find((x) => x.id === id);
/** Fehler am Server meldet runQueued selbst („Nicht gespeichert“ + Neuladen) */
const failed = NO('');

export type ChecklistPatch = Partial<Pick<Checklist, 'title' | 'description' | 'processId' | 'workplaceId' | 'estMinutes' | 'draft'>>;

export const actC = {
  async create(kind: ChecklistKind, title: string): Promise<Res> {
    if (!canEditChecklists()) return NO('Checklisten anlegen dürfen Bearbeiter und QM-Leitung.');
    const now = new Date().toISOString(); const who = currentName() ?? 'Unbekannt';
    const n = checklistsOf().reduce((m, c) => Math.max(m, Number(c.nr.replace(/\D/g, '')) || 0), 0) + 1;
    const c: Checklist = { id: uuid(), nr: `CL-${String(n).padStart(3, '0')}`, kind, title: title.trim(), description: '', processId: null, workplaceId: null,
      estMinutes: kind === 'lpa' ? 5 : null, draft: [], currentVersionId: null, currentVersion: 0, active: true, createdAt: now, createdBy: who, updatedAt: now, updatedBy: who };
    const e = headError(c); if (e) return NO(e);
    const w = checklistCloud();
    if (w) { try { const s = await w.create(c); put(s); return OK(`${s.nr} angelegt.`, s.id); } catch { return failed; } }
    commit((s) => ({ ...s, checklists: [...(s.checklists ?? []), c] }), audit(c, `Checkliste angelegt: ${c.title}`));
    return OK(`${c.nr} angelegt.`, c.id);
  },

  async save(id: string, patch: ChecklistPatch): Promise<Res> {
    if (!canEditChecklists()) return NO('Checklisten ändern dürfen Bearbeiter und QM-Leitung.');
    const old = find(id);
    if (!old) return NO('Checkliste nicht gefunden.');
    if (!old.active) return NO('Die Checkliste ist deaktiviert.');
    const c: Checklist = { ...old, ...patch, title: (patch.title ?? old.title).trim(), draft: cleanItems(patch.draft ?? old.draft),
      updatedAt: new Date().toISOString(), updatedBy: currentName() ?? 'Unbekannt' };
    const e = headError(c) ?? itemsError(c.draft, c.kind); if (e) return NO(e);
    const w = checklistCloud();
    if (w) { try { put(await w.save(c)); return OK('Entwurf gespeichert.', id); } catch { return failed; } }
    commit((s) => ({ ...s, checklists: (s.checklists ?? []).map((x) => (x.id === id ? c : x)) }), audit(c, `Entwurf geändert: ${c.title} (${c.draft.length} Punkte)`));
    return OK('Entwurf gespeichert.', id);
  },

  async release(id: string, note: string): Promise<Res> {
    if (!canReleaseChecklists()) return NO('Freigeben erst ab „Bearbeiten & Freigeben“.');
    const c = find(id);
    if (!c) return NO('Checkliste nicht gefunden.');
    const block = releaseBlockers(c, versionsOf(), note.trim()); if (block.length) return NO(block[0]);
    const w = checklistCloud();
    if (w) {
      try {
        const v = await w.release(id, note.trim().slice(0, CL_MAX.note));
        // der Adapter kann den Bereich inzwischen neu geladen haben – dieselbe Version nie doppelt
        setSlices({ checklistVersions: [v, ...versionsOf().filter((x) => x.id !== v.id)] });
        put({ ...(find(id) ?? c), currentVersionId: v.id, currentVersion: v.version });
        return OK(`Version ${v.version} freigegeben.`, id);
      } catch { return failed; }
    }
    const at = new Date().toISOString(); const by = currentName() ?? 'Unbekannt';
    const v: ChecklistVersion = { id: uuid(), checklistId: id, version: c.currentVersion + 1, title: c.title, kind: c.kind, description: c.description, estMinutes: c.estMinutes,
      items: c.draft, note: note.trim(), releasedBy: by, releasedAt: at, hash: sha256(JSON.stringify([versionContent(c, c.draft), note.trim(), by, at])) };
    commit((s) => ({ ...s, checklistVersions: [v, ...(s.checklistVersions ?? [])], checklists: (s.checklists ?? []).map((x) => (x.id === id ? { ...x, currentVersionId: v.id, currentVersion: v.version } : x)) }),
      audit(c, `Version ${v.version} freigegeben (${v.items.length} Punkte)${v.note ? `: ${v.note}` : ''}`));
    return OK(`Version ${v.version} freigegeben.`, id);
  },

  async setActive(id: string, active: boolean, reason: string): Promise<Res> {
    if (!canReleaseChecklists()) return NO('Deaktivieren erst ab „Bearbeiten & Freigeben“.');
    const c = find(id);
    if (!c) return NO('Checkliste nicht gefunden.');
    if (!active && reason.trim().length < 3) return NO('Bitte kurz begründen.');
    const w = checklistCloud();
    if (w) { try { put(await w.setActive(id, active, reason.trim())); return OK(active ? 'Wieder aktiviert.' : 'Deaktiviert.', id); } catch { return failed; } }
    commit((s) => ({ ...s, checklists: (s.checklists ?? []).map((x) => (x.id === id ? { ...x, active } : x)) }),
      audit(c, active ? 'Checkliste wieder aktiviert' : `Checkliste deaktiviert: ${reason.trim()}`));
    return OK(active ? 'Wieder aktiviert.' : 'Deaktiviert.', id);
  },
};
