// Vorprüfung gewählter Foto-Dateien mit klarem Grund (vor dem Dekodieren): leer, Format nicht erlaubt, zu groß.
export const PHOTO_MAX_BYTES = 20 * 1024 * 1024;
const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'];
const OK_EXT = /\.(jpe?g|png|webp|gif|heic|heif)$/i;

export interface PhotoFileInfo { name: string; type: string; size: number }

/** Deutscher Grund, warum die Datei nicht als Foto genommen wird, oder null */
export function photoFileError(f: PhotoFileInfo): string | null {
  if (f.size === 0) return `„${f.name}“ ist leer (0 Byte) – bitte ein anderes Foto wählen.`;
  const typeOk = OK_TYPES.includes(f.type.toLowerCase());
  const extOk = OK_EXT.test(f.name);
  if (!typeOk && !(f.type === '' && extOk)) {
    const ext = /\.([^.]+)$/.exec(f.name)?.[1];
    return `„${f.name}“: Format${ext ? ` .${ext.toLowerCase()}` : ''} nicht erlaubt – erlaubt sind JPG, PNG, WebP, GIF und HEIC.`;
  }
  if (f.size > PHOTO_MAX_BYTES) return `„${f.name}“ ist zu groß (${(f.size / 1048576).toFixed(1).replace('.', ',')} MB, maximal ${PHOTO_MAX_BYTES / 1048576} MB).`;
  return null;
}

/** Grund, wenn die Datei zwar erlaubt aussieht, sich aber nicht als Bild öffnen lässt */
export const photoDecodeError = (name: string): string => `„${name}“ lässt sich nicht als Bild öffnen – Datei beschädigt oder falsches Format.`;
