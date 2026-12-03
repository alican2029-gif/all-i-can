# ALL I CAN – QM & QS Suite (MVP)

    npm install
    npm run dev

Dann http://localhost:3001 öffnen. Regelwerk: CLAUDE.md. Daten liegen lokal im Browser (LocalStorage); "Einstellungen → Beispieldaten zurücksetzen" lädt die 3 Beispielfälle neu.

## 4. FMEA-Ordner (neu)
Projekt → Familien-FMEA → Varianten → FMEA-Dokument, mit Bausteinbibliothek, 7-Schritt-Editor nach AIAG-VDA (Aufgabenpriorität AP + klassische RPZ), FMEA-Team, Sitzungen, Review, Teambestätigung per Inhalts-Prüfsumme (SHA-256), Freigabe nur durch QM-Leitung → unveränderbare Version, neue Revision nur mit Begründung, JSON-Archiv-Download.
Hinweis: Die AP-Tabelle ist eine vereinfachte, monotone Näherung (Original ist lizenziert). Die Prüfsummen-Siegelung ersetzt keine qualifizierte elektronische Signatur (eIDAS) – dafür ist später serverseitiges Signieren (Supabase-Phase) nötig.

## 6. Prüf-Routing (Wareneingang) – neu
Verantwortungsmatrix A–S, automatische Prüflagerplätze (Präfix des Lagerorts + Kategorie-Suffix, z. B. PRUEF-MP – Lagerorte und Abteilungen frei pflegbar), Abteilungs-Dashboards (oben rechts „Abteilung“ umschalten), Scan mit Fehlbuchungs-Sperre, „QS bestellt“ (Länge/Anzahl), n.i.O. → gesperrte Fehlermeldung, Sonderfall S ↔ 8D (erscheint in D6), Umbuchungsliste als CSV fürs ERP, CSV-Import aus dem ERP (Systemname unter Verwaltung → Abteilungen & ERP), Prozess-Ereignisse an n8n (Einstellungen).

## 7. Maßprotokoll FB-MP-01 & Normen-Cockpit (Normen-Cockpit unter System → Normen-Cockpit, `#/normen`)
Zeichnung hochladen (PDF/Bild, lokal in IndexedDB) → KI-Entwurf der Maße (n8n-Vision; ohne Webhook nur mit Demo-Zeichnung) → Zeile für Zeile prüfen → fehlende Toleranzen schlägt die App im Normen-Cockpit nach → messen → JA/NEIN → Abschluss mit SHA-256-Siegel → Export in die Excel-Vorlage FB-MP-01 (bei mehr als 29 Maßen werden Zeilen eingefügt).
Hinweise: ISO-2768-Werte sind Startwerte (vor Einsatz gegen eure Normausgabe prüfen). EN 755-9 und DIN ISO 20457 sind leer angelegt (urheberrechtlich geschützt – Werte selbst eintragen). Neue Abhängigkeit: jszip → einmal `npm install` ausführen.

## 4. Produkt-Pareto & Quartalsauswertung (FB-PA-01) – neu
Menü „4. Produkt-Pareto (FB-PA-01)“: Jahr, Quartal, Produktgruppe (Stammdaten je Firma) wählen → Pareto-Diagramm (absteigend, Top 5 rot, kumulierte Linie, 80-%-Linie; Balken antippen zeigt die Meldungen). Top-5-Pflichtfelder wie FB-PA-01, KI-Vorschläge als Entwurf, vollständige Einträge → Maßnahmen-Cockpit (Status läuft zurück). Liefermengen per CSV (Quartal/Jahr oder Lieferdatum, Auftragsnummer, Menge, Artikelnummer, Produktgruppe). Export „Als FB-PA-01 Excel exportieren“ befüllt eure Original-Vorlage (Pareto, Liefermenge, Produktgruppen) inklusive berechneter Formelergebnisse; die versetzte Kumulativ-Linie im Top-5-Diagramm der Vorlage wird dabei korrigiert.
Datenbasis: Kundenreklamationen in Modul 1 (Herkunft „Kundenreklamation“, Produktgruppe, Lieferdatum, Fehlerbild, Abrechnung Kulanz / verrechnet).

