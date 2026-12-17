import type { ReactNode } from 'react';
import { LuArrowLeft } from 'react-icons/lu';
import { LEGAL, LICENSES, isPlaceholder } from '../lib/legal';
import { Link } from '../lib/router';
import { LogoMark, Wordmark } from '../components/Logo';
import { cx } from '../lib/util';

export type LegalDoc = 'impressum' | 'datenschutz' | 'lizenzen';
export const LEGAL_DOCS: LegalDoc[] = ['impressum', 'datenschutz', 'lizenzen'];

/** Fußzeile mit Rechtslinks – auf der Anmeldeseite und in der App (1 Klick) */
export function LegalFooter({ className, dark }: { className?: string; dark?: boolean }) {
  const a = cx('tap underline-offset-2 hover:underline', dark ? 'text-teal-50' : 'text-slate-600 hover:text-slate-900');
  return (
    <footer className={cx('no-print flex flex-wrap items-center gap-x-4 gap-y-1 text-xs', dark ? 'text-teal-50' : 'text-slate-600', className)} aria-label="Rechtliches">
      <Link to="/impressum" className={a}>Impressum</Link>
      <Link to="/datenschutz" className={a}>Datenschutz</Link>
      <Link to="/lizenzen" className={a}>Lizenzen</Link>
    </footer>
  );
}

/** Platzhalter sichtbar markieren, damit nichts unausgefüllt online geht */
const V = ({ v }: { v: string }) => (isPlaceholder(v) ? <mark className="rounded bg-amber-100 px-1 text-amber-900">{v}</mark> : <>{v}</>);

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="grid gap-1 border-b border-slate-100 py-2 sm:grid-cols-[220px_1fr]"><dt className="font-semibold text-slate-700">{k}</dt><dd className="text-slate-900"><V v={v} /></dd></div>
);

