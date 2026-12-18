# QMS-Ausbauplan: Wie wir den schlanken Kern ausbauen (Stand 18.12.2026)

Reine Architektur- und Produktanalyse. Kein App-Code, keine Migration, kein Commit, `.env.local` unberührt, keine KI-Modelle geladen. `ROADMAP.md` und Archiv wurden nicht gelesen. Alle Aussagen sind eigene Formulierungen; es werden keine fremden Produkt- oder Firmennamen und keine Normtexte oder Original-Bewertungstabellen übernommen. Belege sind Dateiverweise auf den echten Code.

**Hinweis zur Vorlage:** Der Auftrag war bei Abschnitt 4 abgeschnitten („Realistischer Stufenplan (Reihenfolge,“). Abschnitt 4 (Reihenfolge, Aufwand, Migrationsbedarf) und Abschnitt 5 (Risiken, Datenschutz, offene Entscheidungen) sind deshalb sinngemäß von mir gegliedert. Bitte prüfen, ob das Gewünschte fehlt.

Kürzel: **S** = unter 1 Tag, **M** = 2–4 Tage, **L** = mehr als 4 Tage (je Paket mit PG16-Test, Einspielen, Browser-Test).

---

## 1. Ist-Abgleich am echten Code

### 1.1 Die drei konkreten Fragen

**FMEA: 7 Schritte mit Aufgabenpriorität oder noch RPZ?** Beides, mit Schwerpunkt AP.
- Die 7 Schritte sind vollständig als Ablauf angelegt: `STEP_LABEL` in `src/lib/fmeaLogic.ts:4` (Betrachtungsumfang, Struktur, Funktion, Fehler, Risiko, Optimierung, Dokumentation), je Schritt eine Ansicht in `src/modules/fmea/StepsA.tsx`, `StepsB.tsx`, `StepC.tsx`, Fortschritt je Schritt über `stepProgress`.
- Die Aufgabenpriorität (H/M/L) ist der Standard: `apOf`, `needsAction`, Pflichtregel „AP hoch = Maßnahme oder Begründung“ (`fmeaLogic.ts:94-121`), Bewertung vor und nach Maßnahme (`b/a/e` und `b2/a2/e2`).
- Die RPZ (`rpz()` in `src/types.ts:645`) lebt weiter in 8D (`Report8D.tsx:490`), `Dashboard.tsx`, `Start.tsx`, `Projekte.tsx`, `projectLogic.ts`, `auditLogic.ts`. Dort zeigt die FMEA-Verknüpfung „RPZ 120“ statt AP. Das ist eine Inkonsistenz, die wir vor jedem Ausbau bereinigen sollten.
- **Wichtige Schwäche:** Die AP-Tabelle in `fmeaLogic.ts:98-108` ist laut Kommentar eine „vereinfachte, monotone Abbildung“ branchenüblicher Tabellen; die Bewertungskataloge (`CATALOG`, Zeilen 35-92) folgen erkennbar einer veröffentlichten Vorlage. Das ist fachlich eine Annäherung (nicht jede Kombination stimmt mit der Praxis überein) und rechtlich der Punkt, den Sie ausgeschlossen haben. **Bevor die FMEA zum Verkaufsargument wird, braucht sie eigenständig formulierte Skalen und eine eigene, begründete Prioritätsregel** (siehe 2b und 5).
- Nicht vorhanden: die vier Fehlerarten (keine / teilweise / zeitweise / unbeabsichtigte Funktion). Eine Fehlerart ist heute Freitext (`failureMode`, `StepsB.tsx:75`). Ursachen sind nach sechs Einflussgruppen gegliedert (`CAUSE_ELEMENTS`), das ist die Ishikawa-Logik im Kleinen; eine grafische Ansicht gibt es in der Ursachenanalyse (`why_causes`, `ishikawa_7m`), nicht in der FMEA.

**Automatische Benachrichtigung bei neuer Dokument-Revision?** Teilweise, aber nicht als Push.
- Vorhanden: Nach Freigabe entsteht je betroffener Person die Aufgabe „Lesen und bestätigen“ mit Frist 14 Tage und Änderungsgrund (`src/lib/tasks.ts:108-112`, `readDue` in `dokLogic.ts:154`), überfällige Bestätigungen gehen als Aufgabe an die verantwortliche Person, Ampelhinweis im Dashboard (`dokLogic.ts:318`). Am Tablet erscheint beim Revisionswechsel einer Prüfkarte ein Pflichtbanner „Neue Prüfkarte – bitte lesen und bestätigen“ (`Pruefkarte.tsx:807-866`). Lesebestätigung je Revision ist revisionssicher gespeichert (`document_reads`, Migration `20261205160000_lesebestaetigung.sql`).
- Fehlt: Glocke und Mail. `notify_push` wird für Dokumente nirgends aufgerufen (nur Übergabe, Schulung, Lehrlinge, Wirksamkeit; `supabase/migrations/*benachrichtigungen*`). Wer die App nicht öffnet, erfährt von der neuen Revision nichts. Die Lücke ist klein (siehe 2d).

**Wie weit sind FMEA, 8D und Prüfkarten verknüpft?**
- **FMEA ↔ 8D: gut, aber nur in einer Richtung und nur je einmal.** 8D D7 legt eine FMEA-Zeile an oder schlägt über Wortähnlichkeit eine passende Fehlerkette vor und erhöht A (`FmeaNudge`, `Report8D.tsx:557-596`, `similarFmea` und `proposeA` in `src/lib/quality.ts:83-93`); die FMEA-Zeile trägt `sourceReportId`, der Projektumfang `sourceReportIds` (`StepsA.tsx:50`); Maßnahmen aus beiden landen im Cockpit (`Capa.tsx`, `measures.ref_type = 'fmea'|'8d'`). Grenzen: eine Zeile kennt nur **einen** 8D; Reklamationen/Fehler ohne 8D sind nicht verknüpft; die Vorschlagslogik ist reine Wortüberlappung.
- **FMEA ↔ Prüfkarte: keine technische Verknüpfung.** Die Prüfkarte (`PkMerkmal`, `src/types.ts:1044`) kennt Soll, Toleranz, Mittel, Intervall, aber nicht, aus welcher FMEA-Zeile oder welchem Sondermerkmal das Merkmal stammt. FMEA-Zeilen haben nur das Freitextfeld `controls` und ein `special`-Kennzeichen (`types.ts:275`). Im Code ist die Verbindung nur über den gemeinsamen Artikel möglich (`ArticleRef`).
- **Prüfkarte ↔ Maßprotokoll ↔ Fehler: teilweise.** Prüfkarten-Ergebnisse an der Maschine speichern Karte, **Revision** und die **damals gültigen Grenzen** unveränderlich (`pk_records`: `dok_id`, `dok_nr`, `rev`, `usg`, `osg`, `defect_id`, `supabase/migrations/20261128100000_pruefen.sql:273`), n.i.O. erzeugt eine gesperrte Fehlermeldung. Das Maßprotokoll speichert Zeichnungsstand (`drawing_rev`), aber nicht, nach welcher Prüfkarte oder welchem Prüfplan-Stand geprüft wurde.

### 1.2 Modul für Modul: wo wir stark oder praxisnäher sind

| Modul | Stand am Code | Stärke gegenüber schwerem Großsystem | Lücke |
|---|---|---|---|
| FMEA (`Fmea.tsx`, `fmea/*`, `fmeaLogic.ts`, `fmeaDb.ts`) | 7 Schritte, Struktur-/Funktionsbaum, Familien-/Variantenlogik (`parent_id`, `base_row_id`), Bausteinbibliothek `fmea_blocks`, Revisionen mit Siegel und Team-Bestätigung (`fmea_versions`, SHA-256), Prüfliste und Lessons-Fragen (`REVIEW_ITEMS`, `RETRO_QUESTIONS`) | Ein durchgehender Ablauf mit Sperre „Freigegeben = unveränderlich“, Familien-FMEA mit Varianten, Baustein-Wiederverwendung | Fehlerarten als Freitext, Skalen/AP-Tabelle nicht eigenständig, keine Rückspeisung aus Felddaten, RPZ noch in Randmodulen |
| 8D (`Report8D.tsx`, `Capa.tsx`) | D1–D8, Ursachenstatus (möglich/bestätigt/ausgeschlossen), D6-Wirksamkeit, Selbstprüfung vor Freigabe (`eightDSelfCheck.ts`), neu seit 18.12.: Nachprüfungstermin je D5/D7-Maßnahme (`verify_due/result`, Migration `20261218100000`) | Wirksamkeit ist jetzt **maschinenlesbar** („wirksam / nicht wirksam“, Datum, Person) – die Grundlage für ein Gedächtnis „nachweislich wirksamer Maßnahmen“ | Keine Suche in früheren 8Ds beim Ausfüllen (nur FMEA-Ähnlichkeit), kein Lieferanten-Rückkanal (bewusst) |
| Fehleraufnahme (`Fehler.tsx`, `defects`) | Fehlerart, Ort, Artikel (`article_ref`), Lieferant, Sperre, Kostenbezug, Fehlerbild-Katalog, Wiederholfehler-Erkennung (`triage`, `supplierKpi`) | Tablet-fähig, Sofortsperre, Kosten hängen am Fehler | Fehlerart und Ursache sind Auswahl/Freitext, nicht an FMEA-Fehlerketten gebunden |
| Wareneingang (`Pruef.tsx`, `inspection_orders`) | Prüfaufträge mit Status, Skip-Lot-Logik (`quality.ts:96`), Lager (Schalter `pruef_lager`), Verknüpfung zu Lieferant und Artikel | Dynamisierte Prüfung und Lieferantenbewertung sind schon da | **Kein Zeugnis-Konzept** (nur Text im Audit-Katalog und Seed) |
| Maßprotokoll (`Mass.tsx`, `protocols`, `protocol_rows`, `norm_tables`) | Zeichnungsanalyse (auch KI `drawing_dimensions`), Toleranztabellen, Sondermerkmal-Kennzeichen, Siegel, Wiederöffnen nur mit Grund | Deterministische Gut/Schlecht-Auswertung mit Siegel | Kein Bezug zu Prüfkarte/FMEA, `drawing_rev` nur Text |
| Prüfkarten (`Pruefkarte.tsx`, `PkMerkmal`, `pk_records`) | Karte als Dokumentart mit Revisionen, Piktogramme, Werker-Banner bei neuer Revision, Ergebnisse mit Karten-Stand und Grenzen unveränderlich | **Stärkster Punkt**: Nachweis „Karte Rev. X mit Grenzen Y“ je einzelner Prüfung | Kein FMEA-Bezug, Maßprotokoll ohne Kartenbezug |
| Dokumente (`Dokumente.tsx`, `dokLogic.ts`, `dokDiff.ts`) | Entwurf → Prüfung → Gültig → Archiv, eine offene Revision, Änderungsgrund ab Rev. 2, Freigabe mit Siegel, **„Was ist neu?“ als Zeilen-/Schritt-Vergleich** (`revDiff`), Lesebestätigung, Überprüfungstermin, Datei-SHA-256 | Revisionsvergleich ist schon gebaut, Lesepflicht auf Personen-Ebene | Vergleich nur für strukturierte Inhalte (Text, Schritte, Karte); bei hochgeladener PDF nur „Datei geändert“; Suche durchsucht nur Metadaten und Schritte (`searchSources.ts:48-52`), nicht Fließtext oder Dateiinhalt |
| Lieferanten (`Lieferanten.tsx`, `supplierKpi/Rating/Audit.ts`) | **Lieferanten-Akte existiert**: Reklamationen, 8D, Maßnahmen, Fehlerkosten (mit Weiterbelastung), Audits, Prüfaufträge, Maßprotokolle, Risiken (`Akte`, `Lieferanten.tsx:547-585`), Scorecard je Jahr mit Freigabe, Wiederholfehler-Regeln | Das ist bereits eine 360-Sicht für eine Seite | Als Aufklapp-Listen innerhalb einer Karte, nicht als Übersicht mit Kennzahlen/Zeitleiste |
| Artikelstamm (`Artikelstamm.tsx`, `ArticleRef`) | Gruppe → Produkt → Variante; viele Module verweisen per `ArticleRef` | Eine Quelle für Artikel | **Nur Zählung der Verwendung** (`usage()`, `Artikelstamm.tsx:28-37`), keine Artikel-Akte |
| Managementbewertung (`reviewLogic.ts`, `Managementbewertung.tsx`) | Eingaben a–h aus Live-Daten berechnet, Beschlüsse, Freigabe | Zieht Daten automatisch, statt sie neu einzutippen | Fehlerkosten/Wirksamkeit je Artikel nicht als Brücke genutzt |
| KI (`app/api/ai`, `aiProxyLogic.ts`, `featureLogic.ts`, `aiPromptLogic.ts`, `assetChat*`) | Ein Zugang für alle Aktionen, Rechte je Aktion, Firmen-Schalter (`AI_ACTION_FEATURES`, `ai_live_content`, `ai_asset_chat`), n8n oder lokales Modell (`aiBackend.ts`: sim / n8n / ollama), Audit „KI-Vorschlag übernommen“ in der Hash-Kette (`audit_ai`), Entwurf mit „Prüfen & Übernehmen“, **Zitat- und Zahlenprüfung** in der Anlagen-KI (`assetChatLogic.ts`) | Das Muster „Antwort nur aus freigegebenem Auszug, Zitat wird serverseitig geprüft“ ist die beste Vorlage für Dokumenten-Fragen | Keine KI-Aktion arbeitet über mehrere Datensätze mit Quellenlink; `fmea_risks` erfindet Zeilen ohne eigene Historie |

**Zwischenfazit:** Unsere Stärke ist die **durchgängige Datenbank mit Siegeln und Nachweisen**. Unsere Schwäche ist, dass die Verbindungen **zwischen** den Modulen meist über Artikelnamen und Textähnlichkeit laufen statt über feste Verweise, und dass die neue Stärke „Wirksamkeit“ noch nirgends zurückgespielt wird.

---

## 2. Die Top-5-Differenzierungsfunktionen

Leitbild für die Darstellung (alle fünf): **eine Seite pro Frage, ein Kopf mit Ampel und drei Kennzahlen, darunter eine Zeitleiste oder Karten statt Tabellen, jede Zahl führt zum echten Datensatz.** Keine neuen Hauptmenüpunkte: a) hängt als Reiter an Artikel und Lieferant, b) in die FMEA-Schritte 4–7 und in 8D D4/D5, c) als Block im Prüfauftrag, d) in Dokumente, e) im FMEA-Schritt 5/6, in der Prüfkarte und im Maßprotokoll. Das passt zu `docs/DESIGN_SYSTEM.md` (eine Hauptaktion, schrittweises Aufklappen).