### Prozesssicherheit im Produkt-Pareto – neu
- **Fehlerbild-Katalog** (System → Fehlerbild-Katalog, `#/fehlerbilder`): feste Fehlerbilder je Produktgruppe; in Modul 1 nur noch Auswahl aus dem Katalog mit „KI: Fehlerbild vorschlagen“; Vorschläge für neue Fehlerbilder landen im Eingang der QM; Schreibvarianten werden per KI-Vorschlag zusammengeführt.
- **Abschluss & Freigabe:** Checkliste, nur QM-Leitung, Stand eingefroren mit SHA-256, Export aus der freigegebenen Version (Dateiname `_V1`), Nachmeldungen als Differenz, neue Version nur mit Begründung.
- **Regelkreis:** Wirksamkeit je Maßnahme (vorher/nachher je 100 gelieferte Elemente), Eskalation mit Folgemaßnahme im Maßnahmen-Cockpit und vorbefüllter Ursachenanalyse.

## Optimierung (Navigation, Dashboard, KI-Querschnitt) – neu
- Navigation in Gruppen statt nummerierter Liste, globale Suche (Strg/⌘ + K), Rollenhinweis unten in der Seitenleiste.
- Dashboard: klickbare Kacheln mit Trend, Filter Intern/Kundenreklamationen, Datenqualität „Sonstiges“, Entdeckungsort-Warnung.
- Fehlerarten erweitert (Funktion/Antrieb, Montage, Fehlteile, Transport); Fehleraufnahme: Beschreibung tippen oder einsprechen (Chrome/Edge/Safari), KI schlägt die Fehlerart vor.
- 5W & Ishikawa: Ursachen aus früheren Analysen; 8D: aktive Nachfrage „in die FMEA übertragen?“; Prüf-Routing: Skip-Lot.

## Shopfloor-Meeting & offene Punkteliste (OPL) – neu
- Menü „Tagesgeschäft → Shopfloor-Meeting (OPL)“: Produktionsprobleme aller Teams sammeln, Sofort- und Langfristmaßnahme mit Verantwortlichem und Frist, Langfristmaßnahmen landen im Maßnahmen-Cockpit.
- Meeting-Modus mit Tagesordnung (Neu → Überfällig → A-Punkte → Rest), Timer, Schnellerfassung und eingefrorenem Protokoll (SHA-256).
- KI-Vorschläge für Kategorie, Bereich, Priorität und Maßnahmen (bevorzugt aus ähnlichen erledigten Punkten), Wiederholer-Erkennung und Eskalation per Klick in 5W/Ishikawa → 8D.

## Audits ISO 9001:2026 & Meine Aufgaben – neu
- „Managementsystem → Audits“ (Termine und Fristen als eigenes Werkzeug „Managementsystem → Termine & Fristen“, `#/termine`): System-, Prozess-, Produkt- und externe Audits mit Fragenkatalog (ISO 9001:2026), Checkliste, Feststellungen → Maßnahmen-Cockpit, automatischem Bericht (PDF), Freigabe durch QM-Leitung (SHA-256), Mehrjahres-Auditprogramm mit Lückenwarnung und Terminen (Rezertifizierung, Kundenaudits, Reklamationsfristen).
- „Überblick → Meine Aufgaben“: persönliche offene Punkteliste je Mitarbeiter aus allen Modulen, abhaken, Kalender-Export (.ics), Teamübersicht.

