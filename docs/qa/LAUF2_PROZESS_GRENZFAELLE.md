# QA-Lauf 2 – Prozesskette und Grenzfälle (17.12.2026)

Umgebung: Test-Firma „all-i-can“ auf `localhost:3001` (Entwicklungsserver, Supabase-Backend), Benutzer Alican Kahya (Host). Kein App-Code, keine Migration, keine `.env.local` verändert. Gemäß `docs/qa/KONTEXT.md` nicht als Fehler gewertet: fehlender Löschen-Knopf, KI-Simulationsmodus, `'unsafe-eval'` lokal, fehlende Rollen-Tests.

## Ergebnis in Kürze

| Nr. | Schwere | Titel |
|---|---|---|
| F1 | kritisch | Foto-Upload bei Fehlermeldung scheitert an der CSP, Pflichtfoto geht still verloren |
| F2 | wichtig | Nummer direkt nach dem Anlegen weicht von der gespeicherten Nummer ab |
| F3 | wichtig | Doppelklick auf „Zur Prüfung einreichen“ schaltet den Status sofort wieder zurück |
| F4 | wichtig | Dauerhafter roter Banner „keine Verbindung zum Server“ widerspricht dem Erfolgs-Toast |
| F5 | wichtig | Keine Längenbegrenzung; langer Artikeltext sprengt die Seitenbreite |
| F6 | klein | Reload verwirft ein halb ausgefülltes Formular ohne Warnung |
| F7 | klein | Upload-Ablehnung ohne Grund („Kein gültiges Bild“) |
| F8 | klein | Frist in der Vergangenheit ohne Warnung |
| F9 | klein | Leeres „Hinzufügen“ bei Analyse-Maßnahme ohne Rückmeldung am Formular |
| F10 | klein | Druckansicht: „Erstellt von“ zeigt den 8D-Teamleiter statt der erfassenden Person |
| F11 | klein | Maßnahmen lassen sich nach 8D-Freigabe im Cockpit abschließen; Analyse-Maßnahmen gehen nicht ins D5 über |
| F12 | Optik | Eingabezeile „Maßnahme hinzufügen“ bei 1024 px gequetscht und abgeschnitten; Doppel-Toasts; Badge „empfohlen“ abgeschnitten |
| F13 | Optik | Unbekannte Adresse (`#/massnahmen`) leitet still auf „Start“ |

## Was sauber funktioniert hat

- Prozesskette F-2026-008 → Ursachenanalyse A-2026-005 (5-Warum, Grundursache) → 8D-2026-002 → D1–D8 → zur Prüfung → Freigegeben: durchgängig, alle Daten wurden übernommen (D2 aus Meldung, D4 aus Analyse).
- Audit-Trail: 25 Einträge zum 8D (inkl. Statuswechsel, Maßnahme angelegt/erledigt, jede Feldänderung mit „alt → neu“), Meldung und Analyse haben eigene Einträge. Druckansicht meldet „Hash-Kette am Server geprüft und intakt (991 Einträge)“.
- Pflichtfelder (Meldung): 7 Fehlermeldungen am Feld plus Sammelhinweis, kein Datensatz entstanden. Menge „-5“ und „2.5“ → „Menge als ganze Zahl ab 1“.
- Doppelklick: kein doppelter Datensatz bei Meldung speichern (1 Eintrag in der Liste), „Ursachenanalyse beginnen“ (1 Analyse), Maßnahme hinzufügen (Analyse und D5, je 1 Maßnahme, Cockpit ohne Duplikate), „In 8D überführen“ (1 Report).
- Sonderzeichen: `<script>alert(1)</script>`, `<img onerror>`, `<b>`, `"`, `'`, `&`, Umlaute, € erscheinen in Liste, Detail, Analyse, 8D, Druckansicht, Cockpit, Audit-Trail und Toasts als Text; kein HTML im DOM (`innerHTML` ohne `<script`). Kein Skript lief.
- Zurück/Vorwärts mitten im Formular: stabil, keine hängenden Dialoge, keine Konsolenfehler.
- Upload 0 Byte, Textdatei als `.jpg`, `.exe`, 12 MB-Datei: alle abgelehnt, kein Foto-Zähler erhöht, kein Datenmüll.
- Konsole: außer F1 keine Fehler. Keine unbehandelten Fehler/Promise-Rejections, keine CSP-Verletzung außer F1. Keine 4xx/5xx bei Fetch-Aufrufen (per Wrapper beobachtet).
- Druckansicht `#/8d/<id>/druck`: 794 px Breite (A4), kein horizontales Überlaufen, keine abgeschnittenen Felder, alle D1–D8-Blöcke, Unterschriftenblock, Gültigkeitshinweis und Audit-Anhang vorhanden.