### 2a) Echte 360-Grad-Akte (Artikel und Lieferant)

- **Ist:** Lieferanten-Akte vorhanden (siehe 1.2). Für Artikel gibt es nur Zähler. Alle nötigen Verweise existieren: `defects.article_ref`, `inspection_orders`/`protocols` (`articleRef`), Prüfkarten (`card.articleRef`), `fmea_projects.product_key/variant_key`, 8D über `reports_8d.defect_id`, Fehlerkosten über `quality_costs.ref_id` (Fehler) und `supplier_id`, Maßnahmen über 8D/FMEA, Lieferantenaudits über `audits.supplier_id`.
- **Architektur:** Eine reine Auswahlfunktion `src/lib/akteLogic.ts` (`akteOfArticle(s, ref)`, `akteOfSupplier(s, id)`, getestet wie `supplierKpi.ts`) liefert dieselbe Struktur: Kennzahlen, Zeitleiste, Gruppen. Ein gemeinsames Layout `src/modules/Akte.tsx`, Route als Reiter `/artikel/:id/akte` und `/lieferanten/:id/akte`. Die bestehende `Akte`-Komponente wird zur Quelle der Auswahl-Logik und ersetzt dann ihre Eigenbau-Filter.
- **UI statt Tabellenwüste:** Kopf mit Ampel (offene Fehler, offene 8D, Fehlerkosten 12 Monate, letzte Prüfung, höchste offene AP); darunter eine **gemeinsame Zeitleiste** (Fehler → 8D → Maßnahme → Wirksamkeit auf einer Linie, Farbe = Art), Gruppen nur aufklappbar bei Inhalt; Druck-/PDF-Fassung einseitig für Kundengespräch und Audit.
- **Datenbasis:** vollständig vorhanden. Schwäche: Zuordnung läuft teils über Text (`resolveArticle`, `resolveSupplier`); Fehler ohne `article_ref` fallen durch (Hinweis „n nicht zuordenbar“ anzeigen, nie verstecken). Audits haben keinen Artikelbezug (nur Lieferanten), das bleibt so.
- **Migration:** keine nötig. Erst bei großen Datenmengen Ausdrucks-Index auf `defects (org_id, (article_ref->>'productId'))`; der Store lädt heute alles im Browser (für KMU-Größen vertretbar, in Abschnitt 5 als Risiko vermerkt).
- **Aufwand:** Lieferant **S** (Umbau auf gemeinsame Logik und Kopfansicht), Artikel **M**. Gesamt **M**.

