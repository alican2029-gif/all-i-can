# UX-Check ALL I CAN – Entwurf (reine Bestandsaufnahme)

Stand 17.12.2026 · nur gelesen, kein App-Code, keine Migration, kein `.env.local` angefasst · Literaturordner nicht geöffnet.
Quellen: `Shell.tsx`, `perm.ts`, `App.tsx`, `Start.tsx`, `Dashboard.tsx`, `ui.tsx`, `ToolFrame.tsx`, Modul-Dateien in `src/modules/`. Zahlen sind aus dem Code gezählt (Näherung: Felder = `TextField/SelectField/YesNo/input/select/textarea`, Buttons = `Btn/button`), keine Bildschirmmessung im Browser.

---

## 1. Navigation & Informationsarchitektur

**Aufbau:** Eine Seitenleiste (`NAV` in `Shell.tsx`) mit **38 Einträgen** in **7 Gruppen** (Überblick 7 · Tagesgeschäft 10 · Problemlösung 4 · Vorbeugung 1 · Projekte & Entwicklung 1 · Managementsystem 8 · System 7). Auf dem Handy dieselben Einträge als untere Leiste mit horizontalem Scrollen. Dazu Suche, Glocke, Benutzermenü.

**Sichtbare Punkte je Rolle** (aus `ACCESS`/`rightsAccess`, ohne Bereichs-Einschränkung und ohne ausgeschaltete Module):

| Rechte-Stufe | Menüpunkte (alle) | Standardansicht „einfach“ | Hinter „Mehr Werkzeuge“ |
|---|---|---|---|
| Host / Administrator | 38 (inkl. Verwaltung; Lehrlingsplan) | 8 | 30 |
| Bearbeiten & Freigeben | 37 | 8 | 29 |
| Bearbeiten | 36 | 8 | 28 |
| Nur lesen | 30 | 4 | 26 |
| Begrenzt bearbeiten (Melder) | 13 | 5 | 8 |
| Tablet | je Gerät eingeschränkt (Stufe „begrenzt“ + Bereichsliste, Werker-Ansicht `/karten` im Vollbild, schwebende `WerkerBar`) | – | – |

„Einfach“ zeigt nur `start, aufgaben, fehler, sfm, analyse, 8d, capa, dokumente` (`CORE`). Die Wahl wird je Person im Browser gemerkt. **Das ist bereits ein guter Ansatz** – er erreicht aber die Rollen „Nur lesen“ und „Melder“ schlecht: Leser sehen nur 4 Kernpunkte (Start, Dokumente, 8D, SFM), wichtige Leserbereiche (Kennzahlen, Audits, Dokumente) liegen hinter dem Umschalter; Melder (13) sehen 5 Kernpunkte; Anlagen, Prüfmittel, Struktur, Übergabe und LPA liegen hinter dem Umschalter, obwohl sie am Arbeitsplatz täglich gebraucht werden.

**Überschneidungen / zu viele Unterpunkte**
- **Zwei Orte für „Zahlen“:** Kennzahlen (Dashboard), Produkt-Pareto (`/pareto`), Fehlersammelkarte („Trends“), Regelkarten (nur als Link im Dashboard), Team-Board – fünf Auswertungen in „Überblick“. Dashboard-Karte „Pareto-Analyse“ und eigener Punkt „Produkt-Pareto“ liegen nebeneinander.
- **Zwei Orte für „Meine Arbeit“:** Start (Karte „Deine Aufgaben“), Meine Aufgaben, Glocke, Pfad „Prüf-Routing“ (Aufgaben je Abteilung) und Capa-Badge.
- **Stammdaten verstreut:** Artikelstamm, Lieferanten, Auswahllisten, Prüfregeln & Lagerplätze, Fehlerbild-Katalog (System) + Struktur (Managementsystem) + Anlagen/Prüfmittel (Tagesgeschäft) + Schulungen/Mitarbeiter.
- **Audit-Welt dreigeteilt:** Audits (Managementsystem), LPA-Audits (Tagesgeschäft), Checklisten (Managementsystem), Termine & Fristen (Managementsystem), Lieferantenaudits (in Lieferanten).
- **„Tagesgeschäft“ ist mit 10 Punkten die größte Gruppe** und mischt Meldung (Fehler), Meeting (Shopfloor), Prüfung (WE, Prüfkarten, Maßprotokoll), Anlagen, Prüfmittel, Lehrlingsplan, Übergabe.
- **Verwaltung hat 15 gleichrangige Reiter** (Benutzer, Rechte-Stufen, Unternehmen, Erscheinungsbild, Module & Funktionen, Abteilungen & Stammdaten, Nummernkreise, Pflichtfelder, Vertretungen, Massenbearbeitung, Sicherheit, Tablets & PIN, Benachrichtigungen, Integrationen, Daten & Sicherung) – nur für Host/Administrator, aber ohne Gruppierung.
- Weitere Reiterleisten: Projekte (7 Reiter Klasse A, 4 Klasse B), Dokumente (5), Anlagen (4), Schulungen (3), Struktur (4: Landkarte, Turtle, Organigramm, KI-Vorlage).
- Die Startseite zeigt zusätzlich **alle** Werkzeuge noch einmal als Kartenraster – Navigation doppelt.