## Endstand nach dem Fix-Paket (17.12.2026)

| Nr. | Stand |
|---|---|
| F1 | behoben (Commit a4c4d26): `dataUrl.ts` statt `fetch(data:)`, CSP unverändert; bei echtem Upload-Fehler roter Hinweis mit „Erneut versuchen“. Das Foto liegt dafür nur im Arbeitsspeicher (weg nach Reload). Im Browser geprüft |
| F2 | behoben für Fehlermeldung, Analyse, 8D, Risiken, Audit, Projekte, Shopfloor (Toast und Überschrift mit Server-Nummer). Im Browser geprüft für Fehlermeldung und Analyse; die übrigen nur im Code. CAPA-Maßnahmen haben keine Nummer |
| F3 | behoben: Doppelklick-Sperre in 8D, Audit, FMEA; Begründungsdialog bei „Zur Überarbeitung zurück“ und „Freigabe aufheben“ (8D). Im Browser geprüft für „Freigabe aufheben“ |
| F4 | behoben (Logik-Test); nicht live mit echtem Fehler nachgestellt |
| F5 | behoben: Grenzen 200/4000 Zeichen, Umbruch in Kopfzeilen |
| F7 | behoben: leer, Format, zu groß, nicht lesbar |
| F10 | behoben: „Erstellt von“ aus dem Audit-Trail |
| F11 | Entscheidung Inhaber: Mittelweg. Hinweisdialog vor der 8D-Freigabe bei offenen Maßnahmen (freiwillige Begründung im Audit-Trail) ist eingebaut. Kennzeichnung „nach Freigabe erledigt“ im Audit-Trail braucht eine Migration und steht als Nachzügler in der ROADMAP |
| F12 | Maßnahmenzeile bei 1024 px behoben (Doppel-Toasts und Badge nicht angefasst) |
| F6, F8, F9, F13 | geparkt |

Aufgeräumt: F-2026-010 und A-2026-006 sind abgeschlossen (Meldung „Abgeschlossen“). Die früheren QA-Vorgänge waren bereits abgeschlossen oder deaktiviert; nichts wurde gelöscht.

## Funde

### F1 – kritisch – Foto-Upload scheitert an der CSP, Pflichtfoto geht still verloren

Schritte:
1. `#/fehler/neu`, alle Pflichtfelder und ein gültiges Foto (1×1-PNG) angeben.
2. „Meldung speichern“.

Erwartet: Meldung und Foto werden gespeichert (Foto ist Pflicht, „mindestens ein Foto“).
Tatsächlich: Die Meldung wird angelegt (Toast „Meldung F-… gespeichert“), das Foto aber nicht: Detailseite zeigt „0 von max. 5 Fotos“. Konsole: `Connecting to 'data:image/jpeg;base64,…' violates … connect-src`. Die Pflicht „mindestens ein Foto“ ist damit umgangen, ohne dass der Nutzer es merkt. Reproduziert bei F-2026-008 und F-2026-009. Der gleiche Weg betrifft die einmalige Verlagerung von Altfotos (`movePhotos`), die dadurch ebenfalls stillschweigend scheitert.

Ursache: [src/lib/db/fehler.ts:76](../../src/lib/db/fehler.ts) `dataUrlToBlob` nutzt `fetch(dataUrl)`; `connect-src` in [src/lib/csp.ts:34](../../src/lib/csp.ts) enthält kein `data:`.

