// Anlagen-KI (Phase D, 6b-2 / D8b): reine Regeln für Server und Oberfläche – ohne Browser- oder Server-Importe.
// Grundsätze: Die KI antwortet nur aus dem Handbuch-Auszug. Zitat und Zahlen jeder Antwort werden gegen den Auszug geprüft.
// Bei fehlender Freigabe oder gesperrter Anlage gibt es keinen KI-Aufruf, nur die feste, übersetzte Meldung.
// Alle festen Texte stehen hier in allen Sprachen – nie von der KI übersetzt.
import { redactPersonal } from './liveAiLogic.ts';

// ---------- Sprachen ----------
export interface AssetLang {
  code: string; nameDe: string; nameNative: string;
  /** Schreibrichtung von rechts nach links */
  rtl?: boolean;
  /** Prüfung durch den Inhaber vor dem Echtbetrieb (Deutsch, Englisch, Türkisch) */
  review?: 'owner';
  /** automatisch übersetzt – Prüfung durch Muttersprachler vor dem Echtbetrieb offen */
  unverified?: true;
}
export const LANGS: readonly AssetLang[] = [
  { code: 'de', nameDe: 'Deutsch', nameNative: 'Deutsch', review: 'owner' },
  { code: 'en', nameDe: 'Englisch', nameNative: 'English', review: 'owner' },
  { code: 'tr', nameDe: 'Türkisch', nameNative: 'Türkçe', review: 'owner' },
  { code: 'ru', nameDe: 'Russisch', nameNative: 'Русский', unverified: true },
  { code: 'pl', nameDe: 'Polnisch', nameNative: 'Polski', unverified: true },
  { code: 'ro', nameDe: 'Rumänisch', nameNative: 'Română', unverified: true },
  { code: 'ar', nameDe: 'Arabisch', nameNative: 'العربية', rtl: true, unverified: true },
  { code: 'uk', nameDe: 'Ukrainisch', nameNative: 'Українська', unverified: true },
  { code: 'it', nameDe: 'Italienisch', nameNative: 'Italiano', unverified: true },
  { code: 'es', nameDe: 'Spanisch', nameNative: 'Español', unverified: true },
];
export const DEFAULT_LANG = 'de';
export const isLang = (code: unknown): code is string => typeof code === 'string' && LANGS.some((l) => l.code === code);
export const langInfo = (code: unknown): AssetLang => LANGS.find((l) => l.code === code) ?? LANGS[0];
/** Hinweis für die Oberfläche bei Sprachen ohne Muttersprachler-Prüfung (Deutsch und Englisch genügen) */
export const UNVERIFIED_NOTE = {
  de: 'Automatisch übersetzt – Prüfung durch Muttersprachler vor Echtbetrieb offen.',
  en: 'Automatically translated – review by native speakers before live use is still pending.',
} as const;

// ---------- feste, übersetzte Bausteine ----------
export const TEXT_KEYS = ['blockedQual', 'blockedLocked', 'noExcerpt', 'notInManual', 'safetyUnclear', 'unavailable', 'rejected', 'expiring', 'noRequirement', 'unknownQual', 'truncated', 'footer', 'relogin', 'quoteLabel'] as const;
export type TextKey = (typeof TEXT_KEYS)[number];