### 2b) Lernendes FMEA- und 8D-Gedächtnis

- **Ist:** Ansätze ohne Verallgemeinerung: `similarFmea` (Wortüberlappung, nur 8D→FMEA), `historicalCauses` (`quality.ts:58`, Ursachen früherer Analysen), `proposeA`, Bausteine `fmea_blocks`, Lessons-Freitext `scope.lessons`, `fmea_risks` (KI erfindet Zeilen). Neu seit 18.12.: `measures.verify_result` macht „nachweislich wirksam“ abfragbar.
- **Lücken, die zuerst zu schließen sind (sonst lernt das System aus Mist):**
  1. Eigenständige Skalen und eigene Prioritätsregel (siehe Abschnitt 5, Punkt 1).
  2. Die vier Fehlerarten als **Auswahlfeld** an der Fehlerkette (eigene Bezeichnungen und Hilfetexte, z. B. „fällt ganz aus / bringt nur Teilleistung / setzt zeitweise aus / tut Ungewolltes“).
  3. Feste Verweise statt Freitext: mehrere Quellen je FMEA-Zeile (Fehler, 8D, Reklamation) statt nur `source_report_id`.
- **Architektur:** `src/lib/memoryLogic.ts` (rein, getestet): `suggestForRow(row, history)` liefert Vorschläge in drei Töpfen mit **Quellenlink je Treffer**: (1) *Häufigkeit aus dem Feld* → Vorschlag für A aus der Zahl gleichartiger Fehler (gleicher Artikel/Prozessschritt/Fehlerart, 12 Monate) statt `a+2`; (2) *Ursachen und Fehlerarten aus früheren 8D/Analysen* (`historicalCauses` erweitert um Stammformen statt Rohwörter); (3) *Maßnahmen, die nachweislich gewirkt haben* (`verify_result = wirksam`, gleiche Fehlerart/Ursachengruppe), mit „hat bei 8D-2026-014 gewirkt, Nachprüfung 12.11.“. Anzeige als Seitenkarte „Das wissen wir schon“ in Schritt 4–6 und in 8D D4/D5, immer mit Taste „Übernehmen“ (nie automatisch) und Quellenchip, der zum Datensatz springt.
- **Migration:** für Schritt 1 und (2),(3) keine. Für die Fehlerart-Auswahl **eine** Spalte `fmea_rows.failure_kind` (CHECK, Standard leer) und für Mehrfachquellen **eine** Verknüpfungstabelle `fmea_row_sources (row_id, source_type, source_id)` mit `org_id`, RLS, nie löschen, Live-Anschluss (`live_watch`, `LIVE_AREAS`, Test F5 zählt mit). Alternativ ohne neue Tabelle: Quellen als jsonb-Liste an der Zeile (einfacher, schwächer prüfbar); Entscheidung in Abschnitt 5.
- **UI:** keine zusätzliche Seite; eine rechte Karte mit höchstens drei Vorschlägen je Topf, Rest aufklappbar. AP als große farbige Marke statt Zahlenspalten, RPZ nur noch in einer Zeile „zum Vergleich“.
- **Aufwand:** **L**, geteilt: b1 Skalen/Prioritätsregel eigenständig (**M**), b2 Fehlerart-Feld + Mehrfachquellen (**M**), b3 Gedächtnis-Karte deterministisch (**M**), b4 Ableitung Lessons Learned beim Abschluss aus Daten (**S**).

