import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAFETY_GLOSSARY, SAFETY_TERMS, glossaryLine, quantityKind, quoteHasQuantity, LANGS, TEXTS, TEXT_KEYS, UNVERIFIED_NOTE, buildExcerpt, checkAnswer, cleanQuestion, composeReply, normQuote, numbersOk, quoteInExcerpt, splitSections, unknownNumbers, type Outcome } from './assetChatLogic.ts';
import { cleanImportText } from './importLogic.ts';
import { redactPersonal } from './liveAiLogic.ts';

const EXCERPT = 'Not-Aus: Bei Störung den roten Not-Aus-Taster am Schaltschrank drücken.\n\nBetriebsdruck: Der Hydraulikdruck beträgt 120 bar (Toleranz ±5 bar).\nDrehzahl der Spindel maximal 3000 U/min.\n\nRüsten: Schutzhaube schließen, Schlüsselschalter auf Position 2 stellen.';
const Q = 'Wie hoch ist der Druck?';

test('Sprachen: zehn, nur Deutsch/Englisch/Türkisch ohne „unverified“, Arabisch rechts nach links', () => {
  assert.deepEqual(LANGS.map((l) => l.code), ['de', 'en', 'tr', 'ru', 'pl', 'ro', 'ar', 'uk', 'it', 'es']);
  for (const l of LANGS) {
    assert.ok(l.nameDe && l.nameNative);
    assert.equal(!!l.unverified, !['de', 'en', 'tr'].includes(l.code), l.code);
    assert.equal(l.review === 'owner', ['de', 'en', 'tr'].includes(l.code), l.code);
    assert.equal(!!l.rtl, l.code === 'ar');
  }
  assert.match(UNVERIFIED_NOTE.de, /Muttersprachler/);
  assert.match(UNVERIFIED_NOTE.en, /native speakers/);
});

test('feste Texte: alle Schlüssel in allen zehn Sprachen, nicht leer', () => {
  assert.equal(TEXT_KEYS.length, 14);
  for (const l of LANGS) for (const k of TEXT_KEYS) {
    const v = TEXTS[l.code]?.[k];
    assert.ok(typeof v === 'string' && v.trim().length > 3, `${l.code}.${k}`);
  }
  assert.deepEqual(Object.keys(TEXTS).sort(), LANGS.map((l) => l.code).sort());
  assert.equal(TEXTS.de.notInManual, 'Dazu steht nichts im Handbuch. Schichtleiter oder Instandhaltung fragen.');
  assert.equal(TEXTS.de.unavailable, 'KI nicht verfügbar. Bitte Handbuch an der Anlage lesen oder Schichtleiter fragen.');
  assert.equal(TEXTS.de.footer, 'KI kann sich irren. Vor dem Ausführen im Handbuch prüfen; bei Zweifel Schichtleiter.');
  // Sperrtexte nennen in jeder Sprache keinen Bedienschritt – und Arabisch/Kyrillisch sind wirklich übersetzt
  assert.match(TEXTS.ar.blockedQual, /[؀-ۿ]/);
  assert.match(TEXTS.ru.blockedLocked, /[А-я]/);
  for (const l of LANGS.filter((x) => x.code !== 'de')) assert.notEqual(TEXTS[l.code].blockedQual, TEXTS.de.blockedQual, l.code);
});

test('Frage: bereinigt, begrenzt, derselbe Filter wie Live und Import', () => {
  assert.equal(cleanQuestion('  Wie   starte\nich?  '), 'Wie starte ich?');
  assert.equal(cleanQuestion(42), '');
  assert.equal(cleanQuestion('a'.repeat(900)).length, 500);
  assert.match(cleanQuestion('Mail an x@muster.at bitte'), /\[E-Mail entfernt\]/);
  assert.ok(!/4711/.test(cleanQuestion('Ruf mich an: Tel. 0664 4711 123')));
  assert.equal(cleanQuestion('Toleranz 0.5 mm?'), 'Toleranz 0.5 mm?');
  // gemeinsamer Filter: Import und Live nutzen dieselbe Funktion
  assert.equal(cleanImportText('Tel. 0664 4711 123'), redactPersonal('Tel. 0664 4711 123'));
});

test('Auszug: kurzer Text bleibt ganz, nichts gekürzt', () => {
  const b = buildExcerpt({ excerpt: { text: EXCERPT }, guides: [], question: Q });
  assert.equal(b.truncated, false);
  assert.equal(b.kept, b.total);
  assert.equal(b.text, EXCERPT.split(/\n\s*\n/).join('\n\n'));
  assert.deepEqual(buildExcerpt({ excerpt: null, guides: [], question: Q }), { text: '', truncated: false, kept: 0, total: 0 });
});