export const TEXTS: Record<string, Record<TextKey, string>> = {
  de: {
    blockedQual: 'Keine Freigabe für diese Anlage (Schulung fehlt). Die Anlage darf nicht bedient werden. Schichtleiter sofort informieren.',
    blockedLocked: 'Diese Anlage ist gesperrt. Nicht benutzen! Schichtleiter oder Instandhaltung informieren.',
    noExcerpt: 'Kein Handbuch-Auszug hinterlegt, bitte Handbuch an der Anlage lesen oder Schichtleiter fragen.',
    notInManual: 'Dazu steht nichts im Handbuch. Schichtleiter oder Instandhaltung fragen.',
    safetyUnclear: 'Sicherheitskritisch und im Handbuch unklar. Nicht raten – Anlage nicht bedienen, Schichtleiter oder Instandhaltung fragen.',
    unavailable: 'KI nicht verfügbar. Bitte Handbuch an der Anlage lesen oder Schichtleiter fragen.',
    rejected: 'Die Antwort ließ sich nicht mit dem Handbuch bestätigen. Bitte Handbuch an der Anlage lesen oder Schichtleiter fragen.',
    expiring: 'Achtung: Die Freigabe für diese Anlage läuft bald ab (innerhalb von 30 Tagen). Bitte Schulung erneuern.',
    noRequirement: 'Freigabe nicht prüfbar, Schichtleiter fragen.',
    unknownQual: 'Qualifikation nicht geprüft.',
    truncated: 'Auszug gekürzt, Antwort kann unvollständig sein.',
    footer: 'KI kann sich irren. Vor dem Ausführen im Handbuch prüfen; bei Zweifel Schichtleiter.',
    relogin: 'Bitte neu anmelden.',
    quoteLabel: 'Quelle (Original)',
  },
  en: {
    blockedQual: 'You are not cleared for this machine (training missing). You must not operate it. Inform the shift supervisor immediately.',
    blockedLocked: 'This machine is locked. Do not use it! Inform the shift supervisor or maintenance.',
    noExcerpt: 'No manual excerpt on file. Please read the manual at the machine or ask the shift supervisor.',
    notInManual: 'The manual does not say anything about this. Ask the shift supervisor or maintenance.',
    safetyUnclear: 'Safety-critical and unclear in the manual. Do not guess – do not operate the machine, ask the shift supervisor or maintenance.',
    unavailable: 'AI not available. Please read the manual at the machine or ask the shift supervisor.',
    rejected: 'The answer could not be confirmed by the manual. Please read the manual at the machine or ask the shift supervisor.',
    expiring: 'Attention: your clearance for this machine expires soon (within 30 days). Please renew your training.',
    noRequirement: 'Clearance cannot be checked, ask the shift supervisor.',
    unknownQual: 'Qualification not checked.',
    truncated: 'Excerpt shortened, the answer may be incomplete.',
    footer: 'AI can be wrong. Check the manual before acting; if in doubt, ask the shift supervisor.',
    relogin: 'Please log in again.',
    quoteLabel: 'Source (original)',
  },
  tr: {
    blockedQual: 'Bu makine için yetkiniz yok (eğitim eksik). Makineyi kullanmanız yasaktır. Vardiya amirini hemen bilgilendirin.',
    blockedLocked: 'Bu makine kilitli. Kullanmayın! Vardiya amirini veya bakım ekibini bilgilendirin.',
    noExcerpt: 'Kılavuz özeti kayıtlı değil. Lütfen makinedeki kılavuzu okuyun veya vardiya amirine sorun.',
    notInManual: 'Kılavuzda bu konuda bir bilgi yok. Vardiya amirine veya bakım ekibine sorun.',
    safetyUnclear: 'Güvenlik açısından kritik ve kılavuzda belirsiz. Tahmin etmeyin – makineyi kullanmayın, vardiya amirine veya bakım ekibine sorun.',
    unavailable: 'Yapay zekâ kullanılamıyor. Lütfen makinedeki kılavuzu okuyun veya vardiya amirine sorun.',
    rejected: 'Cevap kılavuzla doğrulanamadı. Lütfen makinedeki kılavuzu okuyun veya vardiya amirine sorun.',
    expiring: 'Dikkat: Bu makine için yetkinizin süresi yakında doluyor (30 gün içinde). Lütfen eğitiminizi yenileyin.',
    noRequirement: 'Yetki kontrol edilemiyor, vardiya amirine sorun.',
    unknownQual: 'Yeterlilik kontrol edilmedi.',
    truncated: 'Özet kısaltıldı, cevap eksik olabilir.',
    footer: 'Yapay zekâ yanılabilir. Uygulamadan önce kılavuzdan kontrol edin; şüphe halinde vardiya amirine sorun.',
    relogin: 'Lütfen yeniden giriş yapın.',
    quoteLabel: 'Kaynak (orijinal)',
  },
  ru: {
    blockedQual: 'У вас нет допуска к этой установке (нет обучения). Работать на ней запрещено. Немедленно сообщите начальнику смены.',
    blockedLocked: 'Эта установка заблокирована. Не использовать! Сообщите начальнику смены или в службу технического обслуживания.',
    noExcerpt: 'Выдержка из руководства не загружена. Прочитайте руководство у установки или спросите начальника смены.',
    notInManual: 'В руководстве об этом ничего не сказано. Спросите начальника смены или службу технического обслуживания.',
    safetyUnclear: 'Важно для безопасности, но в руководстве неясно. Не угадывайте – не работайте на установке, спросите начальника смены или службу технического обслуживания.',
    unavailable: 'ИИ недоступен. Прочитайте руководство у установки или спросите начальника смены.',
    rejected: 'Ответ не удалось подтвердить руководством. Прочитайте руководство у установки или спросите начальника смены.',
    expiring: 'Внимание: ваш допуск к этой установке скоро истекает (в течение 30 дней). Пройдите обучение заново.',
    noRequirement: 'Допуск проверить нельзя, спросите начальника смены.',
    unknownQual: 'Квалификация не проверена.',
    truncated: 'Выдержка сокращена, ответ может быть неполным.',
    footer: 'ИИ может ошибаться. Перед выполнением проверьте по руководству; при сомнениях спросите начальника смены.',
    relogin: 'Войдите снова.',
    quoteLabel: 'Источник (оригинал)',
  },
  pl: {
    blockedQual: 'Brak uprawnień do tej maszyny (brak szkolenia). Obsługa jest zabroniona. Natychmiast poinformuj kierownika zmiany.',
    blockedLocked: 'Ta maszyna jest zablokowana. Nie używać! Poinformuj kierownika zmiany lub utrzymanie ruchu.',
    noExcerpt: 'Brak zapisanego fragmentu instrukcji. Przeczytaj instrukcję przy maszynie lub zapytaj kierownika zmiany.',
    notInManual: 'W instrukcji nie ma na ten temat informacji. Zapytaj kierownika zmiany lub utrzymanie ruchu.',
    safetyUnclear: 'Istotne dla bezpieczeństwa i niejasne w instrukcji. Nie zgaduj – nie obsługuj maszyny, zapytaj kierownika zmiany lub utrzymanie ruchu.',
    unavailable: 'AI niedostępne. Przeczytaj instrukcję przy maszynie lub zapytaj kierownika zmiany.',
    rejected: 'Odpowiedzi nie udało się potwierdzić w instrukcji. Przeczytaj instrukcję przy maszynie lub zapytaj kierownika zmiany.',
    expiring: 'Uwaga: Twoje uprawnienie do tej maszyny wkrótce wygasa (w ciągu 30 dni). Odnów szkolenie.',
    noRequirement: 'Nie można sprawdzić uprawnienia, zapytaj kierownika zmiany.',
    unknownQual: 'Kwalifikacje nie zostały sprawdzone.',
    truncated: 'Fragment skrócony, odpowiedź może być niepełna.',
    footer: 'AI może się mylić. Przed wykonaniem sprawdź w instrukcji; w razie wątpliwości zapytaj kierownika zmiany.',
    relogin: 'Zaloguj się ponownie.',
    quoteLabel: 'Źródło (oryginał)',
  },
  ro: {
    blockedQual: 'Nu aveți autorizare pentru această mașină (instruire lipsă). Operarea este interzisă. Informați imediat șeful de tură.',
    blockedLocked: 'Această mașină este blocată. Nu o folosiți! Informați șeful de tură sau mentenanța.',
    noExcerpt: 'Nu există un extras din manual. Citiți manualul de la mașină sau întrebați șeful de tură.',
    notInManual: 'Manualul nu spune nimic despre asta. Întrebați șeful de tură sau mentenanța.',
    safetyUnclear: 'Important pentru siguranță și neclar în manual. Nu ghiciți – nu operați mașina, întrebați șeful de tură sau mentenanța.',
    unavailable: 'IA indisponibilă. Citiți manualul de la mașină sau întrebați șeful de tură.',
    rejected: 'Răspunsul nu a putut fi confirmat de manual. Citiți manualul de la mașină sau întrebați șeful de tură.',
    expiring: 'Atenție: autorizarea dvs. pentru această mașină expiră în curând (în 30 de zile). Reînnoiți instruirea.',
    noRequirement: 'Autorizarea nu poate fi verificată, întrebați șeful de tură.',
    unknownQual: 'Calificarea nu a fost verificată.',
    truncated: 'Extras scurtat, răspunsul poate fi incomplet.',
    footer: 'IA poate greși. Verificați în manual înainte de execuție; în caz de dubiu întrebați șeful de tură.',
    relogin: 'Autentificați-vă din nou.',
    quoteLabel: 'Sursă (original)',
  },
  ar: {
    blockedQual: 'ليس لديك ترخيص لتشغيل هذه الآلة (التدريب ناقص). يُمنع تشغيلها. أبلغ مشرف الوردية فورًا.',
    blockedLocked: 'هذه الآلة مقفلة. لا تستخدمها! أبلغ مشرف الوردية أو قسم الصيانة.',
    noExcerpt: 'لا يوجد مقتطف من الدليل. اقرأ الدليل عند الآلة أو اسأل مشرف الوردية.',
    notInManual: 'لا يوجد في الدليل شيء عن ذلك. اسأل مشرف الوردية أو قسم الصيانة.',
    safetyUnclear: 'أمر حرج للسلامة وغير واضح في الدليل. لا تخمّن – لا تشغّل الآلة، واسأل مشرف الوردية أو قسم الصيانة.',
    unavailable: 'الذكاء الاصطناعي غير متاح. اقرأ الدليل عند الآلة أو اسأل مشرف الوردية.',
    rejected: 'تعذّر تأكيد الإجابة من الدليل. اقرأ الدليل عند الآلة أو اسأل مشرف الوردية.',
    expiring: 'تنبيه: ترخيصك لهذه الآلة سينتهي قريبًا (خلال 30 يومًا). يرجى تجديد التدريب.',
    noRequirement: 'تعذّر التحقق من الترخيص، اسأل مشرف الوردية.',
    unknownQual: 'لم يتم التحقق من المؤهلات.',
    truncated: 'تم اختصار المقتطف وقد تكون الإجابة ناقصة.',
    footer: 'قد يخطئ الذكاء الاصطناعي. تحقق من الدليل قبل التنفيذ؛ وعند الشك اسأل مشرف الوردية.',
    relogin: 'يرجى تسجيل الدخول من جديد.',
    quoteLabel: 'المصدر (الأصل)',
  },
  uk: {
    blockedQual: 'У вас немає допуску до цієї установки (немає навчання). Працювати на ній заборонено. Негайно повідомте начальника зміни.',
    blockedLocked: 'Ця установка заблокована. Не використовувати! Повідомте начальника зміни або службу технічного обслуговування.',
    noExcerpt: 'Витяг з посібника не завантажено. Прочитайте посібник біля установки або запитайте начальника зміни.',
    notInManual: 'У посібнику про це нічого не сказано. Запитайте начальника зміни або службу технічного обслуговування.',
    safetyUnclear: 'Важливо для безпеки, але в посібнику неясно. Не вгадуйте – не працюйте на установці, запитайте начальника зміни або службу технічного обслуговування.',
    unavailable: 'ШІ недоступний. Прочитайте посібник біля установки або запитайте начальника зміни.',
    rejected: 'Відповідь не вдалося підтвердити посібником. Прочитайте посібник біля установки або запитайте начальника зміни.',
    expiring: 'Увага: ваш допуск до цієї установки скоро спливає (протягом 30 днів). Пройдіть навчання повторно.',
    noRequirement: 'Допуск перевірити неможливо, запитайте начальника зміни.',
    unknownQual: 'Кваліфікацію не перевірено.',
    truncated: 'Витяг скорочено, відповідь може бути неповною.',
    footer: 'ШІ може помилятися. Перед виконанням перевірте за посібником; у разі сумнівів запитайте начальника зміни.',
    relogin: 'Увійдіть знову.',
    quoteLabel: 'Джерело (оригінал)',
  },
  it: {
    blockedQual: 'Non sei abilitato a questa macchina (formazione mancante). Non puoi utilizzarla. Informa subito il capoturno.',
    blockedLocked: 'Questa macchina è bloccata. Non utilizzarla! Informa il capoturno o la manutenzione.',
    noExcerpt: 'Nessun estratto del manuale disponibile. Leggi il manuale presso la macchina o chiedi al capoturno.',
    notInManual: 'Il manuale non dice nulla in merito. Chiedi al capoturno o alla manutenzione.',
    safetyUnclear: 'Rilevante per la sicurezza e poco chiaro nel manuale. Non tirare a indovinare – non utilizzare la macchina, chiedi al capoturno o alla manutenzione.',
    unavailable: 'IA non disponibile. Leggi il manuale presso la macchina o chiedi al capoturno.',
    rejected: 'La risposta non ha potuto essere confermata dal manuale. Leggi il manuale presso la macchina o chiedi al capoturno.',
    expiring: 'Attenzione: la tua abilitazione per questa macchina scade a breve (entro 30 giorni). Rinnova la formazione.',
    noRequirement: 'Abilitazione non verificabile, chiedi al capoturno.',
    unknownQual: 'Qualifica non verificata.',
    truncated: 'Estratto abbreviato, la risposta potrebbe essere incompleta.',
    footer: "L'IA può sbagliare. Prima di eseguire controlla nel manuale; in caso di dubbio chiedi al capoturno.",
    relogin: 'Accedi di nuovo.',
    quoteLabel: 'Fonte (originale)',
  },
  es: {
    blockedQual: 'No tienes autorización para esta máquina (falta formación). No puedes manejarla. Informa de inmediato al jefe de turno.',
    blockedLocked: 'Esta máquina está bloqueada. ¡No la uses! Informa al jefe de turno o a mantenimiento.',
    noExcerpt: 'No hay extracto del manual. Lee el manual junto a la máquina o pregunta al jefe de turno.',
    notInManual: 'El manual no dice nada sobre esto. Pregunta al jefe de turno o a mantenimiento.',
    safetyUnclear: 'Crítico para la seguridad y poco claro en el manual. No adivines – no manejes la máquina, pregunta al jefe de turno o a mantenimiento.',
    unavailable: 'IA no disponible. Lee el manual junto a la máquina o pregunta al jefe de turno.',
    rejected: 'La respuesta no pudo confirmarse con el manual. Lee el manual junto a la máquina o pregunta al jefe de turno.',
    expiring: 'Atención: tu autorización para esta máquina caduca pronto (en 30 días). Renueva la formación.',
    noRequirement: 'No se puede comprobar la autorización, pregunta al jefe de turno.',
    unknownQual: 'Cualificación no comprobada.',
    truncated: 'Extracto acortado, la respuesta puede estar incompleta.',
    footer: 'La IA puede equivocarse. Comprueba en el manual antes de actuar; en caso de duda, pregunta al jefe de turno.',
    relogin: 'Inicia sesión de nuevo.',
    quoteLabel: 'Fuente (original)',
  },
};
export const t = (lang: string, key: TextKey): string => (TEXTS[isLang(lang) ? lang : DEFAULT_LANG] ?? TEXTS[DEFAULT_LANG])[key];

