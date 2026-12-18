# QMS-Kern: Fach- und Lückenanalyse (Stand 17.12.2026, zweite Fassung)

Reine Analyse: kein App-Code, keine Migration, keine `.env.local`, nichts committet. Alle Aussagen sind eigene Zusammenfassungen; weder Texte von strouhal-qm.at noch Norm- oder Buchtexte wurden übernommen.

## 0. Quellenlage

- **Projekt:** `auditCatalog.ts`, `auditLogic.ts`, `Audit.tsx`, `Managementbewertung.tsx`, `reviewLogic.ts`, `Risiken.tsx`, `Report8D.tsx`, `Shopfloor.tsx`, `Mass.tsx`, `Dokumente.tsx`, `Fehler.tsx` (`MicButton`), `Legal.tsx`, Live-Gast-Migration.
- **Literatur** (`~/Desktop/Literatur`, nur gezielt per lokalem Textauszug, nichts komplett geladen): ÖNORM EN ISO 9001:2026 (Hauptquelle, Vorwort, 4.1, 5.1.1, 5.3, 6.1–6.3, 7.1.4, 7.3, 7.5, 8.2.1, 8.5.6, 9.3.2, Anhang A), ÖNORM EN ISO 9000:2026 (Auditbegriffe), ÖNORM EN ISO 9001:2015 (nur Gegenprobe), VDA „KI im Qualitätsmanagement“ 2026 (Inhaltsverzeichnis, Datenschutzkapitel), Dörrler/Refflinghaus „8D-Reloaded“ (Auszug).
- **Nicht vorhanden:** ISO 19011:2026 liegt im Ordner **nicht** (nur ISO 9000-Begriffe). Alle Aussagen zu ISO 19011 bleiben **[N]**.
- **Webseite:** nur öffentlich sichtbare Texte der Startseite und Produktbeschreibungen (Sitemap, Textauslesen, keine Screenshots, keine Formulare, optionale Cookies abgelehnt). Gekaufte Vorlagen sind nicht einsehbar; der Vergleich beruht daher nur auf Beschreibungen.
- **Hinweis Lizenz:** Die Norm-PDFs sind personenbezogen lizenziert (Single User); sie dürfen nicht ins Repo kopiert werden. Hier stehen nur Abschnittsnummern und Paraphrasen.

## 1. Vergleich mit strouhal-qm.at

**Was die Seite ist:** Beratungsseite eines Einzelberaters (Salzburg, Automotive/Industrie) mit Beratung, Schulungen und rund 50 **Excel-Vorlagen** (Einmalkauf, z. B. 99 €): Auditprogramm, Auditcheckliste, Auditbericht, 8D (Lean/Pro), 8D-Bewertung, 5-Why, Ishikawa, FMEA, Kontrollplan, OPL (Lean/Pro), NC-Eskalationssteuerung, Lieferantenmanagement, Change-Management, KPI, Lessons Learned, Schichtübergabe u. a. Kein Online-Werkzeug mit Datenbank.

**a) Besonders klar gelöst (für Praktiker)**
- **Problemformulierung statt Methodenvorstellung:** Die Seite benennt typische Fehler beim Problemlösen (Symptom als Ursache, Sofortmaßnahme als Dauerlösung, Hypothese nicht geprüft, Wirksamkeit zu früh oder nie bewertet, Argumentationskette hält Kunden-/Auditorenprüfung nicht stand). Das ist ein guter **Prüfmaßstab für 8D**.
- **8D-Qualitätsbewertung:** Vorlage, die fertige 8D-Reports nach Problemlösungsqualität bewertet (Auditsicht).
- **Auditprogramm:** Mehrjahresplan, Auditbedarf je Norm/Auditart/Standort, Jahreskalender mit Auditbelastung, Auswertung für die Managementbewertung.
- **Eskalationslogik** bei OPL und Reklamation, Wiederholfehler-Erkennung.