## Risiken & Chancen und Managementbewertung (zwei Werkzeuge)
- „Managementsystem → Risiken & Chancen“ (`#/risiken`): **Risikomatrix 5×5** (Auswirkung × Wahrscheinlichkeit, Risiken und Chancen getrennt nach ISO 9001:2026 6.1.2/6.1.3). Punkt anklicken → Seitenleiste „Wie mindern wir das Risiko?“ mit Maßnahmen (laufen ins Maßnahmen-Cockpit), Wirksamkeit und Akzeptanz. Der Status rechnet sich selbst.
- Bewusst **„Risikowert“ statt „RPZ“**: die RPZ (B × A × E) bleibt der FMEA vorbehalten, sonst würden zwei verschiedene Zahlen gleich heißen.
- „Managementsystem → **Managementbewertung**“ (`#/managementbewertung`): sammelt alle Eingaben nach ISO 9001 9.3.2 a–f live aus den Modulen. „KI-Analyse starten“ schreibt die Bewertung als Entwurf; Beschlüsse (9.3.3) werden Maßnahmen; „Gelesen & freigegeben durch Geschäftsführung“ friert Kennzahlen, Bewertung und Beschlüsse mit SHA-256 ein. Bericht unter `#/managementbewertung/<id>/bericht`. Alte Adressen unter `#/risiken/review` leiten weiter.
- **Datenaggregation vor der KI** (das, was im Auftrag „Mock-Funktion“ hieß, ist echt umgesetzt): `collectReviewData()` in `src/lib/reviewLogic.ts` rechnet alle Kennzahlen aus dem Speicher der App; `aiPayload()` reduziert sie auf Zahlen ohne Personennamen (~2 KB). Diese Daten gehen an die KI.
- **Claude-Anbindung:** `app/api/generate-review/route.ts` ruft die Anthropic Messages API per `fetch` auf (kein `@anthropic-ai/sdk` nötig; die SDK-Variante steht als Kommentar in der Datei). Einrichten: in `.env.local` `ANTHROPIC_API_KEY=` setzen (optional `REVIEW_MODEL=`), Server neu starten. **Nie** als `NEXT_PUBLIC_…` und nie im Browser. Ohne Schlüssel antwortet die Route mit 501 und die App nimmt die eingebauten Regeln. Ist in der Verwaltung Ollama oder n8n eingestellt, geht die Anfrage dorthin (Aktion `review_summary`, n8n-Vorlage erweitert).
- **Zahlen-Prüfung:** Jede Zahl im KI-Text wird gegen die Kennzahlen geprüft; nicht belegte Zahlen werden rot markiert und beim Übernehmen im Audit-Trail vermerkt.
- **Schutz der Route im Prototyp:** nur gleicher Ursprung, 10 Anfragen je 10 Minuten je IP, Größenlimit. Das ersetzt keine Anmeldung – beim Umstieg auf Supabase Auth das Zugriffstoken in der Route prüfen (mindestens „Bearbeiten“).
- Supabase: Migration `risiken` (Tabellen, Ansicht `risks_with_status`, Trigger, RPC `review_sign`, RLS). Typen in `src/lib/riskDb.ts`.
- Datenschutz: Abschnitt 9 der Datenschutzerklärung nennt die Übermittlung der Kennzahlen an Anthropic – Empfänger und Rechtsgrundlage sind `[PLATZHALTER]` und vor dem Einschalten zu klären (keine Rechtsberatung durch die App).

## Prozesslandkarte & Organigramm – neu
- „Managementsystem → Prozesslandkarte & Organigramm“ (`#/struktur`): Prozesse und Rollen eintragen – Landkarte (Führung / Kern / Unterstützung) und Organigramm zeichnen sich selbst. Klick auf einen Prozess zeigt SOPs, Prüfkarten, Fehlermeldungen, Maßnahmen, Audits, Anlagen und Qualifikation dazu.
- **KI-Vorlage:** Reiter „KI-Vorlage“ → Unternehmen beschreiben („Bäckerei, 12 Mitarbeiter“) → Vorschlag als Entwurf → „Prüfen & übernehmen“. Ohne KI-Anbindung arbeiten eingebaute Branchen-Vorlagen; mit Ollama oder n8n (Aktion `map_build`, Workflow-Vorlage erweitert) schreibt die KI, die App prüft das Ergebnis mit denselben Regeln.
- Freigabe durch die QM-Leitung friert den Stand mit SHA-256 ein; danach ist jede Änderung wieder Entwurf.
- Supabase: Migration `struktur` (Tabellen, RLS, RPC `map_release`/`map_apply_template`). Typen in `src/lib/mapDb.ts`.

### Später auf React Flow umsteigen
React Flow ist nicht installiert (die App kommt ohne Fremd-Bibliotheken aus). Die Layout-Funktionen liefern aber schon das Datenformat von React Flow. Umstieg ohne Änderung der Logik:

    npm install @xyflow/react

```tsx
import { ReactFlow, Background } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { mapGraph } from './lib/mapLogic';

const g = mapGraph(state, { badges: true });            // { nodes, edges, width, height }
<ReactFlow nodes={g.nodes} edges={g.edges} nodeTypes={{ box: ProcNode, chevron: ProcNode, lane: LaneNode, customer: CustomerNode }}
  nodesDraggable={false} nodesConnectable={false} fitView onNodeClick={(_, n) => go(`/struktur/karte/${n.id}`)}>
  <Background />
</ReactFlow>
```
Die eigenen Knoten-Komponenten (`ProcNode` …) können die SVG-Formen aus `components/MapCanvas.tsx` übernehmen. Datenschutz-Hinweis: Wer die Bibliothek nachlädt, bündelt sie mit (kein CDN) – dann ist nichts weiter zu ergänzen.