### 2c) Lieferantenzeugnis-Prüfung

- **Ist:** nicht vorhanden. Es gibt das Prüfauftrag-Modell, die Maßprotokoll-Logik mit Toleranztabellen (`norm_tables`, Dimensionsabweichungen, nicht Werkstoffwerte), Siegel und Sperrfehler, Lieferantenbewertung. Auslesen von PDFs im Browser existiert (`importPdf.ts`, `importScan.ts`, Zeichnungsanalyse), aber nur als Import mit Vorschau.
- **Architektur (analog Maßprotokoll):** Neue Sicht im Prüfauftrag „Zeugnis“. Zwei Tabellen: `material_specs` (Werkstoffvorgabe je Artikel oder Werkstoff: Kennwert, Einheit, Mindest-/Höchstwert, Revision, freigegeben/unveränderlich) und `cert_checks` + `cert_check_rows` (Zeugnisnummer, Charge, Lieferant, Werte, Soll, Urteil, Quelle `manuell`/`ki`, Prüfer, Datei-Prüfsumme über den bestehenden `fileStore`). Urteil und Siegel rechnet der Server (wie `protocol_generate/_sign`), n.i.O. legt eine gesperrte Fehlermeldung an. Der Prüfauftrag kann nur abgeschlossen werden, wenn ein Zeugnisurteil vorliegt, sofern für den Artikel ein Zeugnis verlangt wird (Schalter je Artikel/Firma).
- **UI:** Zwei Spalten: links Zeugnis-PDF in der Vorschau, rechts eine **Tabelle mit nur den vorgegebenen Kennwerten** (Soll, Ist, Ampel je Zeile, Abweichung rot, Gesamtampel oben). Wert antippen markiert die Fundstelle im PDF.
- **Datenbasis:** Lieferant, Artikel, Prüfauftrag, Sperrlogik vorhanden. Es fehlen die Vorgaben selbst; **die Firma muss die Sollwerte selbst hinterlegen** (wir liefern keine Normtabellen mit, das stärkt die rechtliche Lage). Kurze Einstiegshilfe: Vorgabe aus einem früheren, freigegebenen Zeugnis anlegen.
- **Migration:** ja, 3 Tabellen, 1 Spalte am Artikel/Prüfregel („Zeugnis verlangt“), Eintrag in `featureLogic.ts`, `app_areas`, Live-Anschluss, Rechtekatalog, Pflichtfeld-Katalog, Audit.
- **Aufwand:** **L** (Erfassung + Urteil + Siegel + Lieferanten-KPI „Zeugnisquote“ ohne KI: **M–L**; KI-Auslesen: **M**).

### 2d) Dokumenten-Intelligenz

- **Ist:** Revisionsvergleich steht (`dokDiff.ts`, `revDiff`, in `Dokumente.tsx:21`), Aufgaben bei neuer Revision, Lesebestätigung, Überprüfungstermin. Muster für „Fragen mit Fundstelle“: `assetChatLogic.ts` und `server/assetChat.ts` (Auszug, Zitatprüfung, Zahlenprüfung, feste Meldungen).
- **Lücken:** (1) Glocke/Mail bei neuer Revision, (2) Volltextsuche im Fließtext und in hochgeladenen Dateien, (3) Vergleich zweier hochgeladener PDF-Fassungen, (4) Fragen/Kriterienprüfung.
- **Architektur:**
  1. *Benachrichtigung:* in der Freigabefunktion der Dokumente `notify_push` an die Lesepflichtigen (Art `info`, Bezug `dokument`, Link `/dokumente/<id>`), wie `notify_due_verifications` es für Wirksamkeit schon vormacht; Mail läuft über den bestehenden Workflow. Keine neue Tabelle, **keine** Änderung am CHECK der Art.
  2. *Suche mit Fundstelle:* `searchSources.ts` erhält Fließtext (`body`) und Schritte mit Abschnittsmarke; Treffer springen zur Textstelle. Dateiinhalt nur, wenn der Text beim Hochladen im Browser ausgelesen und mit der Revision gespeichert wird (neue Spalte oder Tabelle `document_texts`, unveränderlich wie die Revision).
  3. *PDF-Vergleich:* nutzt dieselben Texte und `lineDiff`; ohne Textschicht (Scan) nur „Seite n geändert“ nach Hash, kein Rätselraten.
  4. *Fragen/Kriterien:* **zuletzt**. Eine KI-Aktion `doc_ask` nach dem Muster der Anlagen-KI: nur gültige Revision, nur Auszug, Antwort als Zitat mit Dokument, Revision und Abschnitt, serverseitige Zitat- und Zahlenprüfung, sonst feste Meldung „nicht im Dokument“. Kriterienprüfung (Liste von Ja/Nein-Fragen an ein Dokument) ist dieselbe Aktion mit Fragenliste.
