export type ToastKind = 'ok' | 'warn' | 'err';
export interface ToastMsg { id: number; text: string; kind: ToastKind }

let seq = 0;
const subs = new Set<(t: ToastMsg) => void>();

export const toast = (text: string, kind: ToastKind = 'ok') => {
  const t = { id: ++seq, text, kind };
  subs.forEach((f) => f(t));
};
export const onToast = (f: (t: ToastMsg) => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
