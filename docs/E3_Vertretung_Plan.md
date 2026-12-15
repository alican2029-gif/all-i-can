# Phase E: Vertreterregelung bei Abwesenheit – Umsetzungsplan (Entwurf, 15.12.2026)

Stand: nur gelesen (CLAUDE.md, ROADMAP, Skills, `tasks.ts`, `notifyLogic.ts`, Migrationen `benachrichtigungen`, `dokumente`, `core`, `mapStore`). Kein Code, keine Migration. Noch nicht geprüft: Aufgabenquellen außerhalb `tasksFor` (z. B. Freigabe-Zähler der Startseite), Tablet-/PIN-Konten im Detail.

## 1. Bestandsaufnahme

- **Aufgaben** („Meine Aufgaben“, `src/lib/tasks.ts`): werden im Browser aus den Fachdaten berechnet. Die Zuordnung läuft über den **Namen** (`personKey` auf `owner`, `lead`, `d1Leader`, `createdBy`, `trainer` …), nicht über eine Konto-ID. Es gibt keine gespeicherte Zuweisung, die man umbiegen könnte; eine Vertretung kann also nur eine zusätzliche Sicht sein.
- **Benachrichtigungen** (`notifications`, Server): Empfänger sind Konten (`user_id`). Alle Erzeuger laufen über **`notify_push(...)`** (ein Engpass: Übergabe-Erinnerung, Schulung/Termin, Unterweisung, Lehrlingsplan, Infotext). Lokal (Prototyp-Modus) erzeugt der Browser sie selbst (`notifyLogic.ts`).
- **Freigaben** sind nicht an eine Person gebunden, sondern an die **Rechte-Stufe** (`can_approve`, `can_admin`; QM-Leitung/Administrator/Host). „Freigabe geht an X“ gibt es nicht; es gibt nur „jeder mit dieser Stufe darf“. Eine Vertretung kann hier nichts umleiten, nur die Frage beantworten, wer freigeben darf.
- **Vier-Augen-Regel** ist heute nur bei Dokumenten erzwungen (`dok_approve`: Freigeber ≠ Ersteller, sonst ausdrückliche Bestätigung „Freigabe ohne Vier-Augen-Prinzip“, Audit-Text). Andere Freigaben (8D, Risiken, Checklisten) prüfen die Stufe, nicht die Person.
- **Audit-Trail**: Der Name des Handelnden kommt aus `actor_name(org)`; es gibt kein Feld „im Auftrag von“.
- **Schon vorhanden, aber etwas anderes:** Im Organigramm (`mapStore`, `roles.deputy`) steht je Rolle ein Stellvertreter als Freitext (organisatorisch, ohne Zeitraum, ohne Wirkung). Er bleibt unverändert; E3 koppelt ihn nicht (später prüfbar).
- Hinweis in der Verwaltung („Nur 1 Person mit Verwaltungsrechten – mindestens einen Administrator als Vertretung anlegen“) betrifft Konten, nicht diese Funktion.
- Technik: Zeitzone der Firma über `org_timezone(org)` vorhanden; kein `btree_gist` in den Migrationen (Überschneidungen daher per Trigger prüfen, nicht per `exclude`).

## 2. Entscheidungen, die ich vorschlage (bitte bestätigen)