test('Auszug: Sicherheitsblock zuerst, Gefahr/Achtung aus den Bildanleitungen, höchstens 2000 Zeichen', () => {
  const guides = [{ title: 'Rüsten', psa: ['Handschuhe', 'Schutzbrille'], tools: ['Maulschlüssel 13'], steps: [
    { title: 'Haube schließen', level: 'info' }, { title: 'Spannzange nicht berühren', hint: 'Quetschgefahr', level: 'gefahr' }, { title: 'Heiße Teile', level: 'achtung' },
  ] }];
  const b = buildExcerpt({ excerpt: EXCERPT, guides, question: Q });
  assert.match(b.text, /^SICHERHEIT – Anleitung „Rüsten“\nSchutzausrüstung: Handschuhe, Schutzbrille\nWerkzeuge: Maulschlüssel 13\n\[GEFAHR\] Spannzange nicht berühren: Quetschgefahr\n\[ACHTUNG\] Heiße Teile/);
  assert.ok(b.text.includes('Not-Aus: Bei Störung'));
  assert.ok(b.text.includes('1. Haube schließen'), 'normale Schritte als Abschnitt');
  assert.ok(b.text.indexOf('SICHERHEIT') < b.text.indexOf('Not-Aus'));
  const many = Array.from({ length: 80 }, (_, i) => ({ title: `Gefahr Nummer ${i} mit längerem Text zum Auffüllen`, hint: 'Hinweis zum Auffüllen des Blocks', level: 'gefahr' }));
  const c = buildExcerpt({ excerpt: EXCERPT, guides: [{ title: 'X', steps: many }], question: Q });
  assert.equal(c.truncated, true);
  assert.ok(c.text.split('\n\n')[0].length <= 2000);
});

test('Auszug: lange Texte werden nach Wortübereinstimmung gekürzt, Reihenfolge bleibt, Budget gilt', () => {
  const filler = (n: number) => Array.from({ length: n }, (_, i) => `Abschnitt ${i}: Allgemeine Hinweise zur Reinigung der Verkleidung und zur Pflege von Anbauteilen, Zeile ${i}.`).join('\n\n');
  const text = `${filler(120)}\n\nHydraulikdruck: Der Betriebsdruck der Hydraulik beträgt 120 bar.\n\n${filler(60)}`;
  assert.ok(text.length > 8000);
  const b = buildExcerpt({ excerpt: text, guides: [], question: 'Wie hoch ist der Hydraulikdruck?' });
  assert.ok(b.text.length <= 8000, String(b.text.length));
  assert.equal(b.truncated, true);
  assert.ok(b.kept < b.total);
  assert.ok(b.text.includes('Betriebsdruck der Hydraulik beträgt 120 bar'), 'passender Abschnitt bleibt');
  // Reihenfolge wie im Original
  const idx = [...b.text.matchAll(/Abschnitt (\d+):/g)].map((m) => Number(m[1]));
  assert.ok(idx.length > 5);
  const first = b.text.indexOf('Abschnitt 0:'), hyd = b.text.indexOf('Hydraulikdruck:');
  if (first >= 0) assert.ok(first < hyd);
  // ohne Treffer: der Anfang
  const c = buildExcerpt({ excerpt: text, guides: [], question: 'Xyzqw?' });
  assert.ok(c.text.startsWith('Abschnitt 0:'));
  assert.ok(!c.text.includes('Hydraulikdruck:'));
  assert.equal(c.truncated, true);
  // kleines Budget
  const d = buildExcerpt({ excerpt: text, guides: [], question: 'Hydraulikdruck', maxChars: 300 });
  assert.ok(d.text.length <= 300);
  assert.ok(d.text.includes('120 bar'));
});

test('Abschnitte: höchstens 600 Zeichen, Teilung an Leerzeilen, Zeilen, Leerzeichen', () => {
  assert.deepEqual(splitSections('A\n\nB\n\n\nC'), ['A', 'B', 'C']);
  const lines = Array.from({ length: 40 }, (_, i) => `Zeile ${i} mit etwas Text darin`).join('\n');
  const parts = splitSections(lines);
  assert.ok(parts.length >= 2 && parts.every((p) => p.length <= 600));
  assert.equal(parts.join('\n'), lines);
  const wide = splitSections('wort '.repeat(500));
  assert.ok(wide.every((p) => p.length <= 600));
  const solid = splitSections('x'.repeat(1500));
  assert.deepEqual(solid.map((p) => p.length), [600, 600, 300]);
});

