/*
 * releafapp.pl: jeden Cloudflare Worker podaje stronę (pliki z folderu strona/) i obsługuje zapisy na zamknięte testy.
 *
 *   wszystko poza /api/   pliki strony (env.ASSETS) z nagłówkami bezpieczeństwa; www.releafapp.pl przekierowuje na releafapp.pl
 *   POST /api/zapisy      formularz ze strony (JSON). Zapisuje wiersz jako niepotwierdzony i wysyła e-mail z linkiem.
 *   GET  /api/potwierdz   strona z jednym przyciskiem; dopiero POST potwierdza zapis
 *   GET  /api/wypisz      strona z jednym przyciskiem; dopiero POST usuwa zapis
 *   cron raz na dobę      usuwa zapisy niepotwierdzone po 14 dniach i wszystkie po 12 miesiącach
 *
 * Zasady:
 *  • Zbieramy tylko: przedział wieku, e-mail, czyj to e-mail, rodzaj telefonu, wersję zgody. Nic więcej nie przyjmujemy.
 *  • Poniżej 13 lat i od 20 lat serwer odrzuca zapis, nawet gdyby ktoś ominął formularz.
 *  • 13–15 lat: wyłącznie adres opiekuna (art. 8 RODO). Sprawdza to też baza (CHECK w schema.sql).
 *  • Zapis liczy się po kliknięciu linku z e-maila (double opt-in). Link otwiera stronę z przyciskiem, bo skanery
 *    poczty same otwierają linki i potwierdzałyby zapis za człowieka.
 *  • W bazie jest tylko odcisk tokenu (SHA-256) i odcisk adresu IP z sekretem (HMAC, jedna doba).
 *  • Odpowiedź nie zdradza, czy dany adres jest już na liście.
 * Teksty e-maili i zgody musi przeczytać prawnik, zanim strona zacznie zbierać prawdziwe adresy.
 */

const CZYJ_EMAIL = { '13-15': 'opiekuna', '16-17': 'wlasny', '18-19': 'wlasny' };   // jedyne przyjmowane przedziały wieku
const TELEFONY = ['iphone', 'android'];
const ZGODA_WERSJA = 'zapisy-0.1';        // ta sama co ZAPISY.zgodaWersja w strona/js/strona.js
const WAZNOSC_LINKU = 14 * 86400;         // tyle czeka zapis bez potwierdzenia
const TRZYMAMY = 365 * 86400;             // najdłużej tyle trzymamy zapis
const PROB_NA_GODZINE = 5;                // z jednego adresu IP
const PRZERWA_MAILI = 600;                // nie wysyłamy drugiego e-maila na ten sam adres częściej niż co 10 minut
const TOKEN = /^[A-Za-z0-9_-]{40,50}$/;

export default {
  fetch(zadanie, env) { return wejscie(zadanie, env); },
  scheduled(zdarzenie, env, ctx) { ctx.waitUntil(sprzataj(env)); }
};

/* Nagłówki plików strony. Strona ma dwa krótkie skrypty i style wpisane w HTML, stąd 'unsafe-inline';
   niczego nie ładuje z innych serwerów, więc wszystko poza 'self' jest zablokowane. */
const NAGLOWKI_STRONY = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'strict-transport-security': 'max-age=31536000'
};

export async function wejscie(zadanie, env, opcje) {
  const adres = new URL(zadanie.url);
  /* jeden adres strony: formularz przyjmuje zapisy tylko z env.STRONA, więc www musi tam odsyłać */
  if (adres.origin !== env.STRONA && adres.hostname === 'www.' + new URL(env.STRONA).hostname) {
    return Response.redirect(env.STRONA + adres.pathname + adres.search, 301);
  }
  if (adres.pathname.startsWith('/api/')) return obsluz(zadanie, env, opcje);
  const plik = await env.ASSETS.fetch(zadanie);
  const odp = new Response(plik.body, plik);
  for (const n in NAGLOWKI_STRONY) odp.headers.set(n, NAGLOWKI_STRONY[n]);
  return odp;
}