function Sec({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-8"><h2 className="mb-2 text-lg font-bold tracking-tight text-slate-900">{title}</h2><div className="space-y-2 text-[14.5px] leading-relaxed text-slate-700">{children}</div></section>;
}

/** Verarbeitung: Zweck, Daten, Rechtsgrundlage, Speicherdauer */
function Proc({ title, zweck, daten, empfaenger, dauer, children }: { title: string; zweck: string; daten: string; empfaenger: string; dauer: string; children?: ReactNode }) {
  const rg = '[PLATZHALTER: Rechtsgrundlage – mit Anwalt abstimmen]';
  return (
    <Sec title={title}>
      {children}
      <dl className="rounded-2xl border border-slate-200 bg-white px-4 text-sm">
        <Row k="Zweck" v={zweck} />
        <Row k="Daten" v={daten} />
        <Row k="Empfänger" v={empfaenger} />
        <Row k="Rechtsgrundlage" v={rg} />
        <Row k="Speicherdauer" v={dauer} />
      </dl>
    </Sec>
  );
}

export function LegalPage({ doc }: { doc: LegalDoc }) {
  const back = () => { if (history.length > 1) history.back(); else location.hash = '#/'; };
  return (
    <div className="min-h-screen bg-[#f5f5f7]">
      <header className="border-b border-black/5 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <a href="#/" className="flex items-center gap-2" aria-label="ALL I CAN – zur Startseite"><LogoMark size={30} /><Wordmark className="text-base" /></a>
          <button type="button" onClick={back} className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><LuArrowLeft aria-hidden /> Zurück</button>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8">
        {doc === 'impressum' && <Impressum />}
        {doc === 'datenschutz' && <Datenschutz />}
        {doc === 'lizenzen' && <Lizenzen />}
        <LegalFooter className="mt-12 border-t border-slate-200 pt-4" />
      </main>
    </div>
  );
}

function Impressum() {
  return (
    <article>
      <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">Impressum</h1>
      <p className="mt-2 text-sm text-slate-600">Informationen gemäß § 5 ECG, § 14 UGB bzw. § 63 GewO und Offenlegung gemäß § 25 MedienG.</p>
      <dl className="mt-6 rounded-2xl border border-slate-200 bg-white px-4 text-sm">
        <Row k="Anbieter" v={LEGAL.anbieter} />
        <Row k="Rechtsform" v={LEGAL.rechtsform} />
        <Row k="Anschrift" v={LEGAL.anschrift} />
        <Row k="E-Mail" v={LEGAL.email} />
        <Row k="Telefon" v={LEGAL.telefon} />
        <Row k="Firmenbuch" v={LEGAL.firmenbuch} />
        <Row k="UID-Nummer" v={LEGAL.uid} />
        <Row k="Unternehmensgegenstand" v={LEGAL.gegenstand} />
        <Row k="Gewerbe / Behörde" v={LEGAL.gewerbe} />
        <Row k="Kammer / Verband" v={LEGAL.kammer} />
        <Row k="Vertretung" v={LEGAL.vertretung} />
      </dl>
      <Sec title="Offenlegung nach § 25 MedienG">
        <dl className="rounded-2xl border border-slate-200 bg-white px-4 text-sm">
          <Row k="Medieninhaber" v={LEGAL.medieninhaber} />
          <Row k="Grundlegende Richtung" v={LEGAL.blattlinie} />
        </dl>
      </Sec>
      <Sec title="Hinweis zu Firmendaten in Berichten">
        <p>Organisationsname und Standort in Berichten und Ausdrucken stammen aus der Verwaltung der jeweiligen Installation und werden vom Betreiber eingetragen.</p>
      </Sec>
      <p className="mt-8 text-xs text-slate-600">Stand: <V v={LEGAL.stand} /></p>
    </article>
  );
}

function Datenschutz() {
  return (
    <article>
      <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">Datenschutzerklärung</h1>
      <p className="mt-2 text-sm text-slate-600">Welche Daten diese App verarbeitet, wozu und wo sie gespeichert werden.</p>

      <Sec title="Verantwortlicher">
        <dl className="rounded-2xl border border-slate-200 bg-white px-4 text-sm">
          <Row k="Verantwortlicher" v={LEGAL.verantwortlicher} />
          <Row k="Datenschutzbeauftragter" v={LEGAL.dsb} />
          <Row k="Kontakt für Anfragen" v={LEGAL.kontaktBetroffene} />
        </dl>
      </Sec>

      <Proc title="1. Auslieferung der App (Hosting)" zweck="Bereitstellung der Web-App im Browser" daten="Technisch beim Seitenaufruf übermittelte Daten (z. B. IP-Adresse, Zeitpunkt, Browser) – abhängig vom Hoster" empfaenger={LEGAL.hosting} dauer="[PLATZHALTER: laut Hoster]" />

      <Proc title="2. Speicherung im Browser (keine Cookies, kein Tracking)" zweck="Damit die App funktioniert: Arbeitsdaten, Anmeldung und Fotos auf diesem Gerät speichern" daten="Browser-Speicher „allican.qm.v1“ (alle Arbeitsdaten), „allican.session“ (Anmeldung; nur bei „angemeldet bleiben“ dauerhaft, sonst bis zum Schließen des Tabs), Datenbank „allican.files“ (Fotos und Zeichnungen), „allican.consent.speech“ (Ihre Zustimmung zur Spracheingabe); mit Datenbank-Anbindung zusätzlich „allican.auth“ (Anmeldesitzung) und „allican.org“ (zuletzt gewählte Firma), die Arbeitsdaten der noch lokalen Bereiche je Firma unter „allican.qm.v1.<Firma>“" empfaenger="Keine – die Daten verlassen das Gerät nicht, außer bei den unten genannten Funktionen" dauer="Bis zum Löschen in der App oder im Browser; Sitzung bis Abmeldung bzw. automatische Abmeldung nach Inaktivität">
        <p>Die App setzt keine Cookies, bindet keine Analyse- oder Werbedienste ein und lädt keine Schriften oder Skripte von fremden Servern.</p>
      </Proc>

      <Proc title="2a. Datenbank und Anmeldung (Supabase, EU – nur wenn eingerichtet)" zweck="Mehrbenutzerbetrieb: Anmeldung mit E-Mail und Passwort, Benutzerkonten, Firmendaten, Stammdaten und Änderungsprotokoll zentral speichern" daten="E-Mail-Adresse, Passwort (nur als Hash beim Anmeldedienst), Zeitpunkt der letzten Anmeldung, Mitgliedschaft in der Firma (Name, Kürzel, Farbe, Personalnummer, Abteilung, Funktion, Rechte-Stufe), Firmendaten, Stammdaten, Audit-Trail; technisch die IP-Adresse bei Anmeldung und Zugriffen" empfaenger="Supabase Inc. als Auftragsverarbeiter; Speicherort Rechenzentrum in der EU (Frankfurt am Main, AWS eu-central-1). [PLATZHALTER: Auftragsverarbeitungsvertrag (DPA) mit Supabase, Hinweis auf Unterauftragsverarbeiter und Standardvertragsklauseln]" dauer="Konten und Protokolle wie unter 3 und 4; Anmeldesitzung bis Abmeldung bzw. automatische Abmeldung">
        <p>Einladungen und Links zum Festlegen eines Passworts verschickt der Anmeldedienst per E-Mail. Der Zugriff auf jeden Datensatz wird in der Datenbank selbst geprüft (Row Level Security je Firma und Rechte-Stufe). Die App setzt auch mit Datenbank keine Cookies; die Anmeldesitzung liegt im Browser-Speicher.</p>
      </Proc>

      <Proc title="3. Benutzerkonten" zweck="Anmeldung, Rechtevergabe, Zuordnung von Aufgaben" daten="Vorname, Nachname, Personalnummer, E-Mail, Telefon, Abteilung, Funktion, Standort, Rechte-Stufe; Passwort nur als gesalzener Hash" empfaenger="Administratoren dieser Installation" dauer="[PLATZHALTER: z. B. bis Austritt + Frist] – Konten werden deaktiviert statt gelöscht, damit die Historie erhalten bleibt" />

      <Proc title="4. Änderungsprotokoll (Audit-Trail) und Anmeldeprotokoll" zweck="Nachvollziehbarkeit von Änderungen und Freigaben (Qualitätsmanagement), Schutz vor unbefugtem Zugriff" daten="Name und Rechte-Stufe der handelnden Person, Zeitstempel, geänderte Inhalte; An-/Abmeldungen und Fehlversuche" empfaenger="Personen mit Leserecht auf den jeweiligen Datensatz; Administratoren" dauer="[PLATZHALTER: Aufbewahrungsfrist]" />

      <Proc title="5. Fachdaten (Fehlermeldungen, Fotos, Analysen, Maßnahmen, Audits, Projekte, Shopfloor, Anlagen und Prüfmittel, Termine, Prozesslandkarte & Organigramm, Risiken & Chancen, Managementbewertung)" zweck="Qualitätsmanagement und -sicherung; Instandhaltung und Prüfmittelüberwachung; Festlegung von Verantwortung und Befugnissen (ISO 9001, 5.3)" daten="Eingegebene Inhalte; können Namen von Verantwortlichen, Kontaktdaten externer Dienstleister (Name, Telefon, E-Mail), Fotos und Prüfprotokolle enthalten. Im Organigramm: Stellenbezeichnung, Name der Stelleninhaber und Vertretungen. Beim QR-Scan wird das Kamerabild nur auf dem Gerät ausgewertet und nicht gespeichert." empfaenger="Benutzer dieser Installation je nach Rechten" dauer="[PLATZHALTER: Aufbewahrungsfrist je Dokumentart]" />

      <Proc title="5a. Live-Sitzungen (Board, Quiz, Q&A, Puls-Check) – Teilnahme ohne Konto" zweck="Gemeinsames Arbeiten in Workshops und Schulungen: Ideen sammeln und bewerten, Wissens-Quiz mit Gesamtauswertung, Fragerunden, Stimmungsbild" daten="Beitritt per QR-Code oder Code ohne Konto: freiwilliger Spitzname, Beitrittszeit, Karten, Punkte, Quiz-Antworten, Fragen und Stimmen. Puls-Check: nur die Teilnahme (ohne Wert und ohne Zeitpunkt) und je Frage fünf Zähler. Keine IP-Adresse und keine Gerätedaten in der Datenbank. Der Code und das Teilnehmer-Token liegen dort nur als SHA-256-Prüfsumme; das Token zusätzlich im Browser des Handys (Speicher „allican.live.guest“), solange die Sitzung läuft bzw. bis zum Verlassen." empfaenger="Moderation (ab „Bearbeiten“) und Teilnehmende sehen nur, was die jeweilige Sitzungsart anzeigt; Supabase als Auftragsverarbeiter (siehe 2a). Beim Hosting fällt wie bei jedem Seitenaufruf technisch die IP-Adresse an (siehe 1). An die KI-Empfänger aus Ziffer 9 gehen Karten nur, wenn die Funktion vorhanden, von der Firma eingeschaltet, im n8n-Betrieb und von der Moderation ausgelöst ist; Q&A und Puls-Check werden dafür nie gesendet." dauer="[PLATZHALTER: Aufbewahrungsfrist] (Richtwert: 12 Monate für pseudonyme Sitzungsdaten; längere Aufbewahrung nur für anonymisierte Auswertungen/Schulungsprotokolle)">
        <p><strong>„Anonym“ genau gesagt:</strong> Board, Quiz und Q&amp;A sind gegenüber der Moderation und den anderen Teilnehmenden anonym. In der Datenbank sind sie <em>pseudonym</em>: Beiträge hängen an der Teilnehmer-Zeile mit dem Spitznamen. Betreiber mit Zugriff auf die Datenbank könnten Beiträge einer Person zuordnen. Wählen Sie keinen Spitznamen, der Sie erkennbar macht, und schreiben Sie keine Namen oder persönlichen Angaben (z. B. zur Gesundheit) in Karten oder Fragen.</p>
        <p><strong>Puls-Check:</strong> In den Tabellen anonym – es gibt keine Zeile je Antwort. Ergebnisse (Verteilung, Mittelwert) werden erst ab 3 Antworten je Frage gezeigt, darunter steht „zu wenig Beteiligung“. Wer Datenbankprotokolle (WAL) oder Sicherungen aus der laufenden Runde hat, könnte Zähleränderungen theoretisch mit der Teilnahme verbinden. Geben alle dasselbe an, sind die Einzelwerte erkennbar; wer ohne Konto mehrfach beitritt, kann mehrfach abstimmen.</p>
        <p><strong>Löschen und Schwärzen:</strong> Inhalte werden nicht gelöscht. Fragen der Q&amp;A-Runde können durch die Moderation endgültig geschwärzt werden (der Text wird unwiederbringlich ersetzt). Karten im Workshop-Board und Spitznamen lassen sich derzeit nicht schwärzen. Supabase-Sicherungen enthalten auch geschwärzte Texte bis zu ihrem Ablauf. Nicht beendete Sitzungen werden nach Ablauf automatisch geschlossen; Puls-Runden unter 3 Antworten werden dabei ohne Auswertung abgeschlossen und die Zähler auf 0 gesetzt.</p>
        <p>Es werden keine Cookies und keine Tracker verwendet. Wer eine Sitzung verlässt, nimmt sein Token vom Handy; die bereits abgegebenen Beiträge bleiben bis zum Ablauf der Aufbewahrungsfrist bestehen.</p>
      </Proc>

      <Proc title="6. Schulungen & Qualifikationen (Kompetenzmatrix, Onboarding)" zweck="Nachweis der Kompetenz (ISO 9001, Kapitel 7.2), Einsatzplanung, Einarbeitung neuer Mitarbeitender, Planung von Schulungen" daten="Vorname, Nachname, Personalnummer, Team, Funktion, Eintrittsdatum, Austrittsdatum; Schulungsnachweise (Thema, Datum, Trainer, gültig bis, Wirksamkeit, Bemerkung); Teilnahme an Schulungsterminen; optional Telefon und E-Mail als Kontaktdaten" empfaenger="Personen mit Bearbeiter-Recht und QM-Leitung; Leser (z. B. Auditor) sehen die Matrix und Nachweise, aber keine Kontaktdaten" dauer="[PLATZHALTER: Aufbewahrungsfrist für Schulungsnachweise nach Austritt] – Nachweise werden nicht gelöscht, Austritte nur deaktiviert">
        <p>Die Matrix zeigt nur, ob eine Qualifikation gültig ist; sie bewertet keine Leistung. Kalender-Dateien (.ics) werden im Browser bzw. auf dem eigenen Server erzeugt und nur heruntergeladen.</p>
        <p className="rounded bg-amber-50 p-2 text-amber-900">Offen für die rechtliche Prüfung: Rechtsgrundlage und Aufbewahrungsfrist der Qualifikationsdaten, ob eine Betriebsvereinbarung bzw. Zustimmung des Betriebsrats nötig ist (Erfassung von Mitarbeiterdaten in einem IT-System). [PLATZHALTER]</p>
      </Proc>

      <Proc title="7. Termin- und Unterweisungs-Erinnerungen" zweck="Hinweis auf ablaufende Pflicht-Qualifikationen (30 Tage vorher) und auf Schulungstermine (24 Stunden vorher)" daten="Name, Konto-E-Mail-Adresse der empfangenden Person, Name der Schulung bzw. Qualifikation, Datum, Uhrzeit, Ort, Trainer, Namen der Teilnehmenden" empfaenger="Verantwortliche (ab „Bearbeiten &amp; Freigeben“) und Teilnehmende mit eigenem Konto; Mailversand nur über den eigenen SMTP-Server (n8n)" dauer="wie die Benachrichtigungen in der App; [PLATZHALTER: Aufbewahrungsfrist]">
        <p>Die Erinnerungen erscheinen in der Glocke der App. Eine Mail wird nur verschickt, wenn die Firma den Mail-Versand eingeschaltet hat und der eigene SMTP-Server eingerichtet ist. Es werden keine SMS und keine externen Mail-Dienste verwendet.</p>
      </Proc>

      <Proc title="8. Spracheingabe (freiwillig)" zweck="Fehlerbeschreibung per Sprache statt Tippen" daten="Tonaufnahme während der Spracheingabe" empfaenger="Der Spracherkennungsdienst des verwendeten Browsers (z. B. Google bei Chrome, Apple bei Safari); eine Übermittlung in ein Land außerhalb der EU ist möglich" dauer="Liegt beim Anbieter des Browsers">
        <p>Die Spracheingabe startet nur nach ausdrücklicher Bestätigung in der App und nur, solange das Mikrofon aktiv ist. Ohne Bestätigung wird nichts übertragen.</p>
      </Proc>

      <Proc title="9. KI-Assistent und Schnittstellen (nur wenn eingerichtet)" zweck="Textvorschläge (u. a. Fehlerbeschreibung, Ursachen, 8D, FMEA, Checklisten- und LPA-Vorschläge, Prozesse und Organigramm, Listenvorschläge, Bildanleitung, Quizfragen aus freigegebenen Bildanleitungen, Kennzahlen-Zusammenfassung, Gruppierungsvorschläge für Workshop-Karten, Datei-Import aus Word, Excel, CSV, Text, PDF, Foto und Scan als Entwurf), Zeichnungsauswertung, Prozess-Ereignisse an Fremdsysteme, Anlagen-KI am Tablet (Antworten auf Fragen zu einer Anlage aus dem freigegebenen Handbuch-Auszug)" daten="Inhalte des jeweiligen Formulars samt Freitext (z. B. Artikel, Charge, Ort, Beschreibung) bzw. die hochgeladene Zeichnung als ganze Datei einschließlich Schriftfeld; beim Datei-Import der in der Vorschau gezeigte Text, der Namen und andere Personendaten aus dem Dokument enthalten kann; Live-Inhalte und Anleitungen im unten beschriebenen Umfang" empfaenger="[PLATZHALTER: n8n-Server – Betreiber, Standort, Auftragsverarbeitungsvertrag; KI-Anbieter Anthropic (Claude-API) – Sitz/Land, Auftragsverarbeitungsvertrag, Grundlage der Drittlandübermittlung]" dauer="[PLATZHALTER: Speicherdauer beim n8n-Server und beim KI-Anbieter]">
        <p>Die KI-Anbindung wird in der Verwaltung gewählt. Mit „Eingebaute Simulation“ arbeitet der KI-Assistent regelbasiert im Browser und sendet nichts. Nur mit „n8n-Workflow“ sendet der App-Server Inhalte an die unten genannten Empfänger; vorher prüft er Anmeldung, Firma und Recht und protokolliert keine Inhalte. Prozess-Ereignisse der Prüfaufträge (Auftragsdaten samt Notizen und Name der handelnden Person) sendet der App-Server nach denselben Prüfungen, sobald der Betreiber dafür einen Webhook eingerichtet hat.</p>
        <p><strong>Anlagen-KI am Tablet:</strong> Nur wenn der Firmenschalter eingeschaltet ist (Standard: aus). Übermittelt werden ausschließlich der freigegebene Handbuch-Auszug der Anlage (einschließlich Anlagenname und -nummer sowie der Schritte der gültigen Bildanleitung des Arbeitsplatzes), die gestellte Frage, die Antwortsprache und ein abstrakter Qualifikationsstatus (z. B. „darf“, „läuft bald ab“). Ausdrücklich nicht übermittelt werden Namen, Personalnummern, Benutzer- oder Mitarbeiter-Kennungen und PINs. Die Frage ist Freitext: Die App weist darauf hin, keine Namen oder persönlichen Angaben einzugeben; der Filter für E-Mail-Adressen und Telefonnummern ist nur ein zusätzlicher Schutz und erkennt Namen nicht. Bei gesperrter Anlage oder fehlender Freigabe der Person wird die KI nicht aufgerufen und es gibt keine Bedienantwort; dasselbe gilt in der Simulation und bei Ausfall der KI (feste Meldung mit Verweis auf Schichtleiter, Bildanleitung und Handbuch). Antworten sind keine verbindlichen Arbeitsanweisungen. Die Prüfung von Zitat und Zahlen gegen den Auszug ist eine technische Hilfe und keine Garantie. Die Sprachen Deutsch, Englisch und Türkisch werden vor dem Echtbetrieb vom Inhaber geprüft; die übrigen sieben sind automatisch übersetzt, ihre Prüfung durch Muttersprachler steht noch aus. Im Chat wird nur die letzte Frage und Antwort angezeigt; beim Schließen und bei Abmeldung oder Inaktivität wird alles verworfen.</p>
        <p>Mit „Lokale KI (Ollama)“ gehen die Inhalte an das KI-Programm auf dem Rechner, auf dem die App läuft, nicht an einen externen Anbieter. Bei Nutzung vom Handy, Tablet oder einem anderen Rechner verlassen sie dabei dieses Gerät und gehen über das Netzwerk an den App-Rechner. Wird in der Verwaltung eine andere Ollama-Adresse eingetragen, gehen sie an diese.</p>
        <p><strong>Personendaten in Freitexten:</strong> In Beschreibungen, Notizen und Karten können versehentlich Namen, Angaben über Kolleginnen und Kollegen oder Gesundheitsangaben stehen. Bitte nichts davon eintippen und Vorschläge vor dem Start prüfen. Die App kann solche Angaben nicht zuverlässig erkennen.</p>
        <p><strong>Live-Sitzungen (Workshop-Boards):</strong> Für Gruppierungsvorschläge werden nur aufgedeckte, sichtbare und noch nicht gruppierte Kartentexte mit Spalte und laufender Karten-Nummer übermittelt – ohne Spitzname, Teilnehmer-Kennung, Punkte und Zeitangaben. Ausgeblendete, zurückgezogene oder bereits gruppierte Karten werden nie übermittelt. An Vorschlägen ändert sich am Board erst etwas, wenn die Moderation sie einzeln übernimmt. Voraussetzungen sind: Die Firma hat „KI darf Live-Inhalte auswerten“ eingeschaltet (Standard: aus), die Moderation löst den Versand selbst aus und bestätigt ihn nach einer Vorschau, und Gäste sehen im Kartenfeld und beim Beitritt den Hinweis, keine Namen oder persönlichen Angaben einzutippen. Ein Filter für E-Mail-Adressen und Telefonnummern ist nur ein Zusatzschutz, keine Garantie.</p>
        <p>Q&amp;A und Puls-Check werden nicht zur Auswertung an eine KI gesendet. Wird eine Karte oder Frage als Maßnahme bzw. 8D-Ursache übernommen, ist der Text danach Formularinhalt und kann wie andere Formularinhalte an die KI gehen.</p>
        <p><strong>Datei-Import:</strong> Die Datei wird im Browser gelesen und nicht gespeichert oder übertragen. Bei PDF-Dateien wird nur der Text der Textebene gelesen (höchstens 10 Seiten); wiederkehrende Kopf- und Fußzeilen werden weggelassen, unsichtbarer Text in der PDF lässt sich nicht sicher erkennen. Nicht gelesen werden Metadaten wie Autor und Bearbeiter, Kommentare, Kopf- und Fußzeilen, gelöschte Änderungen, ausgeblendeter Text sowie ausgeblendete Blätter, Zeilen und Spalten. Gesendet wird nur der Text der bearbeitbaren Vorschau (höchstens 12 000, bei Bildanleitungen 6 000 Zeichen), erst nach Bestätigung. E-Mail-Adressen und Telefonnummern werden vorher entfernt, soweit erkannt; das ist nur ein Zusatzschutz. Bei Übernahme eines KI-Entwurfs stehen im Audit-Trail Ziel, Anzahl, Dateiart und KI – kein Dokumentinhalt und kein Dateiname.</p>
        <p><strong>Datei-Import aus Fotos und Scan-PDFs:</strong> Diese Dateien werden im Browser zu verkleinerten JPEG-Bildern (höchstens 5 Seiten, 1.600 Bildpunkte an der langen Seite; Aufnahmeort, Kamera- und Autorendaten fallen dabei weg, PDF-Anmerkungen werden nicht gezeichnet) und erst nach einer Bestätigung samt Hinweis an die KI gesendet (n8n und der dort eingestellte Anbieter bzw. ein lokales Vision-Modell). Die KI schreibt nur den Text ab; er erscheint in der bearbeitbaren Vorschau. Auf Bildern können Namen, Unterschriften und abgebildete Personen <em>nicht</em> automatisch herausgefiltert werden. Die KI wird angewiesen, sie wegzulassen; das ist keine Garantie. Bilder werden von der App weder gespeichert noch protokolliert; im Audit-Trail steht bei Übernahme nur „Bild“ als Zusatz.</p>
        <p><strong>Bildanleitungen und Arbeitsanweisungen:</strong> Übermittelt wird nur der gewählte Text bzw. Auszug, keine Unterschriften und keine Schulungsnachweise.</p>
        <p><strong>Betrieb des n8n-Servers:</strong> Ausführungsdaten mit diesen Inhalten dürfen nicht dauerhaft gespeichert werden (Vorgabe: <code>EXECUTIONS_DATA_SAVE_ON_SUCCESS=none</code>; fehlgeschlagene Ausführungen ebenfalls nicht speichern oder kurzfristig löschen). <V v="[PLATZHALTER: Einstellung und Löschfrist des eigenen n8n-Servers bestätigen]" /></p>
        <p>Managementbewertung: Ist keine KI eingestellt und auf dem Server der App ein Schlüssel für die Claude-API hinterlegt, sendet der Server der App bei „KI-Analyse starten“ ausschließlich Kennzahlen (Anzahlen, Quoten, Fehlerarten, Lieferanten- und Produktgruppennamen) – keine Namen von Mitarbeitenden – an Anthropic. Ohne Schlüssel bleibt alles in der App (eingebaute Regeln). Empfänger: <V v="[PLATZHALTER: Anthropic, Sitz/Land, Rechtsgrundlage der Übermittlung, Auftragsverarbeitungsvertrag]" />.</p>
      </Proc>

      <Proc title="9a. Chat-Protokoll der Anlagen-KI" zweck="Lücken im Handbuch finden und Anleitungen verbessern – keine Leistungs- oder Verhaltenskontrolle"
        daten="Anlage, Zeitpunkt auf die Stunde gerundet, gestellte Frage, Antwort, Sprache, Ergebnis (z. B. beantwortet, nicht im Handbuch, nicht verfügbar), Vermerk, ob ein Freigabe-Hinweis angezeigt wurde, Version des Auszugs; ausdrücklich ohne Werker, Mitarbeiter, Benutzer, Tablet und Sitzung. Auswertung nur als Zähler je Anlage und Monat (der Zähler „Freigabe fehlte“ erst ab 5 Fällen)"
        empfaenger="Rollen ab „Bearbeiten & Freigeben“ lesen das Protokoll; Schwärzen ab Administrator; Supabase als Auftragsverarbeiter"
        dauer="90 Tage. Danach werden Frage und Antwort täglich automatisch geschwärzt (Platzhalter statt Text); der Eintrag selbst bleibt als Zählwert ohne Text erhalten. Der Lauf gilt für alle Firmen, auch stillgelegte.">
        <p>Freitext kann trotz Hinweis Namen oder andere Personenangaben enthalten. Solche Einträge werden von Administratoren geschwärzt (Platzhalter statt Text; der Eintrag selbst bleibt als Zählwert erhalten). Chat-Texte gelangen nicht in den Audit-Trail.</p>
      </Proc>

      <Proc title="10. Exporte, Ausdrucke und Datensicherung" zweck="Weitergabe von Berichten, Sicherung der Daten" daten="Berichtsinhalte (PDF/Excel); die Datensicherung (JSON) enthält alle Daten inkl. Benutzerkonten und Passwort-Hashes" empfaenger="Wer die Datei erhält" dauer="Liegt bei der Person, die die Datei speichert" />

      <Sec title="Ihre Rechte">
        <p>Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch. Wenden Sie sich dazu an: <V v={LEGAL.kontaktBetroffene} />.</p>
        <p>Sie können sich bei der Aufsichtsbehörde beschweren – in Österreich bei der Datenschutzbehörde (www.dsb.gv.at).</p>
      </Sec>
      <p className="mt-8 text-xs text-slate-600">Stand: <V v={LEGAL.stand} /></p>
    </article>
  );
}

function Lizenzen() {
  return (
    <article>
      <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">Lizenzen</h1>
      <p className="mt-2 text-sm text-slate-600">Logo, App-Symbole und Beispielbilder wurden für ALL I CAN selbst erstellt. Verwendete Open-Source-Software:</p>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b text-xs uppercase tracking-wide text-slate-600"><th className="px-4 py-2">Software</th><th className="px-4 py-2">Verwendung</th><th className="px-4 py-2">Lizenz</th></tr></thead>
          <tbody>
            {LICENSES.map((l) => <tr key={l.name} className="border-b border-slate-100"><td className="px-4 py-2 font-semibold text-slate-900"><a href={l.url} target="_blank" rel="noreferrer noopener" className="underline-offset-2 hover:underline">{l.name}</a></td><td className="px-4 py-2 text-slate-700">{l.use}</td><td className="px-4 py-2 text-slate-700">{l.license}</td></tr>)}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-xs text-slate-600">Die vollständigen Lizenztexte liegen den jeweiligen Paketen bei (Ordner node_modules) und sind über die verlinkten Projektseiten abrufbar.</p>
    </article>
  );
}
