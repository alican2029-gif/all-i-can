# QA-Briefing ALL I CAN (Stand 17.12.2026)

Damit QA-Läufe keine Schein-Fehler melden: Das Folgende ist **gewollt**.

- **Keine Selbst-Registrierung.** Konten legt nur Host/Administrator an (Einladung); es gibt keine öffentliche Anmeldeseite.
- **Nie löschen.** Kein `DELETE` (`no_delete`-Trigger, Rechte entzogen), nur deaktivieren/archivieren. Freigegebenes ist unveränderlich. Ein fehlender „Löschen“-Knopf ist kein Fehler.
- **KI standardmäßig aus.** Firmenschalter und Module (Feature-Flags) sind zunächst aus; KI-Antworten sind nur Entwürfe („Prüfen & Übernehmen“). Fehlende KI-Antwort ohne Schalter ist kein Fehler.
- **Kein Input von außen.** Keine ERP-/Lager-/Artikelimporte; nur CSV-Import (Artikel/Lieferanten) und KI-Datei-Import mit Vorschau.
- **Gäste ohne Konto** nur in Live-Sitzungen und den dafür nötigen Routen (`/api/live/*`, `/api/devices/pair`, `/api/auth/failed`, `/api/training-ics`): bewusst ohne Anmeldung, mit Bremse je Adresse.
- **Test-Präfix `[QA]`** für alles, was ein Test anlegt; wegen „nie löschen“ bleibt es bestehen und wird deaktiviert.
- **Testumgebung:** ausschließlich lokal (PG16 im Docker, `localhost:3001`, Tablet `127.0.0.1:3001`) bzw. die Test-Firma „all-i-can“. **Nie Produktion, keine echten Nutzerdaten**, nur fiktive Daten („Muster Fertigung GmbH“).
- **Entwicklungsserver ≠ Betrieb:** `'unsafe-eval'` in der CSP und fehlende Client-Adresse (`unbekannt`) gelten nur lokal.
- Bekannt und akzeptiert: 130 Supabase-Advisor-Hinweise (siehe CLAUDE.md, Abschnitt 5).
- Der Browser-Test der Rollen „Bearbeiten“ und „Nur lesen“ folgt in Phase F (mit SMTP, Einmal-Passwort per Plus-Adresse): fehlende Rollen-Tests sind bekannt.
- „PIN sperren/entfernen“ ist bereits als Nachzügler nach Phase F in `ROADMAP.md` vorgemerkt.
- Auffälligkeiten an `/api/auth/failed` (offen, Audit fälschbar) sind als Nachzügler in `ROADMAP.md` vorgemerkt.