test('Zitat: Leerraum, Groß-/Kleinschreibung und einfache Satzzeichen egal, Inhalt nicht', () => {
  assert.equal(normQuote('Not-Aus: „Drücken“,  jetzt.'), 'not aus drücken jetzt');
  assert.ok(quoteInExcerpt('bei störung den roten not aus taster am schaltschrank drücken', EXCERPT));
  assert.ok(quoteInExcerpt('Bei Störung den roten Not–Aus–Taster am\nSchaltschrank drücken!', EXCERPT));
  assert.ok(quoteInExcerpt('„Der Hydraulikdruck beträgt 120 bar“', EXCERPT));
  assert.ok(!quoteInExcerpt('Der Hydraulikdruck beträgt 150 bar', EXCERPT));
  assert.ok(!quoteInExcerpt('kurz', 'kurz'), 'unter 12 Zeichen');
  assert.ok(!quoteInExcerpt('', EXCERPT));
  assert.ok(!quoteInExcerpt('Der Hydraulikdruck ist egal beim Rüsten', EXCERPT));
});

test('Zahlen: streng gegen Auszug und Frage, nur einzelne Ziffern ohne Einheit frei', () => {
  const allowed = `${EXCERPT}\n${Q}`;
  assert.ok(numbersOk('Der Druck beträgt 120 bar.', allowed));
  assert.ok(numbersOk('Der Druck beträgt 120 bar, Toleranz ±5 bar.', allowed));
  assert.ok(!numbersOk('Der Druck beträgt 150 bar.', allowed));
  assert.ok(!numbersOk('Max. 5 bar zulässig.', 'Der Druck beträgt 120 bar.'), 'einzelne Ziffer MIT Einheit ist nicht frei');
  assert.ok(!numbersOk('Max. 3000 U/min und 3 U/min.', 'Max 3000 U/min'), 'einzelne Ziffer mit U/min');
  assert.ok(numbersOk('Es gibt 3 Schritte: 1. Haube, 2. Schalter, 3. Start.', 'Haube schließen'), 'Aufzählung ohne Einheit');
  assert.ok(!numbersOk('Es gibt 10 Schritte.', 'Haube schließen'));
  assert.ok(!numbersOk('Toleranz 0,5 mm.', 'Toleranz 0.4 mm'));
  assert.ok(numbersOk('Toleranz 0,5 mm.', 'Toleranz 0.5 mm'), 'Dezimalkomma = Punkt');
  assert.ok(numbersOk('Toleranz 0.50 mm.', 'Toleranz 0,5 mm'));
  assert.ok(!numbersOk('Wert 0,5.', 'Wert 5'), 'Dezimalzahl ist nie frei');
  assert.ok(numbersOk('Druck ١٢٠ bar.', allowed), 'arabisch-indische Ziffern');
  assert.ok(numbersOk('Druck ۱۲۰ bar.', allowed), 'erweitert arabisch-indisch');
  assert.ok(!numbersOk('Druck ١٥٠ bar.', allowed));
  assert.ok(!numbersOk('Druck ۱۵۰ bar.', allowed));
  assert.ok(numbersOk('Zahl aus der Frage: 77', 'Frage 77'));
  assert.deepEqual(unknownNumbers('120 bar und 999 mm', allowed), ['999']);
  for (const u of ['mbar', 'kPa', 'MPa', 'mm', 'cm', 'm', 'µm', 'kg', 'g', 'N', 'Nm', '°C', '%', 'min', 's', 'h', 'Hz', 'V', 'A', 'kW', 'W', 'l', 'ml', 'U/min', '1/min', 'rpm', 'bar', 'Pa']) {
    assert.ok(!numbersOk(`Wert 7 ${u}`, 'ohne Zahl'), `7 ${u}`);
    assert.ok(numbersOk(`Wert 7 ${u}`, `Wert 7 ${u}`), `7 ${u} erlaubt`);
  }
  assert.ok(!numbersOk('Wert 7°', 'ohne'));
  assert.ok(!numbersOk('Wert 7%', 'ohne'));
});

