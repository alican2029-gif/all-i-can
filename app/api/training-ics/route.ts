// Kalender-Datei (.ics) für Schulungstermine – serverseitig erzeugt (z. B. als Mail-Anhang oder Download-Link).
// Die App erzeugt dieselbe Datei auch direkt im Browser (offline-fähig); beide nutzen src/lib/ics.ts (RFC 5545, ohne Fremd-Paket).
//
// POST /api/training-ics   Body: { calName?: string, events: IcsEvent[] }   → text/calendar (Anhang)
// Später mit Supabase: GET /api/training-ics?session=<id> liest den Termin aus der Datenbank (siehe unten, noch nicht aktiv).
import { buildIcs, type IcsEvent } from '../../../src/lib/ics';
import { parseJsonObject } from '../../../src/lib/jsonBodyLogic';
import { fail, throttleIp } from '../../../src/lib/server/supa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
function clean(e: Partial<IcsEvent>): IcsEvent | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str(e.date, 10)) || !/^\d{2}:\d{2}$/.test(str(e.time, 5))) return null;
  const dur = Number(e.durationMin);
  if (!Number.isFinite(dur) || dur < 15 || dur > 24 * 60) return null;
  const title = str(e.title, 200).trim();
  if (!title) return null;
  return {
    uid: str(e.uid, 100).replace(/[^\w.-]/g, '') || `schulung-${e.date}-${e.time}`, date: e.date!, time: e.time!, durationMin: dur, title,
    location: str(e.location, 200), description: str(e.description, 2000),
    organizer: e.organizer ? { name: str(e.organizer.name, 100), email: str(e.organizer.email, 200) || undefined } : undefined,
    attendees: Array.isArray(e.attendees) ? e.attendees.slice(0, 100).map((a) => ({ name: str(a?.name, 100), email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(a?.email, 200)) ? str(a?.email, 200) : undefined })) : [],
    sequence: Number.isInteger(e.sequence) ? e.sequence : 0, cancelled: e.cancelled === true,
  };
}

export async function POST(req: Request): Promise<Response> {
  try { throttleIp('ics', req, 60); } catch (e) { return fail(e); }   // offen ohne Anmeldung: Bremse je Client-Adresse (H5)
  const body = await parseJsonObject(req);
  if (!body) return Response.json({ error: 'Kein gültiges JSON-Objekt' }, { status: 400 });
  const raw = Array.isArray(body.events) ? body.events.slice(0, 50) : [];
  const events = raw.map((e) => clean((e ?? {}) as Partial<IcsEvent>)).filter((e): e is IcsEvent => !!e);
  if (!events.length) return Response.json({ error: 'Kein gültiger Termin (Datum JJJJ-MM-TT, Uhrzeit HH:MM, Dauer 15–1440 min, Titel)' }, { status: 400 });
  const ics = buildIcs(events, str(body.calName, 80) || 'ALL I CAN Schulungen');
  const name = `Schulung-${events[0].date}.ics`;
  return new Response(ics, { status: 200, headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } });
}

export async function GET(): Promise<Response> {
  // Mit Supabase: Termin per ?session=<id> lesen (mit dem Login der anfragenden Person, damit RLS greift),
  // in IcsEvent umwandeln (sessionEvent in src/lib/skillLogic.ts) und wie oben zurückgeben.
  return Response.json({ error: 'Noch nicht aktiv – im Prototyp liegen die Termine im Browser. POST mit den Termindaten verwenden.' }, { status: 501 });
}