## Schulungen & Qualifikationen – neu
- „Managementsystem → Schulungen & Qualifikationen“ (`#/schulungen`): **Kompetenzmatrix** (Mitarbeiter × Qualifikation, nur Ampel-Symbole: grün gültig, gelb läuft in ≤ 30 Tagen ab, rot fehlt/abgelaufen, grau nicht relevant), **Mitarbeiter-Akte** als Seitenleiste (Kopf, 90-Tage-Einarbeitung mit Tag 30/60/90, Qualifikationen, Historie) und **Schulungs-Planer** (Qualifikation wählen, Personen per Vorschlag, Termin; `.ics`-Download; „Durchgeführt“ trägt Nachweise ein).
- Beispieldaten: 13 Personen in Zuschnitt, Montage, QS und Verpackung, davon 3 in der Einarbeitung. Telefonnummern sind Platzhalter (`+43 000 …`), E-Mails `@example.com`.
- Kalender: eigener Generator nach RFC 5545 (`src/lib/ics.ts`, kein npm-Paket nötig) – Zeiten in UTC aus Europe/Vienna, Erinnerung 1 Tag und 1 Stunde vorher. Server-Variante: `POST /api/training-ics` mit `{ events: [...] }`.
- Supabase: Migration `schulungen` (Tabellen `employees`, `employee_contacts` – Kontaktdaten getrennt, nur Bearbeiter –, `skills`, `training_sessions`, `training_records` (nicht lösch-/änderbar nach Abschluss), `training_notifications`; Ansicht `training_matrix`; RLS auf jeder Tabelle). Typen in `src/lib/skillDb.ts`.

### Erinnerungen per E-Mail/SMS einrichten
`/api/notify-training` hat zwei Wege:
- **POST** (Knopf „Jetzt prüfen“ in der App) = nur **Vorschau**, verschickt nie etwas. So kann niemand über die App SMS an beliebige Nummern auslösen.
- **GET** = täglicher Versand, nur mit `Authorization: Bearer <CRON_SECRET>`. Liest die fälligen Nachrichten selbst aus Supabase (`training_due_notifications()`), verschickt sie über Resend/Twilio und protokolliert jede (kein Doppelversand). `?dry=1` zeigt nur an.

1. `.env.example` nach `.env.local` kopieren und ausfüllen (nur auf dem Server, nie `NEXT_PUBLIC_…`). Fehlt ein Dienst, wird dieser Kanal übersprungen.
2. Migrationen einspielen (`supabase db push`, siehe Abschnitt „Datenbank (Supabase)“).
3. Cron einrichten, z. B. täglich 06:30 – Vercel (`vercel.json`): `{ "crons": [{ "path": "/api/notify-training", "schedule": "30 5 * * *" }] }` (UTC; Vercel schickt `CRON_SECRET` automatisch mit). Eigener Server:
   `30 6 * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<eure-adresse>/api/notify-training`
4. Erst mit `?dry=1` testen.

SMS gehen nur an Personen mit vermerkter Einwilligung („SMS erlaubt“), sonst E-Mail. **Vor dem Echtbetrieb klären** (Anwalt/Betriebsrat): Rechtsgrundlage und Aufbewahrung der Qualifikationsdaten, ob eine Betriebsvereinbarung nötig ist, Form der SMS-Einwilligung, Auftragsverarbeitung mit Resend/Twilio (Drittland-Übermittlung). Die Datenschutzerklärung (Abschnitte 6 und 7) enthält dafür Platzhalter.

## Fehlersammelkarte & Trend-Analyse – neu
- „Überblick → Fehlersammelkarte“ (`#/fsk`): reine Auswertung aller Fehlermeldungen – Farbkarte Fehlerart × Tag/Schicht/Fehlerort, Trendkurve (14 Tage) je Fehlerart, Trend-Warnung bei mehr als +50 % gegenüber dem 30-Tage-Schnitt.
- Zum Ausprobieren gibt es Beispieldaten mit einem eingebauten Ausreißer („Beispieldaten ansehen“). Sie werden nie gespeichert.
- Supabase: `supabase/pending/fehlersammelkarte.sql` – wird erst mit AP 1e (Tabelle `defects`) zur Migration; rechnet in der Zeitzone der Firma (`org_settings.timezone`).
- Recharts ist im Projekt nicht installiert; die Kurven sind schlanke SVGs. Wer Recharts später für andere Diagramme nachinstalliert (`npm install recharts`), muss hier nichts ändern.