---

## 2. Überfüllte Masken & Formulare (Top 7)

Grundlage: Zählung je Funktion plus Sichtprüfung des Aufbaus. „Sichtbar“ = ohne Klick auf einen Reiter.

| # | Werkzeug / Maske | Befund | Konkrete Vereinfachung |
|---|---|---|---|
| 1 | **Prüfkarten-Editor** (`Pruefkarte.tsx`, `PkEditor`, 1.247 Zeilen, 40 `useState`) | 6 Karten, ~15 Felder und ~15 Buttons im Editor; je Merkmal (`MerkmalForm`) 10 Felder auf einmal (Art, Merkmal, Sollwert, Einheit, Stellen, Toleranz +/−, i.O.-Kriterium, Prüfmittel, Intervall, n) | Je Merkmal nur 4 Pflichtfelder (Art, Merkmal, Soll, Prüfmittel) sichtbar; Toleranz, Stellen, Intervall, Eigentext unter „Erweitert“. Neue Karte als Schritte: Kopf → Merkmale → Foto/Ballons → Prüfen. |
| 2 | **Audit** (`Audit.tsx`, 668 Z.: ~42 Felder, ~32 Buttons, 18 Karten in Terminplan/Planung/Durchführung) | Planung ist bereits als „1 · Art, 2 · Umfang, 3 · Termin & Team“ nummeriert, aber alles steht untereinander; Durchführung zeigt Plan, Checkliste, Feststellungen und Abschluss gleichzeitig | Assistent mit einem Schritt je Bildschirm (Weiter/Zurück); in der Durchführung Reiter „Plan · Checkliste · Feststellungen · Bericht“ statt einer langen Seite. |
| 3 | **Projekte** (`Projekte.tsx`, Reiter Analyse 23 Felder/13 Buttons, Plan 16/7, Übersicht 15) | 7 gleichrangige Reiter bei Klasse A, jeder mit bis zu 23 offenen Feldern; Gantt + Aufgabenzeilen + Zellen-Editoren zusammen | Pro Reiter nur Zusammenfassung + „Bearbeiten“; Gate-Karte oben als einzige Hauptaktion; Projektplan-Zeilen nur Name/Termin/Verantwortlich, Rest in der Zeilen-Seitenleiste (Drawer). |
| 4 | **Dokument-Detail** (`Dokumente.tsx`, Detail ~230 Z.: ~18 Buttons, 7 Karten, 9 Felder) | Lesen bestätigen, Revision, Einreichen, Freigeben, Zurückziehen, Druck, Verteiler, Diff, Prüfkarte u. a. nebeneinander | Genau **eine** Hauptaktion je Status (z. B. „Freigeben“ oder „Lesen bestätigen“), alle Sekundäraktionen (Druck, Zurückziehen, Überprüfung, Archivieren) ins „…“-Menü; Karten „Verteiler“ und „Weitere Festlegungen“ einklappen. |
| 5 | **Shopfloor-Meeting/OPL** (`Shopfloor.tsx`, 693 Z.: ~33 Felder, 19 Karten) | Punkt-Detail zeigt „Problem, 1 Sofortmaßnahme, 2 Langfristmaßnahme, 3 Eskalation, 4 Abschluss“ als vier offene Karten; Meetingansicht zusätzlich KI-Moderationshilfe, Notizen, Neuer Punkt, Protokoll | Punkt als Schritt-Anzeige (Problem → Sofort → Lang → Abschluss), nur der aktuelle Schritt offen; KI-Moderationshilfe standardmäßig zu; am Tablet nur „Neuer Punkt“ + Liste. |
| 6 | **Schulungen** (`Schulungen.tsx`, ~616 Z.: 42 Felder, 37 Buttons; Matrix + Planer + Mitarbeiterakte) | Kompetenzmatrix (viele Spalten je Fertigkeit) und Planer mit Erinnerungen, Sessions, KI-Hinweisen in einer Seite | Matrix standardmäßig mit Filter „nur Lücken/fällig“, Spalten je Abteilung einklappbar; Planer als 3 Schritte (Thema → Teilnehmer → Termin); Erinnerungen in eigene Unterseite. |
| 7 | **Anlagen / Prüfmittel** (`Anlagen.tsx`, 722 Z.: ~30 Felder, 39 Buttons) – Formular `AssetFormPage` mit ~14 Feldern, Liste mit Suche, Scan, Ampel-Chips, Altbestand-Filter, 2 Kopf-Buttons | Anlegen-Formular zeigt Stammdaten, Kontakte, Wartungsplan, Videos auf einmal; Detail hat 4 Reiter, aber auch viele Aktionen im Kopf | Anlegen in 2 Stufen: „Pflicht“ (Nummer, Name, Standort, Intervall) – „Weitere Angaben“ (Kontakte, Seriennummer, Hersteller) einklappbar; Stilllegen/Etiketten ins „…“-Menü. |

