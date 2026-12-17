# QA-Lauf 3 – Bedienung, Verständlichkeit, Handy & Tablet (17.12.2026)

## Stand der Umsetzung

**Paket 1 (Layout, Navigation, Tippflächen, 8D-Freigabe): umgesetzt und live geprüft (17.12.2026)** – W1, W2, W3, W4, W6, W7, O1, O2.
**Paket 2 (Texte, Begriffe, Kleinkram): umgesetzt und live geprüft (17.12.2026)** – W5, K1–K8, O3, O4. **QA-Lauf 3 ist damit vollständig abgeschlossen.**

### Paket 2 – was geändert wurde
| Fund | Umsetzung |
|---|---|
| W3-Nachprüfung | Die 44-px-Regel traf Knöpfe, Felder, Reiter und Checkbox-Zeilen in `main`, **keine** `<a>`-Links in Fließtext. Aber: ca. 22 unterstrichene Link-Knöpfe (z. B. Personennamen in Tabellenzellen) wurden mit aufgebläht → Ausnahme in `globals.css` für Link-Knöpfe in `p/li/td/th/span/b`. Geprüft: Zeilen wieder 20 bzw. 40 px, echte Aktionen („Erledigt“) bleiben 44 px. |
| W5 | Neues Glossar `src/lib/glossary.ts` + Komponente `Hint` („?“ mit Ein-Satz-Erklärung, Popover am Rand begrenzt, Escape schließt, Tooltip als Fallback). 8D: „Technische Ursache – Auftreten (TUA)“ usw. mit „?“, ebenso Wirksamkeitsnachweis, IST/IST-NICHT, Poka-Yoke; Prüfliste „Je Ursache (TUA, TUN, SUA, SUN)“. „?“ außerdem bei RPZ (Kennzahlen, FMEA, Risiken), AP (FMEA), CAPA (Cockpit), OPL (Shopfloor), PPM (Lieferanten), Poka-Yoke (Kennzahlen). Ein eigenes Glossar-Fenster in der App gab es nicht, die Erklärungen stehen am Begriff. |
| K1 | `src/lib/plural.ts` + Test (`plural.test.ts`); angewendet in Audit (Maßnahme/Feststellung), Risiken und Übergabe (offener Punkt), 8D-Liste. Cockpit-Eskalationsstufe: „Erinnerung an die verantwortliche Person“ (Standard der Auswahlliste; bereits gespeicherte Listen behalten ihren Text und sind unter Auswahllisten änderbar). |
| K2 | Statuswerte unverändert. Tooltip am Status-Badge (`Ampel`) aus `STATUS_GLOSSARY` (Offen, In Arbeit, In Prüfung, Abgeschlossen, Erledigt, Freigegeben, Gültig, Archiv). |
| K3 | Neue Meldung ohne Status-Badge; Stern direkt hinter dem Feldnamen (Label und Stern in einem Element); „0 von 5 Fotos“ einzeilig; Satz zum Pflichtfoto. |
| K4 | Titel der Prüfkarte bis zu zwei Zeilen; „Spätschicht: noch nicht begonnen“ (Schichtname + „schicht“, falls nicht schon enthalten); Trophäe „Team-Board“ mit Text ab 768 px, Tooltip und Beschriftung; Rasterknopf „Arbeitsplatz wechseln“ mit Tooltip/Text; einheitlich „Prüfkarten an der Maschine“ (Dokumente-Menü), Reiter „Prüfkarten“. |
| K5 / K6 | 8D-Kopf: „21 % fertig“ neben dem Ring. Hinweis bei unbekanntem Namen: „Name steht nicht in der Mitarbeiterliste – bitte Schreibweise prüfen.“ |
| K7 | `Trend` hat `neutral` und `short`: „8D in Bearbeitung“ neutral grau; neue Meldungen, kritische Risiken und überfällige Maßnahmen bleiben rot bei Zunahme. „in 30 Tagen“ ausgeschrieben ab 640 px, am Handy „in 30 T.“. |
| K8 | „Jän.“ unverändert. Titel „8D-Reports“ ohne Zählnummer, Startkarte „8D-Reports“ wie im Menü. Personenauswahl im Cockpit nicht angefasst. |
| O3 | Audit-Trail: Prüfsumme gekürzt (8 + 4 Zeichen, voller Wert im Tooltip) mit Kopierknopf; Tabelle passt bei 1024 px ohne inneres Scrollen. Natives Datumsfeld bleibt. |
| O4 | Pareto: Tooltip je Balken, Beschriftung bis 22 Zeichen, am Handy zusätzlich lesbare Liste mit vollen Namen, Anteil und kumulierten Prozent. |

