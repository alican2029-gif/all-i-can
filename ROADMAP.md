# ROADMAP: ALL I CAN – Gesamtübersicht (IST-Stand & Ausbaupakete)

> **WICHTIG FÜR CLAUDE:** Diese Datei dokumentiert den realen **IST-Stand** von „ALL I CAN“ sowie alle geplanten **Ausbaupakete (SOLL)**.
> 1. **Baue nichts neu, was im IST-Stand bereits existiert** – docke neue Features immer sauber an bestehende Module, Stores und Datenbank-Schemas an.
> 2. **Implementiere niemals mehrere Pakete gleichzeitig**, sondern immer nur genau das eine Teilpaket, das ich im aktuellen Chat vorgebe.

---

> 3. **Erledigte Pakete stehen in `ROADMAP_ARCHIV.md`** (IST-Stand Teil 1, AP 1, AP 2, AP 3, AP 5a–5i). Vor einem neuen Modul dort per `grep` nachsehen, ob es das schon gibt.

---

## TEIL 1: IST-STAND (Kurzfassung)

Fertig und in Supabase eingespielt: AP 1 (Supabase-Umstieg 1a–1k), AP 2 (2D-DXF, Ballons, Best-Fit, Redlining, 3D-Viewer), AP 3 (Lieferanten, Reklamationen/PPM, Bewertung, Lieferantenaudits, Fehlerkosten), AP 5a–5k (Globale Suche, Lesebestätigung, Bildanleitung, Schichtübergabe, PIN-Login für Werker, Übergabe-Kachel, Benachrichtigungen, Videos) sowie die Sicherheits-Härtung (fester `search_path`, kein `anon`-Zugriff). Details: `ROADMAP_ARCHIV.md` und `CLAUDE.md`.

---

## TEIL 2: AUSBAUPAKETE – Was noch ansteht (SOLL)

### AP 4: Live-Interaktion (QR-Join ohne Login + Supabase Realtime)
Eine gemeinsame technische Basis-Komponente (QR-Code-Beitritt am Handy ohne Account + Realtime-Updates), genutzt in drei Modulen:
* **Workshop-Board & Ideenbox (8D / KVP):** Spalten-Ansicht (wie EasyRetro / Ishikawa), verdeckter Modus (*Private Mode* wie bei Mural), Dot-Voting, 2×2-Matrix (Aufwand vs. Nutzen) und Wortwolke. KI fasst doppelte Karten automatisch zusammen; Top-Karten werden per 1-Klick zu CAPA-Aufgaben, KVP-Projekten oder 8D-Ursachen.
* **Live-Quiz in Schulungen:** QR-Code-Quiz am Ende einer Unterweisung (Fragen per KI direkt aus der hinterlegten SOP generiert) → bei Bestehen automatischer Wirksamkeits-Haken in der Kompetenzmatrix.
* **Anonyme Q&A & Team-Stimmungsbild:** Moderierte Fragerunden mit Upvoting (Slido-Prinzip) und schnelle Skala-Umfragen (1–5) → Verlauf fließt automatisch ins Management Review ein.


### AP 5: Shopfloor-Feinschliff, IKEA-Anleitungen & Team-Features (Rest)