## Anlagen und Prüfmittel (zwei Werkzeuge, ein Register)
- „Tagesgeschäft → Anlagen“ (`#/anlagen`, Maschinen/Instandhaltung) und „Tagesgeschäft → Prüfmittel“ (`#/pruefmittel`, Kalibrierung): gemeinsames Register, je Werkzeug eigene Liste mit Ampel. Suche oder **QR scannen** (Chrome/Edge am Android-Tablet direkt; am iPhone den QR-Code mit der Kamera-App öffnen – der Link führt direkt auf das Gerät).
- **QR-Etiketten** direkt aus der App: „Anlagen → QR-Etiketten“ bzw. „Prüfmittel → QR-Etiketten“ (oder „Etikett drucken“ beim Gerät). Formate: Etikettendrucker 50×30 / 62×40 mm, A4-Bögen 3×8 und 2×4. Wichtig: Als Adresse die Netzwerk-Adresse eintragen, unter der Handys die App erreichen (z. B. `http://192.168.x.x:3001/` nach `npm run handy`, später die Server-Adresse) – „localhost“ funktioniert am Handy nicht. Beim Drucken „100 % / tatsächliche Größe“ wählen.
- **Defekt melden** sperrt sofort (Rot). **Prüfung eintragen** braucht das Protokoll und setzt die nächste Fälligkeit aus dem Intervall. Prüfmittel bleiben nach einer Reparatur gesperrt, bis eine Prüfung i.O. eingetragen ist.
- Supabase: Migration `assets`. Typen in `src/lib/assetDb.ts`. Getestet gegen PostgreSQL 16 mit nachgebildetem Supabase-Login.

## Prüfkarten: Teams, Arbeitsplätze, Prüfergebnisse – neu
- „Dokumente → Prüfkarten nach Arbeitsplatz“: Filter nach Produktionsteam und Arbeitsplatz/Montageplatz, Arbeitsplätze als Stammdaten (keine Tippfehler-Dubletten).
- Eine Prüfkarte kann bis zu 6 Prüfmerkmale haben; die Nummern stehen als Ballon im Prüfbild.
- An der Maschine: „Prüfung erfassen“ mit sofortiger i.O./n.i.O.-Ampel; n.i.O. legt auf Wunsch eine gesperrte Fehlermeldung an. Im Dokument: Verlauf, Cp/Cpk ab 25 Werten, CSV-Export.
- Eigene Prüfmittel: im Merkmal auf „Neues Prüfmittel“ oder im Register auf „Prüfmittel“ – Name, Piktogramm aus der Auswahl oder eigenes Bild (z. B. Foto der Lehre), optional Ablesewert in mm. Steht ein Prüfmittel auf einer freigegebenen Karte, bleibt es unverändert (nur noch deaktivieren).
- Prüfergebnisse liegen im Prototyp im Browser-Speicher des Geräts (wie alle Daten) – für mehrere Tablets an mehreren Maschinen ist der Server-Umstieg nötig.

## Prozess- & SOP-Generator – neu
- „Dokumente → Prozess modellieren“: Flussdiagramm, RACI-Matrix und Dokument-Vorschau lesen dieselben Daten. Das fertige Dokument liegt mit Revision und Freigabe im Register.
- Die Anordnung im Diagramm entsteht automatisch; es wird keine Zeichen-Bibliothek nachgeladen.
- KI: Gerüst aus Stichworten, Arbeitsanweisung je Schritt, Prozess-Review. Mit Ollama sofort nutzbar. Für n8n die Vorlage `n8n/ALL-I-CAN_KI-Workflow_n8n.json` **neu importieren** (zwei neue Aktionen `proc_build`, `proc_text`), sonst greifen die eingebauten Regeln.

## Werker-Prüfkarten – neu
- „Dokumente → Neue Prüfkarte“: Prüfanweisung als sprachneutrale Karte für die Maschine – Foto vom Bauteil (am Handy direkt die Kamera), darin Pfeil, Markierung und Anlagekante „0“ einzeichnen, Soll und Toleranz, Prüfmittel, Intervall, Schutzausrüstung, Reaktion bei n.i.O. Rechts die Live-Vorschau, darunter der KI-Assistent (Toleranz aus dem Normen-Cockpit, Prüfmittel-Eignung, Schutzausrüstung, Fehlermeldungen zum Artikel).
- Freigabe, Revisionen, Archiv und Lesebestätigung wie bei allen gelenkten Dokumenten. „Prüfkarte drucken“ ergibt genau eine Seite A4 quer als Aushang.
- „Tagesgeschäft → Prüfkarten an der Maschine“ (`#/karten`): Vollbild fürs Tablet. Arbeitsplatz einmal wählen, dann nur gültige Karten dieser Maschine. Neue Fassungen werden deutlich angezeigt und vom Werker per „Gelesen und verstanden“ bestätigt (erscheint auch in „Meine Aufgaben“).
- Zum Ausprobieren: Beispiel-Team anlegen, als 1006 (A. Exempel, Montage, Passwort `Demo2026!`) anmelden → „Prüfkarten an der Maschine“ → Biegestation 1.
- Prototyp-Hinweis: Daten und Fotos liegen im Browser des jeweiligen Geräts. Ein Tablet an der Maschine sieht die Karten erst nach dem Umstieg auf den Server-Speicher (Supabase) automatisch – bis dahin Büro und Werker-Ansicht im selben Browser nutzen (zweites Fenster gleicht sich sofort ab) oder die Karte als A4-Aushang drucken.