**b) In ALL I CAN bereits tiefer oder besser**
- Durchgängige Daten statt Einzelblätter (Fehler → Analyse → 8D → FMEA → Maßnahmen-Cockpit → Managementbewertung), Audit-Trail, Siegel, Rechte, Revisionssicherheit.
- Auditprogramm mit Abdeckung nach Kapitel/Prozess/Produkt aus echten Audits, Abteilungs-Zuordnung der Fragen mit Hinweis und Nachweis, Lieferantenaudit mit Bewertung, Poka-Yoke vor dem Bericht.
- 8D mit D3-/D6-Wirksamkeit, SUA/SUN, D7-Checkliste, Ursachenstatus (möglich → bestätigt/ausgeschlossen) und Ursachenhistorie.
- OPL im Meeting mit automatischer Eskalation in Maßnahmen-Cockpit und Ursachenanalyse, Risiko/Chance getrennt, Maßprotokoll mit Zeichnungsanalyse.

**c) Echte Verbesserungen für bestehende Kernmodule (keine neuen Module)**
1. **8D-Qualitätsprüfung vor Freigabe** (Auditsicht): einfache Prüfliste im bestehenden 8D-Freigabeschritt nach den sieben Denkfehlern der Seite (Ursache nur Symptom? Beleg für „bestätigt“? Sofortmaßnahme nicht als Dauerlösung? Wirksamkeitsprüfung mit Zeitabstand?). Die Freigabesperre mit Pflichtpunkten existiert; es fehlt der inhaltliche Maßstab.
2. **Wirksamkeits-Nachprüfung mit Termin** (z. B. nach X Wochen) als eigene Aufgabe im Cockpit. Heute gibt es `d6Result` und `d6Date`, aber keinen erzwungenen zeitlichen Abstand.
3. **Auditprogramm: Auditbelastung/Jahreskalender** (wer auditiert wie viel) als Ansicht im Programm-Tab; dazu Auditbedarf nach Risiko.
4. **Wiederholfehler-Anzeige** zentral im 8D/OPL (Ansätze vorhanden; prüfen, ob sichtbar genug).

**d) Berater-Spielerei oder Ballast für uns**
- Weitere Normen/IMS-Varianten (14001, 45001, TISAX, EN 9100) im Programm, solange kein Kunde sie braucht.
- Strategiekompass, Machbarkeitsbewertung, APQP-light, Lean-Projektakte, Six-Sigma-Vorlagen, A3, Kompetenzmatrix als Zusatz: ALL I CAN wurde bewusst auf den QMS-Kern reduziert.
- Doppelstufen „Lean/Pro“ je Vorlage: bei uns sind Detailtiefe und Rolle über Rechte und Pflichtfelder steuerbar.

## 2. Literaturprüfung: [N]-Punkte bereinigt

