// Weiterleitung der App an die lokale KI (Ollama) auf demselben Rechner wie der App-Server.
// Vorteil: Der Browser spricht nur mit der App (gleiche Adresse) – keine CORS-Probleme,
// und auch Handys im WLAN (npm run handy) nutzen die KI des Rechners. Erlaubt sind nur „tags“ und „chat“.
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const HOST = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/+$/, '').replace(/^(?!https?:\/\/)/, 'http://');
const ALLOWED = new Set(['tags', 'chat']);

async function forward(req: NextRequest, name: string) {
  if (!ALLOWED.has(name)) return NextResponse.json({ error: 'Nicht erlaubt' }, { status: 404 });
  try {
    const init: RequestInit = { method: name === 'chat' ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' } };
    if (name === 'chat') {
      const body = await req.json();
      // Nur die Felder weitergeben, die die App braucht
      init.body = JSON.stringify({ model: body.model, messages: body.messages, stream: false, format: body.format, options: body.options, keep_alive: body.keep_alive });
    }
    const r = await fetch(`${HOST}/api/${name}`, { ...init, signal: AbortSignal.timeout(290_000) });
    const text = await r.text();
    return new NextResponse(text, { status: r.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: `Ollama nicht erreichbar unter ${HOST} (${(e as Error).message}). Läuft die Ollama-App auf diesem Rechner?` }, { status: 502 });
  }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ name: string }> }) { return forward(req, (await ctx.params).name); }
export async function POST(req: NextRequest, ctx: { params: Promise<{ name: string }> }) { return forward(req, (await ctx.params).name); }
