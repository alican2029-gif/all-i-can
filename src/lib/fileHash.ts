/** SHA-256 einer Datei als Hex (Web Crypto) – für Datei-Zuordnungen im Speicher der Firma */
export async function sha256Hex(b: Blob): Promise<string> {
  const h = await globalThis.crypto.subtle.digest('SHA-256', await b.arrayBuffer());
  return Array.from(new Uint8Array(h), (x) => x.toString(16).padStart(2, '0')).join('');
}
