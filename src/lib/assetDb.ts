// Supabase-Typen für Anlagen & Prüfmittel (passend zu supabase/migrations/*_assets.sql + *_fachdaten_cloud.sql) + Umwandlung Zeile ⇄ App.
// Lesen per select. Schreiben über RPCs, je eine Transaktion inkl. Historien-Eintrag (asset_events):
//   asset_create, asset_update, asset_retire, asset_doc_add, asset_doc_retire, asset_report_defect, asset_repaired, asset_record_check.
//   Nur das Foto geht per update direkt auf assets (photo_path / photo_sha256, RLS).
// Inventar-Nr. (AN-/PM-), Name der handelnden Person (created_by, updated_by, by_name) und den Audit-Eintrag setzt seit AP 1d die Datenbank.
// Dateien liegen bis AP 1j im Browser des erfassenden Geräts (IndexedDB „dok:<id>“). In der Datenbank stehen Pfad „local/<id>“, Name,
// Größe und SHA-256. Ab 1j: privater Bucket „asset-files“, Pfad <org_id>/<asset_id>/<uuid>-<dateiname>, Auslieferung nur per createSignedUrl.
import type { Asset, AssetAmpel, AssetContact, AssetDoc, AssetDocKind, AssetEvent, AssetEventKind, AssetKind, AuditEntry, DokFile } from '../types';
import { ASSET_KIND_SHORT, DOC_KIND_LABEL, intervalText } from './assetLogic';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip } from './util';

type Json = string | number | boolean | null | { [k: string]: Json } | Json[];

export interface AssetRow {
  id: string; org_id: string; nr: string; kind: AssetKind; name: string; serial: string; location: string;
  /** Arbeitsplatz als Text, solange die Arbeitsplätze noch lokal liegen (1f) */
  workplace_id: string | null; mittel_id: string | null; photo_path: string | null; photo_sha256: string | null;
  check_kind: string; interval_months: number; warn_days: number; block_on_expiry: boolean;
  last_check: string | null; next_due: string | null;
  locked: boolean; lock_reason: string; locked_at: string | null; locked_by: string | null; needs_check: boolean;
  owner: string; service: AssetContact & Record<string, Json>; procurement: AssetContact & Record<string, Json>; note: string;
  active: boolean; retired_at: string | null; created_at: string; created_by: string; updated_at: string; updated_by: string;
}
/** Zeile der Ansicht assets_with_status: berechnete Ampel + Resttage (Zeitzone der Firma) */
export interface AssetStatusRow extends AssetRow { ampel: AssetAmpel; days_left: number | null }
export interface AssetEventRow {
  id: string; org_id: string; asset_id: string; at: string; by_name: string; by_user: string | null; kind: AssetEventKind; text: string;
  result: 'io' | 'nio' | null; check_date: string | null; next_due: string | null; file_path: string | null; file_name: string | null; file_sha256: string | null;
}
export interface AssetDocumentRow {
  id: string; org_id: string; asset_id: string; title: string; kind: AssetDocKind; file_path: string; file_name: string; file_type: string; file_size: number; file_sha256: string;
  at: string; by_name: string; active: boolean;
}