- **UI:** In der Dokumentansicht ein einziges Eingabefeld „Suchen oder fragen“ mit Quellenchips; Revisionsvergleich als zweispaltige Ansicht mit grün/rot und Kopfzeile „3 neu, 1 geändert, 2 entfernt“.
- **Migration:** Benachrichtigung **keine**; Suche/PDF-Vergleich **eine** Tabelle `document_texts`; Fragen/Kriterien keine (KI-Schalter `ai_doc_ask` als neue Flag-Spalte oder Eintrag in `feature_flags`, mit Audit wie `feature_flag_set`).
- **Aufwand:** Benachrichtigung **S**, Volltext-Fundstelle **M**, PDF-Vergleich **M**, Fragen/Kriterien **M–L**. Gesamt **L**, aber in vier unabhängigen Paketen.

### 2e) Durchgängige Brücke FMEA → Prüfplan/Prüfkarte → Maßprotokoll

- **Ist:** Prüfkarten-Ergebnisse tragen Revision und Grenzen unveränderlich (`pk_records`); Prüfkarten sind Dokumente mit unveränderlichen Revisionen; FMEA-Zeilen tragen `special`, `controls`; Maßprotokollzeilen tragen `special`. Es fehlt der **feste Verweis** in beide Richtungen und der Kartenbezug im Maßprotokoll.
- **Architektur:**
  1. `PkMerkmal` erhält optional `fmeaRowId` (und `fmeaDocId`): Verweis wird im Entwurf der Karte gesetzt und ist mit der freigegebenen Revision unveränderlich. Dadurch gilt automatisch „welcher Planstand galt“: Karte + Rev. + Verweis.
  2. FMEA Schritt 5/6: je Zeile „Entdeckung durch: Karte DOK-xxx, Merkmal 3, Rev. 4, letzte Prüfungen: 214, n.i.O. 2“. Reine Anzeige aus `pk_records`, kein Rechnen mit KI.
  3. Lücken-Liste „AP hoch ohne Prüfmerkmal“ (deterministisch) im FMEA-Abschluss und im Dashboard.
  4. Maßprotokoll: Spalten `card_doc_id` und `card_rev` (optional), gesetzt, wenn das Protokoll aus einer Prüfkarte entsteht; im Siegel enthalten.
  5. Rückspeisung: n.i.O.-Quote je Merkmal aus `pk_records` als Entdeckungs-Feldbeleg in der FMEA (Anzeige, kein automatisches Ändern der Bewertung).
- **UI:** Auf der Karte neben dem Merkmal ein kleines Etikett „aus FMEA P-014 · AP hoch“; in der FMEA je Zeile ein Streifen mit Ampel (Karte vorhanden / fehlt / Prüfungen ohne Auffälligkeit). Am Tablet bleibt alles wie heute: große Flächen, keine zusätzliche Information für Werker.
- **Migration:** **klein**: zwei optionale Spalten an `protocols`, Prüfung beim Anlegen (Karte gehört zur Firma, Rev. existiert); Verweis `fmeaRowId` liegt im Revisions-Inhalt (jsonb `card`), dafür **keine** Spalte; Test: Verweis in einer freigegebenen Revision nicht änderbar.
- **Aufwand:** **M**.

---

## 3. Zwei-Stufen-Prinzip: deterministisch zuerst, KI optional

Grundregel für alle fünf: **Stufe 1 ist ein vollständiges, auditfestes Produkt ohne KI. Stufe 2 liefert nur Vorschläge, hinter einem Firmenschalter, mit Quelle, mit „Prüfen & Übernehmen“ und Audit-Eintrag (`audit_ai`).** So lässt es sich auch einem Kunden-Audit erklären.

| Idee | Stufe 1: nur Datenbank, 0 KI-Kosten, 0 Halluzinationen | Stufe 2: optionale KI, echter Zusatzhebel |
|---|---|---|
| a) 360-Akte | Alles: Auswahl über feste Verweise, Zeitleiste, Kennzahlen, Fehlerkosten, Druckfassung, Hinweis auf nicht zuordenbare Datensätze | Kurzer Text „Was fällt auf?“ über den Datensätzen der Akte (Zahlen kommen aus Stufe 1 und werden gegengeprüft); Zuordnung freier Altdaten (Fehler ohne Artikelverweis) als Vorschlag |
| b) Gedächtnis | Häufigkeit aus dem Feld für A, gleiche Fehlerart/Ursache früherer 8D und FMEA, nachweislich wirksame Maßnahmen, Lessons-Learned-Zusammenfassung aus Zahlen, Lücken-Hinweise (AP hoch ohne Maßnahme) | Ähnlichkeit über Wortformen hinaus (Synonyme, Mehrsprachigkeit), Formulierungsvorschlag für Funktionen/Fehlerfolgen aus Anforderungstexten, Rückfragen („Welche Fehlerart passt?“) – immer mit Treffer-Quellen, die Stufe 1 liefert |
| c) Zeugnis | Manuelle Erfassung der Kennwerte, Urteil gegen Vorgabe, Siegel, Sperrfehler, Lieferanten-Kennzahl „Zeugnisquote/Abweichungen“ | Auslesen der Werte aus dem PDF als **Vorschlag in der Tabelle** (Fundstelle markiert); Abgleich der Chargennummer mit Lieferschein; ohne Vorschau und Bestätigung keine Übernahme |
| d) Dokumente | Benachrichtigung, Revisionsvergleich, Volltext mit Fundstelle, Lesebestätigung | Fragen in natürlicher Sprache mit Zitatprüfung, Kriterienprüfung mit Begründung und Fundstelle, Zusammenfassung „Was ändert sich für mich?“ aus dem Vergleich |
| e) Brücke | Feste Verweise, Planstand-Nachweis, Lücken-Liste, Feldbeleg aus `pk_records` | Vorschlag, welche Prüfmerkmale zu einer FMEA-Zeile passen (aus Entdeckungsmaßnahme und Zeichnung); Wortlaut für Prüfanweisungen |

**Rahmen für Stufe 2:** Aktionen kommen in `AI_ACTION_FEATURES` (`featureLogic.ts`) mit Recht in `aiProxyLogic.ts` und Prompt in `aiPromptLogic.ts`; Standard **aus**; Zugang nur über `/api/ai` oder lokales Modell (`/api/ollama`), Betrieb in der EU laut Härtungsentscheidung (EU-VPS, n8n lokal). Texte der Firma verlassen den Server nur, wenn der Firmenschalter an ist; Dokument-Frage und Zeugnis nur mit dem bestehenden Muster „bearbeitbare Vorschau, Bestätigung, Datei nie im Audit-Trail“ (`docs/REGELN_SERVER_KI.md`). Keine Modelle werden in diesem Schritt geladen.

---

## 4. Realistischer Stufenplan