* **Erledigt (5a–5i):** siehe `ROADMAP_ARCHIV.md`.
* **Aufteilung AP 5 – letzte erledigte Schritte:**
  * **5j – Benachrichtigungen & Erinnerung bei offener Übernahme: erledigt.** Migration `20261206110000_benachrichtigungen.sql`: `org_settings.notify` (`handoverRemindMin` 15–720, Standard 120; `mail` ja/nein; `handoverTo` Konten-IDs, leer = alle aktiven Personen ab „Bearbeiten & Freigeben“ mit Bereich Schichtübergabe; Prüfung `notify_error`, ändern ab Administrator über die bestehende Policy); allgemeine Tabelle `notifications` (eine Zeile je Empfänger und Anlass über `dedupe_key`, Art `uebergabe_offen` | `termin` | `unterweisung` | `info` – Termin-/Unterweisungs-Erinnerungen in Phase B nutzen dieselbe Basis; Link in die App, Bezug `ref_type`/`ref_id`, `read_at`, `resolved_at`, Mail-Status aus/offen/gesendet/fehler/entfallen mit Versuchen und Fehlertext; Inhalt fest, nur per Funktion beschreibbar, Lesen nur die eigene, kein Löschen, `core_harden`). Bausteine `notify_push` (nur aktive Personen-Konten, nie Tablets; Mail nur mit gültiger Adresse und Mail an) und `notify_resolve` (nur Server-Funktionen), `notify_handover_recipients`, `notify_due_handovers(org)` (Übergaben „übergeben“ länger als die Frist, höchstens 7 Tage zurück; ab Mitglied auslösbar, doppelt ausgeschlossen; Eintrag „Erinnerung: seit mehr als n min nicht übernommen – benachrichtigt: …“ im Audit-Trail der Übergabe), Trigger `zy_notify` (Übernahme → erledigt, offene Mail entfällt), `notification_read`/`notification_read_all`; für n8n nur service_role: `notify_run()` (alle Firmen), `notify_mail_due(limit)` (offene Mails mit Adresse, Erledigte/Deaktivierte → entfallen), `notify_mail_mark(id, ok, error)` (nach 5 Fehlern „fehler“). Server-Route `app/api/notify` (POST `run` | `mark`, nur mit `Authorization: Bearer <CRON_SECRET>`, Link in der Mail über `NEXT_PUBLIC_APP_URL`); n8n-Ablauf `n8n/ALL-I-CAN_Benachrichtigungen_n8n.json` (alle 15 min: holen → je Mail über den eigenen SMTP senden → Ergebnis zurückmelden; Variable `ALLICAN_URL`, Zugänge „Header Auth“ und „SMTP“) – keine weiteren Cloud-Dienste. App: Typen `AppNotification`/`NotifySettings`, reine Logik `src/lib/notifyLogic.ts` (gleiche Regeln wie der Server; Logik-Tests `notifyLogic.test.ts`), Aktionen `actN` in `src/lib/notifyStore.ts` (lokal erzeugt der Browser die Erinnerungen samt Audit-Eintrag selbst), Adapter `src/lib/db/benachrichtigungen.ts`, Bereichs-Schalter `benachrichtigungen` (setzt `uebergabe` voraus, in `.env.local` auf `supabase`), Einstellungen über `konto` (`notify`); Glocke `components/Bell.tsx` in der Kopfleiste (roter Zähler, ungelesene zuerst, Tipp springt zur Übergabe und markiert gelesen, „Alle gelesen“, erledigt grau, Mail-Hinweis; prüft beim Öffnen und alle 60 s; am Tablet ausgeblendet); Verwaltung → Reiter „Benachrichtigungen“ (Frist, Mail, Empfänger mit Vorschau „Benachrichtigt werden“, „Jetzt prüfen“, Anleitung n8n); KI-Assistent der Schichtübergabe nutzt die Frist der Firma. Getestet: PG16 (`C5j_benachrichtigungen_test.sql`: Einstellungen und Rechte, Frist, kein zweites Mal, nur eigene sichtbar, kein direktes Schreiben, Empfänger-Auswahl ohne Tablet/ohne Bereich, Mail aus, Übernahme erledigt, 7-Tage-Grenze, fremde Firma, Server-Lauf, Mail-Rückmeldung inkl. 5 Fehler, deaktivierte Person, kein Löschen, Audit-Kette; Gesamttest grün), Logik-Tests (87), `tsc`; Migration am 05.12.2026 über den SQL-Editor eingespielt und in `schema_migrations` eingetragen; im Browser (Test-Firma, Supabase): Frist 15 min gespeichert und nach Neuladen vorhanden, Arbeitsplatz „Test 5j Prüfplatz“ gelb übergeben, nach Ablauf der Frist (Übergabezeit im SQL-Editor zurückgesetzt – im Audit-Trail als „Betreiber: Geändert: handed_at“ sichtbar) Glocke mit Zähler 1, Text mit Schicht, Ampel und Zusammenfassung, „Mail folgt“; Tipp öffnet die Übergabe und markiert gelesen; allein übernommen → „erledigt“; Audit-Trail mit Erinnerungs-Eintrag; `/api/notify` ohne Schlüssel 401; Frist wieder auf 2 h. Für den Mail-Versand fehlen nur noch `CRON_SECRET` in `.env.local` und der importierte n8n-Ablauf mit eurem SMTP-Zugang.
  * **5k – Videos an Anleitungen und Anlagen: erledigt.** Migration `20261206120000_videos.sql`: eigener privater Bucket `videos` (50 MB, nur MP4/WebM/MOV, Pfad `<org>/<sha256>`, nie änderbar oder löschbar; Lesen Mitglieder, Hochladen ab Bearbeiter); `video_objects` (Schlüssel `vid:<id>` → SHA-256, Größe, Typ, Dauer ≤ 90 s, Titel; nur über `video_register`, das Objekt, Typ, Größe und Dauer prüft; Schlüssel zeigt immer auf denselben Inhalt); Bildanleitung: Schritt mit optionalem `video` (Prüfung `dok_guide_video_error` als eigene Bedingung, Trigger `ad_guide_video`: Video muss in derselben Firma mit derselben Prüfsumme liegen), `dok_guide_part` hängt **nur die Prüfsumme** des Videos als letztes Element des Schritts an – Schritte ohne Video unverändert, ältere Siegel bleiben gültig, die Datei kommt nie ins Siegel; `asset_videos` (wie `asset_documents`: ungültig setzen statt löschen, höchstens 10 aktive je Anlage) über `asset_video_add`/`asset_video_retire` mit Eintrag in der Anlagen-Historie und im Audit-Trail; RLS, kein Löschen, `core_harden`. App: Typen `VideoRef`/`AssetVideo`, reine Logik `src/lib/videoLogic.ts` (Typ auch aus der Endung, z. B. iPhone-.mov, Grenzen wie der Server, Richtwert 60 s als Hinweis; Logik-Tests `videoLogic.test.ts` inkl. Siegel mit/ohne Video), `guideError`/`guideHashPart` mit Video, „Was ist neu?“ meldet „Video“; Aktionen `actV` in `src/lib/videoStore.ts` (Länge aus dem Browser, SHA-256, Zwischenspeicher des Geräts – einmal geladen läuft das Video auch offline; Schritt-Video im Entwurf anhängen/ersetzen/lösen, Anlagen-Video hinzufügen/ungültig setzen), Supabase-Anbindung `src/lib/db/videos.ts` (Bucket folgt dem Schalter `dateien`, Anlagen-Videos über `anlagen`; signierter Link 60 s), `components/Video.tsx` (`VideoClip` ohne Autoplay, im Druck nur Titel und Länge; `VideoPick` mit Kamera am Tablet); Editor der Bildanleitung je Schritt „Video anhängen (kurz, ≤ 60 s)“, Werker-Ansicht zeigt das Video über dem Foto; Anlagen → Reiter Dokumente → Karte „Videos“ mit Archiv. Getestet: PG16 (`C5k_videos_test.sql`: Bucket, Upload-Rechte, Registrierung mit allen Grenzen, gleicher/anderer Inhalt, Siegel mit/ohne Video, fremdes Video/falsche Prüfsumme abgelehnt, Anlagen-Videos mit Historie, Audit, kein Löschen; Gesamttest grün), Logik-Tests (89), `tsc`; Migration am 05.12.2026 über den SQL-Editor eingespielt und in `schema_migrations` eingetragen; im Browser (Test-Firma, Supabase): Clip „Test 5k Rüsten Biegemaschine“ (WebM, 2,9 s) an AN-001 – im Bucket, Prüfsumme gleich, nach Leeren des Zwischenspeichers über den signierten Link abgespielt; AA-001 Rev. 3 mit Video an Schritt 1, nach Neuladen vorhanden, eingereicht und freigegeben (Server nahm das Siegel an, im Siegel nur die Prüfsumme, Schritte ohne Video unverändert), „Was ist neu in Rev. 3?“ zeigt „Schritt 1 … (Video)“, Werker-Ansicht spielt das Video.