/* opcje.teraz i opcje.wyslij są tylko dla testów (test/zapisy.test.mjs) */
export async function obsluz(zadanie, env, opcje = {}) {
  const adres = new URL(zadanie.url);
  const teraz = opcje.teraz ?? Math.floor(Date.now() / 1000);
  const wyslij = opcje.wyslij ?? wyslijEmail;
  const m = zadanie.method;
  try {
    if (adres.pathname === '/api/zapisy' && m === 'POST') return await zapisz(zadanie, env, teraz, wyslij);
    if (adres.pathname === '/api/potwierdz' && m === 'GET') return stronaZPrzyciskiem(adres, 'potwierdz');
    if (adres.pathname === '/api/potwierdz' && m === 'POST') return await potwierdz(zadanie, env, teraz);
    if (adres.pathname === '/api/wypisz' && m === 'GET') return stronaZPrzyciskiem(adres, 'wypisz');
    if (adres.pathname === '/api/wypisz' && m === 'POST') return await wypisz(zadanie, env);
    return json({ blad: 'nie-ma' }, 404);
  } catch (e) {
    console.error('zapisy:', e && e.message);   // bez treści żądania: w logach nie ma adresów e-mail
    return json({ blad: 'serwer' }, 500);
  }
}

/* ================================================================
   POST /api/zapisy
   ================================================================ */
async function zapisz(zadanie, env, teraz, wyslij) {
  if (zadanie.headers.get('Origin') !== env.STRONA) return json({ blad: 'origin' }, 403);
  /* bez wpisanego administratora danych nie zbieramy niczego: e-mail musi mówić, kto odpowiada za dane */
  if (!env.ADMINISTRATOR || env.ADMINISTRATOR.indexOf('DO-UZUPELNIENIA') === 0) return json({ blad: 'nie-gotowe' }, 503);

  const tekst = await zadanie.text();
  if (tekst.length > 2000) return json({ blad: 'za-duze' }, 413);
  let d;
  try { d = JSON.parse(tekst); } catch (e) { return json({ blad: 'format' }, 400); }
  if (!d || typeof d !== 'object') return json({ blad: 'format' }, 400);

  /* pułapka na boty: pole, którego człowiek nie widzi. Odpowiadamy jak przy udanym zapisie i niczego nie robimy. */
  if (d.strona) return json({ ok: true });

  const wiek = String(d.wiek ?? '');
  const email = String(d.email ?? '').trim().toLowerCase();
  if (!(wiek in CZYJ_EMAIL)) return json({ blad: 'wiek' }, 400);
  if (d.czyj_email !== CZYJ_EMAIL[wiek]) return json({ blad: 'czyj-email' }, 400);
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ blad: 'email' }, 400);
  if (!TELEFONY.includes(d.telefon)) return json({ blad: 'telefon' }, 400);
  if (d.zgoda_wersja !== ZGODA_WERSJA) return json({ blad: 'zgoda' }, 400);

  /* limit prób z jednego adresu IP */
  const ip = await hmac(env.SOL, zadanie.headers.get('CF-Connecting-IP') || 'brak');
  const proby = await env.DB.prepare('SELECT COUNT(*) AS n FROM proby WHERE ip_hash = ? AND kiedy > ?').bind(ip, teraz - 3600).first();
  if (proby.n >= PROB_NA_GODZINE) return json({ blad: 'za-czesto' }, 429);
  await env.DB.prepare('INSERT INTO proby (ip_hash, kiedy) VALUES (?, ?)').bind(ip, teraz).run();

  const jest = await env.DB.prepare('SELECT id, potwierdzono, ostatni_mail FROM zapisy WHERE email = ?').bind(email).first();
  /* adres już potwierdzony albo e-mail wysłany przed chwilą: ta sama odpowiedź, żadnego nowego e-maila */
  if (jest && (jest.potwierdzono || (jest.ostatni_mail && teraz - jest.ostatni_mail < PRZERWA_MAILI))) return json({ ok: true });

  const token = nowyToken();
  const hash = await sha256(token);
  if (jest) {
    await env.DB.prepare('UPDATE zapisy SET czyj_email = ?, wiek = ?, telefon = ?, zgoda_wersja = ?, utworzono = ?, token_hash = ?, ostatni_mail = ? WHERE id = ?')
      .bind(d.czyj_email, wiek, d.telefon, ZGODA_WERSJA, teraz, hash, teraz, jest.id).run();
  } else {
    await env.DB.prepare('INSERT INTO zapisy (email, czyj_email, wiek, telefon, zgoda_wersja, utworzono, token_hash, ostatni_mail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(email, d.czyj_email, wiek, d.telefon, ZGODA_WERSJA, teraz, hash, teraz).run();
  }

  try {
    await wyslij(env, list(env, email, d.czyj_email === 'opiekuna', token));
  } catch (e) {
    /* e-mail nie wyszedł: zapis czeka, a następna próba może wysłać od razu */
    await env.DB.prepare('UPDATE zapisy SET ostatni_mail = NULL WHERE email = ?').bind(email).run();
    console.error('zapisy: poczta', e && e.message);
    return json({ blad: 'poczta' }, 502);
  }
  return json({ ok: true });
}