Reihenfolge nach Verhältnis Nutzen zu Risiko. Jedes Paket: PG16-Test, Einspielen, Browser-Test, ROADMAP, ein Commit (wie bisher).

| Stufe | Paket | Inhalt | Aufwand | Migration | Abhängigkeit |
|---|---|---|---|---|---|
| **0 Fundament** | 0.1 ✅ | RPZ aus 8D-Verweis, Dashboard, Start, Projekte, Audit-Logik durch die Aufgabenpriorität (AP) als führende Größe ersetzen; ein Vergleichswert nur klar nachrangig | S | nein | – |
| | 0.2 ✅ | Eigenständige Skalen (Bedeutung/Auftreten/Entdeckung) und **eigene Prioritätsregel** mit Begründung, Hilfetexte neu formuliert; Abgleichtest | M | nein (oder nur Konstanten) | Entscheidung 1 (ja) |
| | 0.3 | **Einklappbare Frosted-Glass-Sidebar** (Desktop/Tablet quer; mobile 4-Tab-Leiste bleibt; Druckansicht ausgeblendet; Dark-Mode-Prüfung vorab; Farben nur über `brand-*`) | M | nein | 0.2 |
| **1 Schnelle Gewinne (ohne neue Tabelle)** | 1.1 | Benachrichtigung bei neuer Revision: Glocke für alle Lesepflichtigen, E-Mail nur bei überfälliger Bestätigung (Entscheidung 6) | S | nein (Funktion ändern, Migration als Ersatz der Funktion) | – |
| | 1.2 | 360-Akte Lieferant + Artikel auf gemeinsamer Logik | M | nein | – |
| | 1.3 | Gedächtnis-Karte deterministisch (Häufigkeit, frühere Ursachen, wirksame Maßnahmen) | M | nein | 0.2 |
| **2 Brücke und Fehlerarten** | 2.1 | Fehlerart-Auswahl und Mehrfachquellen an FMEA-Zeile über eigene Verknüpfungstabelle `fmea_row_sources` (Entscheidung 3) | M | 1 Spalte + 1 Tabelle | 0.2 |
| | 2.2 | Brücke: Verweis Merkmal ↔ FMEA-Zeile, Lücken-Liste, Planstand im Maßprotokoll | M | 2 Spalten an `protocols` | 2.1 |
| | 2.3 | Lessons Learned beim FMEA-Abschluss aus Daten | S | nein | 1.3 |
| | 2.4 | Audit-Ausbau (aus `QMS_FACHABGLEICH`, B1, B2 und Durchführungsart): Teamrollen je Person (Co-Auditor, Fachexperte, Beobachter, Betreuer) mit Unabhängigkeitsprüfung für alle Rollen, Durchführungsart vor Ort/remote/hybrid mit Vertraulichkeitshinweis (ISO-19011-Bezug **[N]** bis zur Normprüfung), Jahres-/3-Jahresplan mit Belastungskalender, risikobasierte Auditdichte (aus Risiko, 8D-Lage, OPL-Eskalationen) | M–L | ja (Datenmodell vorher abstimmen) | 2.3 |
| | 2.5 | OPL-Besprechungsansicht (Jour-Fixe) als Ansicht im bestehenden OPL, kein eigenes Modul (B4) | S–M | nein | 2.4 |
| **3 Dokumente und Zeugnis** | 3.1 | Volltext mit Fundstelle, Texte je Revision speichern, PDF-Vergleich; Dateitexte nur für PDFs mit Textschicht und Zeichenlimit je Revision (Entscheidung 5) | M | 1 Tabelle | 1.1 |
| | 3.2 | Zeugnisprüfung Stufe 1 manuell + Siegel + Lieferanten-Kennzahl (Entscheidung 4) | L | 3 Tabellen, 1 Spalte | – |
| **4 KI-Schicht (optional, hinter Schaltern)** | 4.1 | `doc_ask`: Fragen/Kriterien mit Zitatprüfung | M–L | Flag | 3.1 |
| | 4.2 | Zeugnis-Auslesen nur für interne Prüfer als prüfbarer Entwurf hinter Firmenschalter, kein Fremd-Zugang von außen | M | – | 3.2 |
| | 4.3 | KI-Hilfen in FMEA-Schritten und 8D (Teamvorschlag, Strukturelemente, Fehlerarten-Rückfrage) | M–L | – | 2.1, 1.3 |

**Gesamtaufwand grob:** Stufe 0–1 ca. 1½ Wochen, Stufe 2 ca. 1 Woche, Stufe 3 ca. 2 Wochen, Stufe 4 je Paket nach Bedarf. Stufen 0–2 liefern bereits den Verkaufswert „durchgängig und nachweisbar“, ohne dass ein KI-Dienst nötig ist.

**Bewusst nicht gebaut** (Ballast oder gegen unsere Grundsätze): 3D-Viewer, visueller Prozess-/Formular-Editor, automatische Handbucherstellung, 22 Sprachen, qualifizierte elektronische Signatur, SSO, ERP-Schnittstellen (laut Produktentscheidung vom 15.12.2026 kein Import), PDF-Anmerkungen in der Vorschau (erst, wenn ein Kunde sie braucht). 2FA und weitere Sprachen sind Plattformthemen und gehören nicht in dieses Paket.

---

## 5. Risiken, Datenschutz und offene Entscheidungen

