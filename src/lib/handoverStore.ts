// Aktionen Schichtübergabe / Logbuch (AP 5e). Lokal: commit() mit Audit-Trail. Mit Supabase (Bereich „uebergabe“): gleiche Prüfungen,
// dann RPC bzw. insert/update; Name, Zeit und Schicht kommen vom Server, den Audit-Eintrag schreibt die Datenbank.
// Nichts wird gelöscht: Punkte werden entfernt (markiert) oder geschlossen, Übergaben nach der Übernahme unveränderlich.
import type { AppState, HandoverItem, HandoverKind, HandoverScope, HandoverTraffic, ShiftHandover } from '../types';
import { closeError, currentOf, isOpenItem, isSamePerson, itemError, itemsEditable, KIND_LABEL, shiftOfNow, submitError, takeError, TRAFFIC_LABEL, type Me } from './handoverLogic';
import type { ItemPatch } from './handoverDb';
import { currentName, currentUser } from './auth';
import { uebergabeCloud } from './cloudWrite';
import { activeShifts } from './shifts';
import { orgTimeZone } from './orgTime';
import { activeItems } from './picklists';
import { canAccess } from './perm';
import { shrinkImage } from './dokStore';
import { putFile } from './fileStore';
import { commit, getState, setSlices } from './store';
import { uuid } from './util';

export type Res = { ok: boolean; msg: string; id?: string };
const OK = (msg: string, id?: string): Res => ({ ok: true, msg, ...(id ? { id } : {}) });
const NO = (msg: string): Res => ({ ok: false, msg });
const st = () => getState();
export const handoversOf = (s: Pick<AppState, 'shiftHandovers'> = st()) => s.shiftHandovers ?? [];
export const handoverItemsOf = (s: Pick<AppState, 'handoverItems'> = st()) => s.handoverItems ?? [];
/** Schreiben ab Melder (Leser nur lesen), Bereich „uebergabe“ freigegeben */
export const canWriteHandover = () => st().role !== 'leser' && canAccess(st().role, 'uebergabe');
/** Handelnde Person; Mitarbeiter-ID am Tablet (Werker per PIN) bzw. über die Personalnummer verknüpftes Profil */
export const meNow = (): Me => {
  const u = currentUser(); const s = st();
  const emp = s.meEmployeeId ?? (u?.personalNr.trim() ? (s.employees ?? []).find((e) => e.active && e.personalNr.trim() && e.personalNr.trim() === u.personalNr.trim())?.id : undefined);
  return { ...(u?.id ? { id: u.id } : {}), name: currentName() ?? 'Unbekannt', ...(emp ? { employeeId: emp } : {}) };
};
const ref = (h: Pick<ShiftHandover, 'scopeName' | 'day' | 'shiftName'>) => `${h.scopeName} · ${h.day} ${h.shiftName}`;
const audit = (h: ShiftHandover, text: string) => ({ entityType: 'uebergabe' as const, entityId: h.id, ref: ref(h), text });
const putH = (h: ShiftHandover) => setSlices({ shiftHandovers: [h, ...handoversOf().filter((x) => x.id !== h.id)] });
const putI = (i: HandoverItem) => { const l = handoverItemsOf(); setSlices({ handoverItems: l.some((x) => x.id === i.id) ? l.map((x) => (x.id === i.id ? i : x)) : [...l, i] }); };
/** Fehler am Server meldet runQueued selbst („Nicht gespeichert“ + Neuladen) */
const err = (_e: unknown) => NO('');
const findH = (id: string) => handoversOf().find((x) => x.id === id);
const findI = (id: string) => handoverItemsOf().find((x) => x.id === id);

