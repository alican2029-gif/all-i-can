// Schichtübergabe / Logbuch (AP 5e) – reine Logik ohne Store: Schicht der Übergabe, weitergegebene offene Punkte, Prüfregeln.
// Ohne Store, auch unter `node --test`. Die gleichen Regeln prüft der Server (supabase/migrations/*_schichtuebergabe.sql: handover_open/_submit/_take, handover_item_close).
import type { HandoverItem, HandoverKind, HandoverScope, HandoverTraffic, Shift, ShiftHandover } from '../types.ts';
import { isoDay, zonedParts } from './orgTime.ts';

export const HANDOVER_KINDS: { key: HandoverKind; label: string; hint: string }[] = [
  { key: 'stoerung', label: 'Störung', hint: 'Anlage steht oder läuft nicht rund' },
  { key: 'qualitaet', label: 'Qualität', hint: 'Auffälligkeit an Teilen, Sperrung, Nacharbeit' },
  { key: 'sicherheit', label: 'Sicherheit', hint: 'Gefahr, Beinahe-Unfall, Schutzeinrichtung' },
  { key: 'material', label: 'Material', hint: 'Fehlt, knapp, falsche Charge' },
  { key: 'info', label: 'Info', hint: 'Stückzahl, Umrüstung, Besonderheit' },
  { key: 'aufgabe', label: 'Aufgabe', hint: 'Muss die nächste Schicht erledigen' },
];
export const KIND_LABEL = Object.fromEntries(HANDOVER_KINDS.map((k) => [k.key, k.label])) as Record<HandoverKind, string>;
export const TRAFFIC_LABEL: Record<HandoverTraffic, string> = { gruen: 'Alles in Ordnung', gelb: 'Mit Einschränkungen', rot: 'Kritisch – sofort ansehen' };
export const STATUS_LABEL: Record<ShiftHandover['status'], string> = { offen: 'In Arbeit', uebergeben: 'Übergeben – wartet auf Übernahme', uebernommen: 'Übernommen' };
export const TEXT_MAX = 500;
export const SUMMARY_MAX = 1000;

/** Schicht, zu der ein Zeitpunkt gehört (Schicht über Mitternacht: Zeit danach zählt zum Tag des Schichtbeginns) */
export function shiftOfNow(iso: string, shifts: Shift[], zone?: string | null): { day: string; shift: Shift } {
  const list = shifts.filter((x) => x.active).sort((a, b) => a.order - b.order || a.start - b.start);
  const p = zonedParts(new Date(iso), zone);
  const m = p.hour * 60 + p.minute;
  const covers = (x: Shift) => (x.start < x.end ? m >= x.start && m < x.end : m >= x.start || m < x.end);
  const sh = list.find(covers) ?? list[0];
  const prevDay = sh.end < sh.start && m < sh.end;
  return { day: isoDay(p, prevDay ? -1 : 0), shift: sh };
}

/** Reihenfolge Tag → Schicht (nach Reihenfolge der Schichten) → Anlage, neueste zuerst */
export function byNewest(shifts: Shift[]) {
  const ord = new Map(shifts.map((x) => [x.code, x.order]));
  return (a: ShiftHandover, b: ShiftHandover) =>
    a.day !== b.day ? (a.day < b.day ? 1 : -1) : (ord.get(b.shift) ?? 99) - (ord.get(a.shift) ?? 99) || (a.createdAt < b.createdAt ? 1 : -1);
}

export const sameScope = (h: Pick<ShiftHandover, 'scope' | 'refId'>, scope: HandoverScope, refId: string) => h.scope === scope && h.refId === refId;

/** Übergabe des Bereichs in dieser Schicht (oder undefined) */
export const currentOf = (list: ShiftHandover[], scope: HandoverScope, refId: string, day: string, shift: string) =>
  list.find((h) => sameScope(h, scope, refId) && h.day === day && h.shift === shift);

/** Offener Punkt: an die nächste Schicht weitergegeben und noch nicht geschlossen */
export const isOpenItem = (i: HandoverItem) => i.open && !i.closedAt && !i.removed;

/** Punkte einer Übergabe (ohne entfernte) */
export const itemsOf = (items: HandoverItem[], handoverId: string) => items.filter((i) => i.handoverId === handoverId && !i.removed);

