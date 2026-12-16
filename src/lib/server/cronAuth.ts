// Schlüsselprüfung für Läufe von n8n oder einem Linux-Cronjob (/api/notify, /api/maintenance): Authorization: Bearer <CRON_SECRET>, mindestens 24 Zeichen.
import { timingSafeEqual } from 'node:crypto';

export function cronAuthorized(req: Request): boolean {
  const secret = (process.env.CRON_SECRET ?? '').trim();
  if (secret.length < 24) return false;
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}