// ---------- Typen ----------
export type Qual = 'darf' | 'bald_ablaufend' | 'nicht_freigegeben' | 'keine_vorgabe' | 'unbekannt';
export type Block = 'gesperrt' | 'nicht_freigegeben' | 'kein_auszug' | null;
export type Outcome = 'answered' | 'not_in_manual' | 'safety_unclear' | 'rejected_by_check' | 'unavailable' | 'blocked' | 'no_excerpt';
export interface GuideStep { title: string; hint?: string; level?: string }
export interface Guide { title: string; article?: string; psa?: string[]; tools?: string[]; steps?: GuideStep[] }

// ---------- Frage ----------
export const QUESTION_MAX = 500;
/** Frage bereinigen: Steuerzeichen und Leerraum, E-Mail-Adressen und Telefonnummern raus (derselbe Filter wie Live und Import) */
export const cleanQuestion = (raw: unknown): string =>
  typeof raw !== 'string' ? '' : redactPersonal(raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, QUESTION_MAX).trim();

// ---------- Auszug für das Modell ----------
export const EXCERPT_MAX_CHARS = 8000;
export const SAFETY_MAX_CHARS = 2000;
export const SECTION_MAX_CHARS = 600;

/** Text in Abschnitte teilen: an Leerzeilen, zu lange an Zeilen, zu lange Zeilen an Leerzeichen (je höchstens 600 Zeichen) */
export function splitSections(text: string, max = SECTION_MAX_CHARS): string[] {
  const out: string[] = [];
  const push = (s: string) => { const v = s.trim(); if (v) out.push(v); };
  for (const para of text.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    if (para.trim().length <= max) { push(para); continue; }
    let cur = '';
    for (const line of para.split('\n')) {
      let l = line;
      while (l.length > max) {
        let cut = l.lastIndexOf(' ', max);
        if (cut < max / 2) cut = max;
        if (cur) { push(cur); cur = ''; }
        push(l.slice(0, cut)); l = l.slice(cut);
      }
      if (cur && cur.length + 1 + l.length > max) { push(cur); cur = ''; }
      cur = cur ? `${cur}\n${l}` : l;
    }
    push(cur);
  }
  return out;
}