Fix-Vorschlag: `dataUrlToBlob` ohne `fetch` umsetzen (Base64 mit `atob` in `Uint8Array`, `new Blob`), `data:` nicht in `connect-src` aufnehmen. Test in `src/lib/*Logic.test.ts` für die Umwandlung. Zusätzlich: Speichern der Meldung erst als Erfolg melden, wenn alle Fotos hochgeladen sind, sonst klare Meldung „Foto konnte nicht gespeichert werden“ (siehe F4). Nach dem Fix F-2026-008/009 prüfen (Altfoto kann nicht nachgeholt werden, da das Foto verloren ist).

### F2 – wichtig – Nummer direkt nach dem Anlegen weicht von der gespeicherten Nummer ab

Schritte: Meldung speichern; Überschrift und Toast lesen; danach Liste/Seite neu öffnen.
Erwartet: Überall dieselbe Nummer.
Tatsächlich: Toast und Überschrift zeigen kurz „F-2026-018“ bzw. „F-2026-019“, gespeichert und in der Liste steht „F-2026-008“ bzw. „F-2026-009“ (Abweichung +10). Ebenso Toast „Analyse A-2026-004 gestartet“, die Seite zeigt A-2026-005 (Abweichung −1, Toast mit der vorherigen Nummer).
Fix-Vorschlag: Nach dem Anlegen die vom Server vergebene Nummer aus der Antwort (`RETURNING nr`) übernehmen und erst dann Toast/Überschrift setzen; lokale Zähler (Prototyp-Modus) nicht mit Server-Nummern mischen. Test in der Nummern-Logik.

### F3 – wichtig – Doppelklick auf „Zur Prüfung einreichen“ schaltet sofort zurück

Schritte: 8D vollständig ausfüllen; auf „Zur Prüfung einreichen“ doppelt klicken.
Erwartet: Ein Statuswechsel (In Arbeit → In Prüfung) oder zweiter Klick wird ignoriert.
Tatsächlich: Der Button wird nach dem ersten Klick durch „Zur Überarbeitung zurück“ an derselben Stelle ersetzt; der zweite Klick löst „In Prüfung → In Arbeit (zur Überarbeitung zurückgegeben)“ aus. Endstatus „In Arbeit“, zwei Audit-Einträge in derselben Sekunde (Toast „Zur Prüfung eingereicht“ steht trotzdem da). Gleiches Risiko bei „Freigeben (Grün)“ → „Freigabe aufheben“ (Position nicht geprüft, um die Freigabe nicht zu verlieren).
Fix-Vorschlag: Aktionen mit Status-Rückwirkung (einreichen, freigeben, Freigabe aufheben, zurückgeben) mit „Läuft“-Sperre (~600 ms) versehen und Rückgabe/Aufheben mit Bestätigungsdialog (mit Pflichtgrund) absichern.

### F4 – wichtig – Roter Dauer-Banner „Nicht gespeichert – keine Verbindung zum Server“

