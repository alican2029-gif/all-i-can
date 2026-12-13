---
name: browser-test
description: Eine neue ALL-I-CAN-Funktion im eingebauten Browser gegen Supabase testen (Test-Firma, SQL-Prüfung, Aufräumen). Nutzen nach dem Einspielen einer Migration.
---

# Browser-Test (ALL I CAN)

1. **Vorbereiten:** App läuft lokal (Port 3001, `npm run dev` oder `ALL-I-CAN starten.command`). Eingebauten Browser benutzen; bei „Seite nicht erlaubt“ `request_access` für `http://localhost:3001` (Umfang „site“). Ist das Browser-Fenster verborgen, vorher `show()`.
2. **Nur in der Test-Firma testen**, nie in der Demo- oder Produktiv-Firma. Der Bereich muss in `.env.local` auf `supabase` stehen; nach Änderung den Dev-Server neu starten.
3. **Ablauf:** Anmelden → Funktion über die Oberfläche durchspielen (Normalfall, Sperre/Fehlerfall, Rechte-Stufe niedriger) → Seite neu laden (Persistenz) → Audit-Trail prüfen.
4. **Gegenprüfung in Supabase** (SQL-Editor, Monaco): Datensatz vorhanden, Audit-Eintrag, Hash/Prüfsumme stimmt, Storage-Objekt da. Warndialog mit „Run query“ bestätigen. Zeitabhängiges (Fristen) per SQL zurückdatieren und danach im Audit sichtbar machen.
5. **Aufräumen:** Einstellungen auf den Ausgangswert zurück; Testdaten nie löschen, sondern deaktivieren/archivieren (Test-Firma bleibt bestehen).
6. **Bericht:** kurz festhalten, was geprüft wurde und was nicht (z. B. Mailversand läuft erst mit `CRON_SECRET` + n8n). Danach ROADMAP abhaken und committen.