/** Datei für die RPCs: Pfad „local/<id>“ bis 1j */
export interface FilePayload { path: string; name: string; type: string; size: number; sha256: string }
/** Felder wie AssetDraft + id aus dem Frontend (asset_create) */
export interface AssetPayload {
  id: string; kind: AssetKind; name: string; serial: string; location: string; workplaceId: string | null; mittelId: string | null;
  checkKind: string; intervalMonths: number; warnDays: number; blockOnExpiry: boolean; lastCheck: string | null; nextDue: string | null;
  owner: string; service: AssetContact; procurement: AssetContact; note: string;
}
/** Änderbare Felder (asset_update) – nur die genannten werden geschrieben */
export type AssetPatch = Partial<Pick<Asset, 'name' | 'serial' | 'location' | 'workplaceId' | 'mittelId' | 'checkKind' | 'intervalMonths' | 'warnDays' | 'blockOnExpiry' | 'owner' | 'service' | 'procurement' | 'note' | 'nextDue'>>;
export interface AssetDocPayload { id: string; title: string; kind: AssetDocKind; file: FilePayload }

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface AssetDatabase {
  public: {
    Tables: {
      assets: { Row: AssetRow; Insert: never; Update: Pick<Partial<AssetRow>, 'photo_path' | 'photo_sha256'>; Relationships: [] };
      asset_events: {
        Row: AssetEventRow; Insert: never; Update: never;
        Relationships: [{ foreignKeyName: 'asset_events_asset_id_fkey'; columns: ['asset_id']; referencedRelation: 'assets'; referencedColumns: ['id'] }];
      };
      asset_documents: {
        Row: AssetDocumentRow; Insert: never; Update: never;
        Relationships: [{ foreignKeyName: 'asset_documents_asset_id_fkey'; columns: ['asset_id']; referencedRelation: 'assets'; referencedColumns: ['id'] }];
      };
    };
    Views: { assets_with_status: { Row: AssetStatusRow; Relationships: [] } };
    Functions: {
      asset_create: { Args: { p_org: string; p_asset: AssetPayload }; Returns: AssetRow };
      asset_update: { Args: { p_asset: string; p_patch: AssetPatch; p_text: string }; Returns: AssetRow };
      asset_retire: { Args: { p_asset: string; p_reason: string }; Returns: AssetRow };
      asset_doc_add: { Args: { p_asset: string; p_doc: AssetDocPayload }; Returns: string };
      asset_doc_retire: { Args: { p_doc: string }; Returns: undefined };
      /** p_by ohne Wirkung – den Namen setzt der Server */
      asset_report_defect: { Args: { p_asset: string; p_text: string; p_by: string; p_file_path?: string | null; p_file_sha256?: string | null }; Returns: AssetRow };
      asset_repaired: { Args: { p_asset: string; p_text: string; p_by: string }; Returns: AssetRow };
      asset_record_check: { Args: { p_asset: string; p_date: string; p_result: 'io' | 'nio'; p_note: string; p_by: string; p_file_path: string; p_file_name: string; p_file_sha256: string }; Returns: AssetRow };
    };
    Enums: { asset_kind: AssetKind; asset_event_kind: AssetEventKind; asset_doc_kind: AssetDocKind; asset_ampel: AssetAmpel };
    CompositeTypes: Record<string, never>;
  };
}

// ---------- Dateien: DokFile ⇄ Pfad ----------
const LOCAL = 'local/';
/** Pfad in der Datenbank: Dateien aus dem Browser-Speicher als „local/<id>“, Storage-Pfade (ab 1j) unverändert */
export const filePath = (f: DokFile) => (f.id.includes('/') ? f.id : LOCAL + f.id);
export const filePayload = (f: DokFile): FilePayload => ({ path: filePath(f), name: f.name, type: f.type || 'application/octet-stream', size: f.size, sha256: f.sha256 });
/** Pfad → DokFile; bei „local/<id>“ ist id wieder der Schlüssel im Browser-Speicher (dok:<id>) */
const fileOf = (path: string | null, name: string | null, sha: string | null, fallbackName: string, type = 'application/octet-stream', size = 0): DokFile | null =>
  path ? { id: path.startsWith(LOCAL) ? path.slice(LOCAL.length) : path, name: name || fallbackName, type, size, sha256: sha ?? '' } : null;
/** Datei liegt nur im Browser des erfassenden Geräts (bis 1j) */
export const isLocalOnly = (f: DokFile) => !f.id.includes('/');

const contact = (c: Partial<AssetContact> | null | undefined): AssetContact => ({ name: c?.name ?? '', company: c?.company ?? '', phone: c?.phone ?? '', email: c?.email ?? '' });
const trimContact = (c: AssetContact): AssetContact => ({ name: c.name.trim(), company: c.company.trim(), phone: c.phone.trim(), email: c.email.trim() });

// ---------- Zeile → App ----------
export const rowToAsset = (r: AssetRow): Asset => ({
  id: r.id, nr: r.nr, kind: r.kind, name: r.name, serial: r.serial, location: r.location, workplaceId: r.workplace_id, mittelId: r.mittel_id,
  photo: fileOf(r.photo_path, null, r.photo_sha256, 'Foto.jpg', 'image/jpeg'), checkKind: r.check_kind, intervalMonths: r.interval_months, warnDays: r.warn_days,
  blockOnExpiry: r.block_on_expiry, lastCheck: r.last_check, nextDue: r.next_due, locked: r.locked, lockReason: r.lock_reason, lockedAt: r.locked_at,
  lockedBy: r.locked_by, needsCheck: r.needs_check, owner: r.owner, service: contact(r.service), procurement: contact(r.procurement), note: r.note,
  active: r.active, retiredAt: r.retired_at, createdAt: r.created_at, createdBy: r.created_by,
});

