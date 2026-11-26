// Supabase-Typen für den Asset- & Instandhaltungs-Manager (passend zu supabase/migrations/*_assets.sql) + Umwandlung Zeile ⇄ App.
// Vorbereitet für den Umstieg: Die App nutzt im Prototyp noch den Browser-Speicher. Beim Umstieg
//   const supabase = createClient<AssetDatabase>(url, anonKey)   // nur anon/publishable Key im Frontend
// und die Aktionen in assetStore.ts durch die RPC-Funktionen ersetzen (asset_report_defect, asset_repaired, asset_record_check).
// Dateien: privater Bucket „asset-files“, Pfad <org_id>/<asset_id>/<uuid>-<dateiname>, Auslieferung nur per createSignedUrl.
import type { Asset, AssetAmpel, AssetContact, AssetDoc, AssetDocKind, AssetEvent, AssetEventKind, AssetKind, DokFile } from '../types';

type Json = string | number | boolean | null | { [k: string]: Json } | Json[];

export interface AssetRow {
  id: string; org_id: string; nr: string; kind: AssetKind; name: string; serial: string; location: string;
  workplace_id: string | null; mittel_id: string | null; photo_path: string | null; photo_sha256: string | null;
  check_kind: string; interval_months: number; warn_days: number; block_on_expiry: boolean;
  last_check: string | null; next_due: string | null;
  locked: boolean; lock_reason: string; locked_at: string | null; locked_by: string | null; needs_check: boolean;
  owner: string; service: AssetContact & Record<string, Json>; procurement: AssetContact & Record<string, Json>; note: string;
  active: boolean; retired_at: string | null; created_at: string; created_by: string; updated_at: string;
}
/** Zeile der Ansicht assets_with_status: berechnete Ampel + Resttage */
export interface AssetStatusRow extends AssetRow { ampel: AssetAmpel; days_left: number | null }
export interface AssetEventRow {
  id: string; org_id: string; asset_id: string; at: string; by_name: string; by_user: string | null; kind: AssetEventKind; text: string;
  result: 'io' | 'nio' | null; check_date: string | null; next_due: string | null; file_path: string | null; file_name: string | null; file_sha256: string | null;
}
export interface AssetDocumentRow {
  id: string; org_id: string; asset_id: string; title: string; kind: AssetDocKind; file_path: string; file_name: string; file_type: string; file_size: number; file_sha256: string;
  at: string; by_name: string; active: boolean;
}
type Insert<R, Opt extends keyof R> = Omit<R, Opt> & Partial<Pick<R, Opt>>;

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface AssetDatabase {
  public: {
    Tables: {
      assets: {
        Row: AssetRow;
        Insert: Insert<AssetRow, 'id' | 'serial' | 'workplace_id' | 'mittel_id' | 'photo_path' | 'photo_sha256' | 'check_kind' | 'interval_months' | 'warn_days' | 'block_on_expiry' | 'last_check' | 'next_due' | 'locked' | 'lock_reason' | 'locked_at' | 'locked_by' | 'needs_check' | 'service' | 'procurement' | 'note' | 'active' | 'retired_at' | 'created_at' | 'updated_at'>;
        Update: Partial<Omit<AssetRow, 'id' | 'org_id' | 'nr' | 'kind' | 'created_at' | 'created_by'>>;
        Relationships: [];
      };
      asset_events: {
        Row: AssetEventRow;
        Insert: Insert<AssetEventRow, 'id' | 'at' | 'by_user' | 'result' | 'check_date' | 'next_due' | 'file_path' | 'file_name' | 'file_sha256'>;
        Update: never;
        Relationships: [{ foreignKeyName: 'asset_events_asset_id_fkey'; columns: ['asset_id']; referencedRelation: 'assets'; referencedColumns: ['id'] }];
      };
      asset_documents: {
        Row: AssetDocumentRow;
        Insert: Insert<AssetDocumentRow, 'id' | 'kind' | 'file_type' | 'at' | 'active'>;
        Update: Pick<Partial<AssetDocumentRow>, 'title' | 'kind' | 'active'>;
        Relationships: [{ foreignKeyName: 'asset_documents_asset_id_fkey'; columns: ['asset_id']; referencedRelation: 'assets'; referencedColumns: ['id'] }];
      };
    };
    Views: { assets_with_status: { Row: AssetStatusRow; Relationships: [] } };
    Functions: {
      asset_report_defect: { Args: { p_asset: string; p_text: string; p_by: string; p_file_path?: string | null; p_file_sha256?: string | null }; Returns: AssetRow };
      asset_repaired: { Args: { p_asset: string; p_text: string; p_by: string }; Returns: AssetRow };
      asset_record_check: { Args: { p_asset: string; p_date: string; p_result: 'io' | 'nio'; p_note: string; p_by: string; p_file_path: string; p_file_name: string; p_file_sha256: string }; Returns: AssetRow };
    };
    Enums: { asset_kind: AssetKind; asset_event_kind: AssetEventKind; asset_doc_kind: AssetDocKind; asset_ampel: AssetAmpel };
    CompositeTypes: Record<string, never>;
  };
}