/** Bezeichnung des Arbeitsplatzes bzw. Shopfloor-Bereichs (nur aktive) */
export function scopeLabel(scope: HandoverScope, refId: string, s: AppState = st()): string {
  if (scope === 'arbeitsplatz') return s.workplaces?.find((w) => w.id === refId && w.active)?.name ?? '';
  // mit Supabase nur gespeicherte Bereiche (der Server kennt keine ungespeicherten Standardwerte)
  if (uebergabeCloud() && !s.picklists?.sfmBereiche?.length) return '';
  return activeItems('sfmBereiche', s).find((i) => i.id === refId)?.label ?? '';
}
/** Schicht jetzt (Firmen-Zeitzone mit Supabase, sonst Ortszeit) */
export const shiftNow = (s: AppState = st()) => shiftOfNow(new Date().toISOString(), activeShifts(s), orgTimeZone());

async function savePhoto(file: File): Promise<string> {
  const { blob } = await shrinkImage(file, 1600, 0.82);
  const key = `ue:${uuid()}`;
  await putFile(key, blob);
  return key;
}

export const actH = {
  /** Übergabe der laufenden Schicht öffnen (vorhandene wird wiederverwendet) */
  async open(scope: HandoverScope, refId: string): Promise<Res> {
    if (!canWriteHandover()) return NO('Übergaben schreiben dürfen alle außer Lesern.');
    const name = scopeLabel(scope, refId);
    if (!name) return NO(scope === 'arbeitsplatz' ? 'Arbeitsplatz nicht gefunden.' : 'Shopfloor-Bereich nicht gefunden.');
    const { day, shift } = shiftNow();
    const ex = currentOf(handoversOf(), scope, refId, day, shift.code);
    if (ex) return OK('', ex.id);
    const w = uebergabeCloud();
    if (w) { try { const h = await w.open(scope, refId); putH(h); return OK('', h.id); } catch (e) { return err(e); } }
    const h: ShiftHandover = { id: uuid(), scope, refId, scopeName: name, day, shift: shift.code, shiftName: shift.name, status: 'offen', traffic: 'gruen', summary: '',
      handedBy: '', takenBy: '', takeNote: '', alone: false, aloneReason: '', createdAt: new Date().toISOString(), createdBy: meNow().name };
    commit((s) => ({ ...s, shiftHandovers: [h, ...(s.shiftHandovers ?? [])] }), audit(h, `Übergabe angelegt: ${ref(h)}`));
    return OK('', h.id);
  },

  async addItem(handoverId: string, p: { kind: HandoverKind; text: string; open: boolean; link?: HandoverItem['link'] }, photo?: File): Promise<Res> {
    if (!canWriteHandover()) return NO('Übergaben schreiben dürfen alle außer Lesern.');
    const h = findH(handoverId);
    if (!h) return NO('Übergabe nicht gefunden.');
    if (!itemsEditable(h)) return NO('Die Übergabe ist schon übergeben – neue Punkte gehören in die Übergabe der laufenden Schicht.');
    const e = itemError(p); if (e) return NO(e);
    let photoKey: string | undefined;
    if (photo) {
      if (!photo.type.startsWith('image/')) return NO('Bitte ein Foto (JPG, PNG) wählen.');
      try { photoKey = await savePhoto(photo); } catch { return NO('Das Foto konnte nicht gespeichert werden.'); }
    }
    const i: HandoverItem = { id: uuid(), handoverId, kind: p.kind, text: p.text.trim(), ...(photoKey ? { photoKey } : {}), open: p.open, ...(p.link ? { link: p.link } : {}),
      removed: false, by: meNow().name, createdAt: new Date().toISOString() };
    const w = uebergabeCloud();
    if (w) { try { putI(await w.addItem(i)); return OK('Punkt eingetragen.', i.id); } catch (er) { return err(er); } }
    commit((s) => ({ ...s, handoverItems: [...(s.handoverItems ?? []), i] }),
      audit(h, `Punkt (${KIND_LABEL[i.kind]}${i.open ? ', offen für die nächste Schicht' : ''}): ${i.text}${photoKey ? ' – mit Foto' : ''}`));
    return OK('Punkt eingetragen.', i.id);
  },

  /** Punkt ändern (Art, Text, offen, Verweis) – nur solange die Übergabe in Arbeit ist */
  async updateItem(id: string, p: Omit<ItemPatch, 'removed' | 'photoKey'>): Promise<Res> {
    if (!canWriteHandover()) return NO('Übergaben schreiben dürfen alle außer Lesern.');
    const i = findI(id); const h = i && findH(i.handoverId);
    if (!i || !h || i.removed) return NO('Punkt nicht gefunden.');
    if (!itemsEditable(h)) return NO('Die Übergabe ist schon übergeben – Punkte sind gesperrt.');
    const next = { ...i, ...p, ...(p.text !== undefined ? { text: p.text.trim() } : {}) };
    const e = itemError(next); if (e) return NO(e);
    const changed = (['kind', 'text', 'open'] as const).filter((k) => next[k] !== i[k]);
    if (!changed.length && JSON.stringify(next.link) === JSON.stringify(i.link)) return OK('');
    const w = uebergabeCloud();
    if (w) { try { putI(await w.patchItem(id, p)); return OK(''); } catch (er) { return err(er); } }
    commit((s) => ({ ...s, handoverItems: handoverItemsOf(s).map((x) => (x.id === id ? next : x)) }), audit(h, `Punkt geändert: ${next.text}`));
    return OK('');
  },

  /** Foto eines Punkts setzen oder ersetzen (nur in Arbeit) */
  async setItemPhoto(id: string, photo: File): Promise<Res> {
    if (!canWriteHandover()) return NO('Übergaben schreiben dürfen alle außer Lesern.');
    const i = findI(id); const h = i && findH(i.handoverId);
    if (!i || !h || i.removed) return NO('Punkt nicht gefunden.');
    if (!itemsEditable(h)) return NO('Die Übergabe ist schon übergeben – Punkte sind gesperrt.');
    if (!photo.type.startsWith('image/')) return NO('Bitte ein Foto (JPG, PNG) wählen.');
    let photoKey: string;
    try { photoKey = await savePhoto(photo); } catch { return NO('Das Foto konnte nicht gespeichert werden.'); }
    const w = uebergabeCloud();
    if (w) { try { putI(await w.patchItem(id, { photoKey })); return OK('Foto gespeichert.'); } catch (er) { return err(er); } }
    commit((s) => ({ ...s, handoverItems: handoverItemsOf(s).map((x) => (x.id === id ? { ...x, photoKey } : x)) }), audit(h, `Punkt: Foto ${i.photoKey ? 'ersetzt' : 'hinzugefügt'} – ${i.text}`));
    return OK('Foto gespeichert.');
  },

  /** Punkt entfernen (markiert, bleibt im Audit-Trail) – nur in Arbeit */
  async removeItem(id: string): Promise<Res> {
    if (!canWriteHandover()) return NO('Übergaben schreiben dürfen alle außer Lesern.');
    const i = findI(id); const h = i && findH(i.handoverId);
    if (!i || !h || i.removed) return NO('Punkt nicht gefunden.');
    if (!itemsEditable(h)) return NO('Die Übergabe ist schon übergeben – Punkte sind gesperrt.');
    const w = uebergabeCloud();
    if (w) { try { putI(await w.patchItem(id, { removed: true })); return OK('Punkt entfernt.'); } catch (er) { return err(er); } }
    commit((s) => ({ ...s, handoverItems: handoverItemsOf(s).map((x) => (x.id === id ? { ...x, removed: true } : x)) }), audit(h, `Punkt entfernt: ${i.text}`));
    return OK('Punkt entfernt.');
  },

  /** Übergeben: Ampel + Zusammenfassung, danach gesperrt */
  async submit(id: string, traffic: HandoverTraffic, summary: string): Promise<Res> {
    if (!canWriteHandover()) return NO('Übergaben schreiben dürfen alle außer Lesern.');
    const h = findH(id);
    if (!h) return NO('Übergabe nicht gefunden.');
    const sum = summary.trim();
    const e = submitError(h, traffic, sum); if (e) return NO(e);
    const w = uebergabeCloud();
    if (w) { try { putH(await w.submit(id, traffic, sum)); return OK('Übergeben.'); } catch (er) { return err(er); } }
    const me = meNow();
    const next: ShiftHandover = { ...h, status: 'uebergeben', traffic, summary: sum, handedBy: me.name, ...(me.id ? { handedByUserId: me.id } : {}), ...(me.employeeId ? { handedByEmployeeId: me.employeeId } : {}), handedAt: new Date().toISOString() };
    commit((s) => ({ ...s, shiftHandovers: handoversOf(s).map((x) => (x.id === id ? next : x)) }),
      audit(h, `Übergeben – Ampel ${traffic === 'gruen' ? 'grün' : traffic} (${TRAFFIC_LABEL[traffic]})${sum ? `: „${sum}“` : ''}`));
    return OK('Übergeben.');
  },

  /** Übernehmen: andere Person; allein in der Schicht nur mit Begründung */
  async take(id: string, note: string, alone = false, reason = ''): Promise<Res> {
    if (!canWriteHandover()) return NO('Übergaben schreiben dürfen alle außer Lesern.');
    const h = findH(id);
    if (!h) return NO('Übergabe nicht gefunden.');
    const me = meNow();
    const e = takeError(h, me, alone, reason); if (e) return NO(e);
    const self = isSamePerson(h, me);
    const n = note.trim().slice(0, 500); const why = self ? reason.trim().slice(0, 300) : '';
    const w = uebergabeCloud();
    if (w) { try { putH(await w.take(id, n, self && alone, why)); return OK('Übernommen.'); } catch (er) { return err(er); } }
    const next: ShiftHandover = { ...h, status: 'uebernommen', takenBy: me.name, ...(me.id ? { takenByUserId: me.id } : {}), ...(me.employeeId ? { takenByEmployeeId: me.employeeId } : {}), takenAt: new Date().toISOString(), takeNote: n, alone: self, aloneReason: why };
    commit((s) => ({ ...s, shiftHandovers: handoversOf(s).map((x) => (x.id === id ? next : x)) }),
      audit(h, `Übernommen${self ? ` (allein in der Schicht – Begründung: „${why}“)` : ''}${n ? ` – Notiz „${n}“` : ''}`));
    return OK('Übernommen.');
  },

  /** Offenen Punkt schließen (auch nach der Übergabe, z. B. in einer späteren Schicht) */
  async closeItem(id: string, note: string): Promise<Res> {
    if (!canWriteHandover()) return NO('Übergaben schreiben dürfen alle außer Lesern.');
    const i = findI(id); const h = i && findH(i.handoverId);
    if (!i || !h) return NO('Punkt nicht gefunden.');
    const n = note.trim();
    const e = closeError(i, n); if (e) return NO(e);
    const w = uebergabeCloud();
    if (w) { try { putI(await w.closeItem(id, n)); return OK('Punkt geschlossen.'); } catch (er) { return err(er); } }
    commit((s) => ({ ...s, handoverItems: handoverItemsOf(s).map((x) => (x.id === id ? { ...x, closedAt: new Date().toISOString(), closedBy: meNow().name, closeNote: n } : x)) }),
      audit(h, `Punkt geschlossen: ${i.text} – „${n}“`));
    return OK('Punkt geschlossen.');
  },
};

/** Anzahl offener Punkte je Bereich (für Kacheln am Shopfloor) */
export function openCount(scope: HandoverScope, refId: string, s: AppState = st()): number {
  const ids = new Set(handoversOf(s).filter((h) => h.scope === scope && h.refId === refId).map((h) => h.id));
  return handoverItemsOf(s).filter((i) => ids.has(i.handoverId) && isOpenItem(i)).length;
}
