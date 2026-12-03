// Bereich „dateien“ (AP 1j): Dateien im privaten Supabase-Bucket „files“. Migration supabase/migrations/*_dateien.sql.
//   Ablage:   Pfad <org_id>/<sha256> (inhaltsadressiert, nie änderbar oder löschbar), Zuordnung Schlüssel → Inhalt in file_objects
//             über die RPC file_register (prüft, dass das Objekt im Bucket liegt).
//   Abruf:    signierter Link mit 60 s Gültigkeit, danach im Zwischenspeicher dieses Geräts (IndexedDB).
//   Umzug:    Dateien, die nur auf diesem Gerät liegen (aus der Zeit vor 1j), werden beim ersten Abruf durch die Firma hochgeladen.
// Der Bereich hat keine eigenen Slices: Verweise in den Fachdaten („local/<id>“ bzw. DokFile mit id und SHA-256) bleiben gleich.
import { registerFileCloud } from '../fileStore';
import { sha256 } from '../util';
import { backendOf, getActiveOrg, registerAdapter } from './adapter';
import { sb } from './client';

const AREA = 'dateien' as const;
const BUCKET = 'files';
const URL_SECONDS = 60;
/** Schlüssel → SHA-256 der aktiven Firma */
let known = new Map<string, string>();
let knownOrg: string | null = null;

async function sha256Hex(b: Blob): Promise<string> {
  const buf = await b.arrayBuffer();
  if (globalThis.crypto?.subtle) {
    const h = await globalThis.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return sha256(bin);
}
const orgOrThrow = () => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma angemeldet');
  return o;
};

async function upload(key: string, blob: Blob): Promise<void> {
  const org = orgOrThrow();
  const sha = await sha256Hex(blob);
  if (known.get(key) === sha) return;
  const up = await sb().storage.from(BUCKET).upload(`${org}/${sha}`, blob, { contentType: blob.type || 'application/octet-stream', upsert: false });
  // Gleicher Inhalt liegt schon im Bucket (inhaltsadressiert) – das ist kein Fehler
  if (up.error && !/exist|duplicate|409/i.test(`${up.error.message} ${(up.error as { statusCode?: string }).statusCode ?? ''}`)) throw up.error;
  const { error } = await sb().rpc('file_register', { p_org: org, p_key: key, p_sha256: sha, p_size: blob.size, p_mime: blob.type || '' });
  if (error) throw error;
  known.set(key, sha);
}

async function shaOf(key: string): Promise<string | undefined> {
  const org = orgOrThrow();
  if (knownOrg === org && known.has(key)) return known.get(key);
  const { data, error } = await sb().from('file_objects').select('sha256').eq('org_id', org).eq('file_key', key).maybeSingle();
  if (error) throw error;
  if (data?.sha256) known.set(key, data.sha256);
  return data?.sha256;
}

async function download(key: string): Promise<Blob | undefined> {
  const org = orgOrThrow();
  const sha = await shaOf(key);
  if (!sha) return undefined;
  const s = await sb().storage.from(BUCKET).createSignedUrl(`${org}/${sha}`, URL_SECONDS);
  if (s.error || !s.data?.signedUrl) throw s.error ?? new Error('Kein Link zur Datei');
  const r = await fetch(s.data.signedUrl);
  if (!r.ok) throw new Error(`Datei nicht abrufbar (${r.status})`);
  return r.blob();
}

/** Datei aus dem Zwischenspeicher dieses Geräts, die die Daten der angemeldeten Firma gerade abrufen, aber noch nicht im Storage liegt:
 *  einmalig hochladen (Umzug aus der Zeit vor 1j). Nur abgerufene Schlüssel – der Zwischenspeicher ist nicht nach Firmen getrennt. */
const adopting = new Set<string>();
function adopt(key: string, blob: Blob): void {
  if (known.has(key) || adopting.has(key) || !blob.size || blob.size > 26214400) return;
  adopting.add(key);
  void upload(key, blob).catch(() => undefined).finally(() => adopting.delete(key));
}

registerAdapter({
  area: AREA, slices: [],
  load: async (orgId) => {
    const { data, error } = await sb().from('file_objects').select('file_key, sha256').eq('org_id', orgId);
    if (error) throw error;
    known = new Map((data ?? []).map((r: { file_key: string; sha256: string }) => [r.file_key, r.sha256]));
    knownOrg = orgId;
    return {};
  },
});

registerFileCloud({ active: () => backendOf(AREA) === 'supabase', upload, download, adopt });