// ---------- Umwandlung Datenbank ⇄ App ----------
/** Datei-Pfad im Bucket → DokFile (id = Pfad, damit openStored/Signed-URL den Pfad kennt) */
const fileOf = (path: string | null, name: string | null, sha: string | null, type = 'application/octet-stream', size = 0): DokFile | null =>
  path ? { id: path, name: name ?? path.split('/').pop() ?? 'Datei', type, size, sha256: sha ?? '' } : null;
const contact = (c: Partial<AssetContact> | null | undefined): AssetContact => ({ name: c?.name ?? '', company: c?.company ?? '', phone: c?.phone ?? '', email: c?.email ?? '' });

export const rowToAsset = (r: AssetRow): Asset => ({
  id: r.id, nr: r.nr, kind: r.kind, name: r.name, serial: r.serial, location: r.location, workplaceId: r.workplace_id, mittelId: r.mittel_id,
  photo: fileOf(r.photo_path, null, r.photo_sha256, 'image/jpeg'), checkKind: r.check_kind, intervalMonths: r.interval_months, warnDays: r.warn_days,
  blockOnExpiry: r.block_on_expiry, lastCheck: r.last_check, nextDue: r.next_due, locked: r.locked, lockReason: r.lock_reason, lockedAt: r.locked_at,
  lockedBy: r.locked_by, needsCheck: r.needs_check, owner: r.owner, service: contact(r.service), procurement: contact(r.procurement), note: r.note,
  active: r.active, retiredAt: r.retired_at, createdAt: r.created_at, createdBy: r.created_by,
});

export const assetToInsert = (a: Asset, orgId: string): AssetDatabase['public']['Tables']['assets']['Insert'] => ({
  org_id: orgId, nr: a.nr, kind: a.kind, name: a.name, serial: a.serial, location: a.location, workplace_id: a.workplaceId, mittel_id: a.mittelId,
  check_kind: a.checkKind, interval_months: a.intervalMonths, warn_days: a.warnDays, block_on_expiry: a.blockOnExpiry, last_check: a.lastCheck, next_due: a.nextDue,
  owner: a.owner, service: { ...a.service }, procurement: { ...a.procurement }, note: a.note, created_by: a.createdBy,
});

export const rowToEvent = (r: AssetEventRow): AssetEvent => ({
  id: r.id, assetId: r.asset_id, at: r.at, by: r.by_name, kind: r.kind, text: r.text,
  ...(r.result ? { result: r.result } : {}), ...(r.check_date ? { checkDate: r.check_date } : {}), ...(r.kind === 'pruefung' ? { nextDue: r.next_due } : {}),
  file: fileOf(r.file_path, r.file_name, r.file_sha256),
});

export const rowToDoc = (r: AssetDocumentRow): AssetDoc => ({
  id: r.id, assetId: r.asset_id, title: r.title, kind: r.kind, at: r.at, by: r.by_name, active: r.active,
  file: { id: r.file_path, name: r.file_name, type: r.file_type, size: r.file_size, sha256: r.file_sha256 },
});

/** Speicherpfad für eine neue Datei (eindeutig, nie überschreiben) */
export const storagePath = (orgId: string, assetId: string, fileName: string, uuid: string) =>
  `${orgId}/${assetId}/${uuid}-${fileName.normalize('NFKD').replace(/[^\w.-]+/g, '_').slice(-80)}`;