const stems = (question: string): string[] => [...new Set((question.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).map((w) => (w.length >= 5 ? w.slice(0, 5) : w)))];

export interface BuiltExcerpt { text: string; truncated: boolean; kept: number; total: number }
/** Sicherheitsblock der Bildanleitungen (Schutzausrüstung, Werkzeuge, Schritte „Achtung“ und „Gefahr“), höchstens 2000 Zeichen */
function safetyBlock(guides: readonly Guide[]): { text: string; cut: boolean } {
  const lines: string[] = [];
  for (const g of guides) {
    const head = `SICHERHEIT – Anleitung „${g.title}“`;
    const body: string[] = [];
    if (g.psa?.length) body.push(`Schutzausrüstung: ${g.psa.join(', ')}`);
    if (g.tools?.length) body.push(`Werkzeuge: ${g.tools.join(', ')}`);
    for (const s of g.steps ?? []) {
      const lvl = String(s.level ?? '').toLowerCase();
      if (lvl === 'gefahr' || lvl === 'achtung') body.push(`[${lvl.toUpperCase()}] ${s.title}${s.hint ? `: ${s.hint}` : ''}`);
    }
    if (body.length) lines.push(head, ...body);
  }
  let text = '', cut = false;
  for (const l of lines) {
    if ((text ? text.length + 1 : 0) + l.length > SAFETY_MAX_CHARS) { cut = true; break; }
    text += (text ? '\n' : '') + l;
  }
  return { text, cut };
}

