'use client';
// Letzte Auffangseite, wenn schon das Layout scheitert (AP H3): eigenes <html>, nur feste Texte.
export default function GlobalError() {
  return (
    <html lang="de">
      <body style={{ fontFamily: 'system-ui, sans-serif', background: '#f8fafc', margin: 0 }}>
        <div role="alert" style={{ maxWidth: 520, margin: '96px auto', padding: 24, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 16, textAlign: 'center' }}>
          <h1 style={{ fontSize: 18, color: '#0f172a' }}>Hier ist etwas schiefgelaufen</h1>
          <p style={{ fontSize: 14, color: '#334155' }}>Bitte laden Sie die Seite neu. Gespeicherte Daten sind nicht betroffen.</p>
          <button type="button" onClick={() => location.reload()} style={{ marginTop: 12, padding: '8px 16px', borderRadius: 12, border: 0, background: '#00616d', color: '#fff', fontWeight: 600 }}>Seite neu laden</button>
        </div>
      </body>
    </html>
  );
}