/* ================================================================
   Potwierdzenie i wypisanie
   ================================================================ */
function stronaZPrzyciskiem(adres, co) {
  const t = adres.searchParams.get('t') || '';
  if (!TOKEN.test(t)) return html('Ten link nie działa', '<p>Link jest niepełny albo stary. Możesz zapisać się jeszcze raz na stronie.</p>', 400);
  const potw = co === 'potwierdz';
  return html(
    potw ? 'Potwierdź zapis na testy ReLeaf' : 'Wypisać z listy testów ReLeaf?',
    '<p>' + (potw ? 'Jedno kliknięcie i adres trafia na listę osób zaproszonych do zamkniętych testów.' : 'Usuniemy ten adres z listy. Nie da się tego cofnąć, ale zawsze można zapisać się ponownie.') + '</p>' +
    '<form method="post" action="/api/' + co + '"><input type="hidden" name="t" value="' + t + '">' +
    '<button class="btn btn-glowny btn-szeroki" type="submit">' + (potw ? 'Potwierdzam' : 'Wypisz mnie') + '</button></form>'
  );
}

async function tokenZFormularza(zadanie) {
  const t = String((await zadanie.formData()).get('t') || '');
  return TOKEN.test(t) ? sha256(t) : null;
}

async function potwierdz(zadanie, env, teraz) {
  const hash = await tokenZFormularza(zadanie);
  const w = hash && await env.DB.prepare('SELECT id, potwierdzono, utworzono, czyj_email FROM zapisy WHERE token_hash = ?').bind(hash).first();
  if (!w || (!w.potwierdzono && teraz - w.utworzono > WAZNOSC_LINKU)) {
    return html('Ten link już nie działa', '<p>Link był ważny 14 dni albo zapis został usunięty. Możesz zapisać się jeszcze raz na stronie.</p>', 410);
  }
  if (!w.potwierdzono) await env.DB.prepare('UPDATE zapisy SET potwierdzono = ? WHERE id = ?').bind(teraz, w.id).run();
  return html('Potwierdzone', w.czyj_email === 'opiekuna'
    ? '<p>Dziękujemy za zgodę. Napiszemy na ten adres, gdy testy ruszą, i wtedy poprosimy o zgodę na sam udział w testach.</p>'
    : '<p>Jesteś na liście. Napiszemy, gdy testy ruszą.</p>');
}

async function wypisz(zadanie, env) {
  const hash = await tokenZFormularza(zadanie);
  if (hash) await env.DB.prepare('DELETE FROM zapisy WHERE token_hash = ?').bind(hash).run();
  return html('Wypisane', '<p>Tego adresu nie ma już na liście.</p>');
}

/* raz na dobę */
export async function sprzataj(env, teraz = Math.floor(Date.now() / 1000)) {
  await env.DB.prepare('DELETE FROM zapisy WHERE potwierdzono IS NULL AND utworzono < ?').bind(teraz - WAZNOSC_LINKU).run();
  await env.DB.prepare('DELETE FROM zapisy WHERE utworzono < ?').bind(teraz - TRZYMAMY).run();
  await env.DB.prepare('DELETE FROM proby WHERE kiedy < ?').bind(teraz - 86400).run();
}

/* ================================================================
   E-mail
   ================================================================ */