test('checkAnswer: alle Pfade', () => {
  const o = { excerptText: EXCERPT, question: Q };
  const good = { found: true, answer: 'Der Hydraulikdruck beträgt 120 bar.', quote: 'Der Hydraulikdruck beträgt 120 bar (Toleranz ±5 bar).', safety_unclear: false };
  assert.deepEqual(checkAnswer(good, o), { outcome: 'answered', answer: good.answer, quote: good.quote });
  assert.equal(checkAnswer({ ...good, found: false }, o).outcome, 'not_in_manual');
  assert.equal(checkAnswer({ ...good, found: 'ja' }, o).outcome, 'not_in_manual');
  assert.equal(checkAnswer(null, o).outcome, 'not_in_manual');
  assert.equal(checkAnswer(undefined, o).outcome, 'not_in_manual');
  assert.equal(checkAnswer({ ...good, quote: 'zu kurz' }, o).outcome, 'rejected_by_check');
  assert.equal(checkAnswer({ ...good, quote: 'Der Hydraulikdruck beträgt 180 bar im Normalbetrieb' }, o).outcome, 'rejected_by_check');
  assert.equal(checkAnswer({ ...good, answer: 'Der Hydraulikdruck beträgt 150 bar.' }, o).outcome, 'rejected_by_check');
  assert.equal(checkAnswer({ ...good, answer: 'a'.repeat(1501) }, o).outcome, 'rejected_by_check');
  assert.equal(checkAnswer({ ...good, answer: '  ' }, o).outcome, 'rejected_by_check');
  // sicherheitskritisch unklar: keine KI-Antwort zurück, auch wenn alles andere stimmt
  assert.deepEqual(checkAnswer({ ...good, safety_unclear: true }, o), { outcome: 'safety_unclear', answer: '', quote: '' });
  assert.deepEqual(checkAnswer({ found: false, safety_unclear: true }, o), { outcome: 'safety_unclear', answer: '', quote: '' });
  // Nicht-answered liefert nie Text
  for (const bad of [{ ...good, found: false }, { ...good, quote: 'x' }, { ...good, answer: '999 bar' }]) { const r = checkAnswer(bad, o); assert.equal(r.answer, ''); assert.equal(r.quote, ''); }
  // Zitat mit Abweichung bei Satzzeichen und Schreibung wird nicht verworfen
  assert.equal(checkAnswer({ ...good, quote: 'DER HYDRAULIKDRUCK BETRÄGT 120 BAR TOLERANZ ±5 BAR' }, o).outcome, 'answered');
});

const blocksOf = (r: ReturnType<typeof composeReply>) => r.blocks.map((b) => b.kind);
test('composeReply: Sperre, nicht freigegeben, nie ein Antwortblock', () => {
  for (const lang of LANGS.map((l) => l.code)) {
    const r = composeReply({ lang, qual: 'nicht_freigegeben', block: 'nicht_freigegeben', outcome: 'answered', answer: 'Mit 120 bar fahren', quote: 'Der Hydraulikdruck beträgt 120 bar', truncated: true });
    assert.equal(r.outcome, 'blocked');
    assert.deepEqual(r.blocks, [{ kind: 'warn', text: TEXTS[lang].blockedQual, tone: 'red' }], lang);
  }
  // egal was übergeben wird: bei nicht_freigegeben nie Answer/Quote/Footer
  const outcomes: Outcome[] = ['answered', 'not_in_manual', 'safety_unclear', 'rejected_by_check', 'unavailable', 'blocked', 'no_excerpt'];
  for (const outcome of outcomes) for (const block of [null, 'kein_auszug', 'nicht_freigegeben'] as const) {
    const r = composeReply({ lang: 'de', qual: 'nicht_freigegeben', block, outcome, answer: 'A', quote: 'Q Q Q Q Q Q Q Q Q Q Q', truncated: true });
    assert.equal(r.outcome, 'blocked');
    assert.deepEqual(blocksOf(r), ['warn']);
  }
  const locked = composeReply({ lang: 'de', qual: 'darf', block: 'gesperrt', outcome: 'answered', answer: 'A', quote: 'Q' });
  assert.deepEqual(locked, { outcome: 'blocked', blocks: [{ kind: 'warn', text: TEXTS.de.blockedLocked, tone: 'red' }] });
  const both = composeReply({ lang: 'en', qual: 'nicht_freigegeben', block: 'gesperrt', outcome: 'blocked' });
  assert.deepEqual(both.blocks.length, 1);
  assert.equal(composeReply({ lang: 'de', qual: 'darf', outcome: 'blocked' }).outcome, 'blocked');
});

