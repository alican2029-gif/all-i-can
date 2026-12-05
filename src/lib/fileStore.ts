// Datei-Speicher der App: Zeichnungen, Dokument-Dateien, Prüfkarten-Fotos, Prüfmittel-Bilder, Anlagen-Dateien.
// Schnittstelle put/get/del mit einem Schlüssel (z. B. „dok:<id>“). Ohne Supabase liegen die Dateien im Browser (IndexedDB).
// Mit dem Bereich „dateien“ auf Supabase (AP 1j) lädt putFile in den privaten Bucket „files“ (Pfad <org>/<sha256>) und trägt
// den Schlüssel per file_register ein; getFile holt über einen signierten, befristeten Link. IndexedDB ist dann nur noch Zwischenspeicher
// dieses Geräts. Gelöscht wird am Server nie (delFile leert nur den Zwischenspeicher) – Nachweise bleiben erhalten.
const DB = 'allican.files';
const STORE = 'files';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const q = f(t.objectStore(STORE));
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
const idbPut = (id: string, blob: Blob) => tx('readwrite', (s) => s.put(blob, id));
const idbGet = (id: string) => tx<Blob | undefined>('readonly', (s) => s.get(id) as IDBRequest<Blob | undefined>);
const idbDel = (id: string) => tx('readwrite', (s) => s.delete(id));

// ---------- Supabase Storage (registriert von src/lib/db/dateien.ts) ----------
export interface FileCloud {
  active(): boolean;
  upload(key: string, blob: Blob): Promise<void>;
  download(key: string): Promise<Blob | undefined>;
  /** Datei nur auf diesem Gerät, aber von den Daten der Firma abgerufen → im Hintergrund hochladen */
  adopt(key: string, blob: Blob): void;
}
let cloud: FileCloud | null = null;
export const registerFileCloud = (c: FileCloud) => { cloud = c; };
const fileCloud = () => (cloud?.active() ? cloud : null);

export async function putFile(id: string, blob: Blob): Promise<void> {
  await idbPut(id, blob);
  const c = fileCloud();
  if (c) await c.upload(id, blob);
}
export async function getFile(id: string): Promise<Blob | undefined> {
  const local = await idbGet(id).catch(() => undefined);
  const c = fileCloud();
  if (local) { c?.adopt(id, local); return local; }
  if (!c) return undefined;
  const b = await c.download(id);
  if (b) void idbPut(id, b).catch(() => undefined);
  return b;
}
/** Zwischenspeicher dieses Geräts direkt (Videos, AP 5k: eigener Bucket über src/lib/videoStore.ts) */
export const cachePut = idbPut;
export const cacheGet = (id: string) => idbGet(id).catch(() => undefined);
/** Nur der Zwischenspeicher dieses Geräts – am Server wird nie gelöscht */
export const delFile = (id: string) => idbDel(id);

export const blobToBase64 = (b: Blob): Promise<string> =>
  new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