Außerdem knapp dahinter: **Struktur** (65 Elemente: Prozess-/Rollen-/Einheiten-Dialoge mit je ~9 Feldern; 5 Collapsibles bereits genutzt), **Verwaltung/Benutzer** (13 Felder + 14 Buttons je Seite, 15 Reiter), **Lieferanten** (Controlling, Scorecard, Akte mit 40 `<th>`), **Dokumente-Register** (40 `<th>`).

**Allgemein:** Nur 15 `<Collapsible>` + 7 `<details>` bei 373 `<Card>` und 77 `ToolFrame` – „Progressive Disclosure“ ist kaum genutzt. Der Hauptdruck entsteht durch Buttons (710 `Btn` + 345 rohe `<button>`) und Reiter, nicht durch einzelne Felder.

---

## 3. Startseite & Dashboards

**Startseite** (`Start.tsx`, für alle Rollen dieselbe Seite; Inhalt nur durch `canAccess` gefiltert):
1. Begrüßung mit Datum, Claim, bis zu 3 Schnellbuttons (Fehler melden, Shopfloor, Wareneingang)
2. Karte „Deine Aufgaben“ (überfällig/heute/14 Tage)
3. „Neu hier?“-Checkliste (nur Host/Admin, ausblendbar)
4. Team-Teaser
5. „Ein Kreislauf – fünf Schritte“ (Grafik + Detail)
6. „Einmal erfasst – überall da“ (6 Schritte)
7. **„Alle Werkzeuge auf einen Blick“ – ein Kartenraster mit allen erlaubten Bereichen (bis ~33 Karten, je mit Zähler)**
8. Legende (Ampel, KI-Vorschläge, Audit-Trail)

→ Host/Bearbeiter scrollen an 8 Blöcken vorbei; „Deine Aufgaben“ und der Zähler „heute/überfällig“ sind die einzigen täglich wichtigen Werte. Blöcke 5, 6 und 8 sind Erklärung, keine Arbeit – für Dauernutzer ist das Rauschen. Leser sehen dieselbe Seite mit Schnellbuttons nach Rechten, aber ohne Aufgaben-Karte (`aufgaben` nicht in `leser`).

**Dashboard „Kennzahlen“** (`Dashboard.tsx`; ab Bearbeiter/Leser, nicht Melder): 4 Stat-Kacheln (Offene Meldungen, 8D in Bearbeitung, FMEA RPZ > 100, Überfällige Maßnahmen, je mit 30-Tage-Trend) → Team-Teaser → Link Regelkarten → Herkunftsfilter → Pareto → optional Datenqualität → Entdeckungsort → Wareneingang & Prüfung → „Offene Arbeit“ (5 Zeilen) → „Höchste Risiken“. Das sind **4 Kacheln + 6–7 Karten + 2 Links**.