export const rowToEvent = (r: AssetEventRow): AssetEvent => ({
  id: r.id, assetId: r.asset_id, at: r.at, by: r.by_name, kind: r.kind, text: r.text,
  ...(r.result ? { result: r.result } : {}), ...(r.check_date ? { checkDate: r.check_date } : {}), ...(r.kind === 'pruefung' ? { nextDue: r.next_due } : {}),
  // Defekt-Foto: der Server speichert keinen Dateinamen
  file: r.kind === 'defekt' ? fileOf(r.file_path, r.file_name, r.file_sha256, 'Foto zum Defekt.jpg', 'image/jpeg') : fileOf(r.file_path, r.file_name, r.file_sha256, 'Datei'),
});

export const rowToDoc = (r: AssetDocumentRow): AssetDoc => ({
  id: r.id, assetId: r.asset_id, title: r.title, kind: r.kind, at: r.at, by: r.by_name, active: r.active,
  file: fileOf(r.file_path, r.file_name, r.file_sha256, 'Datei', r.file_type, Number(r.file_size)) as DokFile,
});

// ---------- App → RPC ----------
export const assetPayload = (a: Asset): AssetPayload => ({
  id: a.id, kind: a.kind, name: a.name.trim(), serial: a.serial.trim(), location: a.location.trim(), workplaceId: a.workplaceId, mittelId: a.mittelId,
  checkKind: a.checkKind.trim(), intervalMonths: a.intervalMonths, warnDays: a.warnDays, blockOnExpiry: a.blockOnExpiry, lastCheck: a.lastCheck, nextDue: a.nextDue,
  owner: a.owner.trim(), service: trimContact(a.service), procurement: trimContact(a.procurement), note: a.note.trim(),
});
export function patchPayload(p: AssetPatch): AssetPatch {
  const out: AssetPatch = { ...p };
  for (const k of ['name', 'serial', 'location', 'checkKind', 'owner', 'note'] as const) if (typeof out[k] === 'string') out[k] = (out[k] as string).trim();
  if (out.service) out.service = trimContact(out.service);
  if (out.procurement) out.procurement = trimContact(out.procurement);
  return out;
}
export const docPayload = (d: AssetDoc): AssetDocPayload => ({ id: d.id, title: d.title.trim(), kind: d.kind, file: filePayload(d.file) });

/** Speicherpfad für eine neue Datei ab 1j (eindeutig, nie überschreiben) */
export const storagePath = (orgId: string, assetId: string, fileName: string, uuid: string) =>
  `${orgId}/${assetId}/${uuid}-${fileName.normalize('NFKD').replace(/[^\w.-]+/g, '_').slice(-80)}`;

// ---------- Audit-Trail aus audit_log (AP 1d) ----------
// audit_row schreibt je Zeile von assets und asset_documents (entity_type 'asset', changes {feld: {old, new}}). Die Texte entsprechen
// dem lokalen Audit-Trail; Details (Beschreibung des Defekts, Prüfprotokoll, Grund) stammen aus der Historie (asset_events).
// Dokumente erscheinen beim Asset (entityId = Asset), damit sie in dessen Audit-Trail stehen.
type Change = { old?: unknown; new?: unknown };
export interface AnlagenLookup {
  asset(id: string): Asset | undefined; doc(id: string): AssetDoc | undefined;
  /** neuester Historien-Eintrag dieser Art zum Asset (bis zum Zeitpunkt des Audit-Eintrags) */
  event(assetId: string, kind: AssetEventKind, until: string): AssetEvent | undefined;
  workplace(id: string): string;
}
const fmt = (iso: unknown) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('.') : '–');
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const contactText = (v: unknown) => { const c = contact(v as Partial<AssetContact> | null); return show([c.company, c.name, c.phone, c.email].filter(Boolean).join(' · ')); };
const sha = (s: unknown) => `SHA-256 ${String(s ?? '').slice(0, 16)}…`;
const ASSET_FIELD: Record<string, string> = {
  name: 'Bezeichnung', serial: 'Seriennummer', location: 'Standort', workplace_id: 'Arbeitsplatz', mittel_id: 'Prüfmittel-Typ', check_kind: 'Prüfart',
  interval_months: 'Intervall (Monate)', warn_days: 'Vorwarnung (Tage)', block_on_expiry: 'Sperre bei Ablauf', owner: 'Ansprechpartner intern',
  service: 'Dienstleister extern', procurement: 'Kontakt Neubeschaffung', note: 'Bemerkung',
};

