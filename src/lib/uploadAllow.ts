// Erlaubte Dateitypen für Anhänge (Dokumente, Anlagen). Eine einzige Liste für Eingabefeld, Speicher-Prüfung und die
// Bucket-Migration (supabase/migrations/20270102110000_files_bucket_mime.sql). Bewusst nicht erlaubt: SVG, HTML, Skripte, Programme.
// Geprüft werden Endung, MIME-Typ UND die ersten Bytes der Datei – eine umbenannte .exe mit „application/pdf“ kommt nicht durch.
export interface UploadKind { ext: string; mimes: readonly string[]; sig: 'pdf' | 'png' | 'jpeg' | 'webp' | 'zip' | 'ole' }

export const UPLOAD_KINDS: readonly UploadKind[] = [
  { ext: 'pdf', mimes: ['application/pdf'], sig: 'pdf' },
  { ext: 'doc', mimes: ['application/msword'], sig: 'ole' },
  { ext: 'docx', mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'], sig: 'zip' },
  { ext: 'xls', mimes: ['application/vnd.ms-excel'], sig: 'ole' },
  { ext: 'xlsx', mimes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], sig: 'zip' },
  { ext: 'jpg', mimes: ['image/jpeg'], sig: 'jpeg' },
  { ext: 'jpeg', mimes: ['image/jpeg'], sig: 'jpeg' },
  { ext: 'png', mimes: ['image/png'], sig: 'png' },
  { ext: 'webp', mimes: ['image/webp'], sig: 'webp' },
];
/** Alle erlaubten MIME-Typen (für den Bucket) */
export const UPLOAD_MIMES: readonly string[] = [...new Set(UPLOAD_KINDS.flatMap((k) => k.mimes))];
/** Wert für <input accept> */
export const UPLOAD_ACCEPT = UPLOAD_KINDS.map((k) => '.' + k.ext).join(',');
export const UPLOAD_LABEL = 'Word, Excel, PDF oder Bild (JPG, PNG, WebP)';

const extOf = (name: string) => (/\.([A-Za-z0-9]+)$/.exec(name.trim())?.[1] ?? '').toLowerCase();
const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
function signatureOk(sig: UploadKind['sig'], b: Uint8Array): boolean {
  switch (sig) {
    case 'pdf': return startsWith(b, [0x25, 0x50, 0x44, 0x46]);                               // %PDF
    case 'png': return startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'jpeg': return startsWith(b, [0xff, 0xd8, 0xff]);
    case 'webp': return startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8);   // RIFF....WEBP
    case 'zip': return startsWith(b, [0x50, 0x4b, 0x03, 0x04]);                              // docx/xlsx sind ZIP-Pakete
    case 'ole': return startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);      // doc/xls (OLE)
  }
}

/** Typen ohne Aussage: Browser liefern sie, wenn das Betriebssystem die Endung nicht kennt (z. B. Word ohne installiertes Office) */
const isGeneric = (mime: string) => mime === '' || mime === 'application/octet-stream';
const baseMime = (mime: string) => (mime || '').split(';')[0].trim().toLowerCase();

/** Fehlertext oder null, wenn Endung und MIME-Typ zusammenpassen (ohne Inhalt – schnell, synchron). Ein nichtssagender Typ entscheidet nicht. */
export function uploadTypeError(name: string, mime: string, exts?: readonly string[], label = UPLOAD_LABEL): string | null {
  const kind = UPLOAD_KINDS.find((k) => k.ext === extOf(name) && (!exts || exts.includes(k.ext)));
  if (!kind) return `Dieser Dateityp ist nicht erlaubt. Möglich: ${label}.`;
  const m = baseMime(mime);
  if (!isGeneric(m) && !kind.mimes.includes(m)) return `Die Datei „${name}“ ist nicht das, wonach sie aussieht (Typ ${m}). Möglich: ${label}.`;
  return null;
}

export type CheckedUpload = { ok: true; blob: Blob; mime: string } | { ok: false; msg: string };
/** Vollständige Prüfung (Endung, MIME-Typ, Dateianfang). Liefert die Datei mit dem festen Typ aus der Liste – nie mit dem Typ des Browsers. */
export async function checkUpload(file: File, exts?: readonly string[], label = UPLOAD_LABEL): Promise<CheckedUpload> {
  const e = uploadTypeError(file.name, file.type, exts, label);
  if (e) return { ok: false, msg: e };
  const kind = UPLOAD_KINDS.find((k) => k.ext === extOf(file.name))!;
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (!signatureOk(kind.sig, head)) return { ok: false, msg: `Der Inhalt von „${file.name}“ passt nicht zum Dateityp. Möglich: ${label}.` };
  const mime = kind.mimes[0];
  return { ok: true, mime, blob: file.type === mime ? file : new Blob([file], { type: mime }) };
}

/** Alles, was der Bucket „files“ annimmt (== allowed_mime_types der Migration; uploadAllow.test.ts vergleicht) */
export const BUCKET_MIMES: readonly string[] = [...UPLOAD_MIMES, 'image/vnd.dxf', 'application/dxf', 'model/stl', 'model/step'];
/**
 * Letzte Stelle vor dem Storage: liefert den Blob mit einem erlaubten Typ oder wirft. Der Typ muss AM BLOB stehen – supabase-js schickt Blobs
 * als Formular und beachtet die Option contentType dabei nicht.
 */
export async function storageBlob(blob: Blob): Promise<Blob> {
  const m = baseMime(blob.type);
  if (BUCKET_MIMES.includes(m)) return blob.type === m ? blob : new Blob([blob], { type: m });
  if (isGeneric(m)) {
    const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    const kind = UPLOAD_KINDS.find((k) => k.sig !== 'zip' && k.sig !== 'ole' && signatureOk(k.sig, head));
    if (kind) return new Blob([blob], { type: kind.mimes[0] });
  }
  throw new Error(`Dieser Dateityp ist im Datei-Speicher nicht erlaubt${m ? ` (${m})` : ''}.`);
}

/** Nur diese Typen dürfen im Browser angezeigt werden; alles andere (auch HTML/SVG aus Altbestand) wird immer heruntergeladen */
const INLINE_MIMES: readonly string[] = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
export const canShowInline = (mime: string) => INLINE_MIMES.includes(baseMime(mime));