test('composeReply: Hinweise, Antwort, Zitat, Fußzeile in der Reihenfolge', () => {
  const ans = { answer: 'Der Druck beträgt 120 bar.', quote: 'Der Hydraulikdruck beträgt 120 bar' };
  const ok = composeReply({ lang: 'de', qual: 'darf', outcome: 'answered', ...ans });
  assert.deepEqual(blocksOf(ok), ['answer', 'quote', 'footer']);
  assert.equal(ok.blocks[1].label, 'Quelle (Original)');
  const exp = composeReply({ lang: 'en', qual: 'bald_ablaufend', outcome: 'answered', truncated: true, ...ans });
  assert.deepEqual(blocksOf(exp), ['warn', 'note', 'answer', 'quote', 'footer']);
  assert.equal(exp.blocks[0].tone, 'yellow');
  assert.equal(exp.blocks[0].text, TEXTS.en.expiring);
  assert.equal(exp.blocks[1].text, TEXTS.en.truncated);
  const none = composeReply({ lang: 'de', qual: 'keine_vorgabe', outcome: 'answered', ...ans });
  assert.deepEqual([none.blocks[0].kind, none.blocks[0].tone, none.blocks[0].text], ['note', 'grey', 'Freigabe nicht prüfbar, Schichtleiter fragen.']);
  const unk = composeReply({ lang: 'de', qual: 'unbekannt', outcome: 'answered', ...ans });
  assert.deepEqual([unk.blocks[0].tone, unk.blocks[0].text], ['grey', 'Qualifikation nicht geprüft.']);
  // nicht beantwortet: nur fester Text, nie Antwort/Zitat – auch wenn welche übergeben werden
  for (const [outcome, key] of [['not_in_manual', 'notInManual'], ['safety_unclear', 'safetyUnclear'], ['rejected_by_check', 'rejected']] as const) {
    const r = composeReply({ lang: 'tr', qual: 'darf', outcome, ...ans });
    assert.equal(r.outcome, outcome);
    assert.deepEqual(r.blocks, [{ kind: 'warn', text: TEXTS.tr[key], tone: 'yellow' }]);
  }
  const un = composeReply({ lang: 'ar', qual: 'darf', outcome: 'unavailable', ...ans });
  assert.deepEqual(un, { outcome: 'unavailable', blocks: [{ kind: 'warn', text: TEXTS.ar.unavailable, tone: 'yellow' }] });
  const noEx = composeReply({ lang: 'de', qual: 'darf', block: 'kein_auszug', outcome: 'blocked' });
  assert.deepEqual(noEx, { outcome: 'no_excerpt', blocks: [{ kind: 'warn', text: TEXTS.de.noExcerpt, tone: 'yellow' }] });
  assert.equal(composeReply({ lang: 'xx', qual: 'darf', outcome: 'unavailable' }).blocks[0].text, TEXTS.de.unavailable, 'unbekannte Sprache = Deutsch');
  // Antwort ohne Text oder Zitat zählt nicht als beantwortet
  assert.equal(composeReply({ lang: 'de', qual: 'darf', outcome: 'answered', answer: '', quote: 'x' }).outcome, 'rejected_by_check');
  // abgeschnittener Auszug wird bei „nicht im Handbuch“ ebenfalls genannt
  assert.deepEqual(blocksOf(composeReply({ lang: 'de', qual: 'darf', outcome: 'not_in_manual', truncated: true })), ['note', 'warn']);
});

test('Bedienbausteine des Werker-Chats: alle Schlüssel in allen 10 Sprachen, nicht leer', async () => {
  const { UI_KEYS, UI_TEXTS, ui } = await import('./assetChatUiTexts.ts');
  assert.equal(UI_KEYS.length, 13);
  assert.deepEqual(Object.keys(UI_TEXTS).sort(), LANGS.map((l) => l.code).sort());
  for (const l of LANGS) for (const k of UI_KEYS) assert.ok((UI_TEXTS[l.code][k] ?? '').trim().length > 1, `${l.code}.${k}`);
  assert.equal(ui('de', 'noWorkerLogin'), 'Bitte zuerst mit PIN anmelden.');
  assert.match(ui('ar', 'inputHint'), /[؀-ۿ]/);
  assert.equal(ui('xx', 'cancel'), 'Abbrechen');
  // Hinweis „keine Namen“ in jeder Sprache vorhanden und je Sprache verschieden
  assert.equal(new Set(LANGS.map((l) => UI_TEXTS[l.code].inputHint)).size, 10);
});

