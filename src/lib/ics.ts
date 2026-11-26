// Kalender-Dateien (.ics) nach RFC 5545 – ohne Fremd-Paket, läuft im Browser und auf dem Server (Next.js-Route).
// Zeiten werden als UTC geschrieben (…Z), umgerechnet aus Wiener Ortszeit – so stimmt der Termin in Outlook, Apple und Google
// unabhängig von der Zeitzone des Servers. Erinnerung: 1 Tag und 1 Stunde vorher.

export interface IcsEvent {
  uid: string;
  /** Datum YYYY-MM-DD und Uhrzeit HH:MM in Ortszeit (Europe/Vienna) */
  date: string; time: string; durationMin: number;
  title: string; location?: string; description?: string;
  organizer?: { name: string; email?: string };
  attendees?: { name: string; email?: string }[];
  /** Erhöhen, wenn sich der Termin ändert (Kalender aktualisieren statt doppelt eintragen) */
  sequence?: number;
  cancelled?: boolean;
}

/** Offset der Zeitzone in Minuten zu einem UTC-Zeitpunkt (z. B. +60 im Winter, +120 im Sommer für Wien) */
function tzOffsetMin(utcMs: number, tz: string): number {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(utcMs));
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value);
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second'));
  return Math.round((asUtc - utcMs) / 60000);
}
/** Ortszeit (Datum + Uhrzeit in tz) → UTC-Millisekunden, auch an den Umstellungstagen korrekt */
export function localToUtc(date: string, time: string, tz = 'Europe/Vienna'): number {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = (time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off1 = tzOffsetMin(guess - 0, tz);
  const t1 = guess - off1 * 60000;
  const off2 = tzOffsetMin(t1, tz);
  return guess - off2 * 60000;
}
const utcStamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (x: string) => x.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/** Zeilen nach 75 Oktetts falten (UTF-8, ohne Zeichen zu zerteilen) */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = []; let cur = ''; let len = 0; let limit = 75;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (len + n > limit) { out.push(cur); cur = ''; len = 0; limit = 74; }
    cur += ch; len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const cn = (x: string) => `"${x.replace(/"/g, "'")}"`;

export function buildIcs(events: IcsEvent[], calName = 'ALL I CAN Schulungen', now = Date.now()): string {
  const L: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ALL I CAN//Schulungen//DE', 'CALSCALE:GREGORIAN', `METHOD:${events.some((e) => e.cancelled) ? 'CANCEL' : 'PUBLISH'}`, `X-WR-CALNAME:${esc(calName)}`];
  for (const e of events) {
    const start = localToUtc(e.date, e.time);
    const end = start + Math.max(15, e.durationMin) * 60000;
    L.push('BEGIN:VEVENT', `UID:${e.uid}@allican`, `DTSTAMP:${utcStamp(now)}`, `DTSTART:${utcStamp(start)}`, `DTEND:${utcStamp(end)}`, `SEQUENCE:${e.sequence ?? 0}`,
      `SUMMARY:${esc(e.title)}`, `STATUS:${e.cancelled ? 'CANCELLED' : 'CONFIRMED'}`);
    if (e.location) L.push(`LOCATION:${esc(e.location)}`);
    if (e.description) L.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.organizer) L.push(`ORGANIZER;CN=${cn(e.organizer.name)}:${e.organizer.email ? `mailto:${e.organizer.email}` : 'mailto:noreply@invalid'}`);
    for (const a of e.attendees ?? []) if (a.email) L.push(`ATTENDEE;CN=${cn(a.name)};ROLE=REQ-PARTICIPANT:mailto:${a.email}`);
    if (!e.cancelled) {
      for (const [trig, txt] of [['-P1D', 'morgen'], ['-PT1H', 'in 1 Stunde']] as const) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:${trig}`, `DESCRIPTION:${esc(`Schulung ${txt}: ${e.title}`)}`, 'END:VALARM');
    }
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

/** Datei im Browser speichern */
export function downloadIcs(name: string, ics: string) {
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name.replace(/[^\w.-]+/g, '_'); document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