| Punkt | Befund an ÖNORM EN ISO 9001:2026 | Wirkung auf uns |
|---|---|---|
| Qualitätskultur und Ethik (5.1.1, 7.3, 7.1.4) | **Bestätigt.** Die Leitung muss beides *fördern* (5.1.1); die Beschäftigten müssen sich der Qualitätskultur und des ethischen Verhaltens *bewusst* sein (7.3); die Prozessumgebung berücksichtigt entsprechende Faktoren (7.1.4). Das Vorwort nennt dies als wesentliche Änderung. Kultur wird nicht als messbarer Reifegrad gefordert. | Katalog passt; Hinweis „Kultur-Check/Kennzahl“ ist Beispiel, keine Forderung. |
| Risiken (6.1.2) und Chancen (6.1.3) getrennt | **Bestätigt**, ausdrücklich auch im Vorwort und Anhang A (können in getrennten Prozessen behandelt werden). | `Risiken.tsx` entspricht. |
| Klimawandel (4.1/4.2) | **Präzisierung nötig.** 4.1 verlangt, **zu bestimmen, ob** Klimawandel ein relevantes Thema ist; 4.2 nennt Klimaerwartungen als mögliche Anforderung interessierter Parteien. Eine Pflicht zur **Begründung** von „nicht relevant“ steht im Normtext nicht; Nachvollziehbarkeit ergibt sich nur über die eigene dokumentierte Information (7.5.1 b). | Katalogtext Z. 20 ändern (siehe Abschnitt 3). |
| Änderungen (6.3, 8.5.6) | **Bestätigt, mit Ergänzung.** 6.3 listet sieben Punkte (u. a. Zweck, Folgen, Integrität des Systems, Ressourcen, Verantwortung, Bekanntmachung, Wirksamkeitsüberwachung und Ergebnisprüfung). Neu auch 5.3 f (Integrität bei Änderungen). 8.5.6 betrifft Produktions-/Dienstleistungsänderungen. | Katalog 6.3 passt; ein Änderungsregister gibt es nicht (Idee B). |
| Managementbewertung (9.3.2) | **Abweichung gefunden.** 2026 hat Eingaben a–h; Risiken (g) und Chancen (h) sind **getrennt**, Änderungen bei interessierten Parteien (c) sind eigener Punkt, Leistungspunkte stehen unter d. | Unsere Kacheln folgen noch der 2015-Gliederung (Buchstaben und „Risiken und Chancen“ als ein Punkt). |
| Dokumentensteuerung | ÖNORM-Vorwort: „Lenkung“ wurde terminologisch zu **„Steuerung“** (keine inhaltliche Änderung). | Anzeigetext „Dokumentensteuerung“ ist richtig. |
| Übergangsfrist | Steht **nicht in der Norm** (kommt von Zertifizierungsstellen/IAF). | Weiter **[N]**: bei der Zertifizierungsstelle erfragen, nirgends „Pflicht seit …“ behaupten. |
| ISO 19011:2026: risikobasiertes Programm, Rollen/Unabhängigkeit, Remote/Hybrid, digitale Werkzeuge | **Nicht prüfbar** (Dokument fehlt). ISO 9000:2026 definiert nur: Auditteam (Leiter ist ein Auditor des Teams), Auditor, **Fachexperte** (handelt nicht als Auditor), **Beobachter**, **Betreuer** (Person der auditierten Organisation) und Auditprogramm (zeitlich begrenzter Satz von Audits mit Zweck). | **[N]** bleibt für Programm-Risikologik, Unabhängigkeit, Remote, Vertraulichkeit. Rollenbegriffe können wir aber aus ISO 9000:2026 sauber nehmen. |

## 3. Sachliche Ungenauigkeiten (Katalog und Benennung)

1. `auditCatalog.ts` Z. 20 (4.1 Klima): „Seit Amendment 2024 Pflicht … nicht relevant muss begründet sein“ → richtig: *Ist festzustellen, ob Klimawandel relevant ist; das Ergebnis sollte nachvollziehbar dokumentiert sein (Empfehlung, kein Normtext).*
2. `auditCatalog.ts` Z. 31/32 (6.1.2/6.1.3): „Neu 2026“ stimmt teilweise; neu ist die **Trennung**, die Chancen waren schon 2015 in 6.1 enthalten. Hinweistext präzisieren („getrennte Betrachtung“).
3. Z. 43 (7.5 „Neu 2026: verfügbar als dokumentierte Information“): laut ÖNORM-Vorwort ist die Änderung bei 7.5.3 nur terminologisch; Behauptung **gegen Originalnorm prüfen oder streichen**.
4. Z. 29 (5.3): „Berichten von Verbesserungschancen“ → Normwortlaut ist **Verbesserungsmöglichkeiten** (5.3 e); Wortwahl angleichen.
5. **Managementbewertung** (`Managementbewertung.tsx`, `reviewLogic.ts`, Kommentar „9.3.2 a–f“): auf a–h aktualisieren, Risiko- und Chancenwirksamkeit getrennt anzeigen, „Veränderungen bei interessierten Parteien“ ergänzen.
6. **„Normen-Cockpit“** (`Mass.tsx` Z. 52, 313, 328 und Menü): Es ist die **Toleranz- und Normtabelle** für das Maßprotokoll. Vorschlag: **„Toleranztabellen“** (kein Cockpit, keine Normanforderungen). Prüfen, ob der Name an weiteren Stellen (Navigation, Suche, Hilfe) steht.

## 4. Vergleichstabelle (aktualisiert)