**Live-Prüfung (nur lesend, keine neuen Daten):** 375 px und 1024 px: kein Seiten-Scroll; „?“-Popover bleibt im Bildschirm (375 px: 79–367); Portal nötig, weil animierte Karten `position: fixed` sonst verschieben. tsc und 380 Logik-Tests grün, keine Migration.


### Korrekturen des Inhabers (gelten vor den Funden unten)
- **K4:** „Spät“ meint die **Spätschicht**, nicht „zu spät“. Für Paket 2: „Spätschicht: noch nicht begonnen“, nicht „Heute noch offen“.
- **K8:** „Jän.“ ist für Österreich (de-AT) **korrekt und gewollt** – nicht auf „Jan.“ ändern. Die übrigen K8-Punkte bleiben.
- **O3:** „mm/tt/jjjj“ liegt an der Browser-Sprache im Test – **kein eigener Datepicker**. Nur die Prüfsummen-Spalte bleibt ein Punkt.
- **K7:** Rote Pfeile nur bei **neutralen** Kennzahlen entfärben; bei negativen Kennzahlen (z. B. neue Fehlermeldungen) ist Rot bei Zunahme richtig.

### Paket 1 – was geändert wurde
| Fund | Umsetzung | Live-Prüfung |
|---|---|---|
| W1 + O1 | KI-Assistent & Historie erscheint erst ab 1280 px als rechte Spalte (`ToolFrame`), darunter hinter dem Knopf „KI-Assistent & Historie“. Maßnahmenzeile umbricht (Maßnahme volle Breite, Verantwortlich/Frist nebeneinander, „Hinzufügen“ darunter; vierspaltig erst ab 1536 px). | 1024 px: Feld 637 px breit, „Hinzufügen“ in der Karte, KI-Spalte eingeklappt, kein Seiten-Scroll |
| W2 | Handy-Leiste: Start · Aufgaben · Fehler · Dokumente + **Mehr** (Vollbild „Alle Werkzeuge“, gruppiert, volle Namen aus der Seitenleiste, Zähler-Punkte). Bei fehlenden Rechten rücken Prüfkarten / Wareneingang / Shopfloor nach. Kürzel-Feld `short` entfernt, Test `navLabels.test.ts` angepasst. | 375 px: 41 Einträge, alle ≥ 44 px, Sheet schließt per X, Escape und Seitenwechsel |
| W3 | Globale Regel in `app/globals.css`: unter 1280 px oder bei Touch mindestens 44 px für Knöpfe, Auswahlfelder, Eingabefelder, Reiter und Checkbox-Zeilen in `main`; Klasse `tap` für Links (Zurück-Link, D1–D8-Chips, Rechtliches); Seitenleiste am Tablet 44 px. Ab 1280 px unverändert. | 375 px: auf 9 Seiten kein Element < 43 px, kein Seiten-Scroll; 1440 px: Seitenleiste 36 px, Knopf 40 px wie zuvor |
| O2 | Seitenleisten-Fuß auf zwei gekürzte Zeilen (Rolle · Datenort); Rollenbeschreibung steht im Benutzermenü (Tooltip + Menü). | 1024 × 768: nichts mehr abgeschnitten |
| W4 | „Freigeben (Grün)“ → „Freigeben“, deaktiviert solange Pflichtpunkte fehlen, mit Hinweis „Noch 4 Pflichtpunkte offen: D5, D6, D7, D8“. F11-Dialog „Trotz offener Maßnahmen freigeben?“ verlangt jetzt mind. 5 Zeichen Begründung (wie Rückgabe / Freigabe aufheben). | Knopf deaktiviert + Hinweis sichtbar; Dialog nicht ausgelöst (Datenänderung), Logik per Code geprüft |
| W6 | Meine Aufgaben: Aufgabenliste vor den Kennzahlenkacheln (Handy), Abwesenheitskarte unter der Liste; bei ungesehener Rückkehr-Übersicht Hinweis oben mit „Ansehen“; Knopf „Als erledigt markieren“. Personenwähler ist schon nur für „Bearbeiten“ und QM-Leitung sichtbar (`perm.editCapa`), nicht für „Nur lesen“/Melder – Test lief als Host. Kurzanleitung war bereits eingeklappt. | Erste Aufgabe beginnt bei 717 von 812 px statt nach ca. 2,5 Bildschirmen |
| W7 | Dokumente: „Neues Dokument“ als einzige Hauptaktion, übrige Aktionen (Prozess, Prüfkarte, Import, Werker-Ansicht, PDF) im neuen **Mehr-Menü** (`MoreMenu` in `ui.tsx`); Kurzanleitung steht unter der Liste (`stepsLast`). | 375 px: zwei Knöpfe, Liste direkt unter Filtern |