## Projekte (A/B) – neu
- „Projekte & Entwicklung → Projekte“: Portfolio mit Gantt; A-Projekte mit Phasen-Gates (Projektauftrag, Benchmark, Stand der Technik, Patentrecherche, Lastenheft, Pflichtenheft, FMEA-Verknüpfung, Projektplan mit Meilensteinen, Verifizierung, Abschluss), B-Projekte mit Aktionsplan und Meilensteinen. Druck: Projektsteckbrief, Lastenheft, Pflichtenheft.

## Anmeldung & Verwaltung – neu
- Beim ersten Start: Host-Konto einrichten (optional Beispiel-Team, Testpasswort `Demo2026!`, Personalnr. 1002–1007 und 9001).
- Anmeldung mit Personalnummer oder E-Mail; Rechte-Stufen Host / Administrator / Bearbeiten & Freigeben / Bearbeiten / Begrenzt bearbeiten / Nur lesen, optional Bereichs-Einschränkung.
- „System → Verwaltung“: Benutzer, Rechte-Stufen, Unternehmen, Sicherheit, Integrationen, Daten & Sicherung. „Mein Profil“ im Benutzer-Menü oben rechts.
- Neues Logo „Sprung-Haken“ (public/icon.svg).

## Berichte & Exporte – neu
- Einheitlicher, revisionssicherer Druckrahmen für alle Berichte (Dokumentenlenkung, Unterschriften/elektronische Freigabe, Integritätsnachweis, Seitenzahlen, Rechtshinweis).
- Excel-Vorlagen bereinigt, Branding ALL I CAN, Dateinamen `ALL-I-CAN_…`.

## Am Handy testen (PWA)
1. Mac und Handy im selben WLAN.
2. Im Projektordner: `npm run handy` (baut die App und startet sie im Heimnetz auf Port 3001).
3. IP-Adresse des Mac herausfinden: Terminal `ipconfig getifaddr en0` (z. B. 192.168.1.23).
4. Am Handy im Browser öffnen: `http://192.168.1.23:3001`
5. Als App installieren: iPhone → Safari → Teilen → „Zum Home-Bildschirm“; Android → Chrome → Menü ⋮ → „App installieren“ / „Zum Startbildschirm hinzufügen“.
Hinweis: Jedes Gerät hat (noch) eigene Daten und eigene Konten – am Handy beim ersten Start ein eigenes Host-Konto anlegen. Spracheingabe (Mikrofon) braucht HTTPS, z. B. über `npx cloudflared tunnel --url http://localhost:3001`.

## Datenschutz & Sicherheit – Checkliste vor dem Echtbetrieb

**Stand Prototyp:** Alle Daten liegen nur im Browser des jeweiligen Geräts (localStorage `allican.qm.v1`, Sitzung `allican.session`, Fotos/Zeichnungen in IndexedDB `allican.files`, Zustimmung Spracheingabe `allican.consent.speech`). Es gibt keinen Server-Speicher, keine Cookies, keine API-Keys im Code und keine Anfragen an fremde Server (außer: Spracheingabe nach Zustimmung über den Browser-Dienst, n8n-Webhooks nur wenn eingerichtet).

- Fotos und Zeichnungen in IndexedDB sind **nicht verschlüsselt** – Geräte mit Bildschirmsperre und Datenträgerverschlüsselung verwenden.
- Die JSON-Datensicherung enthält Personendaten und Passwort-Hashes – nur verschlüsselt ablegen.
- Impressum und Datenschutzerklärung ausfüllen: alle `[PLATZHALTER]` in `src/lib/legal.ts`.

**Beim Umstieg auf Supabase (Mehrplatzbetrieb):**
1. Storage-Buckets für Fotos/Zeichnungen/Exporte **privat** anlegen (kein „public bucket“).
2. Dateien nur über **signierte Links mit kurzer Ablaufzeit** ausliefern (`createSignedUrl`, z. B. 60–300 s).
3. **Row Level Security auf jeder Tabelle** aktivieren – keine Tabelle ohne Policy; Policies an Rechte-Stufe und Bereichs-Einschränkung koppeln.
4. Im Frontend **nur den anon/publishable Key**; der `service_role`-Key gehört ausschließlich auf den Server bzw. in n8n.
5. Region EU wählen, Auftragsverarbeitungsvertrag abschließen, Datenschutzerklärung (Abschnitt Hosting) ergänzen.
6. Audit-Trail serverseitig schreiben (Append-only, kein UPDATE/DELETE per Policy).

