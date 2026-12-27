# DESIGN_SYSTEM – ALL I CAN (feste Regeln für neue Module, Phase G/H)

## Seitenaufbau
1. Jede Werkzeugseite über `ToolFrame` (Titel, 3-Punkte-Kurzanleitung, Ampel). Titel = Menütext aus `NAV`.
2. Pro Ansicht **eine** Hauptaktion (`Btn primary`), höchstens 2 weitere sichtbare Aktionen; alles Weitere im „…“-Menü.
3. Mehr als 7 Felder oder 3 Karten gleichzeitig → gliedern: Schritte, Reiter oder „Erweitert“ (`Collapsible`). Pflichtfelder zuerst.
4. Listen: Suche + höchstens 4 Filter-Chips; Zeilenaktionen nur „Öffnen“ + „…“.

## Bausteine
- Schaltflächen nur über `Btn` (`src/components/ui.tsx`, Größen `sm|md|lg`, Mindesthöhe über `data-btn` aus `globals.css`): primary (Fast-Schwarz, weiße Schrift, eine Hauptaktion), secondary (umrandet, Zweitaktion), ghost (nur Text), soft (Hilfsaktion/KI-Entwurf), danger (Stilllegen/Zurückziehen, roter Rand). `success` ist ein Alias für primary, `warn` (Amber) nur für Status-Bestätigungen. Unter 1280 px sind alle Schaltflächen, Felder und Reiter mindestens 48 px hoch (`lg` 56 px), ab 1280 px kompakt.
- Reiter: ein gemeinsames Muster (`role="tablist"`, Pillen), höchstens 6 je Seite; sonst gruppieren.
- Dialog = kurze Entscheidung (≤ 6 Felder); Drawer = Detail zu einer Zeile; Seite = alles Längere.
- Karten: `Card`, ein Radius (`rounded-2xl`), ein Schatten (`shadow-card`); keine verschachtelten Karten.
- Kennzahlen: `Stat`; Startseiten/Dashboards zeigen höchstens 4 Kacheln + 2 Karten, Rest hinter „Mehr“.

## Typografie & Abstände
- Fließtext ≥ 14 px; Zusatztext ≥ 12 px; **nichts unter 11 px** (Ausnahme Badge-Zähler). Tablet-Flächen ≥ 48 px Trefferfläche.
- Abstände nur 2/3/4/6 (Tailwind `gap-2/3/4/6`), Abschnitte `space-y-4`.
- Farben nie fest: `brand-*` ist die Ink-Skala (Fast-Schwarz `#18181b`, Weiß, Grautöne). Orange `#ff7a1a` (`accent`) gibt es nur als quadratisches Logo-Zeichen und als schmalen Marker am aktiven Menüpunkt – nie als Fläche, nie für Status, Warnungen oder Diagrammkurven, nie mit weißer Schrift. Status strikt Rot (gesperrt/überfällig), Amber (in Arbeit/Prüfung), Grün (erledigt), immer mit Text oder Symbol (WCAG 2.1 AA). `rust-*` ist die Zusatzpalette für „hoch“ und Rollen-Badges. Es gibt keine Firmen-Akzentfarbe (7b nur noch Logo und Firmenname) und keinen Dark Mode. Radien klein (2–8 px), ruhige Schatten, keine Einblend-Animationen.
- Tastatur-Fokus: Doppelring (innen weiß, außen Fast-Schwarz), überall gleich, nie Orange.
- Marke: `Logo.tsx` (`Logo`, `LogoMark`, `Wordmark`, „ALL / I CAN.“ zweizeilig, A über I bündig, orangefarbenes Quadrat; `mono` für S/W); Favicon und App-Icons aus `public/icon.svg`. Anmeldeseiten ruhig, Invite-Only, ohne Slogan. Druckdokumente: neutrale graue Tabellenköpfe, Schrift ab 10,5 px, S/W-tauglich.

## Wörter (Glossar)
- Prüfmittel (nicht Messmittel) · Mitarbeitende · Wartung · Fehlermeldung (intern) / Reklamation (Kunde) / Abweichung (Audit).
- Dokumentierte Information: „Dokumentensteuerung“ / „Steuerung dokumentierter Information“ (ÖNORM EN ISO 9001:2026, 7.5.3, rein terminologisch); „Lenkung“ nur in feststehenden Fachbegriffen (z. B. Produktionslenkungsplan). Spalten-, Funktions- und Dateinamen bleiben unverändert.
- Aktionen: **Anlegen**, **Speichern**, **Übernehmen** (nur KI-Vorschlag), **Abbrechen**, **Schließen** (nur Ansicht), **Freigeben**, **Stilllegen/Archivieren** – kein „Löschen“ für Fachdaten (Regelwerk: nie löschen); „Entfernen“ nur für ungespeicherte Zeilen/Skizzenelemente.
- Menütext, Seitentitel, Handy-Kurzname und `AREA_LABEL` stammen aus **einer** Tabelle.
- Navigation: eine Navigation – Glas-Sidebar ab Tablet, Bottom-Nav am Handy. Menüpunkte, Rechte, Feature-Flags und Badges nur aus `useNavModel` (`navShared.tsx`); neue Menüpunkte nur dort ergänzen. Glas/Blur nur auf der Sidebar (fast deckend, Lesbarkeit), Sidebar immer `no-print`. Persönliche Wahl (Einklappen, Pin) liegt nur im Browser je Nutzer (`navPrefsLogic.ts`).

## Rollen
- Neue Seite nennt vorab: wer sie sieht (Rechte-Stufe), was Tablet sieht, was ohne Klick sichtbar ist (Top-4).

Gilt ab sofort für alle neuen Module. Größere Umbauten (Navigation, Verwaltungs-Reiter, Assistenten, rohe `<button>`) erst nach Phase F, siehe `docs/UX_CHECK_ENTWURF.md`.