test('Sicherheits-Glossar: alle Sprachen außer Deutsch, je Begriff genau eine Übersetzung, Zeile nur bei Zielsprache', () => {
  assert.deepEqual(Object.keys(SAFETY_GLOSSARY).sort(), LANGS.map((l) => l.code).filter((c) => c !== 'de').sort());
  for (const [code, g] of Object.entries(SAFETY_GLOSSARY)) { assert.equal(g.length, SAFETY_TERMS.length, code); assert.ok(g.every((x) => x.trim().length > 2), code); }
  assert.match(glossaryLine('tr'), /Not-Aus-Taster = acil durdurma düğmesi/);
  assert.match(glossaryLine('ar'), /Schichtleiter = مشرف الوردية/);
  assert.match(glossaryLine('tr'), /deutschen Begriff in Klammern/);
  assert.equal(glossaryLine('de'), '');
  assert.equal(glossaryLine('xx'), '');
  assert.equal(glossaryLine(undefined), '');
});

test('Fragetyp: Dauer/Menge/Grenzwert und Häufigkeit in allen Sprachen erkannt, andere Fragen nicht', () => {
  for (const q of ['Wie hoch ist der Druck?', 'Wie viele Minuten Wartung am Schichtende?', 'Wie lange dauert das Rüsten?', 'Welcher Wert gilt für die Drehzahl?', 'How many bolts?', 'Hidrolik basıncı kaç bar?', 'ما هو أقصى عدد لفات المغزل؟', 'كم عدد المسامير؟', 'Сколько болтов?', 'Quante viti?', '¿Cuántos tornillos?']) assert.equal(quantityKind(q), 'amount', q);
  for (const q of ['Wie oft muss ich schmieren?', 'How often to lubricate?', 'Ne sıklıkla yağlanmalı?', 'كم مرة أشحّم؟']) assert.equal(quantityKind(q), 'frequency', q);
  for (const q of ['Welches Öl wird verwendet?', 'Was mache ich bei einer Störung?', 'Darf ich Druckluft benutzen?', 'Kaçak var mı?', 'Hangi temizlik maddesi kullanılmalı?', 'ماذا أفعل عند حدوث عطل؟']) assert.equal(quantityKind(q), null, q);
});

test('Zitat enthält die gefragte Angabe: Ziffer, Zahlwort oder Einheit; Häufigkeitswörter nur bei „wie oft“', () => {
  assert.ok(quoteHasQuantity('Der Hydraulikdruck beträgt 120 bar.', 'amount'));
  assert.ok(quoteHasQuantity('Mit zwei Hüben abschmieren.', 'amount'));
  assert.ok(quoteHasQuantity('Alle acht Betriebsstunden schmieren.', 'amount'));
  assert.ok(quoteHasQuantity('Nach Stunden schmieren.', 'amount'));
  assert.ok(!quoteHasQuantity('Täglich am Schichtende die Späne entfernen.', 'amount'));
  assert.ok(quoteHasQuantity('Täglich am Schichtende die Späne entfernen.', 'frequency'));
  assert.ok(!quoteHasQuantity('Die Führungsbahnen regelmäßig nach Betriebsstunden schmieren.', 'amount'), 'Betriebsstunden ist kein Wert');
  assert.ok(!quoteHasQuantity('Schutzhaube schließen.', 'frequency'));
});

test('checkAnswer: Frage nach Zahl ohne Zahl im Zitat → „steht nichts im Handbuch“, nie eine Antwort', () => {
  const ex = 'Reinigung: Täglich am Schichtende die Späne mit dem Handfeger entfernen.\n\nDer Hydraulikdruck beträgt 120 bar.';
  const clean = { found: true, answer: 'Täglich die Späne entfernen.', quote: 'Täglich am Schichtende die Späne mit dem Handfeger entfernen.' };
  assert.equal(checkAnswer(clean, { excerptText: ex, question: 'Wie viele Minuten Wartung am Schichtende?' }).outcome, 'not_in_manual');
  assert.equal(checkAnswer(clean, { excerptText: ex, question: 'Vardiya sonunda kaç dakika bakım yapılır?' }).outcome, 'not_in_manual');
  assert.equal(checkAnswer(clean, { excerptText: ex, question: 'Wie oft reinigen?' }).outcome, 'answered');
  assert.equal(checkAnswer(clean, { excerptText: ex, question: 'Was ist zu reinigen?' }).outcome, 'answered');
  assert.equal(checkAnswer({ found: true, answer: '120 bar', quote: 'Der Hydraulikdruck beträgt 120 bar.' }, { excerptText: ex, question: 'Wie hoch ist der Druck?' }).outcome, 'answered');
});