* **Noch offen aus AP 5:**
  * **Flexibler Checklisten-Editor:** Freies Erstellen und Anpassen aller Checklisten.
* **Audits, Prüfungen & Schulungen:**
  * **LPCA (Layered Process Audits):** Schnelle 5-Minuten-Checklisten (Layer 1–4) fürs Tablet direkt an der Maschine.
  * **NFC-Scan zusätzlich zu QR-Code:** Für raue/ölige Produktionsumgebungen zur direkten Prüfbestätigung und Asset-Öffnung.
  * **Digitale Unterschrift am Tablet:** Auditfeste interne Schulungsprotokolle/Zertifikate direkt unterschreiben.
  * **Automatische SMS-/Mail-Erinnerungen:** Benachrichtigung an Mitarbeiter/Teamleiter bei anstehenden Terminen oder ablaufenden Unterweisungen (via n8n / Twilio / Resend) inkl. `.ics`-Link.
* **Erweiterte Statistik:** Qualitätsregelkarten (QRK) und Korrelationsdiagramme (Streudiagramme).
* **Shopfloor-Alltag & Kultur (offen):**
  * **Lehrlingsplan:** Eigener Bereich für Lehrlinge mit Ausbildungsplan, Meilensteinen und regelmäßigem Feedback.
  * **Team-Newsletter / Ehrung:** Sichtbares Board im Dashboard für Team-Erfolge und umgesetzte KVP-Ideen.
  * **Abschluss-Feedback:** Kurzes strukturiertes Feedback am Ende von Projekten und 8D-Reports.