| Thema | Schon vorhanden? | Was fehlt konkret? | Bestehend/neu | Aufwand | Nutzen |
|---|---|---|---|---|---|
| Kultur, Ethik, Klima, Änderungen | Katalogfragen ja | Textkorrekturen (Abschn. 3); Änderungsregister fehlt | Bestehend | S | Mittel |
| Risiken/Chancen | Ja, getrennt | Mgmt-Bewertung getrennt ausweisen | Bestehend | S | Mittel |
| Managementbewertung 2026 | Teilweise (Gliederung 2015) | a–h, interessierte Parteien | Bestehend | S | Hoch (Normtreue) |
| 3-Jahres-Auditprogramm | Abdeckung + KI-Vorschlag | Risikobasierte Auditdichte, Belastungskalender | Bestehend | M | Hoch |
| Team-Rollen/Unabhängigkeit | Auditor + Freitext-Team, Warnung Eigenbereich | Rollen je Person (Co-Auditor, Fachexperte, Beobachter, Betreuer), Prüfung für alle Rollen | Bestehend (Datenmodell abstimmen) | M | Mittel |
| Abteilungs-Checklisten | Fragen je Bereich | Gebündelte Abteilungssicht, Vorbereitungsblatt | Bestehend | S | Hoch |
| Remote/Hybrid | Nein | Durchführungsart, Vertraulichkeitshinweis **[N]** | Bestehend | S | Mittel |
| Hilfen je Bereich | Kurzanleitung, Glossar | „So bereitest du dich vor“ je Abteilung | Bestehend | S | Hoch |
| Diktat im Audit | Technik ja | Siehe Abschnitt 5 | Bestehend | S | Mittel |
| 8D-Qualität | D1–D8, Wirksamkeit, Ursachenstatus | Qualitätsprüfliste (Abschn. 1c), Nachprüfungstermin | Bestehend | S–M | Hoch |
| Lieferanten-8D extern | Nein; Gast-Muster der Live-Sitzungen als Vorbild | Befristeter Zugang, nur Lieferantenfelder | Neu (Tabelle/Funktion) | L | Hoch, hohes Risiko |
| OPL ↔ Jour-Fixe | OPL, Eskalation | Besprechungsansicht (Protokoll) | Bestehend | S–M | Mittel |
| KI-Zeichnungsanalyse | Bereits im Maßprotokoll | Nur Genauigkeitsmessung | Bestehend | – | Niedrig |

**Ideen für Plan und Hilfen (Bestehendes ausbauen)**
- **Jahres-/3-Jahres-Auditplan mit Partnern:** je Audit Lead-Auditor und Co-Auditor als Auswahl aus Personen, Fachexperte optional, Betreuer aus dem Bereich; Plan sperrt Doppelrollen (kein Auditor im eigenen Bereich, kein Lead = Betreuer). Jahresansicht „wer auditiert wann wen“ plus Belastung je Auditor. Vorlagen: Audit aus Vorjahr kopieren.
- **Abteilungs-Checkliste („Was wird gefragt?“):** je Bereich (Einkauf, Produktion, Entwicklung, Vertrieb, Versand, Leitung …) eine Druckseite mit den 8–12 häufigsten Fragen in Alltagssprache, erwartetem Nachweis und „So bereitest du dich vor“ in fünf Punkten. Quelle: bestehende `areas`-Zuordnung, kein neuer Katalog.
- **Hilfe je Bereich im Werkzeug:** Ein Satz „Warum fragt der Auditor das?“ neben der Frage; wiederverwendet für Mitarbeiter ohne QM-Ausbildung.

## 5. Diktat im Audit: eigener Knopf oder Geräte-Diktat?

| | Eigener `MicButton` (Web Speech API) | Native Tastatur-Diktat (iOS/Android) |
|---|---|---|
| Verbreitung | Chrome/Edge/Safari; Firefox nein; iOS-Homescreen-App und Hallenlärm unzuverlässig (**nicht auf Geräten getestet**) | Auf allen Tablets/Handys im Textfeld verfügbar |
| Datenfluss | Browser sendet Audio an Hersteller-Dienst (Drittland möglich); App-seitig keine Speicherung; Zustimmungsdialog vorhanden, aber Text nennt nur „Fehlerbeschreibung“ | Vom Betriebssystem; je nach Gerät/Sprache teils auf dem Gerät, teils Cloud; **nicht von der App kontrollierbar** |
| Kontrolle für Betrieb | App kann Hinweis, Zustimmung, Widerruf, Protokoll-Zähler | Nur Anweisung/Schulung möglich |
| Sprache | fest `de-AT` | Tastatursprache |
| Aufwand | S (Komponente existiert), aber Datenschutztext, Betriebsrat | 0 (nur Hinweis) |