Schritte: Fehlermeldung speichern (siehe F1), danach beliebige Seiten öffnen.
Erwartet: Fehlertext nennt die tatsächliche Ursache (Foto) und verschwindet, wenn nichts mehr offen ist.
Tatsächlich: Banner mit „Erneut laden“ bleibt über alle Seiten (auch #/capa, #/8d) bis zum Neuladen stehen, obwohl Meldung, Analyse, 8D und Cockpit danach normal speichern und Verbindung bestand; gleichzeitig der Toast „Meldung gespeichert“. Irreführend (Nutzer lädt neu und verliert Eingaben).
Fix-Vorschlag: Banner nur bei echtem Netzfehler (Statuscode/`fetch`-Fehler vom Server), Upload-/CSP-Fehler mit eigenem Text („Foto nicht hochgeladen“), Banner beim nächsten erfolgreichen Speichern oder Navigieren zurücknehmen.

### F5 – wichtig – Keine Längenbegrenzung; langer Text sprengt die Seite

Schritte: Neue Meldung mit Artikel = 300 Zeichen ohne Leerzeichen, Charge = 500 Zeichen, Beschreibung = 25 000 Zeichen; speichern.
Erwartet: Begrenzung (z. B. Artikel 120, Charge 80, Beschreibung 4 000) mit Zähler oder klarer Meldung; langer Text bricht um.
Tatsächlich: Alles wird gespeichert (kein `maxLength` an Feldern). Auf der Detailseite zeigt die Überschrift den Artikel in einer Zeile, die Seite wird horizontal scrollbar (`scrollWidth` 3012 px bei 1024 px Fenster). Folgeseiten (Analyse, 8D, Druck) mit so langen Texten nicht geprüft.
Fix-Vorschlag: `maxLength` und serverseitige `check`-Grenzen je Textfeld (Migration nachziehen), Zähler bei Langtexten; `break-words` bzw. `min-w-0` an Kopfzeilen (`ToolFrame`-Untertitel).

### F6 – klein – Reload verwirft ein halb ausgefülltes Formular ohne Warnung

Schritte: `#/fehler/neu`, Artikel und Beschreibung eintippen, Seite neu laden (`location.reload`; die Taste F5 löst in der Browser-Pane keinen Reload aus).
Erwartet: Warnung „Ungespeicherte Eingaben“ oder Entwurf bleibt erhalten (Halle/Tablet).
Tatsächlich: Seite lädt stabil, Formular leer, keine Warnung, kein Entwurf. App bleibt sonst stabil.
Fix-Vorschlag: `beforeunload` bei veränderten Feldern und/oder Entwurf in `sessionStorage` (ohne Foto).

### F7 – klein – Upload-Ablehnung ohne Grund

Schritte: Datei mit 0 Byte (`.png`), Textdatei als `.jpg`, `.exe`, 12 MB-Datei hinzufügen (Auswahl per Skript mit `DataTransfer` simuliert, da das Upload-Werkzeug in dieser Sitzung nicht verfügbar war).
Erwartet: Abgelehnt mit Grund.
Tatsächlich: Abgelehnt, aber stets dieselbe, nur etwa 2 Sekunden sichtbare Meldung „Kein gültiges Bild“; bei zu großer Datei kein Hinweis auf die Größe. Kein Datenmüll entstanden.
Fix-Vorschlag: Eigene Texte („Datei ist leer“, „Nur JPG/PNG/WebP“, „Größer als X MB“), Meldung am Foto-Bereich dauerhaft anzeigen.

### F8 – klein – Frist in der Vergangenheit ohne Warnung

Schritte: In der Analyse Maßnahme mit Frist 01.01.2020 hinzufügen.
Erwartet: Warnung oder Sperre.
Tatsächlich: Wird angelegt, sofort „überfällig“, im Cockpit „2542 Tage“ mit „Stufe 3 – Eskalation an Geschäftsleitung“ und in „Meine Aufgaben“ als überfällig.
Fix-Vorschlag: `min` = heute am Datumsfeld, Hinweis bei Vergangenheit (nur Warnung, da Nacherfassung vorkommt).

### F9 – klein – Leeres „Hinzufügen“ bei Analyse-Maßnahme ohne Rückmeldung am Formular

Schritte: Analyse, Maßnahmenformular leer lassen, „Hinzufügen“ klicken (per Skript ausgelöst).
Erwartet: Rot markierte Pflichtfelder wie bei der Fehlermeldung.
Tatsächlich: Kein Datensatz (richtig), aber keine sichtbare Fehlermeldung am Feld; nur der statische Hinweis „Maßnahme, Verantwortlicher und Frist sind Pflicht.“ In D5 erscheint eine Meldung „Pflicht“. Bei Skriptklick beobachtet, nicht mit Tastatur/Maus verifiziert.
Fix-Vorschlag: Gleiches Muster wie Meldungsformular (rote Felder + `role="alert"`).

### F10 – klein – Druckansicht: „Erstellt von“ ist der 8D-Teamleiter

Schritte: 8D mit Teamleiter „[QA] Alican“ drucken (`#/8d/<id>/druck`).
Erwartet: „Erstellt von“ = erfassende Person (A. Kahya, laut Audit-Trail), Leiter getrennt.
Tatsächlich: Dokumentenkopf „Erstellt von: [QA] Alican“ (Freitext) und Unterschriftenblock „Erstellt (8D-Teamleiter)“; „Freigegeben von“ ist dieselbe Person, die eingereicht hat (kein Vier-Augen-Zwang; als Host ggf. gewollt).
Fix-Vorschlag: Kopf „Erstellt von“ aus dem Audit-Eintrag „angelegt“ nehmen; Vier-Augen-Hinweis klären.

### F11 – klein – Maßnahmen nach Freigabe

Schritte: Nach Freigabe des 8D im Maßnahmen-Cockpit (`#/capa`) „Erledigt“ bei der D5-Maßnahme und den Analyse-Maßnahmen klicken.
Erwartet: Entweder gesperrt („Freigegebenes unveränderlich“) oder ausdrücklich zulässig und gekennzeichnet.
Tatsächlich: Abschluss gelingt, wird im 8D-Audit-Trail protokolliert (Eintrag 25); Inhalt des freigegebenen Reports (D5-Status) ändert sich damit ohne neue Revision. In der Analyse selbst gesperrt („Analyse ist gesperrt“). Zudem: Die beiden vor „In 8D überführen“ angelegten Analyse-Maßnahmen erscheinen nicht im D5 des 8D (nur im Cockpit).
Fix-Vorschlag: Entscheidung dokumentieren (Maßnahmenstatus als Nachverfolgung außerhalb des Revisionsstands) und im Druck „Stand Maßnahmenstatus: Datum“ ausweisen; beim Überführen offene Analyse-Maßnahmen ins D5 übernehmen oder Hinweis zeigen.

### F12 – Optik – Eingabezeile Maßnahme, Toasts, Badge

Schritte: Analyse bzw. 8D D5 bei Fensterbreite 1024 px öffnen.
Tatsächlich: Feld „Maßnahme“ nur etwa 40 px breit (nur „[QA]“ sichtbar), Button „Hinzufügen“ wird vom KI-Panel abgeschnitten (nur noch per Klick auf den sichtbaren Rest bedienbar). Doppelklick auf „Meldung speichern“ erzeugt zwei gleiche gestapelte Toasts „Bitte 1 Pflichtangabe ergänzen.“; Badge „empfohlen“ in der Wegwahl abgeschnitten („empfoh“).
Fix-Vorschlag: Zeile unter `lg` umbrechen (Feld volle Breite, Button darunter); Toasts mit gleichem Text zusammenfassen; Badge `whitespace-nowrap` bzw. umbrechen.

### F13 – Optik – Unbekannte Adresse leitet still auf Start

Schritte: `#/massnahmen` aufrufen (richtige Adresse `#/capa`).
Tatsächlich: Weiterleitung auf `#/start` ohne Hinweis.
Fix-Vorschlag: Kleine Seite „Nicht gefunden“ mit Link zu Start.

## Grenzen dieses Laufs

- Browser-Druckvorschau/PDF-Erzeugung und echte Seitenumbrüche (leere Seiten, `@page`) ließen sich in der Browser-Pane nicht prüfen; geprüft wurden Bildschirmdarstellung und Inhalt der Druckansicht.
- Datei-Upload nur über simulierte Dateiauswahl (kein Betriebssystem-Dialog); die Validierung der App läuft über denselben `change`-Handler.
- Netzwerkfehler (4xx/5xx) nur über Fetch-Wrapper und Konsole beobachtet; die Netzwerkliste der Pane zeigt nur Seiten-Assets.
- Neuladen mit F5 wirkt in der Browser-Pane nicht; stattdessen `location.reload()`.
- Rollen (Bearbeiten/Nur lesen) bewusst nicht geprüft (Phase F).

## Angelegte Testdaten (alle mit `[QA]`, nichts gelöscht)

- Fehlermeldungen F-2026-008 (Abgeschlossen über 8D) und F-2026-009 (Langtext, über „Sofort erledigt“ abgeschlossen).
- Ursachenanalyse A-2026-005 (gesperrt, in 8D überführt).
- 8D-2026-002 (Freigegeben, Revision 1).
- Drei Maßnahmen (D5 und zwei aus der Analyse), alle im Cockpit auf „Erledigt“ gesetzt.
- Keine Dateien im Storage (Foto-Upload scheiterte, siehe F1).