**Was bleiben sollte (Top-4 / Top-6)**

| Rolle | Top-4 beim Öffnen |
|---|---|
| Melder / Tablet | Meine Aufgaben (überfällig/heute) · Fehler melden · Shopfloor-Punkt · Prüfkarten |
| Bearbeiten | Aufgaben (überfällig/heute) · Offene Meldungen · 8D in Bearbeitung · Überfällige Maßnahmen |
| Bearbeiten & Freigeben | wie Bearbeiten + zur Freigabe wartend (Dokumente, 8D, Audit) · Anlagen/Prüfmittel gesperrt |
| Host / Admin | Aufgaben · Einrichtungsfortschritt · Gesperrte Anlagen/fällige Prüfmittel · Offene Freigaben |
| Nur lesen | Letzte Auditberichte · Gültige Dokumente neu · Kennzahlen-Kacheln (4) · Lesebestätigungen offen |

Top-6 = Top-4 + „Fällige Prüfmittel/Anlagen“ + „Termine in 14 Tagen“.

**Auffällig überladen:** Block 7 (Werkzeug-Raster) doppelt die Navigation; Dashboard-Karten „Entdeckungsort“, „Wareneingang“, „Datenqualität“ und „Offene Arbeit“ stehen gleichrangig unter dem Pareto-Diagramm; „Offene Arbeit“ wiederholt Zahlen der Seitenleisten-Badges.

---

## 4. Begriffs- und Layout-Konsistenz

### Begriffe
| Thema | Befund | Vorschlag |
|---|---|---|
| **ISO-9001:2026-Begriff „Lenkung“** | 33 Vorkommen im Code (`Dokumentenlenkung` 23×, `Lenkung` 9×, außerdem `Prozesslenkung`, `Lenkungs-Check`, `Lenkungskreis`) – u. a. `Dokumente.tsx` (Untertitel „Dokumentenlenkung nach ISO 9001, Kapitel 7.5“), `dokLogic.ts`, `types.ts`, `docs/PRODUKT-REGELWERK.md`, SQL-Migrationen. **„Steuerung“** kommt nur in Projektsteuerung und Fehler-Heuristiken vor. | Die Websuche stützt Ihren Hinweis nur teilweise: Laut risknet-Beitrag ist in der deutschen Fassung bei **dokumentierter Information** „lenken/Lenkung“ durch „steuern/Steuerung“ ersetzt, und DIN listet 7.5.3 als „Steuerung dokumentierter Information“; den Normtext selbst habe ich nicht gesehen. Vorschlag: nur **Anzeigetexte** zur dokumentierten Information umstellen („Dokumentensteuerung“/„Steuerung dokumentierter Information“), nicht Spalten-/Funktionsnamen. **Nicht** blind ersetzen: „Produktionslenkungsplan“ (IATF-Control-Plan) und „Prozesslenkung“ sind andere Begriffe. Vorher mit der DIN-Ausgabe abgleichen. |
| **Prüfmittel vs. Messmittel** | Menü „Prüfmittel“ (33×), Untertitel/Text „Messmittel“ (6×) | Ein Wort: „Prüfmittel“ (Messmittel nur als Erklärung). |
| **Meldung / Fehler / Fehleraufnahme / Abweichung / Reklamation** | Menü „Fehleraufnahme“, Objekt „Meldung“ (72×), im Audit „Abweichung“ (24×), „Feststellung“, „Reklamation“ (39×) | Festlegen: *Fehlermeldung* (intern), *Reklamation* (Kunde), *Abweichung/Feststellung* (Audit) – im Glossar definieren. |
| **Mitarbeiter / Mitarbeitende / Werker** | 19 / 12 / 30 Vorkommen, teils im selben Modul | „Mitarbeitende“ als Standard; „Werker“ nur für die Tablet-Rolle. |
| **Wartung / Instandhaltung** | 13 / 6 | „Wartung“. |
| **Dasselbe Ziel, zwei Namen** | Nav „Kennzahlen“, Seitenüberschrift „Dashboard“ · Nav „Shopfloor-Meeting (OPL)“, `AREA_LABEL` „Shopfloor-Meeting“ · Nav „Maßprotokoll“, `AREA_LABEL` „Maßprotokoll & Normen“ · Nav „Prüf-Routing (WE)“ / Karte „Wareneingang & Prüfung“ · Stufe „Bearbeiten & Freigeben“ vs. Text „QM-Leitung“ in Rechten/Fußzeilen | Eine Bezeichnung je Bereich zentral in `NAV`; `AREA_LABEL` und Seitentitel daraus ableiten. |
| **Kurzbeschriftungen Handy-Leiste** | „Listen“ steht für **Checklisten und Auswahllisten**; „Prüfen“, „Prüfm.“, „Fehlerb.“, „Verwalt.“ abgekürzt | Eindeutig machen („Check“, „Auswahl“). |