* **Prozesslandkarte-Erweiterung:** **Turtle-Ansicht** je Prozess (Input, Output, Ressourcen, Kennzahlen, Risiken).

### Gesamtplan „App rund machen“ (Entscheidungen 05.12.2026)
* **Grundsatz:** Sechs Phasen A–F, je Teilschritt einzeln bauen, testen, committen (wie AP 1–5). Alle Browser-Tests laufen bis Phase F ausschließlich in der bisherigen Test-Firma. Fundament ist eine Werker-Identität ohne E-Mail-Konto (5h), weil Übergabe, LPCA, Unterschrift, Anlagen-KI und Quiz sie brauchen.
* **Entscheidungen:** PIN-Login über ein **Gerätekonto am Tablet + Personalnummer + PIN** (kein eigenes Supabase-Konto je Werker) · Mail/Erinnerungen **nur über n8n mit eigenem SMTP** – keine weiteren Cloud-Dienste (kein Resend, kein Twilio, keine SMS) · Videos (5k) gehören zu Phase A · Zusatzmodule Change Management, Rechtskataster, Lessons Learned/KVP erst **nach** dem Start der Produktiv-Firma · Demo-Firma „Muster Fertigung GmbH (Demo)“ bleibt aktiv; in Phase F werden nur die alten Entwicklungs-Testfirmen deaktiviert · „Firma deaktivieren“ (nie löschen) wird in Phase E gebaut.
* **Phase A – AP 5 Rest (Shopfloor-Identität):**
  * **5h – PIN-Login für Werker: erledigt (05.12.2026, Details in der Aufteilung AP 5).** Tablet mit eingeschränktem Gerätekonto je Arbeitsplatz/Bereich; Werker meldet sich mit Personalnummer + PIN an (verknüpft mit `employees`), PIN nur als Hash, Sperre nach Fehlversuchen, Abmelden nach Inaktivität, Audit-Trail mit Werker + Gerät.
  * **5i – Übergabe-Kachel in der Werker-Ansicht: erledigt (05.12.2026, Details in der Aufteilung AP 5).** Status der laufenden Schicht und offene Punkte direkt in der Arbeitsplatz-Ansicht; Übergeben/Übernehmen mit PIN-Identität.
  * **5j – Benachrichtigungen & Erinnerung bei offener Übernahme: erledigt (05.12.2026, Details in der Aufteilung AP 5).** Glocke in der App plus n8n-Ablauf mit eigenem SMTP; Frist je Firma (Standard 2 h), Empfänger einstellbar; allgemeine Tabelle `notifications` als Basis für die Termin-Erinnerungen in Phase B.
  * **5k – Videos an Anleitungen und Anlagen: erledigt (05.12.2026, Details in der Aufteilung AP 5).** Kurze Clips (Richtwert ≤ 60 s, höchstens 90 s / 50 MB) an Anleitungsschritt oder Anlage, eigener privater Bucket `videos`, nur die SHA-256 im Siegel.
  * **5l – Abschluss Phase A:** Demo-Daten, PG16-Gesamttest, Browser-Test.