/** Handbuch-Auszug und Anleitungen auf das Budget des Modells bringen. Sicherheitsblock zuerst, danach die zur Frage passendsten Abschnitte in Originalreihenfolge. */
export function buildExcerpt(o: { excerpt?: string | { text?: string } | null; guides?: readonly Guide[]; question?: string; maxChars?: number }): BuiltExcerpt {
  const max = o.maxChars ?? EXCERPT_MAX_CHARS;
  const guides = o.guides ?? [];
  const manual = typeof o.excerpt === 'string' ? o.excerpt : o.excerpt?.text ?? '';
  const sec = safetyBlock(guides);
  const secText = sec.text.slice(0, max);
  const sections = splitSections(manual);
  // übrige Schritte der Bildanleitungen sind ebenfalls antwortfähig (ohne Achtung/Gefahr, die stehen schon im Sicherheitsblock)
  for (const g of guides) {
    const lines = (g.steps ?? []).filter((s) => !['gefahr', 'achtung'].includes(String(s.level ?? '').toLowerCase())).map((s, i) => `${i + 1}. ${s.title}${s.hint ? ` – ${s.hint}` : ''}`);
    if (lines.length) sections.push(...splitSections(`Anleitung „${g.title}“${g.article ? ` (Artikel ${g.article})` : ''}\n${lines.join('\n')}`));
  }
  let budget = max - secText.length - (secText ? 2 : 0);
  const words = stems(o.question ?? '');
  const scored = sections.map((s, i) => { const low = s.toLowerCase(); return { s, i, score: words.filter((w) => low.includes(w)).length }; });
  const order = [...scored].sort((a, b) => b.score - a.score || a.i - b.i);
  const keep = new Set<number>();
  for (const c of order) {
    const need = c.s.length + (keep.size ? 2 : 0);
    if (need <= budget) { keep.add(c.i); budget -= need; }
    else if (!c.score) break;   // ohne Treffer: zusammenhängender Anfang, keine Lücken füllen
  }
  const body = scored.filter((c) => keep.has(c.i)).map((c) => c.s);
  return { text: [secText, ...body].filter(Boolean).join('\n\n'), truncated: sec.cut || secText.length < sec.text.length || keep.size < sections.length, kept: keep.size, total: sections.length };
}