### Aktionswörter (Button-Texte, Treffer in `.tsx`)
Anlegen 29 · Neu anlegen 2 · „Neues …“ 38 · Hinzufügen 8 · Speichern 46 · Übernehmen 16 · Abbrechen 68 · Schließen 22 · Zurück 45 · Freigeben 21 · „Zur Prüfung/Einreichen“ 9 · Stilllegen/Ausscheiden 5 · Entfernen 5 · Löschen 7 (obwohl laut Regelwerk nie gelöscht wird) · Archivieren 0.
→ Es gibt keine feste Regel, wann „Übernehmen“ vs. „Speichern“ steht (KI-Entwurf übernehmen vs. Datensatz speichern) und „Löschen“ taucht in der Oberfläche auf, wo fachlich nur archiviert/stillgelegt wird.

### Layout
- **Eckenradien:** `rounded-full` 435×, `rounded-xl` 293×, `rounded-2xl` 242×, `rounded-lg` 211×, `rounded-3xl` 27×, `rounded-[28px]` 4× – fünf Stufen im Einsatz.
- **Schatten:** `shadow-sm/md/lg/xl/2xl/card/pop` zusammen ~80×, keine Regel, welche Ebene wofür.
- **Schriftgrößen:** `text-[11px]` 342×, `text-[10px]` 244×, `text-[9px]` 12×, daneben 10.5/11.5/12/12.5/13/15 px als Freiwerte – sehr viele Mini-Texte (Lesbarkeit am Tablet, WCAG ist für Kontrast, nicht für Größe festgelegt).
- **Schaltflächen:** `Btn` (Varianten primary/soft/ghost/success/warn/danger; Zählung `variant=`: ghost 282, success 85, soft 77, danger 19, warn 8, primary 2 explizit) daneben **345 rohe `<button>`** mit eigenem Klassentext (Chips, Reiter, Karten-Buttons). „success“ (grün) wird 85× als Hauptaktion verwendet, „primary“ ist Standard – zwei Haupt-Farben konkurrieren.
- **Reiter:** drei verschiedene Muster – Pillen als Link (Projekte, Verwaltung), Segment-Leiste mit `role="tab"` (Schulungen, Anlagen), Seitenreiter mit Zähler (Dokumente).
- **Dialoge vs. Seiten:** 41 `Dialog`, 4 `Drawer`, dazu Vollseiten; Kriterium nicht festgelegt (z. B. Struktur: Prozess-Drawer + 3 Dialoge, Schulungen: 5 Dialoge).
- **Abstände:** `gap-2` 637×, `gap-1` 304×, `gap-3` 263×, `space-y-2/3/4` gemischt – ohne Raster.
- **Seitenkopf:** `ToolFrame` (77×) ist stimmig (Titel, Kurzanleitung, Ampel, Export); Start und Dashboard-Unterseiten weichen ab (große Verlaufs-Kopfzeile mit 28 px-Karten).

---

## 5. Vorschlag `docs/DESIGN_SYSTEM.md` (1 Seite, noch nicht angelegt)