**Bewertung:** Ein zusätzlicher Audit-Knopf bringt kaum Funktion über das Geräte-Diktat hinaus, schafft aber **neue Datenschutzpflichten** (Auditierte als Betroffene, Kundengeheimnisse). **Empfehlung:** zuerst nur ein **sauberer Audit-Hinweis** („Diktieren mit der Tastatur Ihres Geräts; keine Namen, keine Kundendaten diktieren; Ergebnis immer prüfen“) an Nachweis- und Feststellungsfeldern. Den App-Knopf nur nachrüsten, wenn im Praxistest Geräte-Diktat nachweislich Lücken hat **und** Datenschutz/Betriebsrat den erweiterten Text freigeben. Eine Cloud-Erkennung lässt sich per Browser-API nicht ausschließen.

## 6. Warnungen

- **Diktat:** siehe Abschnitt 5; Rechtliches vor Echtbetrieb mit Datenschutzbeauftragtem und Betriebsrat klären.
- **Lieferanten-Zugang:** nur serverseitig (`service_role`), Token als Hash, kurzer Ablauf, widerrufbar, nur ein 8D, nur Lieferantenfelder, Eingaben nur als **Entwurf zur Prüfung**; berührt den Grundsatz „kein Input von außen“ → Inhaberentscheidung.
- **Überladung:** Jede Maßnahme außer dem Lieferanten-Zugang geht in bestehende Tabs. Rollen im Auditteam und Besprechungsansicht ändern das Datenmodell → vorher abstimmen.
- **Normtreue:** ISO 9001-Punkte sind jetzt an der ÖNORM belegt; **ISO 19011-Punkte bleiben ungeprüft**, bis die Norm vorliegt. Übergangsfristen nur über Zertifizierungsstelle.

## 7. Fazit

**A) Kleine, sofort sinnvolle Korrekturen** (kein Datenmodell, keine Migration) – **erledigt am 17.12.2026**
1. ✅ Katalogtexte korrigiert (Abschn. 3, Punkte 1–4): Klima nur als Empfehlung, 6.1.2/6.1.3 „getrennte Betrachtung“, 7.5 ohne „Neu 2026“, 5.3 „Verbesserungsmöglichkeiten“.
2. ✅ Managementbewertung auf 9.3.2 a–h: a frühere Maßnahmen · b Themen · c interessierte Parteien (nur Freitext, gemeinsames Feld mit b, keine neue Speicherung) · d Leistung (d1–d7) · e Verbesserung · f Ressourcen · g Risiken · h Chancen (getrennt, neues optionales Feld `e_chances` im Snapshot); Buchstaben am 17.12.2026 gegen ÖNORM EN ISO 9001:2026, 9.3.2 geprüft und im Code korrigiert. Alte Freigaben bleiben lesbar; JSON-Schlüssel unverändert. KI-Route unverändert, Payload nach a–h gegliedert.
3. ✅ „Normen-Cockpit“ → „Toleranztabellen“ (nur sichtbare Texte; Route `/normen`, Area- und Flag-Name `normen` unverändert).
4. ✅ Abteilungs-Vorbereitungsblatt im Tab „Fragen & Leitfaden“ (Sicht für Abteilungen, druckfreundlich, Kasten „So bereiten Sie sich vor“, erwarteter Nachweis je Frage; aus dem bestehenden Systemkatalog).
5. ✅ Diktat-Hinweis an Nachweis- und Feststellungsfeldern im Audit. **Durchführungsart (vor Ort/remote/hybrid) bewusst nicht umgesetzt → verschoben nach B (Phase G)**, weil dafür eine saubere Speicherung im Datenmodell nötig ist; ISO-19011-Punkt bleibt **[N]**.
6. ✅ 8D: kompakte fachliche Selbstprüfung (5 Fragen, eigene Formulierung, nur Anzeige ohne Speicherung) direkt über „Freigeben“; die Liste mit den sieben Denkfehlern wurde nicht 1:1 übernommen.