* **Phase B – AP 5 Teil 2:** Checklisten-Editor → LPCA (Layer 1–4, nutzt den Editor) → Digitale Unterschrift am Tablet (Schulungsnachweise) → Termin-/Unterweisungs-Erinnerungen (nutzt 5j) → Qualitätsregelkarten & Streudiagramme → Abschluss-Feedback (8D, Projekte) → Turtle-Ansicht → Team-Board/Ehrung → Lehrlingsplan → NFC (zuletzt; Web NFC nur Chrome/Android, nicht iPad).
* **Phase C – AP 4 Live-Interaktion:** 4a Realtime-Basis (Änderungen anderer Benutzer live) → 4b QR-Beitritt ohne Konto (befristeter Code, nur die eine Sitzung, eigene RLS) → 4c Workshop-Board & Ideenbox → 4d Live-Quiz → Wirksamkeit in der Kompetenzmatrix → 4e Anonyme Q&A & Stimmungsbild → Managementbewertung → 4f Abschluss.
* **Phase D – AP 6 KI-Hub:** Zuerst echte KI-Anbindung über n8n prüfen (u. a. `guide_build`, `lists_build`) → 6a KI-Import (Word/Excel/PDF/Foto → Entwurf mit „Prüfen & Übernehmen“) → 6b Anlagen-KI (Handbuch, Qualifikation des per PIN angemeldeten Werkers, Antwort in seiner Sprache) → 6c Abschluss.
* **Phase E – AP 7 (SaaS) & Härtung vor dem Echtbetrieb:** 7a Feature-Flags je Firma → ERP-Funktionen (Auswahllisten-Vorbefüllung, Nummernkreise/Pflichtfelder, Vertreterregelung, Massenbearbeitung, siehe AP 7) → 7b White-Labeling (Logo, Farben) → 7c Ein-Klick-Demo (auf Basis der vorhandenen Betreiber-Demo-Daten) → **Firma deaktivieren** im Betreiber-Bereich (nie löschen, Anmeldung gesperrt, Daten bleiben) → Härtung: eigener SMTP-Versand für Supabase Auth, Nebenbefund 3a (Standard-Risikokategorien ohne gespeicherte Auswahllisten), Nebenbefund 3e (409 bei sehr schnellem Klicken), Reste AP 3 (Belastungsanzeige als PDF, Kosten in Scorecard, Kosten je Produktgruppe); Reste AP 2 (ICP, Messwerte aus 3D, zweizeilige PDF-Toleranzen) nur nach Bedarf. **Zum Schluss von Phase E:** geschlossener End-to-End-Test über alle Module (siehe AP 7).
* **Phase F – Saubere Produktiv-Firma (ganz zum Schluss):** (1) Prüfung: alle Bereiche in `.env.local` auf `supabase`, alle Migrationen eingespielt, Gesamttest grün; (2) über `#/betreiber` neue Firma **ohne Demo-Daten** mit gewählter Branche anlegen; (3) alle Auswahllisten einmal am Server speichern (inkl. Schichten, Dokumentarten, Shopfloor-Bereiche, Risiko-/Qualifikations-Kategorien – der Server kennt keine ungespeicherten Startwerte); (4) Host-Konto, Sicherheitsregeln, Zeitzone, SMTP; (5) alte Entwicklungs-Testfirmen deaktivieren (u. a. `alka`, `all-i-can` und die bisherige Test-Firma) – „Muster Fertigung GmbH (Demo)“ bleibt aktiv.
* **Nach dem Start der Produktiv-Firma:** AP 7 Spezial-Module (Change Management, Rechtskataster, Lessons Learned & KVP-Register).

### AP 6: KI-Hub (Wissens-Import & Anlagen-KI)
* **KI-Übertragungstool (Import):** Vorhandene Word-, Excel-, PDF-Dokumente oder abfotografierte Zettel hochladen → KI überführt die Inhalte automatisch als Entwurf („Prüfen & Übernehmen“) in Checklisten, Prüfpläne oder Prozesse.
* **Anlagen-KI direkt an der Maschine:** Chat-Button in der Asset-Ansicht; die KI kennt das Maschinen-Handbuch sowie den Schulungsstatus des angemeldeten Werkers (darf er die Anlage bedienen?) und beantwortet Fragen in seiner Muttersprache.