## Datenbank (Supabase)

Alle Schemas liegen als Migrationen in `supabase/migrations/` (Supabase CLI) und werden in dieser Reihenfolge eingespielt:
`core` → `stammdaten` → `auswahllisten` → `artikelstamm` → `struktur` → `schulungen` → `assets` → `risiken` → `anbindung` → `service_role_rechte`.

- **core (AP 1a):** Firmen (`organizations`), Standorte (`sites`, genau ein Hauptstandort, in AP 1 nur Filter), Mitgliedschaften (`memberships` = Benutzer ⇄ Firma mit Rechte-Stufe `host · admin · freigabe · bearbeiten · begrenzt · lesen` und Bereichs-Einschränkung), feste Bereichsliste `app_areas` (wie `ACCESS` in `src/lib/perm.ts` – bei Änderung dort auch hier anpassen), alle Rechte-Hilfen (`is_member`, `can_report`, `can_edit`, `can_approve`, `can_admin`, `is_host`, `area_allowed`), zentraler Audit-Trail `audit_log` (SHA-256-Kette je Firma, Trigger `audit_row`, RPC `audit_event`, Prüfung `audit_verify`), Nummernkreise (`next_number`, `counter_raise`) und Bausteine (`no_delete`, `freeze_when`, `core_harden`). DELETE und TRUNCATE sind für die App-Rollen entzogen, jede Tabelle mit `org_id` hat einen Fremdschlüssel auf `organizations`.
- **Neue Firma:** nur der Betreiber über `org_create(...)` (nur `service_role`, Server-Route `/api/operator/orgs` ab AP 1b). Host-Rolle nur per `host_transfer`. Gemeinsame Anzeige von Audit-Trail und Stammdaten-Protokoll: Ansicht `audit_trail_v` (gefiltert nach Bereich).
- **Einspielen ins Cloud-Projekt (EU/Frankfurt):** einmalig `supabase init` (legt `supabase/config.toml` an, Migrationen bleiben) und `supabase link --project-ref <ref>`, danach `supabase db push`. Das Datenbank-Passwort fragt die CLI selbst ab – nicht in Dateien oder Chats ablegen.
- **Anbindung & Login (AP 1b):** Migration `anbindung` (Kürzel `memberships.initials`, `profile_update`, `my_logins`, `org_setup`, `demo_seed`, `user_id_by_email`, `auth_failed`, Einrichtungs-Modus `setup_mode`). Mit `.env.local` (siehe unten) meldet sich die App über Supabase Auth an; ohne bleibt sie der lokale Prototyp.
- **Einrichten per Doppelklick:** `Supabase einrichten.command` – installiert `@supabase/supabase-js`, verbindet das Projekt (`supabase init/login/link`), spielt die Migrationen ein (`db push` mit Vorschau), holt URL und Schlüssel per `supabase projects api-keys` nach `.env.local`, legt das Betreiber-Konto an (`OPERATOR_USER_IDS`) und prüft die Typen. Erneut ausführbar.
- **`.env.local` (nie ins Repository):** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (publishable bzw. anon – darf in den Browser, RLS schützt), `NEXT_PUBLIC_APP_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (nur Server!), `OPERATOR_USER_IDS` (Betreiber, kommagetrennt). Optional `NEXT_PUBLIC_DATA_BACKEND=local|supabase` und `NEXT_PUBLIC_DATA_BACKEND_AREAS=stammdaten=supabase,…` (Bereichs-Schalter; ein Bereich läuft nur mit Adapter über Supabase).
- **Im Dashboard (Authentication):** „Allow new users to sign up“ aus (Konten nur per Einladung); URL Configuration: Site URL und Redirect URL der App (lokal `http://localhost:3001`, `http://localhost:3001/**`).
- **Server-Routen:** `POST /api/auth/failed` (Fehlversuch protokollieren), `POST /api/profile/password` (Passwort nach den Regeln aller Firmen der Person), `POST /api/members` (einladen, nur Host/Admin), `GET/POST /api/operator/orgs` (Betreiber: Firma anlegen + Host einladen + `org_setup` + optional `demo_seed`). Betreiber-Seite: `#/betreiber`.
- **Tests:** `supabase/tests/run.sh` (lokaler PostgreSQL 16 mit nachgebildetem Supabase-Login und -Storage): Neuinstallation, zweiter Lauf, Verhaltenstests zu Stufen, Bereichen, Standorten, Host-Übertragung, Lösch-/Leersperre, Nummernkreisen, Audit-Kette (parallel, andere Zeitzone, Manipulation); Verhaltenstests je Teilschritt 1a–1k (`tests/10…99_*_test.sql`), zuletzt RLS-/Löschschutz-Gesamttest über alle Tabellen.
- **Abschluss (AP 1k):** Migration `abschluss`. Alle Fachbereiche laufen über Supabase (Schalter in `NEXT_PUBLIC_DATA_BACKEND_AREAS`); im Browser liegen je Firma nur Geräte-Einstellungen und Zähler, Dateien und Fotos zusätzlich als Zwischenspeicher. Neue Firma mit **Demo-Daten**: Betreiber-Seite `#/betreiber` → Haken „Demo-Daten“ → `demo_seed` (Artikelstamm) + `demo_seed_content` (alle übrigen Bereiche, nur leere Bereiche, Name „Demo-Daten“). Ohne Haken startet die Firma leer (Startwerte und Branchen-Vorlage aus `org_setup`). Fotos der Fehlermeldungen im Bucket `files` (`defect-photo:<id>`), ältere Fotos zieht die App beim Laden um (`defect_photo_move`). „Werkszustand“ betrifft mit Supabase nur das Gerät, am Server wird nie gelöscht.
- **SQL-Editor-Hinweis:** Supabase lehnt über die API jedes `DELETE`/`UPDATE` ohne `WHERE` ab (pg_safeupdate) – auch in RPCs auf temporären Tabellen; deshalb dort immer eine Bedingung (z. B. `where true`) schreiben.