### Risiken
1. **Rechtlich/fachlich: Skalen und Prioritätstabelle der FMEA** (`fmeaLogic.ts:35-108`). Die Kataloge folgen erkennbar einer veröffentlichten Vorlage, die AP-Tabelle ist eine eigene Näherung. Beides sollte vor dem Ausbau durch eigenständige Texte und eine **selbst begründete** Regel ersetzt werden; die Regel muss im Audit erklärbar bleiben („H = …, weil …“). Bestehende freigegebene FMEAs behalten ihre alte Regel (Revision speichert Stand), Neue bekommen die neue; das braucht ein Feld „Bewertungsregel-Version“ am Dokument oder einen Hinweis in der Revision.
2. **Datenqualität als Voraussetzung des Gedächtnisses:** Vorschläge sind nur so gut wie die Zuordnung (Artikelverweise, Fehlerart-Auswahl). Ohne Stufe 0/2.1 sieht das Gedächtnis dünn aus. Anzeige muss ehrlich sagen „Basis: 3 Fälle“ und unter einer Mindestzahl nichts vorschlagen.
3. **Verknüpfungen über Text** (`resolveArticle`, `resolveSupplier`): Alt-Daten ohne Verweis sind in der 360-Akte unsichtbar. Gegenmaßnahme: „nicht zuordenbar“-Zähler und Zuordnung über die bestehende Massenbearbeitung.
4. **Performance:** Der Store lädt Daten im Browser (`store.ts`); Akten rechnen im Client. Für KMU-Mengen tragbar, bei Zehntausenden Fehlern wären serverseitige Auswahlfunktionen nötig. Früh messen (Testfirma mit künstlich vergrößertem Bestand).
5. **Unveränderlichkeit:** Verweise im Revisionsinhalt (Prüfkarte → FMEA) müssen mit der Revision einfrieren; Tests wie bei `qual_begin/qual_end`. Zeugnisvorgaben brauchen dieselbe Revisionsdisziplin, sonst ist „welche Vorgabe galt“ nicht beweisbar.
6. **Menü-Aufblähung:** Jede Idee darf nur als Reiter, Karte oder Block in bestehende Seiten; kein neuer Hauptmenüpunkt. Feature-Schalter nur über `org_settings.feature_flags` (Entscheidung 15.12.2026).
7. **Zeugnis-KI trifft auf Grundsatz „kein Input von außen“** (`CLAUDE.md` Abschnitt 1): Ein Zeugnis ist ein Beleg zum Wareneingang, kein Systemimport, aber es ist **Fremdinhalt**, der in Datensätze wandert. Es braucht eine ausdrückliche Entscheidung (unten).

### Datenschutz
- Zeugnisse und Dokumente enthalten Firmen- und Kundendaten, selten Personendaten. KI-Aufrufe nur mit Firmenschalter an, bearbeitbarer Vorschau und Bestätigung (Muster `import_scan`), nie Dateiname oder Dokumentinhalt im Audit (`audit_ai` nur Zusammenfassung).
- Fragen an Dokumente: Protokoll ohne Nutzerbezug wie bei der Anlagen-KI (Stundenrundung, 90 Tage, Aufräumen über `POST /api/maintenance`); neue Aufbewahrungsfrist in `maintenanceLogic.ts` und `Legal.tsx`.
- Gedächtnis und 360-Akte rechnen ausschließlich über die eigenen Daten der Firma; mandantenübergreifende Vorschläge („was machen andere Firmen“) sind ausgeschlossen.
- Lokales Modell oder EU-Betrieb: `aiBackend.ts` kennt beides; für Vision (Zeugnis-PDF) ist ein lokales Modell mit Bildfähigkeit nötig (Server prüft das schon, `REGELN_SERVER_KI.md`). Ob die vorhandene Hardware das trägt, ist ungeklärt.
- Datenschutzerklärung (`Legal.tsx`, Ziffer 9) bleibt für KI-Dienst und Anbieter bei den bestehenden Platzhaltern; vor Freischaltung von 4.x müssen sie gefüllt sein.

### Verbindliche Entscheidungen des Inhabers (18.12.2026)
1. **FMEA-Skalen und Prioritätsregel:** ja, direkt als Paket 0.2.
2. **Navigation / UI:** einklappbare Frosted-Glass-Sidebar (Desktop/Tablet quer; die mobile 4-Tab-Leiste bleibt; Druckansicht ausgeblendet; Dark-Mode-Prüfung vorab) als Paket 0.3.
3. **Mehrfachquellen je FMEA-Zeile:** eigene Verknüpfungstabelle `fmea_row_sources` in Paket 2.1.
4. **Zeugnisprüfung:** Stufe 1 manuell mit Siegel (Paket 3.2); KI-Auslesen in Paket 4.2 nur für interne Prüfer als prüfbarer Entwurf hinter Firmenschalter, kein Fremd-Zugang von außen.
5. **Volltext hochgeladener Dateien:** in Paket 3.1, nur PDFs mit Textschicht, mit sinnvollem Zeichenlimit je Revision.
6. **Mail bei neuer Dokument-Revision:** Glocke für alle Lesepflichtigen, E-Mail nur bei überfälliger Bestätigung (Paket 1.1).
7. **KI-Standort für Stufe 4:** offen bis Stufe 4 startet; die Architektur über den bestehenden KI-Schalter wird so gebaut, dass lokales Modell und EU-Anbindung beide funktionieren.

**Verbindliche Reihenfolge (ein Paket je Thread und Commit):** 0.1 → 0.2 → 0.3 → 1.1 → 1.2 → 1.3 → 2.1 → 2.2 → 2.3 → 2.4 → 2.5 → 3.1 → 3.2 → 4.1 → 4.2 → 4.3.

**Bewusst optional / zurückgestellt:** externer Lieferanten-Zugang (Lieferanten-8D) und eigener Audit-Diktierknopf.

**Rahmen für alle Pakete:** keine neuen Hauptmenüpunkte, Erweiterungen nur in bestehenden Modulen; `.env.local` unverändert; keine KI-Modelle laden; keine fremden Firmen- oder Produktnamen in Code oder Doku.