**Hinweis zur Prüfung:** Die Rolle „Bearbeiten“ / „Nur lesen“ wurde (wie in KONTEXT.md vermerkt) nicht getestet; die Nachrück-Logik der Handy-Tabs ist nur per Code und Test abgedeckt.

---

**Umfang:** nur lesend, Test-Firma „all-i-can“ auf `localhost:3001`, keine neuen Daten, kein Code geändert. Geprüft: Desktop, Handy 375 × 812, Tablet 1024 × 768 quer (Emulation im Browser-Bereich, Maus statt Touch).
**Geprüfte Seiten:** Start, Kennzahlen, Suche, Fehleraufnahme (Liste + Formular, nicht abgesendet), 8D (Liste + offener Bericht), Meine Aufgaben, Maßnahmen-Cockpit, Dokumente, Prüfkarten (Werker-Ansicht), Risiken, Audits, Projekte, Shopfloor-Meeting.
**Nicht geprüft:** die übrigen Werkzeuge, Dialoge, die eine Änderung auslösen könnten, echte Touch-Bedienung, Hochformat-Tablet.
**Gewollt und nicht gemeldet:** laut `docs/qa/KONTEXT.md` (kein Löschen, KI aus, Test-Präfix `[QA]` usw.).

## Gesamtbild

- **Kein horizontales Scrollen der Seite** bei 375 px und 1024 px auf allen 12 geprüften Seiten. Lange Texte werden gekürzt, die Risikomatrix passt aufs Handy.
- **Keine kritischen Funde.** Die Erstorientierung ist gut: Startseite mit „Neu hier? In 5 Schritten“, Kurzanleitung je Werkzeug, „Wann?“-Hinweise, Suche mit verständlichem Leer-Zustand.
- **Hauptprobleme:** 8D-Formular bei 1024 px, die untere Handy-Navigation mit 38 Tabs, zu kleine Tippflächen bei Alltagsaktionen, unerklärte Fachkürzel.

---

## Wichtig