/* Jedna treść, dwie postaci: zwykły tekst i HTML. Obie mówią to samo, więc klient poczty bez HTML-a nic nie traci. */
export function list(env, email, opiekun, token) {
  const tak = env.STRONA + '/api/potwierdz?t=' + token;
  const nie = env.STRONA + '/api/wypisz?t=' + token;
  const polityka = env.STRONA + '/prywatnosc.html';
  const t = opiekun ? {
    temat: 'Prośba o zgodę: zamknięte testy aplikacji ReLeaf',
    powitanie: 'Dzień dobry,',
    tytul: 'Prośba o zgodę na zapis do testów',
    wstep: 'ktoś w wieku 13–15 lat podał ten adres jako adres swojego rodzica albo opiekuna, bo chce wziąć udział w zamkniętych testach aplikacji ReLeaf. To aplikacja o samopoczuciu dla nastolatków, którą budują uczniowie.',
    prosba: 'Jeśli zgadza się Pan/Pani, żebyśmy napisali na ten adres, gdy testy ruszą, prosimy o potwierdzenie:',
    przycisk: 'Zgadzam się',
    dane: 'Nie zbieramy adresu dziecka, jego imienia ani żadnych danych o zdrowiu. Zapisaliśmy tylko ten adres e-mail, przedział wieku i rodzaj telefonu.',
    pomylka: 'Jeśli to pomyłka, nie trzeba nic robić: po 14 dniach usuniemy ten adres. Można go też usunąć od razu:',
    usun: 'Usuń ten adres',
    skad: 'Skąd mamy ten adres: podała go osoba, która chce wziąć udział w testach. '
  } : {
    temat: 'Potwierdź zapis na testy ReLeaf',
    powitanie: 'Cześć,',
    tytul: 'Jeszcze jedno kliknięcie',
    wstep: 'ktoś podał ten adres w zapisach na zamknięte testy aplikacji ReLeaf.',
    prosba: 'Jeśli to Ty, potwierdź zapis:',
    przycisk: 'Potwierdzam zapis',
    dane: 'Zapisaliśmy tylko ten adres e-mail, przedział wieku i rodzaj telefonu. Żadnych danych o zdrowiu.',
    pomylka: 'Jeśli to nie Ty, nie musisz nic robić: po 14 dniach usuniemy ten adres. Możesz go też usunąć od razu:',
    usun: 'Usuń mój adres',
    skad: ''
  };
  /* obowiązek informacyjny (art. 13 i 14 RODO) w skrócie: kto odpowiada za dane, skąd je ma i jak się z nim skontaktować */
  const rodo = t.skad + 'Administratorem danych jest ' + env.ADMINISTRATOR + '. W sprawach danych (wgląd, poprawienie, usunięcie, sprzeciw) prosimy pisać na ' + env.NADAWCA + '.';

  const tekst = [t.powitanie, t.wstep + ' ' + t.prosba, tak, t.dane, t.pomylka, nie, rodo, 'Co robimy z danymi: ' + polityka, 'Zespół ReLeaf'].join('\n\n');
  return { do: email, temat: t.temat, tekst, html: listHtml(t, { tak, nie, polityka, rodo, kontakt: env.NADAWCA }) };
}

