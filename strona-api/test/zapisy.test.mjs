/*
 * Testy backendu zapisów bez Cloudflare: prawdziwy schema.sql w SQLite z Node (node:sqlite) udaje bazę D1,
 * a zamiast dostawcy poczty jest lista wysłanych listów.
 * Uruchom:  node --test strona-api/test/
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { obsluz, sprzataj } from '../src/index.js';

const SCHEMAT = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const STRONA = 'https://releafapp.pl';
const T0 = 1_800_000_000;

function swiat() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(SCHEMAT);
  const DB = { prepare: (q) => { const s = sql.prepare(q); const z = (a) => ({
    run: async () => s.run(...a), first: async () => s.get(...a) ?? null, all: async () => ({ results: s.all(...a) }) });
    return { bind: (...a) => z(a), ...z([]) }; } };
  const listy = [];
  const env = { DB, STRONA, SOL: 'sekret-testowy', NADAWCA: 'kontakt@releafapp.pl', ADMINISTRATOR: 'Jan Testowy, ul. Testowa 1, 00-001 Warszawa' };
  const opcje = { teraz: T0, wyslij: async (e, l) => { listy.push(l); } };
  const zapis = (dane, extra = {}) => obsluz(new Request(STRONA + '/api/zapisy', {
    method: 'POST', headers: { Origin: STRONA, 'content-type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', ...extra.headers },
    body: typeof dane === 'string' ? dane : JSON.stringify(dane) }), env, { ...opcje, ...extra.opcje });
  const formularz = (sciezka, t, teraz = T0) => obsluz(new Request(STRONA + sciezka, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 't=' + t }), env, { ...opcje, teraz });
  const wiersze = () => sql.prepare('SELECT * FROM zapisy').all();
  const token = (i = listy.length - 1) => listy[i].tekst.match(/potwierdz\?t=([A-Za-z0-9_-]+)/)[1];
  return { sql, env, opcje, listy, zapis, formularz, wiersze, token };
}
const DOBRY = { wiek: '16-17', email: 'Ola@Example.pl', czyj_email: 'wlasny', telefon: 'iphone', zgoda_wersja: 'zapisy-0.1' };

test('zapis: wiersz czeka na potwierdzenie, e-mail ma link, w bazie nie ma tokenu', async () => {
  const s = swiat();
  const odp = await s.zapis(DOBRY);
  assert.equal(odp.status, 200);
  const [w] = s.wiersze();
  assert.equal(w.email, 'ola@example.pl');
  assert.equal(w.potwierdzono, null);
  assert.equal(s.listy.length, 1);
  assert.equal(s.listy[0].do, 'ola@example.pl');
  assert.ok(!JSON.stringify(w).includes(s.token()), 'token nie jest zapisany wprost');
  assert.ok(!JSON.stringify(s.sql.prepare('SELECT * FROM proby').all()).includes('203.0.113.7'), 'IP nie jest zapisane wprost');
});

test('potwierdzenie: GET tylko pokazuje przycisk, dopiero POST potwierdza', async () => {
  const s = swiat();
  await s.zapis(DOBRY);
  const strona = await obsluz(new Request(STRONA + '/api/potwierdz?t=' + s.token()), s.env, s.opcje);
  assert.equal(strona.status, 200);
  assert.match(await strona.text(), /<form method="post" action="\/api\/potwierdz">/);
  assert.equal(strona.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(s.wiersze()[0].potwierdzono, null, 'samo otwarcie linku niczego nie potwierdza');
  const odp = await s.formularz('/api/potwierdz', s.token(), T0 + 60);
  assert.equal(odp.status, 200);
  assert.equal(s.wiersze()[0].potwierdzono, T0 + 60);
});

test('wiek: poniżej 13 i od 20 lat serwer odrzuca', async () => {
  const s = swiat();
  for (const wiek of ['ponizej-13', '20-plus', '', '12']) assert.equal((await s.zapis({ ...DOBRY, wiek })).status, 400);
  assert.equal(s.wiersze().length, 0);
  assert.equal(s.listy.length, 0);
});

test('13–15 lat: tylko adres opiekuna, osobny tekst e-maila', async () => {
  const s = swiat();
  assert.equal((await s.zapis({ ...DOBRY, wiek: '13-15', czyj_email: 'wlasny' })).status, 400);
  assert.equal((await s.zapis({ ...DOBRY, wiek: '16-17', czyj_email: 'opiekuna' })).status, 400);
  assert.equal((await s.zapis({ ...DOBRY, wiek: '13-15', czyj_email: 'opiekuna' })).status, 200);
  assert.match(s.listy[0].temat, /Prośba o zgodę/);
  assert.match(s.listy[0].tekst, /Nie zbieramy adresu dziecka/);
  assert.throws(() => s.sql.prepare("INSERT INTO zapisy (email, czyj_email, wiek, telefon, zgoda_wersja, utworzono, token_hash) VALUES ('a@b.pl','wlasny','13-15','iphone','x',1,'h')").run(), /CHECK/, 'baza też tego pilnuje');
});

test('złe dane: e-mail, telefon, wersja zgody, format, rozmiar', async () => {
  const s = swiat();
  assert.equal((await s.zapis({ ...DOBRY, email: 'ola@example' })).status, 400);
  assert.equal((await s.zapis({ ...DOBRY, telefon: 'nokia' })).status, 400);
  assert.equal((await s.zapis({ ...DOBRY, zgoda_wersja: 'stara' })).status, 400);
  assert.equal((await s.zapis('to nie json')).status, 400);
  assert.equal((await s.zapis({ ...DOBRY, x: 'a'.repeat(3000) })).status, 413);
  assert.equal(s.wiersze().length, 0);
});

test('obcy adres strony: 403', async () => {
  const s = swiat();
  assert.equal((await s.zapis(DOBRY, { headers: { Origin: 'https://zla-strona.pl' } })).status, 403);
  assert.equal(s.wiersze().length, 0);
});

test('pułapka na boty: odpowiedź jak przy sukcesie, nic nie zapisane ani wysłane', async () => {
  const s = swiat();
  assert.equal((await s.zapis({ ...DOBRY, strona: 'http://spam' })).status, 200);
  assert.equal(s.wiersze().length, 0);
  assert.equal(s.listy.length, 0);
});

test('limit: szósta próba z jednego IP w godzinie dostaje 429, po godzinie znowu działa', async () => {
  const s = swiat();
  for (let i = 0; i < 5; i++) assert.equal((await s.zapis({ ...DOBRY, email: `o${i}@example.pl` })).status, 200);
  assert.equal((await s.zapis({ ...DOBRY, email: 'o6@example.pl' })).status, 429);
  assert.equal((await s.zapis({ ...DOBRY, email: 'o7@example.pl' }, { headers: { 'CF-Connecting-IP': '198.51.100.9' } })).status, 200, 'inny adres IP ma swój limit');
  assert.equal((await s.zapis({ ...DOBRY, email: 'o6@example.pl' }, { opcje: { teraz: T0 + 3601 } })).status, 200);
});

test('ten sam adres drugi raz: bez drugiego e-maila i bez zdradzania, że jest na liście', async () => {
  const s = swiat();
  await s.zapis(DOBRY);
  const drugi = await s.zapis(DOBRY, { opcje: { teraz: T0 + 30 } });
  assert.deepEqual(await drugi.json(), { ok: true });
  assert.equal(s.listy.length, 1, 'e-mail nie częściej niż co 10 minut');
  await s.zapis(DOBRY, { opcje: { teraz: T0 + 700 } });
  assert.equal(s.listy.length, 2, 'po 10 minutach nowy link');
  await s.formularz('/api/potwierdz', s.token(), T0 + 800);
  const trzeci = await s.zapis({ ...DOBRY, telefon: 'android' }, { opcje: { teraz: T0 + 5000 } });
  assert.deepEqual(await trzeci.json(), { ok: true });
  assert.equal(s.listy.length, 2);
  assert.equal(s.wiersze()[0].telefon, 'iphone', 'potwierdzonego zapisu nie da się nadpisać z formularza');
  assert.equal(s.wiersze().length, 1);
});

test('link po 14 dniach nie potwierdza; zły token też nie', async () => {
  const s = swiat();
  await s.zapis(DOBRY);
  assert.equal((await s.formularz('/api/potwierdz', s.token(), T0 + 15 * 86400)).status, 410);
  assert.equal((await s.formularz('/api/potwierdz', 'x'.repeat(43))).status, 410);
  assert.equal((await obsluz(new Request(STRONA + '/api/potwierdz?t=<script>'), s.env, s.opcje)).status, 400);
  assert.equal(s.wiersze()[0].potwierdzono, null);
});

test('wypisanie usuwa wiersz, także po potwierdzeniu', async () => {
  const s = swiat();
  await s.zapis(DOBRY);
  await s.formularz('/api/potwierdz', s.token());
  const strona = await obsluz(new Request(STRONA + '/api/wypisz?t=' + s.token()), s.env, s.opcje);
  assert.match(await strona.text(), /Wypisz mnie/);
  assert.equal(s.wiersze().length, 1, 'samo otwarcie linku niczego nie usuwa');
  assert.equal((await s.formularz('/api/wypisz', s.token())).status, 200);
  assert.equal(s.wiersze().length, 0);
});

test('poczta nie działa: 502, a następna próba może wysłać od razu', async () => {
  const s = swiat();
  const odp = await s.zapis(DOBRY, { opcje: { wyslij: async () => { throw new Error('poczta 500'); } } });
  assert.equal(odp.status, 502);
  assert.equal((await s.zapis(DOBRY, { opcje: { teraz: T0 + 5 } })).status, 200);
  assert.equal(s.listy.length, 1);
});

test('sprzątanie: niepotwierdzone po 14 dniach, wszystko po 12 miesiącach, próby po dobie', async () => {
  const s = swiat();
  await s.zapis(DOBRY);
  await s.zapis({ ...DOBRY, email: 'potwierdzony@example.pl' });
  await s.formularz('/api/potwierdz', s.token());
  await sprzataj(s.env, T0 + 13 * 86400);
  assert.equal(s.wiersze().length, 2);
  await sprzataj(s.env, T0 + 15 * 86400);
  assert.deepEqual(s.wiersze().map(w => w.email), ['potwierdzony@example.pl']);
  assert.equal(s.sql.prepare('SELECT COUNT(*) AS n FROM proby').get().n, 0);
  await sprzataj(s.env, T0 + 366 * 86400);
  assert.equal(s.wiersze().length, 0);
});

test('inne ścieżki i metody: 404', async () => {
  const s = swiat();
  assert.equal((await obsluz(new Request(STRONA + '/api/zapisy'), s.env, s.opcje)).status, 404);
  assert.equal((await obsluz(new Request(STRONA + '/api/lista'), s.env, s.opcje)).status, 404);
});

test('e-maile mówią, kto jest administratorem danych, a opiekunowi także skąd mamy adres', async () => {
  const s = swiat();
  await s.zapis(DOBRY);
  assert.match(s.listy[0].tekst, /Administratorem danych jest Jan Testowy, ul\. Testowa 1, 00-001 Warszawa\./);
  assert.doesNotMatch(s.listy[0].tekst, /Skąd mamy ten adres/);
  await s.zapis({ ...DOBRY, wiek: '13-15', email: 'mama@example.pl', czyj_email: 'opiekuna' });
  assert.match(s.listy[1].tekst, /Skąd mamy ten adres: podała go osoba, która chce wziąć udział w testach\. Administratorem danych jest Jan Testowy/);
  assert.match(s.listy[1].tekst, /prywatnosc\.html/);
});

test('bez wpisanego administratora danych zapisy są wyłączone i nic nie trafia do bazy', async () => {
  for (const adm of [undefined, '', 'DO-UZUPELNIENIA']) {
    const s = swiat();
    s.env.ADMINISTRATOR = adm;
    const odp = await s.zapis(DOBRY);
    assert.equal(odp.status, 503);
    assert.equal(s.wiersze().length, 0);
    assert.equal(s.listy.length, 0);
    assert.equal(s.sql.prepare('SELECT COUNT(*) AS n FROM proby').get().n, 0);
  }
});

test('wersja HTML e-maila: te same linki co w tekście, nic z sieci, żadnych obrazków', async () => {
  const s = swiat();
  await s.zapis(DOBRY);
  await s.zapis({ ...DOBRY, wiek: '13-15', email: 'mama@example.pl', czyj_email: 'opiekuna' });
  for (const l of s.listy) {
    const t = l.tekst.match(/potwierdz\?t=([A-Za-z0-9_-]+)/)[1];
    assert.ok(l.html.includes('href="' + STRONA + '/api/potwierdz?t=' + t + '"'), 'przycisk prowadzi do potwierdzenia');
    assert.ok(l.html.includes('href="' + STRONA + '/api/wypisz?t=' + t + '"'), 'jest link do usunięcia adresu');
    assert.match(l.html, /Administratorem danych jest Jan Testowy/);
    assert.doesNotMatch(l.html, /<img|<link|<script|url\(|@import|src=/i, 'nic nie jest wczytywane z sieci');
    const adresy = [...l.html.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
    assert.ok(adresy.every(a => a.startsWith(STRONA + '/')), 'wszystkie linki prowadzą na releafapp.pl');
  }
  assert.match(s.listy[1].html, /Skąd mamy ten adres/);
});

test('strona: pliki dostają nagłówki bezpieczeństwa, www przekierowuje, /api idzie do zapisów', async () => {
  const { wejscie } = await import('../src/index.js');
  const s = swiat();
  s.env.ASSETS = { fetch: async () => new Response('<h1>ok</h1>', { headers: { 'content-type': 'text/html' } }) };
  const strona = await wejscie(new Request(STRONA + '/'), s.env, s.opcje);
  assert.equal(await strona.text(), '<h1>ok</h1>');
  assert.match(strona.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(strona.headers.get('x-frame-options'), 'DENY');
  const www = await wejscie(new Request('https://www.releafapp.pl/prywatnosc.html?a=1'), s.env, s.opcje);
  assert.equal(www.status, 301);
  assert.equal(www.headers.get('location'), STRONA + '/prywatnosc.html?a=1');
  assert.equal((await wejscie(new Request(STRONA + '/api/lista'), s.env, s.opcje)).status, 404);
});
