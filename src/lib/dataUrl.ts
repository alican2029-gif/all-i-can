// data:-URLs ohne fetch in Bytes/Blob umwandeln. Die CSP sperrt data: in connect-src (bewusst), fetch(dataUrl) scheitert daher
// mit „Failed to fetch“. Alle Stellen, die ein Foto aus einer data-URL hochladen, nutzen diese Funktionen.

/** Fehlertext (deutsch), wenn der String keine base64-data-URL ist, sonst null */
export function dataUrlError(url: string): string | null {
  if (typeof url !== 'string' || !url.startsWith('data:')) return 'Das Foto liegt nicht als data-URL vor.';
  const comma = url.indexOf(',');
  if (comma < 0) return 'Die data-URL des Fotos ist unvollständig.';
  if (!/;base64$/i.test(url.slice(5, comma))) return 'Die data-URL des Fotos ist nicht base64-codiert.';
  return null;
}

/** Medientyp und Bytes einer base64-data-URL; wirft einen deutschen Fehler bei ungültiger Eingabe */
export function dataUrlToBytes(url: string): { mime: string; bytes: Uint8Array } {
  const err = dataUrlError(url);
  if (err) throw new Error(err);
  const comma = url.indexOf(',');
  const mime = url.slice(5, comma).split(';')[0] || 'application/octet-stream';
  let bin: string;
  try { bin = atob(url.slice(comma + 1)); } catch { throw new Error('Die data-URL des Fotos ist beschädigt.'); }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { mime, bytes };
}

export function dataUrlToBlob(url: string): Blob {
  const { mime, bytes } = dataUrlToBytes(url);
  return new Blob([bytes as BlobPart], { type: mime });
}