```markdown
# DESIGN_SYSTEM – ALL I CAN (feste Regeln für neue Module, Phase G/H)

## Seitenaufbau
1. Jede Werkzeugseite über `ToolFrame` (Titel, 3-Punkte-Kurzanleitung, Ampel). Titel = Menütext aus `NAV`.
2. Pro Ansicht **eine** Hauptaktion (`Btn primary`), höchstens 2 weitere sichtbare Aktionen; alles Weitere im „…“-Menü.
3. Mehr als 7 Felder oder 3 Karten gleichzeitig → gliedern: Schritte, Reiter oder „Erweitert“ (`Collapsible`). Pflichtfelder zuerst.
4. Listen: Suche + höchstens 4 Filter-Chips; Zeilenaktionen nur „Öffnen“ + „…“.

## Bausteine
- Schaltflächen nur über `Btn`: primary (eine Hauptaktion), ghost (Zweitaktion), soft (Hilfsaktion/KI-Entwurf), danger (Stilllegen/Zurückziehen). `success`/`warn` nur für Status-Bestätigungen, nie als Hauptaktion.
- Reiter: ein gemeinsames Muster (`role="tablist"`, Pillen), höchstens 6 je Seite; sonst gruppieren.
- Dialog = kurze Entscheidung (≤ 6 Felder); Drawer = Detail zu einer Zeile; Seite = alles Längere.
- Karten: `Card`, ein Radius (`rounded-2xl`), ein Schatten (`shadow-card`); keine verschachtelten Karten.
- Kennzahlen: `Stat`; Startseiten/Dashboards zeigen höchstens 4 Kacheln + 2 Karten, Rest hinter „Mehr“.

## Typografie & Abstände
- Fließtext ≥ 14 px; Zusatztext ≥ 12 px; **nichts unter 11 px** (Ausnahme Badge-Zähler). Tablet-Flächen ≥ 48 px Trefferfläche.
- Abstände nur 2/3/4/6 (Tailwind `gap-2/3/4/6`), Abschnitte `space-y-4`.
- Farben nie fest: `brand-*` (siehe CLAUDE.md 7b); Ampel rot/gelb/grün immer mit Text oder Symbol (WCAG 2.1 AA).

## Wörter (Glossar)
- Prüfmittel (nicht Messmittel) · Mitarbeitende · Wartung · Fehlermeldung (intern) / Reklamation (Kunde) / Abweichung (Audit).
- Dokumentierte Information: „Steuerung“ (nach Abgleich mit DIN EN ISO 9001:2026); „Lenkung“ nur in feststehenden Begriffen (z. B. Produktionslenkungsplan).
- Aktionen: **Anlegen**, **Speichern**, **Übernehmen** (nur KI-Vorschlag), **Abbrechen**, **Schließen** (nur Ansicht), **Freigeben**, **Stilllegen/Archivieren** – kein „Löschen“ (Regelwerk: nie löschen).
- Menütext, Seitentitel, Handy-Kurzname und `AREA_LABEL` stammen aus **einer** Tabelle.

## Rollen
- Neue Seite nennt vorab: wer sie sieht (Rechte-Stufe), was Tablet sieht, was ohne Klick sichtbar ist (Top-4).
```

---

## 6. Aufteilung

### (a) Kleine, risikolose Quick Wins (max. 3, alles reine Oberfläche, keine Migration, keine neuen Tabellen) – umgesetzt 17.12.2026

1. [x] **Begriffe vereinheitlichen (nur Anzeigetexte):** „Messmittel“→„Prüfmittel“, doppeltes Kürzel „Listen“ auflösen, Nav-/Seitentitel-Namen angleichen („Kennzahlen“ vs. „Dashboard“), `AREA_LABEL` aus `NAV` ableiten. „Lenkung“→„Steuerung“ nur nach Gegenprüfung mit der DIN-Ausgabe (betrifft ~7 Anzeigetexte in `Dokumente.tsx`, `dokLogic.ts`, `types.ts`, `Struktur.tsx`; Tests `searchIndex.test.ts` mitziehen).
2. [x] **Startseite entschlacken:** Kreislauf-Grafik, „Einmal erfasst – überall da“ und Legende standardmäßig eingeklappt (Block „So funktioniert ALL I CAN“, Zustand wird je Person gemerkt); das Werkzeug-Raster nur noch Top-6 mit Zähler, Rest hinter „Alle Werkzeuge“. Menü, Rechte und Daten bleiben unverändert.
3. [x] **Dashboard:** Die 4 Stat-Kacheln + Pareto bleiben sichtbar; Datenqualität, Entdeckungsort, Wareneingang, Offene Arbeit, Höchste Risiken in einen `Collapsible` „Weitere Auswertungen“ (Standard: zu).

