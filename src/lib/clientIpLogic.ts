// Client-Adresse für die Bremsen (AP H5). Die App läuft hinter einem HTTPS-Reverse-Proxy (Caddy/Nginx) auf demselben Rechner:
// Ihr TCP-Gegenüber ist immer 127.0.0.1 – würde man danach drosseln, sperrte ein einziger Fehlversuch das ganze Werk aus.
// Deshalb gilt eine Adresse nur, wenn der Betreiber den Proxy ausdrücklich als vertrauenswürdig eingestellt hat:
//   CLIENT_IP_HEADER=x-real-ip      ein Kopfwert, den der Proxy IMMER selbst setzt/überschreibt (Caddy: header_up X-Real-IP {remote_host})
//   TRUSTED_PROXY_HOPS=1            Anzahl der Proxys, die X-Forwarded-For anhängen; gilt der Eintrag von rechts (nie der erste: der ist frei wählbar)
// Ohne beides werden alle Weiterleitungs-Köpfe ignoriert (nicht fälschbar) und die Adresse ist „unbekannt“.
import { isIP } from 'node:net';

export const UNKNOWN_IP = 'unbekannt';
export interface IpConfig { header?: string; hops?: number }

/** IPv4 unverändert, IPv4-in-IPv6 als IPv4, echte IPv6 auf das /64-Präfix (ein Anschluss hat Millionen Adressen) */
export function normalizeIp(raw: string): string | null {
  let s = raw.trim().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (s.startsWith('::ffff:') && isIP(s.slice(7)) === 4) s = s.slice(7);
  const kind = isIP(s);
  if (kind === 4) return s;
  if (kind !== 6) return null;
  let head = s, tail = '';
  if (s.includes('::')) { [head, tail] = s.split('::') as [string, string]; }
  const h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  const full = s.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  if (full.length < 4) return null;
  return `${full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '').toLowerCase()).join(':')}::/64`;
}

export function resolveClientIp(get: (name: string) => string | null, cfg: IpConfig): string {
  if (cfg.header) {
    const v = get(cfg.header.toLowerCase());
    return (v && normalizeIp(v.split(',')[0])) || UNKNOWN_IP;
  }
  const hops = cfg.hops ?? 0;
  if (hops >= 1) {
    const list = (get('x-forwarded-for') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (list.length >= hops) return normalizeIp(list[list.length - hops]) ?? UNKNOWN_IP;
  }
  return UNKNOWN_IP;
}

/** Einstellung aus der Umgebung lesen (bei jedem Aufruf, nichts im Browser) */
export function ipConfigFromEnv(env: Record<string, string | undefined>): IpConfig {
  const header = (env.CLIENT_IP_HEADER ?? '').trim().toLowerCase();
  const hops = Number((env.TRUSTED_PROXY_HOPS ?? '').trim());
  return { header: /^[a-z0-9-]{2,60}$/.test(header) ? header : undefined, hops: Number.isInteger(hops) && hops >= 1 && hops <= 5 ? hops : 0 };
}

/** Ohne bekannte Adresse teilen sich alle einen Eimer: dort gelten weitere Grenzen, damit niemand alle aussperrt */
export const ipLimit = (ip: string, n: number) => (ip === UNKNOWN_IP ? n * 20 : n);
