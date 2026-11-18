/*
 * Strona releafapp.pl (wersja 7): kawałki aplikacji, które działają na stronie (kolor roślinki, podlewanie,
 * Skrytka ze słoikiem, tydzień w Trackerze, oddech, zdanie z testu, wpisy z Bloga), pasek zakładek, zespół,
 * okno SOS i formularz zapisów na zamknięte testy. Żywą roślinkę na górze rysuje js/roslina-scena.js (window.PlantScene);
 * ten plik mówi jej tylko, kiedy ma urosnąć, zaszeleścić albo dostać deszcz.
 *
 * WSZYSTKO POZA FORMULARZEM ZAPISÓW ZOSTAJE W PRZEGLĄDARCE: nic nie jest wysyłane ani zapisywane (także w localStorage).
 * NIC TU NIE DZIAŁA PRZY PRZEWIJANIU: żadnego nasłuchu `scroll`. O tym, co jest na ekranie, mówi przeglądarka
 * (IntersectionObserver): raz dla słupków tygodnia i na bieżąco dla znacznika na pasku zakładek.
 *
 * Dane (motywy, tydzień, chwile, wpisy, zespół, słowa nastroju) są osobno od znaczników, tak jak w aplikacji.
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
      { imie: 'Waldek', rola: 'Backend' },
      { imie: 'Bartek', rola: 'Frontend, design i animacje' },
      { imie: 'Piotrek', rola: 'Frontend, design i animacje' },
      { imie: 'Tymek', rola: 'Frontend, design i animacje' }
    ]
  };

  /* sześć kolorów roślinki: te same nazwy i kolejność co w aplikacji (wartości są w css/strona.css) */
  var MOTYWY = { morski: 'Morski', zielony: 'Zielony', niebieski: 'Niebieski', lawenda: 'Lawenda', rozowy: 'Różowy', morelowy: 'Morelowy' };

  /* Tracker: sześć wymyślonych dni przed dzisiejszym (nastrój 1–10); dzisiejszy dochodzi z podlewania */
  var TYDZIEN = [7, 7, 5, 9, 7, 7];
  var DNI = [
    { skrot: 'N', nazwa: 'niedziela' }, { skrot: 'P', nazwa: 'poniedziałek' }, { skrot: 'W', nazwa: 'wtorek' }, { skrot: 'Ś', nazwa: 'środa' },
    { skrot: 'C', nazwa: 'czwartek' }, { skrot: 'P', nazwa: 'piątek' }, { skrot: 'S', nazwa: 'sobota' }
  ];

  /* słoik dobrych chwil: wymyślone przykłady */
  var CHWILE = [
    'Ciepła herbata po deszczu.',
    'Piosenka, która trafiła w punkt.',
    'Śmiałam się tak, że aż bolał mnie brzuch.',
    'Sprawdzian poszedł lepiej, niż myślałem.',
    'Pies sąsiadów ucieszył się na mój widok.',
    'Ktoś zapytał, jak się czuję, i naprawdę słuchał.',
    'Wyszło słońce, akurat gdy wracałam do domu.',
    'Przyjaciel napisał, że fajnie, że jestem.'
  ];

  /* oddech 4–2–6, tak samo jak „Oddychaj z roślinką” w aplikacji */
  var ODDECH = [
    { nazwa: 'Wdech', podpis: 'nosem, powoli', sekundy: 4, otwarty: true },
    { nazwa: 'Zatrzymaj', podpis: 'bez spinania', sekundy: 2, otwarty: true },
    { nazwa: 'Wydech', podpis: 'ustami, dłużej niż wdech', sekundy: 6, otwarty: false }
  ];

  /* Blog: trzy wymyślone wpisy z prototypu aplikacji (pseudonimy roślin) */
  var WPISY = [
    { nick: 'Mała Mięta', kiedy: '5 godz. temu', glosy: 112, tytul: 'Dziś pierwszy raz od dawna wyszłam na spacer',
      tresc: 'Niby nic, ale przez ostatnie tygodnie nie chciało mi się wychodzić z pokoju. Dziś poszłam do parku na 20 minut i było… okej. Chciałam się tym gdzieś pochwalić.',
      koment: { nick: 'Dzielny Bluszcz', tekst: 'To wcale nie jest nic! Trzymam kciuki za jutrzejszy spacer.' } },
    { nick: 'Senny Kaktus', kiedy: '2 godz. temu', glosy: 48, tytul: 'Jak ogarniacie stres przed sprawdzianem?',
      tresc: 'Jutro mam sprawdzian z matmy i od dwóch dni prawie nie śpię. Uczę się, ale mam wrażenie, że nic nie zostaje w głowie. Macie jakieś sposoby, żeby się wieczorem trochę uspokoić?',
      koment: { nick: 'Ciepła Lawenda', tekst: 'Oddychanie 4–6: cztery sekundy wdech, sześć wydech. Jest w SOS w aplikacji, serio uspokaja.' } },
    { nick: 'Nocny Fiołek', kiedy: '9 godz. temu', glosy: 31, tytul: 'Telefon przed snem. Ktoś też nie umie odłożyć?',
      tresc: 'Kładę się o 23, a o 2 dalej scrolluję. Rano jestem zombie. Próbowaliście czegoś, co naprawdę działa?' }
  ];

  /* Skrytka: słowa, przy których od razu pokazujemy 116 111 (skrót listy z Main_Front-End/js/moderacja.js).
     Tekst jest sprawdzany bez polskich znaków, ze spacją na początku i końcu. To nie jest ocena, tylko podpowiedź pomocy. */
  var KRYZYS = [
    /[^a-z](zabic|zabije|zabilbym|zabilabym) ?sie/, /[^a-z]sie ?(zabic|zabije)/, /[^a-z](chce|chcialbym|chcialabym|wolalbym|wolalabym) ?(juz )?umrzec/,
    /[^a-z]nie ?chce ?(mi sie )?(juz )?zyc/, /[^a-z]nie ?ma ?sensu ?zyc/, /[^a-z]samoboj/, /[^a-z]samookalecz/,
    /[^a-z](pociac|pocielam|pocialem|tne) ?sie/, /[^a-z]sie ?(pociac|potne|tne|okaleczyc|okaleczam)[^a-z]/, /[^a-z]skoncz(e|yc) ?ze ?soba/,
    /[^a-z]powies(ic|ze) ?sie/, /[^a-z]odebrac ?sobie ?zycie/, /[^a-z](lepiej|latwiej) ?(by bylo )?(gdyby|zeby) ?mnie ?nie ?bylo/
  ];

  /* te same słowa i ten sam próg wsparcia (nastrój 1–3) co w aplikacji */
  var SLOWA = ['', 'bardzo ciężko', 'ciężko', 'słabo', 'tak sobie', 'pół na pół', 'w porządku', 'dobrze', 'dobrze', 'bardzo dobrze', 'świetnie'];
  var NISKI = 3;

  var $ = function (id) { return document.getElementById(id); };
  var spokojnie = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var scena = window.PlantScene || null;   // żywa roślinka; bez niej (stara przeglądarka, błąd) reszta strony działa dalej

  /* ================================================================
     Co jest na ekranie: słupki rosną raz, znacznik na pasku zakładek idzie za rozdziałem
     ================================================================ */
  (function () {
    var zywe = [].slice.call(document.querySelectorAll('#tydzien, .wniosek'));
    var znak = $('zakladki-znak'), linki = [].slice.call(document.querySelectorAll('#zakladki a'));
    var KOLEJNOSC = ['dom', 'skrytka', 'tracker', 'testy', 'blog'];
    function zaznacz(miejsce) {
      var i = KOLEJNOSC.indexOf(miejsce);
      znak.style.setProperty('--o', i < 0 ? 0 : 1);
      if (i >= 0) znak.style.setProperty('--i', i);
      linki.forEach(function (l) { l.dataset.do === miejsce ? l.setAttribute('aria-current', 'true') : l.removeAttribute('aria-current'); });
    }
    if (!('IntersectionObserver' in window)) { zywe.forEach(function (e) { e.classList.add('zywe'); }); return; }
    var raz = new IntersectionObserver(function (wpisy) {
      wpisy.forEach(function (w) { if (w.isIntersecting) { w.target.classList.add('zywe'); raz.unobserve(w.target); } });
    }, { threshold: .35 });
    zywe.forEach(function (e) { raz.observe(e); });
    /* rozdział „jest na ekranie”, gdy przecina wąski pas w środku okna */
    var widoczne = [];
    var srodek = new IntersectionObserver(function (wpisy) {
      wpisy.forEach(function (w) {
        var m = w.target.dataset.miejsce, i = widoczne.indexOf(m);
        if (w.isIntersecting && i < 0) widoczne.push(m);
        if (!w.isIntersecting && i >= 0) widoczne.splice(i, 1);
      });
      zaznacz(widoczne.length ? widoczne[widoczne.length - 1] : '');
    }, { rootMargin: '-48% 0px -48% 0px' });
    document.querySelectorAll('[data-miejsce]').forEach(function (e) { srodek.observe(e); });
  })();

  /* ================================================================
     Kolor roślinki: zmienia motyw całej strony (te same sześć kolorów co w aplikacji)
     ================================================================ */
  document.querySelectorAll('input[name="motyw"]').forEach(function (r) {
    r.addEventListener('change', function () {
      if (!MOTYWY[r.value]) return;
      document.documentElement.setAttribute('data-motyw', r.value);
      $('kolor-nazwa').textContent = MOTYWY[r.value];
      window.dispatchEvent(new Event('themechange'));   // roślinka na canvasie przebarwia się płynnie i szeleści
    });
  });

  /* ================================================================
     Podlewanie (ekran Dom): suwak nastroju, deszcz, liść za dziś
     ================================================================ */
  var suwak = $('nastroj'), stan = $('pokaz-stan'), liczba = $('nastroj-liczba'), podlan = 0;

  function pokazNastroj() {
    var v = +suwak.value;
    liczba.textContent = v;
    $('nastroj-slowo').textContent = SLOWA[v];
    suwak.style.setProperty('--p', ((v - 1) / 9 * 100).toFixed(1) + '%');
    suwak.setAttribute('aria-valuetext', v + ' na 10, ' + SLOWA[v]);
    $('pokaz-wsparcie').hidden = v > NISKI;
  }
  suwak.addEventListener('input', function () {
    pokazNastroj();
    liczba.classList.remove('pyk'); void liczba.offsetWidth; liczba.classList.add('pyk');
    if (scena) scena.rustle(.3);   // liście reagują na suwak, jak w aplikacji na pisanie
  });
  pokazNastroj();

  /* roślinka wyrasta z nasionka zaraz po wejściu na stronę: to jedyny ruch, który zaczyna się sam */
  if (scena) setTimeout(function () { scena.setGrowth(1.3); }, spokojnie ? 0 : 500);

  $('podlej-btn').addEventListener('click', function () {
    var v = +suwak.value;
    podlan++;
    /* pierwsze podlanie: dorasta korona i pąki; drugie: rozkwit. Roślinka rośnie zawsze, także w trudny dzień. */
    if (scena) { scena.water(); scena.setGrowth(podlan === 1 ? 1.9 : 3); }
    stan.classList.add('podlane');
    stan.textContent = 'Podlane · ' + v + '/10 · ' + SLOWA[v] + '. ' + (podlan === 1
      ? 'Roślinka rośnie, a w Trackerze niżej doszedł słupek. Podlej jeszcze raz, żeby zakwitła.'
      : 'Zakwitła. W aplikacji kwiat otwiera się po trzech podlaniach w tygodniu.');
    tydzien(v);
  });

  /* ================================================================
     Tracker: tydzień w skrócie. Sześć wymyślonych dni i dzisiejszy z podlewania wyżej.
     ================================================================ */
  function tydzien(dzisiaj) {
    var teraz = new Date().getDay(), suma = 0, ile = 0;
    var html = TYDZIEN.map(function (v, i) {
      var dzien = (teraz - (TYDZIEN.length - i) + 14) % 7;
      suma += v; ile++;
      return '<li aria-label="' + DNI[dzien].nazwa + ': ' + v + ' na 10"><span aria-hidden="true">' + v + '</span>' +
        '<span class="sl-b" style="--v:' + v + ';--n:' + i + '"></span><span aria-hidden="true">' + DNI[dzien].skrot + '</span></li>';
    }).join('');
    if (dzisiaj) {
      suma += dzisiaj; ile++;
      html += '<li class="dzis nowy" aria-label="dziś: ' + dzisiaj + ' na 10"><span aria-hidden="true">' + dzisiaj + '</span>' +
        '<span class="sl-b" style="--v:' + dzisiaj + '"></span><span aria-hidden="true">dziś</span></li>';
    } else {
      html += '<li class="dzis czeka" aria-label="dziś: jeszcze bez wpisu"><span aria-hidden="true">&nbsp;</span>' +
        '<span class="sl-b"></span><span aria-hidden="true">dziś</span></li>';
    }
    $('slupki').innerHTML = html;
    $('tydzien-srednia').textContent = (suma / ile).toFixed(1).replace('.', ',');
    $('tydzien-opis').textContent = dzisiaj ? 'średnia z 7 dni, razem z dzisiejszym' : 'średnia z 6 dni';
    if (dzisiaj) $('tydzien-dzis').textContent = 'Dzisiejszy słupek to Twoje podlanie: ' + dzisiaj + '/10. Sześć pozostałych dni jest wymyślonych.';
  }
  tydzien(0);

  /* „Pasuje do mnie” / „Nie pasuje”: w aplikacji odpowiedź zostaje przy wniosku, tutaj tylko na ekranie */
  var wnioskowe = [].slice.call(document.querySelectorAll('[data-wniosek]'));
  wnioskowe.forEach(function (b) {
    b.addEventListener('click', function () {
      var wybrany = b.getAttribute('aria-pressed') !== 'true';
      wnioskowe.forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
      b.setAttribute('aria-pressed', wybrany ? 'true' : 'false');
      $('wniosek-stan').textContent = !wybrany ? 'Przykładowe dane. W aplikacji pierwszy wniosek pojawia się po około trzech tygodniach wpisów.'
        : b.dataset.wniosek === 'tak' ? 'Zapamiętane. W aplikacji taki wniosek zostaje na ekranie i możesz go sprawdzić przez tydzień.'
        : 'Jasne. W aplikacji taki wniosek znika na 60 dni i możesz to cofnąć.';
    });
  });

  /* ================================================================
     Skrytka: myśl zostaje w pamięci tej strony. Niczego nie wysyłamy i niczego nie zapisujemy.
     ================================================================ */
  (function () {
    var pole = $('mysl'), stanM = $('mysl-stan'), lista = $('mysli'), lot = $('lot'), schowane = [];

    function bezOgonkow(t) { return t.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, ''); }
    function ciezkie(t) { t = ' ' + bezOgonkow(t) + ' '; return KRYZYS.some(function (re) { return re.test(t); }); }
    /* jak w aplikacji: takie słowa niczego nie blokują, ale numer 116 111 pokazuje się od razu */
    pole.addEventListener('input', function () { $('mysl-wsparcie').hidden = !ciezkie(pole.value); });

    function pusta() {
      if (pole.value.trim()) return false;
      stanM.textContent = 'Najpierw coś napisz. Wystarczy jedno słowo.';
      pole.focus();
      return true;
    }
    function rysuj() {
      lista.textContent = '';
      schowane.forEach(function (tekst, i) {
        var li = document.createElement('li'), p = document.createElement('p'), b = document.createElement('button');
        p.textContent = tekst;            // textContent: wpisany tekst nigdy nie jest traktowany jak HTML
        b.type = 'button'; b.textContent = 'Usuń';
        b.setAttribute('aria-label', 'Usuń myśl: ' + tekst.slice(0, 40));
        b.addEventListener('click', function () { schowane.splice(i, 1); rysuj(); stanM.textContent = 'Usunięta.'; });
        li.appendChild(p); li.appendChild(b); lista.appendChild(li);
      });
    }

    $('mysl-pusc').addEventListener('click', function () {
      if (pusta()) return;
      pole.value = '';
      lot.classList.remove('leci');
      void lot.getBoundingClientRect();
      lot.classList.add('leci');
      stanM.textContent = 'Poleciała z wiatrem. Nic nie zostało zapisane.';
    });
    $('mysl-schowaj').addEventListener('click', function () {
      if (pusta()) return;
      schowane.unshift(pole.value.trim());
      schowane.length = Math.min(schowane.length, 3);
      pole.value = '';
      rysuj();
      stanM.textContent = 'Schowana. Zostaje tylko na tej stronie i zniknie po odświeżeniu.';
    });

    /* słoik dobrych chwil: stuknięcie losuje jedną z wymyślonych chwil, bez powtórki pod rząd */
    var sloik = $('sloik'), chwila = $('sloik-chwila'), ostatnia = -1;
    sloik.addEventListener('click', function () {
      var n;
      do { n = Math.floor(Math.random() * CHWILE.length); } while (n === ostatnia);
      ostatnia = n;
      chwila.textContent = '„' + CHWILE[n] + '”';
      chwila.classList.add('chwila');
      sloik.classList.remove('blysk');
      void sloik.getBoundingClientRect();
      sloik.classList.add('blysk');
    });
  })();

  /* ================================================================
     Oddech: trzy oddechy 4–2–6, potem samo się kończy. Najważniejszy jest tekst, kwiat tylko go ilustruje.
     ================================================================ */
  (function () {
    var guzik = $('oddech-btn'), faza = $('oddech-faza'), pod = $('oddech-pod'), kwiatO = $('oddech-kwiat');
    var zegar = null, trwa = false;

    function koniec(tekst, podpis) {
      clearTimeout(zegar); trwa = false; $('oddech').classList.remove('trwa');
      kwiatO.style.setProperty('--t', '1s');
      kwiatO.classList.remove('otwarty');
      faza.textContent = tekst; pod.textContent = podpis;
      guzik.textContent = 'Jeszcze raz';
    }
    function krok(n) {
      if (n >= ODDECH.length * 3) { koniec('Dobrze.', 'W aplikacji trwa to minutę, z dźwiękiem deszczu albo lasu.'); return; }
      var f = ODDECH[n % ODDECH.length], zostalo = f.sekundy;
      kwiatO.style.setProperty('--t', f.sekundy + 's');
      kwiatO.classList.toggle('otwarty', f.otwarty);
      faza.textContent = f.nazwa;
      (function tik() {
        pod.textContent = f.podpis + ' · ' + zostalo;
        if (zostalo-- > 1) zegar = setTimeout(tik, 1000); else zegar = setTimeout(function () { krok(n + 1); }, 1000);
      })();
    }
    guzik.addEventListener('click', function () {
      if (trwa) { koniec('Usiądź wygodnie', 'Trzy spokojne oddechy, około pół minuty.'); guzik.textContent = 'Zacznij'; return; }
      trwa = true; guzik.textContent = 'Zakończ'; $('oddech').classList.add('trwa');
      krok(0);
    });
  })();

  /* ================================================================
     Testy: jedno zdanie z testu osobowości i punkt między dwoma biegunami
     ================================================================ */
  document.querySelectorAll('input[name="zdanie"]').forEach(function (r) {
    r.addEventListener('change', function () {
      $('bieguny').hidden = false;
      $('punkt').style.setProperty('--x', (6 + (r.value - 1) * 22) + '%');
    });
  });

  /* ================================================================
     Blog: trzy wymyślone wpisy. Rozwijanie to zwykłe <details>, skrypt liczy tylko „Dobrze, że piszesz”.
     ================================================================ */
  $('wpisy').innerHTML = WPISY.map(function (w, i) {
    return '<li><details><summary><span class="nick">' + w.nick + ' · ' + w.kiedy + '</span><span class="tytul">' + w.tytul + '</span></summary>' +
      '<div class="wpis-tresc"><p>' + w.tresc + '</p>' +
      (w.koment ? '<p class="koment"><b>' + w.koment.nick + '</b>' + w.koment.tekst + '</p>' : '') +
      '<button type="button" class="glos" data-wpis="' + i + '" aria-pressed="false">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>' +
      '<span>Dobrze, że piszesz · <b>' + w.glosy + '</b></span></button></div></details></li>';
  }).join('');
  $('wpisy').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.glos') : null;
    if (!b) return;
    var w = WPISY[+b.dataset.wpis], dany = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', dany ? 'true' : 'false');
    b.querySelector('b').textContent = w.glosy + (dany ? 1 : 0);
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