### AP 7: Spezial-Module & SaaS-Plattform (Skalierung)
* **Spezial-Module (Optional / Enterprise):**
  * **Change Management:** Änderungsanträge (Material, Prozess, Anlage) mit Pflicht-Risikoprüfung, Freigabelogik und Wirksamkeitsnachweis.
  * **Rechtskataster:** Gesetzliche Auflagen (Arbeitssicherheit, Umwelt, Maschinenrichtlinie) mit jährlicher Prüf-Erinnerung.
  * **Lessons-Learned-Datenbank & KVP-Register:** Standortweiter Rollout von Erkenntnissen sowie zentrales KVP-Ideenregister mit Priorisierung.
* **SaaS-Architektur:**
  * **Feature-Flags (Must-have / Nice-to-have):** Jedes Modul/Add-on lässt sich pro Mandant ein- und ausschalten.
  * **Mandantenfähigkeit & White-Labeling:** Farben, Logo und getrennte Datenräume je Unternehmen.
  * **Ein-Klick-Demo-Modus:** Realistische Beispieldaten für Kundentermine und Produktdemos.
* **ERP-Funktionen (vereinbart 13.12.2026):**
  * **Auswahllisten automatisch vorbefüllen:** Beim Anlegen einer Firma werden alle Auswahllisten (Branchen-Startwerte, Schichten, Dokumentarten, Shopfloor-Bereiche, Risiko-/Qualifikations-Kategorien) automatisch am Server gespeichert – kein manuelles Speichern mehr.
  * **Nummernkreise und Pflichtfelder je Firma:** Einstellbare Nummernkreise (Präfix, Stellen, Jahreswechsel) und Pflichtfelder je Firma und Formular, geprüft in App und Server.
  * **Vertreterregelung bei Abwesenheit:** Vertretung je Person mit Zeitraum; Aufgaben, Freigaben und Benachrichtigungen gehen währenddessen an die Vertretung, jede Umleitung im Audit-Trail.
  * **Massenbearbeitung in den Stammdaten:** Mehrere Datensätze auswählen und gemeinsam ändern, deaktivieren oder archivieren (nie löschen); Vorschau der Änderung, ein Audit-Eintrag je Datensatz.
  * **Geschlossener End-to-End-Test vor dem Echtstart:** Ein durchgehender Testlauf über alle Module (Meldung → Analyse → 8D → Maßnahme → Dokument → Audit → Schulung → Übergabe → Benachrichtigung) in einer frischen Firma, als automatisierter PG16-Gesamttest plus festes Browser-Protokoll; Voraussetzung für Phase F.

### AP 8: Strategie, Hardware & Masterarbeit (Kein Code)
* **Marktanalyse & Masterarbeit:** Gezielte Interviews mit Praxispartnern/Konkurrenz zur Validierung der attraktivsten Kernmodule und Preismodelle.
* **KI-Implementierungsstrategie:** Klare Leitlinien für sinnvollen KI-Einsatz, Datenschutz und Freigabepflichten.
* **Partner-Netzwerk:** Kooperationen mit IT-Systemhäusern und Hardware-Partnern (Industrie-Tablets, Shopfloor-Monitore, NFC-Tags) für schlüsselfertige Pakete.

---

## TEIL 3: Empfohlene Reihenfolge für die nächsten Schritte

1. **Erledigt:** AP 1, AP 2, AP 3, AP 5a–5k (siehe `ROADMAP_ARCHIV.md`).
2. **Gesamtplan „App rund machen“:** Phase A (5l Abschluss offen) → Phase B (AP 5 Teil 2) → Phase C (AP 4 Live) → Phase D (AP 6 KI-Hub) → Phase E (AP 7 SaaS, ERP-Funktionen, Härtung) → Phase F (saubere Produktiv-Firma). Danach AP 7 Spezial-Module.
3. **Nächster Schritt:** 5l – Abschluss Phase A (5h–5k erledigt), danach Phase B mit dem Checklisten-Editor.