1. **Vertretung ändert nur die Zustellung, nie die Rechte.** Die vertretende Person behält ihre eigene Stufe. Wer eine Freigabe nicht darf, darf sie auch als Vertretung nicht. Beim Anlegen zeigt die Oberfläche den Stufenvergleich („Vertretung hat nicht die Stufe von A: Freigaben bleiben bei …“). Alternative (nicht empfohlen): zeitlich begrenzter Rechtegewinn, mit allen Folgen für Audit und Vier-Augen.
2. **Keine Ketten (A → B → C).** Genau ein Schritt. Eine Person, die selbst im Zeitraum abwesend ist (als Vertretene eingetragen), kann nicht Vertretung werden; wer im Zeitraum Vertretung ist, kann sich nicht selbst vertreten lassen. Server-Trigger prüft beides; `deputy_of()` löst nie rekursiv auf. Überschneidende Zeiträume für dieselbe abwesende Person sind nicht erlaubt (genau eine Vertretung zur Zeit).
3. **Nie vertretbar:** Lesebestätigungen und Unterweisungen (persönliche Bestätigung), Schulungsteilnahme, PIN/Tablet-Anmeldung, eigene Konto-Aktionen, Freigabe der eigenen Fassung. Benachrichtigungsarten `unterweisung` und Lese-/Teilnahme-Anlässe werden nicht umgeleitet.
4. **Nichts wird umgeschrieben.** Verantwortliche in den Fachdaten bleiben unverändert (Namen und Historie stimmen weiter); die Vertretung sieht die Aufgaben zusätzlich in einer eigenen Gruppe „In Vertretung für A“. Bei Rückkehr oder Ablauf verschwindet die Gruppe von selbst.
5. **Benachrichtigungen:** An die abwesende Person geht weiter alles wie bisher (nichts geht verloren, sie sieht es bei Rückkehr). Zusätzlich geht eine Kopie an die Vertretung („in Vertretung für A“). Alternative: nur an die Vertretung (Lücke bei Rückkehr, nicht empfohlen).
6. **Wer anlegt:** Host/Administrator für alle; jede Person nur für die **eigene** Abwesenheit. Nie vom Tablet. Höchstdauer 12 Wochen je Eintrag (Verlängern = neuer Eintrag, sichtbar im Audit), kein Beginn in der Vergangenheit außer durch Host/Administrator. Löschen nie, nur „Beenden“ (Widerruf mit Zeitpunkt).

## 3. Datenmodell (Vorschlag, zwei neue Tabellen – Abstimmung nach CLAUDE.md nötig)

- **`deputies`**: `id`, `org_id`, `absent_user` (→ `memberships.user_id`), `deputy_user`, `valid_from`, `valid_to` (Datum, Firmen-Zeitzone, beide Tage eingeschlossen), `note` (≤ 200, kein Pflichttext), `revoked_at`, `revoked_by`, `created_at/by`. Checks: `absent_user <> deputy_user`, `valid_to >= valid_from`, Dauer ≤ 84 Tage, beide Konten aktive **Personen** (kein Gerätekonto) derselben Firma. Trigger: `no_delete`, Ketten- und Überschneidungsprüfung (nur nicht widerrufene Zeilen), Audit über `audit_row`. RLS: Lesen für Mitglieder nur Zeilen mit eigener Beteiligung bzw. alle für Host/Administrator; Schreiben nur per RPC; `anon` nie.
- **`deputy_acts`** (Rückkehr-Übersicht, nur anhängen): `id`, `org_id`, `deputy_id`, `absent_user`, `deputy_user`, `ref_type`, `ref_id`, `ref_label` (z. B. Nummer), `action` (Kurztext aus fester Liste), `acted_at`. Kein Löschen, keine Änderung, kein Freitext des Handelnden im Audit-Trail außer „im Auftrag von A“.
- **RPC:** `deputy_save` (Anlegen/Beenden, Rechte und Regeln aus 2.), `deputy_of(org, user, at)` (eine Stufe), `deputies_active(org)` (für Oberfläche und Server), `deputy_act_log(org, absent, ref_type, ref_id, label, action)` (prüft: Aufrufer ist heute Vertretung der genannten Person; schreibt `deputy_acts` + Audit-Eintrag „im Auftrag von A“), `deputy_return(org)` (Übersicht der eigenen Abwesenheit). Alle `security definer`, `set search_path = public, pg_temp`, `revoke … from public, anon`.
- **Zusammenspiel:** Modul `vertretung` in `app_areas` und `feature_catalog()` (schaltbar, Standard an; abhängig von `benachrichtigungen`), `featureLogic.ts` und Test; Tabellen mit `aa_feature_guard`; `DataArea` `vertretung` mit `AREA_REQUIRES: benachrichtigungen`. Kein Nummernkreis (E2) nötig; keine Pflichtfelder-Maske (E2) nötig; `normLabel` (E1) nicht betroffen.

## 4. Vier-Augen und „im Auftrag“