function bezZnacznikow(x) { return String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

/* HTML e-maila: tabele i style w atrybutach, bo tak czytają go programy pocztowe. Kolory z motywu „morski”.
   ŻADNYCH obrazków ani niczego z sieci: znak jest tekstem, liść jest komórką tabeli. Dzięki temu nie ma jak śledzić otwarć,
   a list wygląda tak samo, gdy program blokuje obrazki. Czcionki systemowe (własnych nie da się pewnie wczytać w poczcie). */
function listHtml(t, l) {
  const e = bezZnacznikow;
  const czcionka = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
  const akapit = 'margin:0 0 16px;font-size:16px;line-height:24px;color:#2B3942;';
  const drobne = 'margin:0 0 10px;font-size:13px;line-height:20px;color:#42525B;';
  return '<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>' + e(t.temat) + '</title></head>' +
    '<body style="margin:0;padding:0;background:#E3F3F1;' + czcionka + '">' +
    /* zajawka widoczna na liście wiadomości */
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#E3F3F1;">' + e(t.prosba) + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#E3F3F1;"><tr><td align="center" style="padding:32px 16px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">' +
    /* znak słowny */
    '<tr><td style="padding:0 8px 20px;' + czcionka + 'font-size:26px;line-height:32px;font-weight:700;letter-spacing:-.5px;color:#16222A;">Re<span style="color:#347E8D;">Leaf</span></td></tr>' +
    /* karta z rogiem liścia */
    '<tr><td style="background:#FFFFFF;border-radius:30px 30px 30px 8px;padding:32px 28px 28px;">' +
    '<h1 style="margin:0 0 20px;' + czcionka + 'font-size:26px;line-height:30px;font-weight:600;letter-spacing:-.5px;color:#16222A;">' + e(t.tytul) + '</h1>' +
    '<p style="' + akapit + '">' + e(t.powitanie) + '</p>' +
    '<p style="' + akapit + '">' + e(t.wstep) + '</p>' +
    '<p style="' + akapit + 'color:#16222A;font-weight:600;">' + e(t.prosba) + '</p>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td align="center" bgcolor="#347E8D" style="border-radius:24px;">' +
    '<a href="' + e(l.tak) + '" style="display:inline-block;padding:16px 32px;' + czcionka + 'font-size:17px;line-height:20px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:24px;">' + e(t.przycisk) + '</a>' +
    '</td></tr></table>' +
    /* co zapisaliśmy: przyciemnione pole */
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:#EDF4F5;border-radius:16px 16px 16px 6px;padding:16px 18px;font-size:15px;line-height:22px;color:#16222A;">' + e(t.dane) + '</td></tr></table>' +
    '<p style="' + akapit + 'margin-top:20px;margin-bottom:0;font-size:15px;line-height:22px;">' + e(t.pomylka) + ' <a href="' + e(l.nie) + '" style="color:#266775;font-weight:600;">' + e(t.usun) + '</a>.</p>' +
    '</td></tr>' +
    /* stopka: obowiązek informacyjny i link zapasowy */
    '<tr><td style="padding:24px 8px 0;">' +
    '<p style="' + drobne + '">' + e(l.rodo) + ' <a href="' + e(l.polityka) + '" style="color:#266775;">Co robimy z danymi</a></p>' +
    '<p style="' + drobne + '">Przycisk nie działa? Skopiuj ten adres do przeglądarki:<br><a href="' + e(l.tak) + '" style="color:#266775;word-break:break-all;">' + e(l.tak) + '</a></p>' +
    '<p style="' + drobne + 'margin-bottom:0;">Zespół ReLeaf. ReLeaf nie jest terapią ani pomocą medyczną. Telefon zaufania dla dzieci i młodzieży: 116 111, bezpłatny, całą dobę.</p>' +
    '</td></tr></table></td></tr></table></body></html>';
}

/* Dostawca poczty: Resend (resend.com; wybór Marcela, 14.11.2026). Wysyłamy tekst i HTML bez obrazków.
   Śledzenie otwarć i kliknięć w Resend włącza się osobno dla domeny: ma zostać WYŁĄCZONE, bo polityka prywatności mówi, że go nie ma.
   Resend trzyma dane w USA (umowa powierzenia ze standardowymi klauzulami umownymi); pisze o tym strona/prywatnosc.html.
   Opis API: https://resend.com/docs/api-reference/emails/send-email */
async function wyslijEmail(env, { do: adresat, temat, tekst, html: wersjaHtml }) {
  const odp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + env.POCZTA_KLUCZ, 'content-type': 'application/json' },
    body: JSON.stringify({ from: 'ReLeaf <' + env.NADAWCA + '>', to: [adresat], subject: temat, text: tekst, html: wersjaHtml })
  });
  if (!odp.ok) throw new Error('poczta ' + odp.status);
}

/* ================================================================
   Pomocnicze
   ================================================================ */
function json(dane, status = 200) {
  return new Response(JSON.stringify(dane), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* mała strona w wyglądzie releafapp.pl (te same style co strona/prywatnosc.html) */
function html(tytul, tresc, status = 200) {
  const strona = '<!DOCTYPE html><html lang="pl" data-tryb="jasny"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">' +
    '<title>' + tytul + ' · ReLeaf</title><link rel="icon" href="/img/favicon-64.png"><link rel="stylesheet" href="/css/strona.css">' +
    '<style>body{background:linear-gradient(var(--dzien-1),var(--dzien-2) 520px) fixed}main{max-width:560px;margin:0 auto;padding:96px 20px}' +
    '.karta{margin-top:24px}.karta>*+*{margin-top:16px}</style></head><body><main><h1 style="font-size:2.4rem">' + tytul + '</h1>' +
    '<div class="karta lisc-rog">' + tresc + '<p class="drobne"><a href="/">Wróć na stronę ReLeaf</a></p></div></main></body></html>';
  return new Response(strona, { status, headers: {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',            // token z adresu nie wycieka dalej
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"
  } });
}

function szesnastkowo(bufor) { return [...new Uint8Array(bufor)].map(b => b.toString(16).padStart(2, '0')).join(''); }
async function sha256(tekst) { return szesnastkowo(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tekst))); }
async function hmac(sekret, tekst) {
  if (!sekret) throw new Error('brak sekretu SOL');
  const klucz = await crypto.subtle.importKey('raw', new TextEncoder().encode(sekret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return szesnastkowo(await crypto.subtle.sign('HMAC', klucz, new TextEncoder().encode(tekst)));
}
function nowyToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');   // 43 znaki
}