### W1 – 8D-Maßnahmenzeile bei 1024 px zerbricht (offener Punkt aus Lauf 2)
- **Schweregrad:** wichtig
- **Seite & Breite:** 8D-Bericht → D5 Abstellmaßnahmen, Tablet 1024 px
- **Problem:** Zwischen Seitenleiste (links) und KI-Assistent (rechts) bleibt für das Formular nur ca. 350 px. Das Feld „Maßnahme“ ist 64 px breit (Platzhalter „Was wird getan?“ unlesbar), der Knopf „Hinzufügen“ ragt ca. 90 px über den Rand der Karte hinaus und wird abgeschnitten. Ebenso gekürzt: „Problem / Titel“ („Maßabweichun…“), „8D-Leiter“ („A. Beispiel (…“), Warntext unter 8D-Leiter läuft über das Feld.
- **Vorschlag:** KI-Assistent bei < 1280 px unter oder hinter einen Knopf legen (wie beim Handy) oder die Seitenleiste auf Icons verkleinern; Maßnahmenzeile bei schmaler Karte untereinander statt nebeneinander (`flex-wrap`, Maßnahme volle Breite, Hinzufügen darunter).

### W2 – Handy: untere Leiste mit 38 Tabs, ohne Hinweis zum Wischen
- **Schweregrad:** wichtig
- **Seite & Breite:** alle Seiten, 375 px
- **Problem:** Die untere Navigation ist 2432 px breit und zeigt nur 6 Tabs (Start, Team, Live, Zahlen, Trends, Meine). Es gibt weder Überlauf-Hinweis noch Verlauf am Rand. Beim Öffnen einer Seite weiter rechts (z. B. Lieferanten) bleibt der aktive Tab außerhalb des Bildschirms (Scroll-Position 0, aktiver Tab bei x = 2240). Ein neuer Nutzer wird kaum erkennen, dass es 32 weitere Werkzeuge gibt. Etliche Kürzel sind kryptisch: „Shopfl.“, „Fehlerb.“, „Liefer.“, „Verwalt.“, „Check“, „Review“, „Doku“, „Karten“, „Maße“. Zudem heißt dieselbe Seite einmal „Kennzahlen“, einmal „Zahlen“.
- **Vorschlag:** 4 feste Tabs + „Mehr“ (öffnet Vollbild-Liste „Alle Werkzeuge“ mit den ausgeschriebenen Namen); alternativ aktiven Tab automatisch in die Mitte scrollen und rechts einen Verlauf zeigen. Namen wie in der Seitenleiste verwenden.

### W3 – Tippflächen unter 44 px bei Alltagsaktionen
- **Schweregrad:** wichtig
- **Seite & Breite:** Handy 375 px und Tablet 1024 px
- **Problem (gemessen):**
  - „Erledigt“ in Meine Aufgaben: 85 × 28 px (wichtigste tägliche Aktion).
  - Filterchips (Alle / Offen / Überfällig, Dokumente, Audits, Projekte, Schichtbereiche): 28–32 px hoch.
  - D1–D8-Chips im 8D: 26 px hoch.
  - Risikomatrix-Zellen 40 × 40; Benachrichtigungsglocke 40 × 40; Suchfeld 34 px; „Fehler einsprechen“ 36 × 36.
  - Links „Zur Meldungsliste“, „Alle ansehen“, „Impressum/Datenschutz/Lizenzen“: 16 px hoch.
  - Tablet: alle Einträge der Seitenleiste 36 px hoch.
  - Werker-Ansicht (Karten) ist dagegen groß genug (48 px).
- **Vorschlag:** Mindesthöhe 44 px für Knöpfe, Chips und Links auf Touch-Geräten (`@media (pointer: coarse)` oder `min-h-11`); Chips mit mehr Innenabstand.

### W4 – „Freigeben (Grün)“ ist anklickbar, obwohl Pflichtangaben fehlen
- **Schweregrad:** wichtig
- **Seite & Breite:** 8D-Bericht „Prüfung & Freigabe“, 1024 px (Verhalten aus Code `Report8D.tsx:270` gelesen, nicht ausgelöst)
- **Problem:** Das Feld zeigt klar, was fehlt (D5–D8), der Knopf „Freigeben (Grün)“ ist trotzdem aktiv und führt nur zu einer kurzen Meldung „Freigabe nicht möglich“. Außerdem ist „(Grün)“ für Neulinge unverständlich. Der Begründungsdialog bei offenen Maßnahmen wurde nicht angesehen, weil das nur mit einer Datenänderung möglich wäre.
- **Vorschlag:** Knopf deaktivieren, solange Pflichtangaben fehlen, mit Hinweis „Noch 4 Punkte offen“; Beschriftung „Freigeben“.

### W5 – Fachkürzel ohne Erklärung am Feld
- **Schweregrad:** wichtig
- **Seite & Breite:** 8D (D2, D4, D5), Kennzahlen, Risiken, Menü – alle Breiten
- **Problem:** TUA / TUN / SUA / SUN, „IST / IST-NICHT-Analyse“, „GAP“, „Poka-Yoke“, „RPZ / AP“, „FMEA RPZ > 100“, „OPL“, „CAPA“, „PPM“, „Wirksamkeitsnachweis“, „5W & Ishikawa“ stehen ohne kurze Erklärung. Bei D4 gibt es zwar Unterzeilen („Warum ist der Fehler entstanden?“), die Kürzel selbst bleiben aber stehen. Ein Mitarbeiter ohne QM-Ausbildung bleibt hier hängen.
- **Vorschlag:** an jedem Kürzel ein kleines „?“ mit Ein-Satz-Erklärung (das vorhandene Glossar verlinken); Kürzel nur in Klammern hinter dem Klartext („Technische Ursache – Auftreten (TUA)“).

### W6 – Meine Aufgaben: Abwesenheitskarte vor der eigentlichen Liste
- **Schweregrad:** wichtig
- **Seite & Breite:** Meine Aufgaben, 375 px
- **Problem:** Vor der ersten Aufgabe liegen: Personenwähler, 2 Knöpfe, Kurzanleitung, Abwesenheitskarte, 4 Kennzahlenkacheln, 5 Filter. Die erste Aufgabe erscheint erst nach ca. 2,5 Bildschirmen. Die Abwesenheitskarte zeigt „Während deiner Abwesenheit (15.12.2026)“ auch dann, wenn die Abwesenheit vorbei ist. Der Wähler „A. Kahya“ widerspricht dem Titel „Meine Aufgaben“. Der Knopf „Erledigt“ sieht aus wie ein Status-Etikett (Aktion oder Zustand?).
- **Vorschlag:** Aufgaben direkt unter die Kennzahlen; Abwesenheit einklappbar oder erst nach „Gesehen“ verschwinden lassen; Personenwähler nur für Leitung sichtbar; Knopf „✓ Als erledigt markieren“.

### W7 – Dokumente: sechs Knöpfe gleichwertig untereinander
- **Schweregrad:** wichtig
- **Seite & Breite:** Dokumente, 375 px (am Desktop weniger auffällig)
- **Problem:** Neues Dokument, Prozess modellieren, Neue Prüfkarte, Aus Datei importieren, Werker-Ansicht, PDF – sechs Knöpfe, dann Kurzanleitung, Hinweis, Reiter. Die erste Dokumentkarte liegt unter der Falz. Es ist unklar, was die Hauptaktion ist („eine Hauptaktion“ laut Design-System).
- **Vorschlag:** „Neues Dokument“ als einzige Hauptaktion, der Rest in ein Menü „Mehr“; Dokumentliste vor die Anleitung.

---

## Klein

### K1 – Mehrzahl-Fehler in Zahlentexten
- **Seite & Breite:** Audits, Risiken, Cockpit – alle Breiten
- **Problem:** „1 Maßnahmen überfällig“, „1 Feststellungen · 1 offen“, „1 offene Punkte“ (Risiken, Kopfzeile). „Stufe 1 – Erinnerung an Verantwortlichen“ (Cockpit) ist unvollständig gegendert.
- **Vorschlag:** eine gemeinsame Hilfsfunktion `plural(n, 'Maßnahme', 'Maßnahmen')`; „an Verantwortliche/n“.

### K2 – Statusbegriffe nicht einheitlich
- **Seite & Breite:** Fehler, 8D, Aufgaben, Dokumente, Audit – alle
- **Problem:** Fehler: Offen / In Arbeit / Abgeschlossen; 8D: In Arbeit / Freigegeben; Aufgaben/Cockpit: Offen / Erledigt; Dokumente: Gültig / In Arbeit / Archiv. „Abgeschlossen“, „Erledigt“ und „Freigegeben“ sind für Neulinge schwer zu unterscheiden.
- **Vorschlag:** Kurztabelle „Was bedeutet welcher Status?“ im Glossar und per Tooltip am Badge.

### K3 – Neue Fehlermeldung zeigt schon das Etikett „Offen“
- **Seite & Breite:** Fehleraufnahme → Neue Meldung, 375 px
- **Problem:** Vor dem Speichern steht rot „Offen“ im Kopf, als gäbe es die Meldung schon. Der Stern bei „Fehlerbeschreibung“ steht allein in einer Zeile; bei „Fotos“ bricht „0 von / max. 5 Fotos“ unglücklich um. Pflichtfeld „Foto“ ohne Hinweis, warum.
- **Vorschlag:** Etikett „Entwurf“ oder weglassen; Stern hinter das Wort setzen; „0 von 5 Fotos“ in einer Zeile; kurzer Satz „Foto hilft bei der Ursachensuche“.

### K4 – Werker-Ansicht (Prüfkarten): Piktogramme und Begriffe unklar
- **Seite & Breite:** Prüfkarten an der Maschine, 375 px
- **Problem:** „Test 5c Biege…“ ist abgeschnitten, obwohl Platz für zwei Zeilen wäre. „Spät: noch nicht begonnen“ ist unklar. Die Trophäe mit „2“ und der Rasterknopf links oben haben keine Beschriftung. Die Menübezeichnung wechselt: „Prüfkarten an der Maschine“ (Menü), „Prüfkarten nach Arbeitsplatz“ (Dokumente), „Werker-Ansicht“, „Karten“ (Handy).
- **Vorschlag:** Titel umbrechen; „Heute noch offen“ statt „Spät“; Trophäe mit Text („2 Sterne“) und Tooltip; einen Namen im ganzen Produkt.

### K5 – Prozentring im 8D ohne Beschriftung
- **Seite & Breite:** 8D-Detail, 375 px und 1024 px
- **Problem:** Neben „In Arbeit“ steht nur die Zahl „21“ im Ring (Alternativtext „21 Prozent“). Sehende Nutzer sehen kein „%“.
- **Vorschlag:** „21 % fertig“ als Text.

### K6 – Warntext bei vorbelegtem 8D-Leiter
- **Seite & Breite:** 8D-Detail, 1024 px
- **Problem:** „Nicht in Benutzer-/Mitarbeiterliste – Freitext (Schreibweise prüfen)“ klingt nach Fehler im System und ist unter dem schmalen Feld mehrzeilig. Der Wert „A. Beispiel (…“ ist ein Testname.
- **Vorschlag:** „Name steht nicht in der Mitarbeiterliste – bitte Schreibweise prüfen.“

### K7 – Kennzahlen: rote Pfeile bei „neu“
- **Seite & Breite:** Kennzahlen, alle Breiten
- **Problem:** „▲ 10 neu in 30 T. (davor 0)“ ist rot hinterlegt wie eine Warnung, obwohl es nur eine Zunahme ist. „T.“ ist ungewöhnlich; „FMEA RPZ > 100“ ist ein Fachbegriff.
- **Vorschlag:** neutral einfärben, wenn die Richtung nicht bewertet ist; „in 30 Tagen“ ausschreiben.

### K8 – Kleinere Textfunde
- **Seite & Breite:** Projekte (Zeitplan), 8D-Liste, Start
- **Problem:** Monatsname „Jän. 27“ (österreichisch) statt „Jan. 27“; Titelzeile „3. 8D-Reports“ (Zählnummer ohne Erklärung); „8D-Report“ (Startkarte) und „8D-Reports“ (Menü); Mitarbeiter „A. Kahya“ und „Alican Kahya“ und „[QA] Alican“ als getrennte Verantwortliche im Cockpit-Filter (Testdaten, in echten Daten ein Doppelungsrisiko).
- **Vorschlag:** „Jan.“; Zählnummer weglassen oder erklären; Personen nur aus der Benutzerliste.

---

## Optik

### O1 – KI-Assistent bei 1024 px
- **Seite & Breite:** 8D-Detail, 1024 px
- **Problem:** Titel „ALL I CAN KI-Assistent“ bricht in vier Zeilen um, das Etikett „Simulationsmodus“ ragt über den Kartenrand. Die Antwortkacheln („D3 Sofortmaßnahme & Kunden-Stellungnahme formulieren“) sind sehr hoch und verdrängen das Formular.
- **Vorschlag:** Panel bei schmaler Breite einklappen; Titel „KI-Assistent“.

### O2 – Seitenleisten-Fuß bei 1024 px
- **Seite & Breite:** alle Seiten, Tablet 1024 px (Fenster 768 hoch)
- **Problem:** Der Textblock „Host (Inhaber): Alle Rechte inkl. …“ am unteren Rand ist mitten im Satz abgeschnitten.
- **Vorschlag:** Block auf eine Zeile kürzen oder nur im Profilmenü zeigen.

### O3 – Audit-Trail-Tabelle und Datumsfeld
- **Seite & Breite:** 8D-Detail, 1024 px
- **Problem:** Die Spalte „Prüfsumme“ ist im Kartenrahmen abgeschnitten (nur durch inneres Scrollen erreichbar); das Datumsfeld zeigt „mm/tt/jjjj“, also die Schreibweise des Browsers statt TT.MM.JJJJ (browserabhängig).
- **Vorschlag:** Prüfsumme gekürzt mit Kopierknopf; Hinweis „TT.MM.JJJJ“ im Platzhalter oder eigenes Datumsfeld.

### O4 – Pareto-Beschriftung
- **Seite & Breite:** Kennzahlen, 375 px
- **Problem:** Balkenbeschriftung „Oberflächenfehl…“ gekürzt.
- **Vorschlag:** Beschriftung umbrechen oder Tooltip.

---

## Kurzcheck Lauf-2-Restpunkte (nur lesend)

| Punkt | Ergebnis |
|---|---|
| Maßnahmenzeile bei 1024 px | **Nicht sauber** → W1 |
| 8D-Freigabe-Dialog | Nicht geöffnet (Datenänderung nötig); Prüfblock und Knopf siehe W4 |
| Risiken (375 px) | Matrix und Liste sauber; Plural → K1 |
| Audit (375 px) | Sauber; Plural → K1 |
| Projekte (375 px) | Sauber; „Jän.“ → K8 |
| Shopfloor (375 px) | Sauber, Bereichsfilter laufen in zweizeiligen Chips um; Chips klein → W3 |
| Seitliches Scrollen (alle Seiten) | Keines |

## Hinweise zur Methode

- Emulation im Browser-Bereich: Breite stimmt, Touch-Verhalten und Hochformat-Tablet nicht.
- Der kleine „N“-Kreis unten links ist die Entwicklungsanzeige von Next.js und kein Teil der App.
- Maße stammen aus `getBoundingClientRect` und können bei Zoom oder anderer Schrift abweichen.
