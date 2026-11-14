/*
 * Strona releafapp.pl (wersja 5): wejście rozdziałów, pokaz podlewania, zespół, okno SOS
 * i formularz zapisów na zamknięte testy. Rozdziały o aplikacji są zwykłym HTML-em w index.html.
 *
 * NIC TU NIE DZIAŁA PRZY PRZEWIJANIU: żadnego nasłuchu `scroll`, żadnych animacji w pętli. Wersja 3 robiła to
 * i zacinała się na telefonie. Skrypt reaguje tylko na dotyk i raz na wejście elementu na ekran.
 *
 * Dane (zespół, słowa nastroju) są osobno od znaczników, tak jak w aplikacji.
 * Zwykły skrypt z `defer`, bez modułów: strona działa też otwarta prosto z dysku.
 */
(function () {
  'use strict';

  /* ================================================================
     USTAWIENIA ZAPISÓW — uzupełnić przed wpuszczeniem ludzi na stronę
     ================================================================
     endpoint: adres, pod który formularz wysyła zapis (POST, JSON). Pusty = zapisy nie działają:
               na releafapp.pl formularz pokazuje wtedy „Zapisy otwieramy za chwilę”, a lokalnie działa na niby.
               Backend jest w folderze strona-api/ (Cloudflare Worker + baza D1 w UE): zapisuje wiersz, wysyła e-mail
               z linkiem potwierdzającym (double opt-in), a dla 13–15 lat prośbę o zgodę do opiekuna.
     kontakt:  adres e-mail zespołu (dla dorosłych, którzy chcą pomóc, i do spraw danych). Pusty = zdanie się nie pokazuje.
     Wysyłane pola: wiek ('13-15' | '16-17' | '18-19'), email, czyj_email ('wlasny' | 'opiekuna'),
                    telefon ('iphone' | 'android'), zgoda_wersja. Nic więcej. */
  var ZAPISY = {
    endpoint: '/api/zapisy',   // włączone 14.11.2026; pusty tekst wyłącza zapisy (strona pokazuje wtedy „Zapisy otwieramy za chwilę”)
    kontakt: 'kontakt@releafapp.pl',   // skrzynka musi istnieć przed wgraniem strony (Cloudflare Email Routing)
    zgodaWersja: 'zapisy-0.1'
  };

  var ZESPOL = {
    szef: { imie: 'Marcel Rybicki', rola: 'Założyciel', opis: 'Wymyślił ReLeaf, prowadzi zespół i buduje backend.' },
    osoby: [
      { imie: 'Waldek', rola: 'Backend i baza danych' },
      { imie: 'Bartek', rola: 'Design i frontend' },
      { imie: 'Tymek', rola: 'Frontend' },
      { imie: 'Piotrek', rola: 'Model biznesowy' }
    ]
  };

  /* te same słowa i ten sam próg wsparcia (nastrój 1–3) co w aplikacji */
  var SLOWA = ['', 'bardzo ciężko', 'ciężko', 'słabo', 'tak sobie', 'pół na pół', 'w porządku', 'dobrze', 'dobrze', 'bardzo dobrze', 'świetnie'];
  var NISKI = 3;

  var $ = function (id) { return document.getElementById(id); };
  var spokojnie = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ================================================================
     Wejście rozdziałów
     ================================================================
     Każdy element .wejdz pojawia się RAZ, gdy dojedzie na ekran, i przestaje być obserwowany.
     To IntersectionObserver, a nie nasłuch przewijania: przeglądarka sama mówi, kiedy element jest widoczny. */
  (function () {
    var el = [].slice.call(document.querySelectorAll('.wejdz'));
    function pokaz(e) { e.classList.add('widac'); }
    if (spokojnie || !('IntersectionObserver' in window)) { el.forEach(pokaz); return; }
    var oko = new IntersectionObserver(function (wpisy) {
      wpisy.forEach(function (w) { if (w.isIntersecting) { pokaz(w.target); oko.unobserve(w.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: .08 });
    el.forEach(function (e) { oko.observe(e); });
  })();

  /* ================================================================
     Pokaz podlewania
     ================================================================ */
  var suwak = $('nastroj'), stan = $('pokaz-stan'), dzis = $('dzis');
  var liscie = [].slice.call(document.querySelectorAll('.lisc')), kwiat = $('kwiat');

  function pokazNastroj() {
    var v = +suwak.value;
    $('nastroj-liczba').textContent = v;
    $('nastroj-slowo').textContent = SLOWA[v];
    suwak.style.setProperty('--p', ((v - 1) / 9 * 100).toFixed(1) + '%');
    suwak.setAttribute('aria-valuetext', v + ' na 10, ' + SLOWA[v]);
    $('pokaz-wsparcie').hidden = v > NISKI;
  }
  suwak.addEventListener('input', pokazNastroj);
  pokazNastroj();

  /* roślinka wyrasta raz, gdy pokaz pojawi się na ekranie: liście po kolei, na końcu kwiat */
  function rosnij() {
    liscie.forEach(function (l, i) { setTimeout(function () { l.classList.add('jest'); }, spokojnie ? 0 : i * 110); });
    setTimeout(function () { kwiat.classList.add('jest'); }, spokojnie ? 0 : liscie.length * 110);
  }
  if ('IntersectionObserver' in window) {
    var oko = new IntersectionObserver(function (w) {
      if (w[0].isIntersecting) { oko.disconnect(); rosnij(); }
    }, { threshold: .35 });
    oko.observe($('roslina'));
  } else {
    rosnij();
  }

  $('podlej-btn').addEventListener('click', function () {
    var v = +suwak.value;
    /* jak w aplikacji: lepszy dzień = większy liść; liść wyrasta zawsze, także w trudny dzień */
    dzis.style.setProperty('--dzis', (.55 + v * .075).toFixed(2));
    dzis.classList.remove('podlane');
    void dzis.getBoundingClientRect();
    dzis.classList.add('podlane');
    stan.classList.add('podlane');
    stan.textContent = 'Podlane · ' + v + '/10 · ' + SLOWA[v] + '. Roślinka ma nowy liść.';
  });

  /* ================================================================
     Zespół
     ================================================================ */
  $('zespol-lista').innerHTML =
    '<div class="szef"><h3>' + ZESPOL.szef.imie + '</h3><p class="rola">' + ZESPOL.szef.rola + '</p><p class="opis">' + ZESPOL.szef.opis + '</p></div>' +
    '<ul class="osoby">' + ZESPOL.osoby.map(function (o) {
      return '<li class="osoba"><h3>' + o.imie + '</h3><p>' + o.rola + '</p></li>';
    }).join('') + '</ul>';

  /* ================================================================
     SOS
     ================================================================ */
  (function () {
    var okno = $('sos');
    document.querySelectorAll('[data-sos]').forEach(function (b) {
      b.addEventListener('click', function () { okno.showModal ? okno.showModal() : okno.setAttribute('open', ''); });
    });
    okno.querySelector('[data-sos-zamknij]').addEventListener('click', function () { okno.close ? okno.close() : okno.removeAttribute('open'); });
    okno.addEventListener('click', function (e) { if (e.target === okno) okno.close(); });   // stuknięcie w tło
  })();

  /* ================================================================
     Zapisy na zamknięte testy
     ================================================================
     Najpierw wiek, dopiero potem dane:
       poniżej 13      → nie zapisujemy i niczego nie zbieramy; pokazujemy 116 111
       13–15           → e-mail RODZICA albo OPIEKUNA (art. 8 RODO: w Polsce samodzielna zgoda od 16 lat); adresu dziecka nie zbieramy
       16–17, 18–19    → własny e-mail
       20 lub więcej   → testy są dla nastolatków; niczego nie zbieramy
     Wybrany wiek nie jest nigdzie zapisywany, dopóki ktoś nie wyśle formularza. */
  (function () {
    var form = $('zapis'), krokDane = $('krok-dane'), wynik = $('zapis-wynik');
    var email = $('email'), zgoda = $('zgoda'), guzik = $('zapis-btn');
    /* lokalnie = komputer albo telefon w tej samej sieci Wi-Fi (adres 192.168.x.x, 10.x.x.x, 172.16–31.x.x) */
    var lokalnie = /^(localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(location.hostname) || location.protocol === 'file:' || /\.(localhost|test)$/.test(location.hostname);
    var naNiby = lokalnie;   // lokalny podgląd nigdy niczego nie wysyła, także gdy zapisy na releafapp.pl są włączone

    if (ZAPISY.kontakt) {
      document.querySelectorAll('[data-kontakt]').forEach(function (p) { p.hidden = false; });
      document.querySelectorAll('[data-kontakt-link]').forEach(function (l) { l.href = 'mailto:' + ZAPISY.kontakt; l.textContent = ZAPISY.kontakt; });
    }
    /* na prawdziwej stronie bez podłączonego zapisu nie udajemy, że formularz działa */
    if (!ZAPISY.endpoint && !lokalnie) {
      $('krok-wiek').hidden = true;
      $('zapis-wkrotce').hidden = false;
      return;
    }

    function wiek() { var w = form.querySelector('input[name="wiek"]:checked'); return w ? w.value : ''; }
    function blad(id, tekst, pole) {
      var el = $(id);
      el.textContent = tekst || '';
      el.hidden = !tekst;
      if (pole) tekst ? pole.setAttribute('aria-invalid', 'true') : pole.removeAttribute('aria-invalid');
    }

    form.querySelectorAll('input[name="wiek"]').forEach(function (r) {
      r.addEventListener('change', function () {
        var w = wiek(), zbieramy = w === '13-15' || w === '16-17' || w === '18-19', opiekun = w === '13-15';
        wynik.querySelectorAll('[data-dla]').forEach(function (d) { d.hidden = d.dataset.dla !== w; });
        krokDane.hidden = !zbieramy;
        if (!zbieramy) { email.value = ''; zgoda.checked = false; return; }   // nic nie zostaje w polach
        $('opiekun-notka').hidden = !opiekun;
        $('nieletni-uwaga').hidden = w !== '16-17';
        $('email-etykieta').textContent = opiekun ? 'E-mail rodzica albo opiekuna' : 'Twój e-mail';
        email.autocomplete = opiekun ? 'off' : 'email';
        $('zgoda-tekst').textContent = opiekun
          ? 'Rodzic albo opiekun wie, że podaję jego adres. Zgadzam się, żeby zespół ReLeaf napisał do niego w sprawie mojego udziału w zamkniętych testach.'
          : 'Zgadzam się, żeby zespół ReLeaf napisał do mnie na ten adres w sprawie zamkniętych testów. Zgodę mogę cofnąć w każdej chwili.';
        guzik.textContent = opiekun ? 'Wyślij prośbę do opiekuna' : 'Zapisz mnie na testy';
        blad('email-blad', '', email); blad('telefon-blad'); blad('zgoda-blad'); blad('zapis-blad');
      });
    });

    email.addEventListener('input', function () { blad('email-blad', '', email); });
    zgoda.addEventListener('change', function () { blad('zgoda-blad'); });
    form.querySelectorAll('input[name="telefon"]').forEach(function (r) { r.addEventListener('change', function () { blad('telefon-blad'); }); });

    function gotowe(opiekun) {
      $('krok-wiek').hidden = true; krokDane.hidden = true;
      $('gotowe-tytul').textContent = opiekun ? 'Prośba wysłana' : 'Zapisane';
      $('gotowe-tekst').textContent = opiekun
        ? 'Napisaliśmy do Twojego rodzica albo opiekuna. Gdy się zgodzi, damy mu znać, kiedy ruszają testy.'
        : 'Sprawdź skrzynkę i potwierdź adres. Potem napiszemy, gdy testy ruszą.';
      $('gotowe-test').hidden = !naNiby;
      var g = $('zapis-gotowe');
      g.hidden = false;
      g.focus({ preventScroll: true });
      form.reset();
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var w = wiek(), opiekun = w === '13-15';
      if (krokDane.hidden || guzik.disabled) return;
      var adres = email.value.trim();
      var tel = form.querySelector('input[name="telefon"]:checked');
      var pierwszy = null;

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(adres)) {
        blad('email-blad', adres ? 'Ten adres wygląda na niepełny. Sprawdź, czy ma znak @ i końcówkę, np. .pl.' : (opiekun ? 'Wpisz adres e-mail rodzica albo opiekuna.' : 'Wpisz swój adres e-mail.'), email);
        pierwszy = email;
      }
      if (!tel) { blad('telefon-blad', 'Zaznacz, jaki masz telefon.'); pierwszy = pierwszy || form.querySelector('input[name="telefon"]'); }
      if (!zgoda.checked) { blad('zgoda-blad', 'Bez tej zgody nie możemy do nikogo napisać. Zaznacz ją, jeśli chcesz się zapisać.'); pierwszy = pierwszy || zgoda; }
      if (pierwszy) { pierwszy.focus(); return; }
      if (form.elements.strona.value) { gotowe(opiekun); return; }   // bot: nic nie wysyłamy

      if (naNiby) { gotowe(opiekun); return; }

      guzik.disabled = true;
      blad('zapis-blad');
      fetch(ZAPISY.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wiek: w, email: adres, czyj_email: opiekun ? 'opiekuna' : 'wlasny', telefon: tel.value, zgoda_wersja: ZAPISY.zgodaWersja })
      }).then(function (odp) {
        if (!odp.ok) throw new Error(odp.status);
        gotowe(opiekun);
      }).catch(function () {
        blad('zapis-blad', 'Zapis nie doszedł. Sprawdź internet i spróbuj jeszcze raz. To, co wpisano, zostało w formularzu.');
      }).then(function () { guzik.disabled = false; });
    });
  })();

})();
