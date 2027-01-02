// Bereich „dateien“ (AP 1j): Dateien im privaten Supabase-Bucket „files“. Migration supabase/migrations/*_dateien.sql.
//   Ablage:   Pfad <org_id>/<sha256> (inhaltsadressiert, nie änderbar oder löschbar), Zuordnung Schlüssel → Inhalt in file_objects
//             über die RPC file_register (prüft, dass das Objekt im Bucket liegt).
//   Abruf:    signierter Link mit 60 s Gültigkeit, danach im Zwischenspeicher dieses Geräts (IndexedDB).
//   Umzug:    Dateien, die nur auf diesem Gerät liegen (aus der Zeit vor 1j), werden beim ersten Abruf durch die Firma hochgeladen.
// Der Bereich hat keine eigenen Slices: Verweise in den Fachdaten („local/<id>“ bzw. DokFile mit id und SHA-256) bleiben gleich.
import { registerFileCloud } from '../fileStore';
import { sha256 } from '../util';
import { fetchAllPages, uploadFile, type StorageErrorLike, type UploadDeps } from '../fileUploadLogic';
import { storageBlob } from '../uploadAllow';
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

const uploadDeps = (org: string): UploadDeps => ({
  hash: sha256Hex,
  known,
  lookup: async (key) => {
    const { data, error } = await sb().from('file_objects').select('sha256').eq('org_id', org).eq('file_key', key).maybeSingle();
    if (error) throw error;
    return (data?.sha256 as string | undefined) ?? undefined;
  },
  put: async (sha, blob) => ({
    error: (await sb().storage.from(BUCKET).upload(`${org}/${sha}`, blob, { contentType: blob.type, upsert: false })).error as StorageErrorLike | null,
  }),
  register: async (key, sha, blob) => {
    const { error } = await sb().rpc('file_register', { p_org: org, p_key: key, p_sha256: sha, p_size: blob.size, p_mime: blob.type || '' });
    if (error) throw error;
  },
});

async function upload(key: string, blob: Blob): Promise<void> {
  const org = orgOrThrow();
  await uploadFile(key, await storageBlob(blob), uploadDeps(org));
}

/** Wird fertig, sobald file_objects der Firma geladen ist (Abruf der Fachdaten läuft parallel dazu). */
const loadedWaiters = new Map<string, { promise: Promise<void>; done: () => void }>();
function loadedFor(org: string): Promise<void> {
  if (knownOrg === org) return Promise.resolve();
  let w = loadedWaiters.get(org);
  if (!w) {
    let done!: () => void;
    const promise = new Promise<void>((r) => { done = r; });
    w = { promise, done };
    loadedWaiters.set(org, w);
  }
  return w.promise;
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
  const s = await sb().storage.from(BUCKET).createSignedUrl(`${org}/${sha}`, URL_SECONDS, { download: true });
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
  void (async () => {
    const org = orgOrThrow();
    // Erst den Abruf von file_objects abwarten (läuft parallel zu den Fachdaten), sonst wäre „known“ beim kalten Reload noch leer
    await Promise.race([loadedFor(org), new Promise<void>((r) => setTimeout(r, 10000))]);
    if (known.has(key) && knownOrg === org) return;
    await uploadFile(key, await storageBlob(blob), uploadDeps(org), true);
  })()
    .catch((e) => console.warn(`Datei ${key} konnte nicht in den Speicher übernommen werden:`, e instanceof Error ? e.message : e))
    .finally(() => adopting.delete(key));
}

registerAdapter({
  area: AREA, slices: [],
  load: async (orgId) => {
    // seitenweise (PostgREST: höchstens 1000 Zeilen je Abfrage), stabile Reihenfolge über id
    const data = await fetchAllPages<{ file_key: string; sha256: string }>(async (from, to) => {
      const { data: rows, error } = await sb().from('file_objects').select('file_key, sha256').eq('org_id', orgId).order('id').range(from, to);
      if (error) throw error;
      return (rows ?? []) as { file_key: string; sha256: string }[];
    });
    known = new Map(data.map((r: { file_key: string; sha256: string }) => [r.file_key, r.sha256]));
    knownOrg = orgId;
    loadedWaiters.get(orgId)?.done();
    loadedWaiters.delete(orgId);
    return {};
  },
});

registerFileCloud({ active: () => backendOf(AREA) === 'supabase', upload, download, adopt });