### (b) Größere Umbauten – erst nach Phase F
1. **Navigation neu schneiden:** weniger Gruppen, rollenspezifisches `CORE` (Leser/Melder bekommen eigene Kernliste statt der Bearbeiter-Liste); Auswertungen zusammenfassen (Kennzahlen, Pareto, Trends, Regelkarten als Reiter einer Seite „Auswertung“); Audit/LPA/Checklisten/Termine zu „Audits & Prüfungen“.
2. **Verwaltung gruppieren:** 15 Reiter → 4 Bereiche (Personen & Rechte · Firma & Aussehen · Regeln & Nummern · Betrieb & Sicherheit).
3. **Rollenspezifische Startseite** (Top-4/Top-6 je Rolle laut Abschnitt 3, ohne die Werkzeug-Erklärung für Dauernutzer).
4. **Assistenten statt Langformulare:** Prüfkarten-Editor, Audit-Planung, Projekt-Reiter, Shopfloor-Punkt (siehe Abschnitt 2).
5. **Komponenten vereinheitlichen:** gemeinsames `Tabs`, `RowMenu` („…“), `Btn`-Hauptaktion; die 345 rohen `<button>` schrittweise auf Primitive; Typografie-Skala (nichts unter 11 px); je Schritt Browser-Test (Tablet 127.0.0.1:3001).
6. **Glossar zentral** (`terms.ts`) als Quelle für Menü, Titel, Suche, Hilfetexte – inkl. Abgleich der ISO-Terminologie.

---

## Umsetzung Quick Wins (17.12.2026)
- **QW1:** „Dokumentenlenkung“ → „Dokumentensteuerung“ in Anzeigetexten (ÖNORM EN ISO 9001:2026, 7.5.3, vom Inhaber geprüft); Spalten, Funktionen, SQL, n8n, „Produktionslenkungsplan“ unverändert. Messmittel → Prüfmittel (Anlagen, Maßprotokoll, Startkarte), Handy-Kürzel „Check“/„Auswahl“, `AREA_LABEL` = Menütext (Test `navLabels.test.ts`), Dashboard-Titel „Kennzahlen“. Löschen: nur die Skizzen-Schaltfläche wurde „Entfernen“; die Löschen-Taste der PIN-Tastatur (Zeichen), das echte Löschen nie angemeldeter Konten in der Verwaltung und der Datenschutztext bleiben bewusst. `docs/DESIGN_SYSTEM.md` angelegt und in CLAUDE.md verlinkt.
- **QW2:** Block „So funktioniert ALL I CAN“ (Kreislauf, Einmal erfasst, Legende) standardmäßig zu, Zustand je Person (`allican.start.explain.<id>`); Werkzeug-Raster Top-6 je Rolle (`startLogic.ts`, Test gleicht mit `perm.ts` ab), Rest hinter „Alle Werkzeuge“; „Neu hier?“ unverändert.
- **QW3:** Dashboard: 4 Kacheln + Pareto sichtbar, „Weitere Auswertungen“ standardmäßig zu (`allican.dash.more.<id>`) mit Vorschau (kritische Risiken, Meldungen ohne Analyse, offene Prüfaufträge, OPL überfällig, Datenqualität).
- **Prüfung:** tsc, Logik-Tests 351 grün; Browser-Check im lokalen Prototyp-Modus (Supabase-Anmeldung der Test-Firma war abgelaufen), Desktop und 375 px ohne Überlauf, keine neuen Konsolenfehler. Nicht geprüft: Rollen Nur lesen/Melder/Tablet am Bildschirm (nur per Test), Branding-Farbe ≠ Standard.

## Offene Punkte / Grenzen dieser Bestandsaufnahme
- Keine Bildschirmmessung: alle Zahlen stammen aus dem Quelltext, nicht aus dem laufenden Browser. Eine kurze visuelle Gegenprobe der 7 Masken wäre der nächste Schritt (nur lesen, Test-Firma localhost:3001).
- Tablet-Menü hängt von der Bereichsliste des Geräts in der Verwaltung ab – eine feste Zahl gibt es nicht.
- Die ISO-Terminologie ist nur über Sekundärquellen belegt (siehe Abschnitt 4).
- Literaturordner: nicht geöffnet. Falls gewünscht, könnte ich gezielt nur das Inhaltsverzeichnis/die Zusammenfassung von „Design Practices for Data Dashboards.pdf“ für Abschnitt 3 nachschlagen – dazu sage ich vorher Bescheid.