### Fortschritt
- [x] 0.1 (erledigt 18.12.2026: AP statt RPZ in 8D, Dashboard, Start, Projekten, Audit-Logik, 8D-Druck; RPZ nur noch als Zusatzinfo in der FMEA) · [x] 0.2 (erledigt 18.12.2026: eigene 1–10-Skalen in Alltagssprache, eigene Prioritätsregel „2·A + E je Bedeutung“, A ≥ 9 ab B 2 mit Maßnahmenpflicht als Bewertungsregel 2, Regelversion in `doc.scope.ruleVersion` – ohne Vermerk bleibt Regel 1, freigegebene Revisionen ändern sich nicht; aufklappbare Erklärung in Schritt 5; keine Migration; Logik-Tests 419) · [x] 0.3 (erledigt 18.12.2026: persönliche Navigation unter „Mein Profil“ → „Darstellung & Navigation“: Glas-Sidebar (Standard, 82 %, eingeklappt, anpinnbar ab 1280 px) oder Klassisch, Transparenz 65–100 % live, lokal je Nutzer-ID in `allican.navprefs.<uid>`; klassische Navigation mit zuklappbaren Gruppen (`allican.nav.<uid>`, bei ≤ 6 Menüpunkten alle offen); gemeinsame Menüquelle `navShared.tsx`; Handy-4-Tab-Leiste unverändert; Druck blendet alles aus; kein Nachtmodus, da die App keinen Dark Mode hat; keine Migration; Logik-Tests 433) · [x] 1.1 (erledigt 18.12.2026: Funktion `notify_due_doc_revisions` (Migration `20261218120000_dokument_revision_benachrichtigung`, in Supabase eingespielt): neue gültige Fassung → Glocke für alle Lesepflichtigen (Art info, Bezug dokument, Link auf das Dokument, nie Mail); Mail nur bei überfälliger Lesebestätigung (Frist 14 Tage nach „gültig ab“) an die lesepflichtige Person; Fenster 28 Tage, Mahnung höchstens 14 Tage nach Fristende; Stufe „Lesen“ (Auditor, Kunde) nicht lesepflichtig; `notify_run` ruft sie mit auf; lokaler Modus gleich; Logik-Tests 439, PG16-Test S1) · [x] 1.2 (erledigt 18.12.2026: gemeinsame Akte-Logik `akteLogic.ts` für Artikel und Lieferant (Kennzahlen, Gesamtampel, Zeitleiste, gruppierte Datensätze, Hinweis auf nicht zuordenbare Altdaten), Layout `Akte.tsx`; Routen `/artikel/<id>/akte`, `/lieferanten/<id>/akte`, je mit `/druck` (einseitig); höchste AP über `fmeaLogic.ts` mit Bewertungsregel je Dokument; Familien-/Produkt-Einträge in der Varianten-Akte gekennzeichnet; Zeitleisten-Links nur auf echte Detail-Routen (Maßnahmen über ihren Ursprung); Artikel-Abgleich ohne Store in `articleMatch.ts`; keine Migration; Logik-Tests 452) · [x] 1.3 (erledigt 18.12.2026: „Das wissen wir schon“ – `memoryLogic.ts` rein und getestet, Karte `MemoryCard.tsx` in FMEA-Schritt 4–6 und 8D D4/D5; drei Töpfe mit Quellenlink: Häufigkeit aus dem Feld (12 Monate, ab 2 Fällen, A-Staffel 2–3→4, 4–6→5, 7–12→6, 13–24→7, 25–50→8, ab 51→9, nie 10; bei Prozessschritt-Zählung Hinweis „nicht artikelspezifisch“), frühere Ursachen/Fehlerarten mit Wortstämmen, nur wirksam bestätigte Maßnahmen mit Beleg; Übernehmen nur per Klick, hängt an vorhandenen Text an, kopiert keine Termine/Verantwortlichen, bei Sperre deaktiviert; `failureKind`/`rowSources` für 2.1 vorgesehen; keine Migration; Logik-Tests 472) · [x] 2.1 (erledigt 18.12.2026: vier Fehlerarten als Auswahlfeld `fmea_rows.failure_kind` (Komplettausfall / Teilfunktion / sporadisch / unbeabsichtigt, Altbestand leer erlaubt) mit Chip in Schritt 4; Mehrfachquellen je Zeile in eigener Tabelle `fmea_row_sources` (Migration `20261218140000_fmea_fehlerart_quellen`, in Supabase eingespielt): org_id + RLS, kein DELETE, Soft-Unlink mit Audit, Wiederverknüpfung, Sperre in freigegebener Revision, Revisionsstand über `rev_from`/`removed_in_rev`, Einfrieren bei Freigabe (`quellen` im Snapshot, `frozen_state`); alte Einzel-Verknüpfung bleibt sichtbar ohne Doppelung; A-Skala 9/10 um chronisch häufige Fehler ergänzt; Gedächtnis filtert nur ausdrücklich andere Fehlerart und wertet Mehrfachquellen aus; Logik-Tests 486, PG16-Test T1, Live-Check Test-Firma lesend) · [x] 2.2 (erledigt 18.12.2026: feste Brücke FMEA-Zeile ↔ Prüfkarte ↔ Maßprotokoll (Migration `20261218160000_bruecke_fmea_pruefkarte`, in Supabase eingespielt): Verweis Prüfmerkmal → FMEA-Zeile mit Planstand (FMEA-Revision beim Verknüpfen) im Inhalt der Karten-Revision, keine neue Tabelle, mit Freigabe unveränderlich, Lösen = neue Revision (Soft-Unlink), Server prüft Firma/Zeile/Revision und schreibt Audit; Kartenbezug `protocols.card_doc_id`/`card_rev` nur in der Vorgabe-Phase und nur auf gültige Karten-Revision, im Siegel nur wenn gesetzt (bestehende Siegel bleiben gültig, Live-Check: 2/2 gültig); Lücken-Liste „Risiko ohne Prüfabsicherung“ (Regel 1/2, A ≥ 9, besondere Merkmale; nur gültige Karte sichert ab) in FMEA Schritt 5/7; n.i.O.-Feldbeleg aus dem Maßprotokoll je Merkmal (Namensabgleich, sonst ganze Karte), Übernahme als Quelle `fmea_row_sources` nur in Entwurfs-FMEA, in freigegebener FMEA nur Hinweis; Logik-Tests 495, PG16-Test U1) · [x] 2.3 (erledigt 18.12.2026: Lessons Learned beim FMEA-Abschluss rein deterministisch aus den Daten (`lessonsLogic.ts`): größte Risikosenkungen nach Regel 1/2 (nur abgeschlossene Maßnahme mit Neubewertung), häufigste Fehlerart/Ursachenelement, Belege (8D, Fehler, Audit, n.i.O.-Maßprotokoll), nachweislich wirksame Standards, Restrisiken; offene Prüflücken nur als Kennzahl mit Verweis auf die Lücken-Liste; ehrlich knapp bei kleiner/leerer FMEA; Karte in Schritt 7 mit „Ableitung aktualisieren“ und bis zu 8 Praxishinweisen (`scope.lessonsLearned`, ändert den Stand ⇒ Team-Bestätigungen werden ungültig); Freigabe friert `lessons` im Snapshot (`fmea_versions`) ein, Altfreigaben bleiben unberührt; Druckabschnitt im Formblatt; Rückfluss: Topf „Erkenntnisse früherer FMEA“ in „Das wissen wir schon“ (Artikel/Familie/Prozessschritt, ohne Restrisiken); keine Migration (fmea_release speichert den Snapshot unverändert, scope ohne Schlüssel-Whitelist); Logik-Tests 520) · [ ] 2.4 · [ ] 2.5 · [ ] 3.1 · [ ] 3.2 · [ ] 4.1 · [ ] 4.2 · [ ] 4.3

*Dieser Plan ist der einzige führende Ausbauplan; `docs/QMS_FACHABGLEICH.md` bleibt Fachabgleich (B1, B2, B4 und Durchführungsart dort sind hier als 2.4 und 2.5 geführt).*
