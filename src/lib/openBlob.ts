// Gespeicherte Datei zeigen: PDF und Bilder im neuen Tab, alles andere als Download. Eine blob:-Adresse gehört zur Herkunft der App –
// HTML oder SVG darin könnte Skripte mit den Rechten der angemeldeten Person ausführen und wird deshalb nie geöffnet.
import { canShowInline } from './uploadAllow';

export function openBlob(blob: Blob, name: string, download = false): void {
  const inline = !download && canShowInline(blob.type);
  const url = URL.createObjectURL(inline ? blob : new Blob([blob], { type: 'application/octet-stream' }));
  if (inline) window.open(url, '_blank', 'noopener');
  else { const a = document.createElement('a'); a.href = url; a.download = name || 'Datei'; document.body.appendChild(a); a.click(); a.remove(); }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
