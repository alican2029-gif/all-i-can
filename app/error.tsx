'use client';
// Auffangseite für Fehler außerhalb der Werkzeuge (AP H3): ohne Fehlertext, nur Neu laden.
import { useEffect } from 'react';
import { ErrorPanel } from '../src/components/ErrorBoundary';

export default function Error({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => { console.error('[app] Fehler abgefangen:', error.digest ?? error.name); }, [error]);
  return <ErrorPanel full />;
}