/** Offene Punkte früherer Übergaben desselben Bereichs – erscheinen in jeder neuen Übergabe, bis jemand sie schließt */
export function carriedItems(list: ShiftHandover[], items: HandoverItem[], h: Pick<ShiftHandover, 'id' | 'scope' | 'refId'>): HandoverItem[] {
  const ids = new Set(list.filter((x) => x.id !== h.id && sameScope(x, h.scope, h.refId)).map((x) => x.id));
  return items.filter((i) => ids.has(i.handoverId) && isOpenItem(i)).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}

/** Vorschlag für die Ampel aus den Punkten (Sicherheit offen → rot, Störung/Qualität offen → gelb) – die Person entscheidet */
export function suggestTraffic(items: HandoverItem[]): HandoverTraffic {
  const live = items.filter((i) => !i.removed && !i.closedAt);
  if (live.some((i) => i.kind === 'sicherheit' && i.open)) return 'rot';
  if (live.some((i) => (i.kind === 'stoerung' || i.kind === 'qualitaet') && i.open)) return 'gelb';
  return 'gruen';
}

export function itemError(p: { kind: string; text: string }): string {
  if (!HANDOVER_KINDS.some((k) => k.key === p.kind)) return 'Bitte eine Art wählen.';
  const t = p.text.trim();
  if (t.length < 2) return 'Bitte kurz beschreiben (mindestens 2 Zeichen).';
  if (t.length > TEXT_MAX) return `Höchstens ${TEXT_MAX} Zeichen – lieber einen zweiten Punkt anlegen.`;
  return '';
}

export function submitError(h: Pick<ShiftHandover, 'status'>, traffic: HandoverTraffic, summary: string): string {
  if (h.status !== 'offen') return 'Die Übergabe ist schon übergeben.';
  if (!['gruen', 'gelb', 'rot'].includes(traffic)) return 'Ampel grün, gelb oder rot wählen.';
  if (summary.trim().length > SUMMARY_MAX) return `Zusammenfassung höchstens ${SUMMARY_MAX} Zeichen.`;
  if (traffic !== 'gruen' && summary.trim().length < 5) return 'Bei gelb oder rot bitte kurz zusammenfassen, was los ist.';
  return '';
}

/** Übernehmen: andere Person – dieselbe nur, wenn sie allein in der Schicht arbeitet, mit Begründung (mind. 10 Zeichen) */
export function takeError(h: Pick<ShiftHandover, 'status' | 'handedBy' | 'handedByUserId' | 'handedByEmployeeId'>, me: Me, alone: boolean, reason: string): string {
  if (h.status === 'offen') return 'Übernehmen geht erst nach der Übergabe.';
  if (h.status === 'uebernommen') return 'Die Übergabe ist schon übernommen.';
  if (isSamePerson(h, me)) {
    if (!alone) return 'Übernehmen muss eine andere Person – allein in der Schicht? Dann mit Begründung.';
    if (reason.trim().length < 10) return 'Begründung, warum allein gearbeitet wird (mindestens 10 Zeichen).';
  }
  return '';
}
/** Handelnde Person: Konto-ID, Name und – am Tablet bzw. bei verknüpftem Profil – Mitarbeiter-ID (AP 5i) */
export type Me = { id?: string; name: string; employeeId?: string };
/** Dieselbe Person? Mit Mitarbeiter-Bezug über die Person (alle Werker eines Tablets teilen ein Konto), sonst über das Konto – wie handover_take */
export const isSamePerson = (h: Pick<ShiftHandover, 'handedBy' | 'handedByUserId' | 'handedByEmployeeId'>, me: Me) =>
  h.handedByEmployeeId || me.employeeId ? h.handedByEmployeeId === me.employeeId
    : h.handedByUserId && me.id ? h.handedByUserId === me.id : h.handedBy === me.name;

export function closeError(i: HandoverItem, note: string): string {
  if (i.removed || !i.open) return 'Nur offene Punkte lassen sich schließen.';
  if (i.closedAt) return 'Punkt ist schon geschlossen.';
  const n = note.trim();
  if (n.length < 3) return 'Kurz notieren, was erledigt wurde (mindestens 3 Zeichen).';
  if (n.length > 500) return 'Notiz höchstens 500 Zeichen.';
  return '';
}

/** Punkte ändern oder entfernen nur, solange die Übergabe in Arbeit ist */
export const itemsEditable = (h: Pick<ShiftHandover, 'status'> | undefined) => h?.status === 'offen';

/** Übergaben, die auf Übernahme warten (älteste zuerst) */
export const waitingForTake = (list: ShiftHandover[]) => list.filter((h) => h.status === 'uebergeben').sort((a, b) => ((a.handedAt ?? '') < (b.handedAt ?? '') ? -1 : 1));