- Es gilt immer die Identität der **handelnden** Person. Die Vertretung agiert als sie selbst; „im Auftrag von A“ ist nur Zusatzinformation im Audit-Trail und in `deputy_acts`.
- Eigene Fassung freigeben: Die Ausnahme „ohne Vier-Augen-Prinzip bestätigen“ (Dokumente) ist **in Vertretung nicht anbietbar**. Wenn die Vertretung selbst Ersteller ist, bleibt die Freigabe bei einer dritten Person.
- Hat A erstellt und B gibt in Vertretung für A frei: erlaubt (zwei verschiedene Personen), im Audit „B im Auftrag von A“. Hat B erstellt und A ist abwesend: B kann nicht für A freigeben; Stufe und Person entscheiden, nicht die Vertretung.
- Server: `deputy_act_log` lehnt ab, wenn Aufrufer = Ersteller des Vorgangs und die Aktion eine Freigabe ist. Test K1 deckt das mit ab.
- **Grenze (ehrlich):** Nur Aktionen aus der Gruppe „In Vertretung“ gehen durch `deputy_act_log`. Eine Aktion, die die Person sonst in einem Modul ausführt, gilt als ihre eigene und steht ohne „im Auftrag“. Das schließt kein Sicherheitsloch (Rechte bleiben unverändert), betrifft nur die Nachvollziehbarkeit.

## 5. Rückkehr-Übersicht

Karte „Während deiner Abwesenheit“ auf **Meine Aufgaben** (und in der Verwaltung für Host/Administrator als Liste je Zeitraum): Zeitraum, Vertretung, was in Vertretung erledigt wurde (Nummer, Aktion, Zeitpunkt, Link), was offen blieb (Kopie der Aufgabenliste von A, heute noch offen), Zähler der Benachrichtigungen. Nach Bestätigung „Gesehen“ klappt die Karte zu (reine Anzeige, kein Datenschutz-Risiko, da nur Vorgangsdaten, keine Gast-/Chat-Texte).

## 6. Pakete (jeweils ein Commit, je Schritt: PG16-Test → SQL-Editor → `schema_migrations` → Browser-Test → ROADMAP abhaken)

| Nr. | Inhalt | Migration |
|---|---|---|
| E3-0 | Bestandsaufnahme und Plan (dieses Dokument), Abstimmung | nein |
| E3-1 | Migration `deputies`, `deputy_acts`, RPCs, Trigger, Modul-Flag; Test `K1_vertretung_test.sql` (Regeln aus 2., Ketten, Überschneidung, Rechte, Tablet, Vier-Augen, Audit), `run.sh` | ja |
| E3-2 | `deputyLogic.ts` + Test (Abgleich der Regeln mit der Migration wie bei `requiredLogic`), Adapter `db/vertretung.ts`, Store-Anbindung, `featureLogic.ts` | nein |
| E3-3 | Oberfläche: Verwaltung → „Vertretungen“ (Host/Administrator), eigener Eintrag „Ich bin abwesend“ (unter Meine Aufgaben), Stufenvergleich, Beenden | nein |
| E3-4 | Aufgabenliste: Gruppe „In Vertretung für A“ (`tasksFor` unverändert, Zusammenführung in `deputyLogic`), Aktionen über `deputy_act_log`, Vier-Augen-Sperre | nein |
| E3-5 | Migration: `notify_push` leitet Kopie an die Vertretung um (Ausnahmen aus 2.3), Test; lokal (Prototyp) entsprechende Logik in `notifyLogic.ts` | ja |
| E3-6 | Rückkehr-Übersicht (Karte, Verwaltungsliste), Doku in ROADMAP und CLAUDE.md | nein/ja (nur Lesefunktion falls nötig) |

Reihenfolge-Begründung: Daten und Regeln zuerst (E3-1/2), dann Verwaltung (E3-3), dann die Wirkung (E3-4/5), zuletzt die Übersicht.

## 7. Risiken und offene Punkte

- Aufgaben liegen teilweise nur lokal (Prototyp-Modus, Fachdaten-Bereiche ohne Supabase): Vertretungen wirken dort nur in der Anzeige, nicht serverseitig. Muss in der Oberfläche stehen.
- Namensabgleich (`personKey`) ist fehleranfällig bei gleichen Namen; Vertretung hängt bewusst an Konten (`user_id`) und übersetzt über dieselbe Namensfunktion wie `tasksFor`. Konten ohne Fachdaten-Namen erscheinen nicht.
- Datenschutz: Abwesenheitsgrund wird nicht gespeichert (nur optionale kurze Notiz, Hinweis „keine Gesundheitsangaben“). Betriebsrat-Information vor Echtbetrieb (steht schon bei den offenen Punkten).
- Nicht gebaut: automatische Abwesenheit aus Kalendern/Schichtplänen (Grundsatz „kein Input von außen“), Mail-Auto-Reply, Vertretung für Gast-/Live-Moderation.