## KI über n8n (echte KI statt Simulation)

Datei: `n8n/ALL-I-CAN_KI-Workflow_n8n.json` – ein Workflow für alle KI-Funktionen der App (Fehlertext, Sperr-Empfehlung, 5-Warum, Ishikawa, 8D D3/D5/D6/D7, FMEA, Fehlerbild-Zuordnung, Pareto-Top-5, Zeichnung lesen).

1. In n8n: **Workflows → Import from File** und die Datei wählen.
2. Knoten **„Claude fragen“** öffnen → Zugangsdaten **Header Auth** neu anlegen: Name `x-api-key`, Wert = dein Anthropic-API-Schlüssel. (Den Schlüssel nur in n8n eintragen, nie in die App.)
3. Workflow **aktivieren** (Schalter oben rechts) und im Knoten „Webhook ALL I CAN“ die **Production URL** kopieren.
4. In ALL I CAN: **Verwaltung → Integrationen** → URL einfügen → **Verbindung testen** → **Speichern**.

Ab dann steht im KI-Kasten „n8n“ statt „Simulationsmodus“. Fällt n8n aus, nutzt die App automatisch wieder die Simulation. Alle KI-Antworten bleiben Entwürfe. Datenschutz: Die Formularinhalte (bei „Zeichnung lesen“ die Zeichnung) gehen an n8n und an Anthropic – in der Datenschutzerklärung (Abschnitt 7) eintragen und Auftragsverarbeitung klären.

## Kostenlose lokale KI (Ollama)

Läuft Ollama auf demselben Rechner wie ALL I CAN, nutzt die App die KI kostenlos, ohne API-Schlüssel und ohne dass Daten das Haus verlassen. Der App-Server leitet die Anfragen weiter (`/api/ollama`) – dadurch gibt es keine Browser-Sperren (CORS), und auch Handys im WLAN (`npm run handy`) nutzen die KI des Rechners.

1. Ollama starten (Symbol in der Menüleiste). Empfohlenes Modell: `qwen2.5:7b` (einmalig im Terminal: `ollama pull qwen2.5:7b`).
2. ALL I CAN normal starten (`npm run dev` bzw. Doppelklick auf „ALL-I-CAN starten.command“).
3. In der App: **Verwaltung → Integrationen → KI-Anbindung → „Lokale KI (Ollama)“ → Verbindung testen → Speichern.** Die Einstellung gilt je Browser/Gerät.

Läuft Ollama auf einem anderen Rechner: vor dem Start `OLLAMA_HOST=http://<rechner>:11434` setzen.
Grenzen: einfachere Vorschläge als große Cloud-Modelle, 5–20 Sekunden je Anfrage (erste nach dem Start länger), keine Zeichnungsanalyse. Fällt Ollama aus, nutzt die App automatisch die eingebaute Simulation.