**B) Größere Ausbauten für Phase G (nach erstem Praxistest mit echten Menschen)**
1. Auditteam mit Rollen je Person und Unabhängigkeitsprüfung; Jahres-/3-Jahresplan mit Belastungsansicht und Auditpartnern.
2. Risikobasierte Auditdichte im Programm (aus Risiko, 8D-Lage, OPL-Eskalationen).
3. ✅ Wirksamkeits-Nachprüfung mit Termin und Aufgabe im 8D (erledigt 18.12.2026, Migration 20261218100000, siehe Nachtrag unten).
4. OPL-Besprechungsansicht (Jour-Fixe).
5. ✅ Änderungsregister (6.3/8.5.6) als Typ im Maßnahmen-Cockpit (erledigt 18.12.2026, ohne neue Tabelle, siehe Nachtrag unten).
6. Lieferanten-8D-Zugang (nur mit Inhaberfreigabe und Sicherheitsprüfung).
7. App-eigener Audit-Diktierknopf (nur bei Bedarf und Freigabe).
8. Durchführungsart des Audits (vor Ort/remote/hybrid) als Feld im Datenmodell (ISO-19011-Bezug **[N]** bis zur Normprüfung).

**C) Bewusst nicht übernehmen / Ballast**
- Excel-Vorlagenlogik der Seite, IMS-Erweiterungen (14001/45001/TISAX/EN 9100), Strategie-, Machbarkeits-, APQP-, Lean-/Six-Sigma-Vorlagen, Lehrgangs-/Akademie-Funktionen.
- Eigene Module für Jour-Fixe, Kultur, Änderungsmanagement, Lieferantenportal mit Konten.
- Audio-Speicherung oder -Auswertung, weiterer Ausbau der KI-Zeichnungsanalyse ohne Praxismessung, Kopie von VDA-/Norm-Fragenkatalogen.
- Wiedereinschalten geparkter Module im Rahmen dieser Punkte.

## Nachtrag 18.12.2026: Wirksamkeit und Änderungsmanagement (Migration 20261218100000)
- **Typ** je Maßnahme (`measure_kind`: Korrektur, Vorbeugung, Änderung; Standard Korrektur) an der bestehenden Tabelle `measures`, **kein neues Modul, keine neue Tabelle**. Risiko-Maßnahmen und Beschlüsse der Managementbewertung tragen keinen Typ.
- **Änderungs-Block** (`change_meta`, nur Typ Änderung; ISO 9001 6.3 / 8.5.6): Zweck, Folgen für das QMS, Ressourcen/Betroffene, Freigabe (Person und Zeitpunkt setzt die Datenbank, ab Stufe „Freigeben“, danach unveränderlich). Eine Änderung gilt erst nach der Freigabe als erledigt.
- **Zeitversetzte Wirksamkeitsprüfung** (`verify_due`, `verify_result` offen/wirksam/nicht_wirksam, `verify_at`, `verify_by`, `verify_note`): Ergebnis erst bei erledigter Maßnahme, „nicht wirksam“ nur mit Begründung, abgeschlossen = unveränderlich. Fällige Prüfungen stehen in „Meine Aufgaben“ und gehen über `notify_due_verifications` in Glocke und n8n-Mail (Art `info`, Bezug `wirksamkeit`, Link `/capa`).
- Im 8D: D5/D7-Maßnahmen bekommen beim Anlegen optional einen Nachprüfungstermin (4/8 Wochen nach Frist); D6 zeigt, wie viele Nachprüfungen noch offen sind. D5 = Korrektur, D7 = Vorbeugung.
- Praxistest 18.12.2026 in der Test-Firma: Typ Änderung, Block speichern, Freigabe (Person/Zeit vom Server), Erledigen erst nach Freigabe, Ergebnis „wirksam“ inkl. Hinweis bei „nicht wirksam“ ohne Begründung; nach Reload unverändert, keine Netzwerkfehler. Test-Maßnahme: „[Test] Änderung & Wirksamkeit“ (8D-2026-001, D5, abgeschlossen).
