// Weiterleitung alter Adressen (Lesezeichen, gedruckte QR-Codes, Links in Mails) auf das neue, eigenständige Werkzeug.
import { useEffect } from 'react';
import { go } from '../lib/router';
import { Empty } from './ui';

export function Redirect({ to }: { to: string }) {
  useEffect(() => { go(to); }, [to]);
  return <Empty>Weiterleitung …</Empty>;
}