// ---------- Sicherheits-Glossar (D8-Härtung) ----------
/** Kritische Fachbegriffe mit fester Übersetzung je Zielsprache (Reihenfolge = SAFETY_TERMS). Das Modell setzt sie unverändert ein und hängt den deutschen Begriff in Klammern an. */
export const SAFETY_TERMS = ['Not-Aus-Taster', 'Schichtleiter', 'Instandhaltung', 'Schutzausrüstung', 'Gefahr', 'Anlage gesperrt'] as const;
export const SAFETY_GLOSSARY: Record<string, readonly string[]> = {
  en: ['emergency stop button', 'shift supervisor', 'maintenance', 'protective equipment', 'danger', 'machine locked out'],
  tr: ['acil durdurma düğmesi', 'vardiya amiri', 'bakım departmanı', 'koruyucu donanım', 'tehlike', 'makine kilitli'],
  ru: ['кнопка аварийной остановки', 'начальник смены', 'служба технического обслуживания', 'средства защиты', 'опасность', 'машина заблокирована'],
  pl: ['przycisk zatrzymania awaryjnego', 'kierownik zmiany', 'dział utrzymania ruchu', 'środki ochrony', 'niebezpieczeństwo', 'maszyna zablokowana'],
  ro: ['butonul de oprire de urgență', 'șef de tură', 'echipa de mentenanță', 'echipament de protecție', 'pericol', 'mașină blocată'],
  ar: ['زر الإيقاف الطارئ', 'مشرف الوردية', 'قسم الصيانة', 'معدات الوقاية', 'خطر', 'الآلة مقفلة'],
  uk: ['кнопка аварійної зупинки', 'керівник зміни', 'служба технічного обслуговування', 'засоби захисту', 'небезпека', 'машину заблоковано'],
  it: ['pulsante di arresto di emergenza', 'capoturno', 'manutenzione', 'dispositivi di protezione', 'pericolo', 'macchina bloccata'],
  es: ['pulsador de parada de emergencia', 'jefe de turno', 'mantenimiento', 'equipo de protección', 'peligro', 'máquina bloqueada'],
};
/** Zeile für den Prompt: leer bei Deutsch und unbekannter Sprache */
export const glossaryLine = (code: unknown): string => {
  const g = typeof code === 'string' ? SAFETY_GLOSSARY[code] : undefined;
  if (!g) return '';
  return `Feste Übersetzungen für Sicherheitsbegriffe (genau so verwenden, in "answer" den deutschen Begriff in Klammern dahinter setzen): ${SAFETY_TERMS.map((t, i) => `${t} = ${g[i]}`).join('; ')}.`;
};

