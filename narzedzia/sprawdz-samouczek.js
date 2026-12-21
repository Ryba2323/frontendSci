/*
 * Test samouczka (Playwright): „Pierwszy dzień” na 375×812, 320×640, 820×1180 i 1366×768.
 * Uruchom: node narzedzia/sprawdz-samouczek.js [folder-na-zrzuty]
 * Sprawdza kolejność kroków, że karta mieści się na ekranie i nie zasłania SOS ani zakładek, przyciski ≥ 44 px,
 * znikanie po stuknięciu, brak powrotu podpowiedzi, „Pomiń”, zapis stanu i ciszę przy niskim nastroju.
 */
const { chromium } = require('playwright'); const DIR = process.argv[2];
const URL = 'file://' + require('path').resolve(__dirname, '../Main_Front-End/aplikacja.html');
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'OK   ' : 'BŁĄD ') + m); };
(async () => {
  const b = await chromium.launch();
  await Promise.all([[375, 812], [320, 640], [820, 1180], [1366, 768]].map(async ([w, h]) => {
    const T = `[${w}×${h}] `, errs = [];
    const fresh = async (q, st) => {
      const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: DIR ? 2 : 1 }), p = await c.newPage();
      p.on('pageerror', e => errs.push(e.message));
      if (st) await p.addInitScript(s => { if (!sessionStorage.x) { sessionStorage.x = 1; localStorage.setItem('sci.samouczek', s); } }, st);
      await p.goto(`${URL}?pora=dzien${q}`); await p.waitForTimeout(1600);
      return p;
    };
    const water = async (p, n) => {
      await p.click('#zy-water'); await p.waitForTimeout(900);
      await p.focus('#ci-mood [role="slider"]'); await p.keyboard.press('Home');
      for (let i = 1; i < n; i++) await p.keyboard.press('ArrowRight');
      await p.click('#ci-next'); await p.waitForTimeout(4600);
    };
    const look = async (p, name) => {
      await p.evaluate(() => Promise.all(document.querySelector('.sam').getAnimations().map(x => x.finished)));   // mierzymy po wjeździe karty
      const r = await p.evaluate(() => {
        const R = s => document.querySelector(s).getBoundingClientRect(), s = R('.sam'), hit = q => { const o = R(q); return s.left < o.right && o.left < s.right && s.top < o.bottom && o.top < s.bottom; };
        return { shown: !document.querySelector('.sam').hidden, text: document.querySelector('.sam-text').textContent, fit: s.left >= 0 && s.right <= innerWidth && s.top >= 0 && s.bottom <= innerHeight, sos: hit('#sos-open'), bar: hit('#tabbar'),
          small: [...document.querySelectorAll('.sam button:not([hidden])')].some(x => x.getBoundingClientRect().height < 44), side: document.scrollingElement.scrollWidth > innerWidth };
      });
      ok(r.shown && r.fit && !r.sos && !r.bar && !r.small && !r.side, T + `${name}: „${r.text}”` + (r.shown ? '' : ' (nie widać)') + (r.fit ? '' : ' (poza ekranem)') + (r.sos ? ' (na SOS)' : '') + (r.bar ? ' (na zakładkach)' : ''));
      if (DIR) await p.screenshot({ path: `${DIR}/${w}-${name}.png` });
    };
    const gone = p => p.evaluate(() => document.querySelector('.sam').hidden);

    let p = await fresh('', 'nowy');
    ok(await gone(p), T + 'przed podlaniem nic się nie pokazuje');
    await water(p, 7); await look(p, '1-lisc');
    await p.click('.sam-go'); await p.waitForTimeout(500); await look(p, '2-sos');
    await p.click('.sam-go'); await p.waitForTimeout(2200); await look(p, '3-skrytka');
    await p.click('.sam-text'); ok(await gone(p), T + 'dymek znika po stuknięciu');
    for (const t of ['tracker', 'testy', 'blog']) { await p.click(`.tab[data-tab="${t}"]`); await p.waitForTimeout(2200); await look(p, `4-${t}`); }
    await p.click('.sam-go'); await p.waitForTimeout(300);
    ok(await gone(p) && await p.evaluate(() => localStorage.getItem('sci.samouczek') === 'koniec' && !!document.querySelector('.post-open[aria-expanded="true"]')), T + 'akcja na Blogu otwiera wpis, stan „koniec”');
    await p.click('.tab[data-tab="skrytka"]'); await p.waitForTimeout(1500); ok(await gone(p), T + 'podpowiedź nie wraca');
    await p.context().close();

    p = await fresh('', 'nowy'); await water(p, 7); await p.click('.sam-skip');
    await p.click('.tab[data-tab="skrytka"]'); await p.waitForTimeout(1500); ok(await gone(p), T + '„Nie teraz” wyłącza podpowiedzi'); await p.context().close();
    p = await fresh('', 'nowy'); await water(p, 2); ok(await gone(p) && await p.evaluate(() => localStorage.getItem('sci.samouczek')) === 'nowy', T + 'przy niskim nastroju cisza, samouczek czeka'); await p.context().close();

    p = await fresh('', 'koniec'); await p.evaluate(() => document.querySelector('#sam-open').click()); await p.waitForTimeout(500); await look(p, 'powtorka-sos');
    await p.click('.sam-go'); await p.waitForTimeout(2200); await look(p, 'powtorka-skrytka'); await p.context().close();
    ok(!errs.length, T + 'bez błędów JS ' + errs.join(' | '));
  }));
  await b.close(); console.log(bad ? `\nBłędy: ${bad}` : '\nWszystko OK'); process.exit(bad ? 1 : 0);
})();