/** Ein Eintrag aus audit_trail_v (source 'audit', entity_type 'asset') → Eintrag für den Audit-Trail; null = nicht anzeigen */
export function assetAuditEntry(r: AuditTrailRow, look: AnlagenLookup): AuditEntry | null {
  if (r.entity_type !== 'asset') return null;
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const nw = (k: string) => ch[k]?.new;
  const has = (k: string) => k in ch;
  const isNew = r.action === 'insert';
  const ts = new Date(r.at).toISOString();
  const base = { id: `al-${r.id}`, ts, role: auditRoleOf(r.by_level), user: r.by_name, entityType: 'asset' as const, hash: r.hash };
  const a = look.asset(r.entity_id), d = a ? undefined : look.doc(r.entity_id);

  if (a) {
    const ev = (kind: AssetEventKind) => look.event(a.id, kind, ts);
    let text: string;
    if (isNew) {
      text = `${ASSET_KIND_SHORT[a.kind]} ${String(nw('nr') ?? a.nr)} angelegt · ${String(nw('check_kind') || 'Prüfung')} ${intervalText(Number(nw('interval_months') ?? 0))}${nw('next_due') ? ` · fällig am ${fmt(nw('next_due'))}` : ''}`;
    } else if (has('active') && nw('active') === false) {
      text = `Ausgeschieden: ${show(ev('ausgeschieden')?.text ?? '')}`;
    } else if (has('photo_path') || has('photo_sha256')) {
      const p = has('photo_path') ? nw('photo_path') : a.photo;
      text = p ? `Foto ${ch.photo_path?.old ? 'ersetzt' : 'hinterlegt'} (${sha(nw('photo_sha256') ?? a.photo?.sha256)})` : 'Foto entfernt';
    } else if (has('locked') && nw('locked') === true && String(nw('lock_reason') ?? '').startsWith('Defekt')) {
      const e = ev('defekt');
      text = `Defekt gemeldet – Status ROT (gesperrt): ${show(e?.text ?? String(nw('lock_reason')).replace(/^Defekt: /, ''))}${e?.file ? ' · mit Foto' : ''}`;
    } else if (has('last_check') || String(nw('lock_reason') ?? '').startsWith('Prüfung n.i.O.')) {
      const e = ev('pruefung');
      const ok = e ? e.result === 'io' : !String(nw('lock_reason') ?? '').startsWith('Prüfung');
      text = `${e?.text ?? `Prüfung am ${fmt(nw('last_check'))}: ${ok ? 'i.O.' : 'n.i.O.'}`}${e?.file ? ` · Protokoll ${show(e.file.name)} (${sha(e.file.sha256)})` : ''}`
        + `${ok && has('next_due') && nw('next_due') ? ` · nächste Fälligkeit ${String(nw('next_due'))}` : ''}`
        + `${ok && a.locked && a.lockReason.startsWith('Defekt') ? ' · Defekt noch offen – bleibt gesperrt' : ''}`;
    } else if ((has('needs_check') && nw('needs_check') === true) || (has('locked') && nw('locked') === false)) {
      const e = ev('reparatur');
      const recheck = nw('needs_check') === true;
      text = `Reparatur: ${show(e?.text.replace(/ – (gesperrt bis zur Prüfung i\.O\.|freigegeben)$/, '') ?? '')}${recheck ? ' · bleibt gesperrt bis Prüfung i.O.' : ' · Sperre aufgehoben'}`;
    } else {
      const parts = Object.keys(ASSET_FIELD).filter(has).map((k) => {
        const f = (v: unknown) => (k === 'block_on_expiry' ? (v ? 'ja' : 'nein') : k === 'service' || k === 'procurement' ? contactText(v) : k === 'workplace_id' ? show(v ? look.workplace(String(v)) : '') : show(v));
        return `${ASSET_FIELD[k]}: ${f(ch[k].old)} → ${f(ch[k].new)}`;
      });
      if (has('next_due')) parts.push(`Nächste Fälligkeit: ${fmt(ch.next_due.old)} → ${fmt(ch.next_due.new)}`);
      if (!parts.length) return null;
      text = parts.join(' · ');
    }
    return { ...base, entityId: a.id, ref: a.nr, text };
  }

  if (d) {
    const owner = look.asset(d.assetId);
    let text: string;
    if (isNew) text = `${DOC_KIND_LABEL[d.kind]} hinzugefügt: ${d.title} (${d.file.name}, ${sha(d.file.sha256)})`;
    else if (has('active') && nw('active') === false) text = `Dokument ungültig gesetzt: ${d.title}`;
    else if (has('title') || has('kind')) text = `Dokument geändert: ${d.title}`;
    else return null;
    return { ...base, entityId: d.assetId, ref: owner?.nr ?? 'Anlage', text };
  }

  return { ...base, entityId: r.entity_id, ref: r.ref || 'Anlagen', text: r.text || 'Geändert' };
}