// ---------- Fragetyp: Dauer/Menge/Grenzwert (D8-Härtung) ----------
export type QuantityKind = 'amount' | 'frequency' | null;
const B = (re: string) => new RegExp(`(?<![\\p{L}])(?:${re})(?![\\p{L}])`, 'iu');
const ASKS_FREQUENCY = B('wie oft|wie häufig|how often|ne sıklıkla|ne sıklıkta|كم مرة|как часто|jak często|cât de des|як часто|con che frequenza|ogni quanto|con qué frecuencia|cada cuánto');
const ASKS_AMOUNT = B('wie\\s*viel(?:e|en)?|wieviel(?:e|en)?|wie lange|wie hoch|wie gro(?:ß|ss)|wie schwer|wie schnell|wie stark|welche[rnms]?\\s+(?:wert|druck|drehzahl|temperatur|dauer|menge|anzahl|grenzwert|abstand|zeit|frist|toleranz|geschwindigkeit)|how (?:many|much|long|high|big|fast)|what (?:value|pressure|speed|temperature|limit)|kaç|ne kadar|hangi (?:değer|basınç|hız|sıcaklık)|كم|ما (?:هو|هي) (?:أقصى|الحد|القيمة|عدد|مقدار|مدة)|сколько|как долго|jak długo|ile razy|ile minut|ile godzin|câte|câți|cât timp|скільки|quant[oiae]|quanto tempo|cu[aá]nt[oa]s?');
/** Fragt der Werker ausdrücklich nach einer Zahl (Dauer, Anzahl, Grenzwert) oder nach der Häufigkeit? */
export const quantityKind = (question: string): QuantityKind => (ASKS_FREQUENCY.test(question) ? 'frequency' : ASKS_AMOUNT.test(question) ? 'amount' : null);
const HAS_NUMBER = /[\d٠-٩۰-۹]|(?<![\p{L}])(?:eins|einmal|zweimal|dreimal|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|hundert|tausend|halb)(?![\p{L}])/iu;
const HAS_UNIT = /(?<![\p{L}])(?:sekunden?|minuten?|stunden?|tage?n?|wochen?|monate?n?|jahre?n?|bar|mbar|mm|cm|kg|nm|u\/min|rpm|grad)(?![\p{L}])/iu;
const HAS_FREQUENCY = /(?<![\p{L}])(?:täglich|wöchentlich|monatlich|jährlich|stündlich|schichtende|schichtbeginn|jede[rnms]?\s+(?:schicht|tag|woche|monat|stunde)|(?:vor|nach|bei)\s+jede[mr])(?![\p{L}])/iu;
/** Enthält das deutsche Zitat eine Zahl oder Einheit (bei „wie oft“ auch Häufigkeitswörter)? Sonst fehlt die gefragte Angabe. */
export const quoteHasQuantity = (quote: string, kind: Exclude<QuantityKind, null>): boolean =>
  HAS_NUMBER.test(quote) || HAS_UNIT.test(quote) || (kind === 'frequency' && HAS_FREQUENCY.test(quote));

