// Web NFC (nur Chrome auf Android mit https). Ohne Unterstützung öffnet das Handy den Link vom Tag selbst.
interface NdefRecord { recordType: string; encoding?: string; data?: DataView }
interface NdefReader {
  scan(o: { signal: AbortSignal }): Promise<void>;
  write(m: { records: { recordType: 'url'; data: string }[] }, o: { signal: AbortSignal }): Promise<void>;
  onreading: ((e: { message: { records: NdefRecord[] } }) => void) | null;
}
const Reader = () => (typeof window === 'undefined' ? undefined : (window as unknown as { NDEFReader?: new () => NdefReader }).NDEFReader);
export const nfcSupported = () => !!Reader();

/** Liest Tags, bis `signal` abbricht; braucht eine Nutzer-Geste (Knopfdruck) */
export async function scanTags(onText: (text: string) => void, signal: AbortSignal): Promise<void> {
  const R = Reader();
  if (!R) throw new Error('NFC wird nicht unterstützt');
  const r = new R();
  r.onreading = (e) => {
    const rec = e.message.records.find((x) => ['url', 'absolute-url', 'text'].includes(x.recordType) && x.data);
    onText(rec ? new TextDecoder(rec.encoding || 'utf-8').decode(rec.data) : '');
  };
  await r.scan({ signal });
}
export async function writeTag(url: string): Promise<void> {
  const R = Reader();
  if (!R) throw new Error('NFC wird nicht unterstützt');
  await new R().write({ records: [{ recordType: 'url', data: url }] }, { signal: AbortSignal.timeout(20000) });
}