// ---------- Prüfung der Antwort ----------
/** Vergleichsform eines Zitats: klein, ohne Leerraum-Unterschiede, ohne einfache Satzzeichen, Anführungszeichen und Bindestriche */
export const normQuote = (s: string): string => s.normalize('NFKC').toLowerCase()
  .replace(/[.,;:!?"'`´„“”‚‘’«»‹›()\[\]­\-‐‑‒–—―−]/g, ' ').replace(/\s+/g, ' ').trim();
export const QUOTE_MIN = 12;
export const quoteInExcerpt = (quote: string, excerptText: string): boolean => {
  const q = normQuote(quote);
  return q.length >= QUOTE_MIN && normQuote(excerptText).includes(q);
};

const ARABIC_INDIC = /[٠-٩]/g, EXT_ARABIC_INDIC = /[۰-۹]/g;
const westernDigits = (s: string) => s.replace(ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x660)).replace(EXT_ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/٫/g, '.').replace(/٬/g, '');
const canonNumber = (raw: string): string => {
  const n = raw.replace(',', '.');
  return n.includes('.') ? n.replace(/0+$/, '').replace(/\.$/, '') : n.replace(/^0+(?=\d)/, '');
};
/** Einheit direkt hinter der Zahl */
const UNIT_AFTER = /^\s{0,2}(?:U\/min|1\/min|\/min|rpm|mbar|bar|Bar|kPa|MPa|Pa|mm|cm|µm|μm|kg|Nm|°C|°|%|min|Hz|kW|ml|m|g|N|s|h|V|A|W|l)(?![\p{L}\p{N}])/u;

/** Zahlen der Antwort, die weder im Auszug noch in der Frage stehen. Ausgenommen: ganze Zahlen 0–9 ohne Einheit (Aufzählung). */
export function unknownNumbers(answer: string, allowedText: string): string[] {
  const a = westernDigits(answer), allowed = new Set((westernDigits(allowedText).match(/\d+(?:[.,]\d+)?/g) ?? []).map(canonNumber));
  const out: string[] = [];
  for (const m of a.matchAll(/\d+(?:[.,]\d+)?/g)) {
    const raw = m[0];
    if (/^\d$/.test(raw) && !UNIT_AFTER.test(a.slice(m.index! + raw.length))) continue;
    if (!allowed.has(canonNumber(raw))) out.push(raw);
  }
  return out;
}
export const numbersOk = (answer: string, allowedText: string): boolean => unknownNumbers(answer, allowedText).length === 0;

export const ANSWER_MAX = 1500;
export interface ParsedAnswer { found?: unknown; answer?: unknown; quote?: unknown; safety_unclear?: unknown }
export interface Checked { outcome: 'answered' | 'not_in_manual' | 'safety_unclear' | 'rejected_by_check'; answer: string; quote: string }
/** Antwort des Modells prüfen. Nur „answered“ liefert Text; in allen anderen Fällen erscheint später nur der feste Text. */
export function checkAnswer(parsed: ParsedAnswer | null | undefined, o: { excerptText: string; question: string }): Checked {
  const none = (outcome: Checked['outcome']): Checked => ({ outcome, answer: '', quote: '' });
  const p = parsed ?? {};
  // sicherheitskritisch Unklares hat Vorrang – dann wird die KI-Antwort nie gezeigt
  if (p.safety_unclear === true) return none('safety_unclear');
  if (p.found !== true) return none('not_in_manual');
  const answer = typeof p.answer === 'string' ? p.answer.trim() : '', quote = typeof p.quote === 'string' ? p.quote.trim() : '';
  if (!answer || answer.length > ANSWER_MAX) return none('rejected_by_check');
  if (!quoteInExcerpt(quote, o.excerptText)) return none('rejected_by_check');
  // Frage nach Dauer, Anzahl oder Grenzwert: das Zitat muss auch eine Zahl oder Einheit enthalten, sonst fehlt die Angabe (fester Rückfall „steht nichts im Handbuch“)
  const kind = quantityKind(o.question);
  if (kind && !quoteHasQuantity(quote, kind)) return none('not_in_manual');
  if (!numbersOk(answer, `${o.excerptText}\n${o.question}`)) return none('rejected_by_check');
  return { outcome: 'answered', answer, quote };
}

// ---------- Antwort für die Oberfläche ----------
export interface ReplyBlock { kind: 'warn' | 'note' | 'answer' | 'quote' | 'footer'; text: string; tone?: 'red' | 'yellow' | 'grey'; label?: string }
export interface Reply { outcome: Outcome; blocks: ReplyBlock[] }
/** Baut die Anzeige. Blockierende Zustände (nicht freigegeben, gesperrt) liefern nie Antwort, Zitat oder Fußzeile – egal, was sonst übergeben wird. */
export function composeReply(o: { lang: string; qual: Qual | string; block?: Block; outcome: Outcome; answer?: string; quote?: string; truncated?: boolean }): Reply {
  const lang = isLang(o.lang) ? o.lang : DEFAULT_LANG;
  const warn = (key: TextKey, tone: ReplyBlock['tone']): ReplyBlock => ({ kind: 'warn', text: t(lang, key), tone });
  if (o.block === 'gesperrt') return { outcome: 'blocked', blocks: [warn('blockedLocked', 'red')] };
  if (o.block === 'nicht_freigegeben' || o.qual === 'nicht_freigegeben') return { outcome: 'blocked', blocks: [warn('blockedQual', 'red')] };
  if (o.outcome === 'blocked' && o.block !== 'kein_auszug') return { outcome: 'blocked', blocks: [warn('blockedQual', 'red')] };
  const blocks: ReplyBlock[] = [];
  if (o.qual === 'bald_ablaufend') blocks.push(warn('expiring', 'yellow'));
  else if (o.qual === 'keine_vorgabe') blocks.push({ kind: 'note', text: t(lang, 'noRequirement'), tone: 'grey' });
  else if (o.qual === 'unbekannt') blocks.push({ kind: 'note', text: t(lang, 'unknownQual'), tone: 'grey' });
  if (o.block === 'kein_auszug' || o.outcome === 'no_excerpt') return { outcome: 'no_excerpt', blocks: [...blocks, warn('noExcerpt', 'yellow')] };
  if (o.outcome === 'unavailable') return { outcome: 'unavailable', blocks: [...blocks, warn('unavailable', 'yellow')] };
  if (o.truncated) blocks.push({ kind: 'note', text: t(lang, 'truncated'), tone: 'yellow' });
  if (o.outcome === 'answered' && o.answer && o.quote) {
    blocks.push({ kind: 'answer', text: o.answer }, { kind: 'quote', text: o.quote, label: t(lang, 'quoteLabel') }, { kind: 'footer', text: t(lang, 'footer') });
    return { outcome: 'answered', blocks };
  }
  const outcome: Outcome = o.outcome === 'not_in_manual' || o.outcome === 'safety_unclear' ? o.outcome : 'rejected_by_check';
  blocks.push(warn(outcome === 'not_in_manual' ? 'notInManual' : outcome === 'safety_unclear' ? 'safetyUnclear' : 'rejected', 'yellow'));
  return { outcome, blocks };
}
