/*
 * Strona główna, wersja 2 — roślinka na górze ekranu (canvas 2D w .stage).
 *
 * Roślinka jest od razu dorosła: po wejściu sama wyrasta (ok. 2 s) — łodyga, 7 odnóg (po jednej na każdy dzień
 * tygodnia) i kwiat na czubku. Liść na końcu odnogi pokazuje, jaki był dzień: większy i żywszy = lepszy dzień.
 * Dzisiejsza odnoga to pąk, który rozwija się po podlaniu. Dzień bez podlania = mały, uśpiony pąk (bez więdnięcia).
 * Kwiat jest otwarty przy co najmniej 3 podlaniach w ostatnich 7 dniach, inaczej zamyka się w pąk.
 * Po wejściu najstarszy liść (sprzed 8 dni) odpada i spływa na ziemię — okno 7 dni przesuwa się codziennie.
 *
 * Przewijanie ożywia roślinkę:
 *   • szybkość przewijania = wiatr (liście szumią),
 *   • sekcja „Twój tydzień” na ekranie → podpisy dni + fala podświetlenia przez liście dni,
 *   • sekcja „Myśl na dziś” → kwiat rozbłyska i sypie płatkami,
 *   • powitanie znika, a scena lekko się zmniejsza, żeby zrobić miejsce na treść.
 * Podlewanie: deszcz, światło w górę łodygi, kropelki zostające na liściach, dzisiejszy pąk rozwija się w liść.
 * Stuknięcie w liść dnia podświetla go i zgłasza zdarzenie 'dayselect'.
 * Tło sceny zależy od pory dnia (rano ciepłe światło, wieczorem więcej świetlików, w nocy gwiazdki).
 *
 * Kolory z motywu (css/tokens.css, --plant-*), płynna zmiana po 'themechange'.
 * ?widok=… — bez animacji (zrzuty, podgląd dla zespołu).
 *
 * MAŁA PLANETA (aplikacja.html, redesign): roślinka stoi na małej, okrągłej planecie, a każda zakładka to miejsce na niej
 * (Dom — roślinka, Skrytka — słoik ze świetlikami, Tracker — 7 kamieni tygodnia, Testy — drogowskaz, Blog — kiełki innych).
 * Zmiana zakładki (zdarzenie `tabchange` z js/app.js) obraca planetę, aż wybrane miejsce będzie na górze; w trakcie obrotu
 * przez scenę przechodzi mgła. Na telefonie poza Dom scena jest niższa (--stage-compact). Niebo idzie za porą dnia
 * (rano, dzień, wieczór, noc; tryb nocny = zawsze noc) — pora trafia do <html data-pora>, żeby CSS mógł np. zapalić SOS
 * jak latarnię. Podgląd pory: ?pora=rano|dzien|wieczor|noc. Stuknięcie w miejsce na planecie przełącza zakładkę.
 * API (window.Home2Scene): start({ days, labels, missed }), water(mood?), select(i), isWatered(), debugAdvance(sec)
 *   water(mood) — mood 1–10 z pytań podlewania ustala wielkość dzisiejszego liścia (bez niego: średni liść).
 *   full(t, fast) — 0–1: scena rośnie do pełnego ekranu (telefon; aplikacja pociąga w dół na górze strony).
 * ŻYWA PLANETA (<html data-uklad="d">, telefon i tablet): cały ekran to jeden świat. Powierzchnia planety ma kolor --ground, tego samego
 * koloru jest tło treści, więc nie ma karty — treść leży na planecie. Przy przewijaniu scena nie znika, tylko zwija się do paska
 * (--band-h) z małą, wciąż żywą roślinką. Wszystkie miejsca stoją obok siebie na horyzoncie, roślinka jest widoczna na każdej zakładce.
 *   nudge() — roślinka reaguje (wiatr, świetliki), np. gdy ktoś stuknie „Podlej roślinkę”.
 * CISZA (zasada po opiniach użytkowników: „za dużo się dzieje”): na scenie jest roślinka i co najwyżej miejsce bieżącej zakładki.
 * Bez plam światła, spadających listków, samoczynnych płatków i innych miejsc na horyzoncie. Ruch pojawia się w odpowiedzi na dotyk.
 * <div class="stage" data-blisko> (aplikacja.html) — na telefonie roślinka jest większa („bliżej”), lekko w prawo od powitania,
 * a canvas ma wysokość całego ekranu, żeby scena mogła urosnąć do pełnego ekranu.
 */
(function () {
  'use strict';

  const canvas = document.getElementById('plant');
  const stage = document.getElementById('stage');
  if (!canvas || !canvas.getContext) { window.Home2Scene = { start() {}, water() {}, select() {}, isWatered: () => false }; return; }
  let ctx = canvas.getContext('2d');
  const closeUp = stage.hasAttribute('data-blisko');
  // JEDEN ŚWIAT (komputer, <div class="stage" data-swiat>, css/pulpit.css): niebo i planeta na całą szerokość, roślinka w lewej części,
  // treść leży na niebie jako matowa tafla — bez szwu między roślinką a interfejsem
  const swiat = stage.hasAttribute('data-swiat');
  const PLANT_X = .27;                                           // gdzie stoi roślinka (ułamek szerokości sceny)
  const zywa = document.documentElement.dataset.uklad === 'd';   // kierunek „Żywa planeta” (css/zywa.css)
  const fadeEl = document.getElementById('stage-fade');
  // ŚCIEŻKA (<html data-sciezka>, css/sciezka.css): planeta z bliska, tekst leży na niebie. Opis w bloku „Ścieżka” niżej.
  const sciezka = zywa && document.documentElement.hasAttribute('data-sciezka');
  const skyCanvas = document.getElementById('sky');
  const mainCtx = ctx, skyCtx = sciezka && skyCanvas ? skyCanvas.getContext('2d') : null;

  const view = new URLSearchParams(location.search).get('widok');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches || !!view;
  const motion = reduceMotion ? 0 : 1;
  const TAU = Math.PI * 2;

  // ================================================================
  //  Pomocnicze
  // ================================================================
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
  const easeInOut = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOutBack = t => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
  const flipScale = phi => { const c = Math.cos(phi); return (c < 0 ? -1 : 1) * Math.max(.2, Math.abs(c)); };
  const approach = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
  const seeded = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rnd = seeded(20260930);
  const rand = (a, b) => a + Math.random() * (b - a);
  const srand = (a, b) => a + rnd() * (b - a);

  // ================================================================
  //  Kolory z motywu
  // ================================================================
  const hex = h => {
    h = (h || '').trim().replace('#', '');
    if (h.length === 3) h = h.replace(/./g, c => c + c);
    const n = parseInt(h, 16) || 0x888888;
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  };
  const mixC = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const WHITE = [255, 255, 255];
  const tint = (c, t) => mixC(c, WHITE, t);
  const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

  // OKLCH: jasność i nasycenie da się tu ustawić niezależnie od odcienia.
  // Mieszanie bieli z bladym kolorem w RGB dawało szarawy, „brudny” grunt; tu bierzemy sam odcień motywu i nadajemy mu czysty pastel.
  const toLin = v => { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  const fromLin = v => 255 * clamp(v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - .055);
  function rgbToOklch(c) {
    const [r, g, b] = c.map(toLin);
    const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
    const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
    const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
    const L = .2104542553 * l + .793617785 * m - .0040720468 * s;
    const A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s;
    const B = .0259040371 * l + .7827717662 * m - .808675766 * s;
    return [L, Math.hypot(A, B), Math.atan2(B, A)];
  }
  function oklchToRgb(L, C, h) {
    const A = C * Math.cos(h), B = C * Math.sin(h);
    const l = Math.pow(L + .3963377774 * A + .2158037573 * B, 3);
    const m = Math.pow(L - .1055613458 * A - .0638541728 * B, 3);
    const s = Math.pow(L - .0894841775 * A - 1.291485548 * B, 3);
    return [
      fromLin(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s),
      fromLin(-1.2684380046 * l + 2.6097574011 * m - .3413193965 * s),
      fromLin(-.0041960771 * l - .7034186147 * m + 1.707614701 * s),
    ];
  }
  // Grunt w dzień: bardzo jasny, ale wyraźnie w kolorze roślinki (L = 0,964, C = 0,026). Nocą zostaje stare mieszanie.
  function uiGroundOf(sheet, ground, k) {
    if (k < .2) return mixC(sheet, ground, k);
    const h = rgbToOklch(ground)[2];
    return oklchToRgb(.964, .026, h);
  }

  function readPalette() {
    const cs = getComputedStyle(document.documentElement);
    const v = name => hex(cs.getPropertyValue(name));
    return {
      stem: v('--plant-stem'), l1: v('--plant-leaf-1'), l2: v('--plant-leaf-2'), l3: v('--plant-leaf-3'),
      flower: v('--plant-flower'), tip: v('--plant-flower-tip'), core: v('--plant-core'),
      ground: v('--plant-ground'), glow: v('--plant-glow'),
      primary: v('--primary'), muted: v('--text-muted'),
      water: mixC(v('--accent-light'), WHITE, .2),
      bokeh: [v('--mist'), v('--mint'), v('--accent-light'), v('--plant-flower')],
      bg: v('--bg'), mist: v('--mist'), accent: v('--accent-light'), sheet: v('--sheet'),
      // grunt: powierzchnia planety i tło treści to ten sam kolor (zapisywany do --ground, żeby CSS i canvas się nie rozjechały)
      uiGround: uiGroundOf(v('--sheet'), v('--plant-ground'), parseFloat(cs.getPropertyValue('--ground-k')) || .4),
    };
  }
  const lerpDeep = (a, b, t) => typeof a[0] === 'number' ? mixC(a, b, t) : a.map((x, i) => lerpDeep(x, b[i], t));
  function lerpPalette(a, b, t) { const o = {}; for (const k in a) o[k] = lerpDeep(a[k], b[k], t); return o; }
  let pal = readPalette(), palFrom = pal, palTo = pal, palT = 1;
  // POKOJE (?uklad=e, <html data-pokoje>): każda zakładka ma własny, delikatny odcień gruntu, żeby było widać, w którym „pokoju” jesteś.
  // Skrytka: ciepłe światło (wsparcie, dobre chwile) · Tracker: jaśniej i neutralnie (czytanie wykresów) · Blog: odrobina motywu.
  // [kolor z palety, ile w trybie dziennym, ile w nocnym]. Grunt przechodzi płynnie przy zmianie zakładki.
  const pokoje = zywa && document.documentElement.hasAttribute('data-pokoje');
  const ROOM = { skrytka: ['core', .14, .07], tracker: ['sheet', .55, 0], blog: ['primary', .09, .08] };
  let roomFromC = null, roomTo = null, roomT = 1, lastGround = '';
  function roomColor(tab) {
    const r = pokoje && ROOM[tab];
    return r ? mixC(pal.uiGround, pal[r[0]], darkMode() ? r[2] : r[1]) : pal.uiGround;
  }
  const groundNow = () => (roomTo == null ? pal.uiGround : roomT >= 1 || !roomFromC ? roomColor(roomTo) : mixC(roomFromC, roomColor(roomTo), easeInOut(roomT)));
  const markGround = () => {
    if (!zywa) return;
    if (sciezka) { scPaint(); return; }
    const s = `rgb(${groundNow().map(c => Math.round(c)).join(',')})`;
    if (s !== lastGround) { lastGround = s; document.documentElement.style.setProperty('--ground', s); }
  };

  // Kolory liścia: ton (0 = młody/jasny … 1 = dojrzały/ciemny) i żywość (0 = blady … 1 = soczysty)
  function leafColors(tone, vivid, hue = 0) {
    let base = mixC(mixC(pal.l3, pal.l2, clamp(tone * 1.6)), pal.l1, clamp(tone * 1.4 - .4));
    base = hue > 0 ? mixC(base, pal.l3, hue) : mixC(base, pal.l1, -hue);
    const lively = mixC(tint(base, .62), base, .2 + .8 * vivid);
    return {
      light: rgba(tint(lively, .07)),
      mid: rgba(lively),
      dark: rgba(mixC(lively, pal.stem, .2 + .1 * tone)),
      edge: rgba(mixC(lively, pal.stem, .55), .35),
      vein: rgba(tint(lively, .45), .3),
    };
  }

  const fireflySprite = document.createElement('canvas');
  fireflySprite.width = fireflySprite.height = 64;
  {
    const g = fireflySprite.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,250,230,1)');
    gr.addColorStop(.1, 'rgba(255,216,135,1)');
    gr.addColorStop(.24, 'rgba(246,184,106,.6)');
    gr.addColorStop(.55, 'rgba(246,184,106,.16)');
    gr.addColorStop(1, 'rgba(246,184,106,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  }
  const bokehSprites = [0, 1, 2, 3].map(() => { const c = document.createElement('canvas'); c.width = c.height = 128; return c; });
  function paintBokeh() {
    bokehSprites.forEach((c, i) => {
      const g = c.getContext('2d'), col = pal.bokeh[i];
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, rgba(col, 1));
      gr.addColorStop(.55, rgba(col, .45));
      gr.addColorStop(1, rgba(col, 0));
      g.clearRect(0, 0, 128, 128);
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
    });
  }

  // ================================================================
  //  Pora dnia (tło sceny)
  // ================================================================
  const now0 = new Date();
  const PORY = { rano: 'morning', dzien: 'day', wieczor: 'evening', noc: 'night' };
  const poraParam = PORY[new URLSearchParams(location.search).get('pora')];
  const hour = poraParam ? { morning: 8, day: 13, evening: 19, night: 23 }[poraParam] : now0.getHours() + now0.getMinutes() / 60;
  const DAYPART = poraParam || (hour >= 5 && hour < 11 ? 'morning' : hour >= 11 && hour < 17 ? 'day' : hour >= 17 && hour < 21 ? 'evening' : 'night');
  const FIREFLY_N = { morning: 7, day: 6, evening: 14, night: 18 }[DAYPART];

  // ================================================================
  //  Stan
  // ================================================================
  let W = 0, H = 0, CW = 0, CH = 0, wide = false, stageMax = 0;
  let stageH = 0, baseX = 0, baseY = 0, S = 2, topReserve = 110;
  let clock = 0, lastMs = performance.now(), wind = 0, lastScroll = window.scrollY;
  let started = false;

  const st = { intro: 0, shrink: 0, greet: 0, labels: 0, awake: 1, full: 0, band: 0 };
  let fullTarget = 0, fullRate = 6;
  let days = [], labels = [], missed = [];
  let fallen = null, fallDone = false, twig0 = null;
  let todayMood = null;                                           // nastrój z dzisiejszego podlewania
  let wateredAt = null, wetAt = -99, sel = -1, selAt = -10, flareAt = -10, pulseAt = null;
  let waveAt = -10, weekIn = false, quoteIn = false, bloomFlashAt = -10;
  const drops = [], rings = [], petals = [], sparks = [];
  const leafPos = [];
  const pointer = { x: 0, y: 0, active: false };

  // Planeta: miejsca zakładek co 72° (kolejność jak w pasku zakładek). worldAng = obrót świata (0 = Dom na górze).
  const PLACES = ['dom', 'skrytka', 'tracker', 'testy', 'blog'];
  const STEP = TAU / PLACES.length;
  let R = 200, U = 1.5;                                         // promień planety (px) i skala miejsc
  let worldAng = 0, rotFrom = 0, rotTo = 0, rotT = 1, fog = 0;
  let compact = 0, compactTarget = 0, compactH = 220, firstPlace = true, curTab = 'dom';
  // Żywa planeta (telefon): miejsca stoją na planecie jedno za drugim, co `arc` pikseli, w kolejności zakładek.
  // Zmiana zakładki obraca planetę jak na komputerze: mijane miejsca przesuwają się po horyzoncie,
  // a po zatrzymaniu widać tylko miejsce bieżącej zakładki (w Domu samą roślinkę).
  const SLOT = { dom: 0, skrytka: 1, tracker: 2, testy: 3, blog: 4 };
  let rotDur = .9;
  let bandH = 104, worldSlot = 0, arc = 70, bandOn = false, prevTab = null, placeT = 1, bumpAt = -9;
  const onPlanet = () => zywa && !wide;
  const placeAng = id => (onPlanet() ? SLOT[id] * arc / R : PLACES.indexOf(id) * STEP);
  const placePos = [];                                          // pozycje miejsc na ekranie (do stukania)
  const TUFTS = Array.from({ length: 30 }, (_, i) => ({ a: (i + .5) / 30 * TAU + srand(-.06, .06), h: srand(2.4, 4.6), tone: srand(.2, .9), flower: rnd() < .22 }))
    .filter(t => PLACES.every((_, k) => Math.abs(Math.atan2(Math.sin(t.a - k * STEP), Math.cos(t.a - k * STEP))) > .16));

  const bokeh = Array.from({ length: 5 }, (_, i) => ({ nx: rand(0, 1), ny: rand(0, 1), r: rand(70, 150), spr: i % 4, a: rand(.16, .28), f: rand(.03, .07), ph: rand(0, TAU) }));
  const floaters = Array.from({ length: 6 }, () => ({ nx: rand(0, 1), ny: rand(0, 1), len: rand(12, 18), tone: rand(0, .6), f: rand(.15, .3), ph: rand(0, TAU), fall: rand(5, 10), rot: rand(0, TAU), spin: rand(-.35, .35), al: rand(.2, .34), wr: rand(.36, .44), curl: rand(-.5, .5) }));
  const fireflies = Array.from({ length: FIREFLY_N }, () => ({ cx: rand(-40, 40), cy: rand(-100, -10), rx: rand(6, 18), ry: rand(4, 12), sp: rand(.25, .55) * (Math.random() < .5 ? -1 : 1), ph: rand(0, TAU), size: rand(18, 28), bs: rand(.9, 1.9), bp: rand(0, TAU) }));
  const stars = Array.from({ length: 30 }, () => ({ nx: rand(0, 1), ny: rand(0, .55), r: rand(.6, 1.5), ph: rand(0, TAU), sp: rand(.6, 1.6) }));
  // Tryb nocny (js/theme.js): zawsze nocne niebo z gwiazdami i księżycem
  const darkMode = () => !!(window.Theme && window.Theme.isDark && window.Theme.isDark());
  // Ścieżka: stan kamery i kolory nieba / planety (liczone w scPaint, zapisywane też do CSS)
  const contentEl = document.getElementById('content');
  const sc = { pageW: 0, dockX: -1, hero: 1, side: 0, skyRot: 0, col: 48, hmax: 44, lift: 9, hz: 120, gy: 0, tabH: 74, dockH: 150, h: [0, 0, 0, 0, 0, 0, 0], init: false, dockHero: -1 };
  let SC = null, scCss = '';
  // Samouczek (js/samouczek.js): przy pierwszej wizycie miejsce zakładki wyrasta z ziemi i jest większe, dopóki trwa podpowiedź
  const hint = { on: false, k: 0, t: 1 };
  // Ścieżka: ciemne niebo = ciemna aplikacja (js/theme.js), więc „noc” to po prostu tryb ciemny
  const nightSky = () => (sciezka ? darkMode() : darkMode() || DAYPART === 'night');
  // Ścieżka: pora nieba. Tryb ciemny w dzień daje noc, tryb „Dzienny” wieczorem daje dzień — tekst zawsze leży na pasującym niebie.
  const skyPart = () => (darkMode() ? (DAYPART === 'evening' ? 'evening' : 'night') : DAYPART === 'morning' ? 'morning' : 'day');
  function markPora() {
    if (sciezka) {
      document.documentElement.dataset.pora = { morning: 'rano', day: 'dzien', evening: 'wieczor', night: 'noc' }[skyPart()];
      return;
    }
    document.documentElement.dataset.pora = nightSky() ? 'noc' : { morning: 'rano', day: 'dzien', evening: 'wieczor' }[DAYPART];
    // jasny tryb o prawdziwej nocy: niebo ciemne, ale karta z treścią jasna (css/planeta.css)
    document.documentElement.classList.toggle('noc-jasny', nightSky() && !darkMode());
  }
  markPora();
  markGround();

  // ================================================================
  //  Roślina (jednostki: pełna wysokość ≈ 100; y w górę ujemne)
  // ================================================================
  const FULL_H = 96;
  // Kształt rośliny jest naturalny i niesymetryczny, ale stały (losowanie z ziarnem — zawsze ta sama roślinka).
  const FLIP = rnd() < .5 ? -1 : 1;                                   // w którą stronę się przechyla
  const LEAN = srand(6, 10) * FLIP;
  const STEM_CP = [
    [0, 0], [srand(-2.4, -.8) * FLIP, -.16], [srand(.6, 2) * FLIP, -.33], [LEAN * .22 + srand(-1.2, 1.2), -.5],
    [LEAN * .5 + srand(-1, 1), -.67], [LEAN * .8, -.84], [LEAN * .95, -.95], [LEAN, -1],
  ];
  // Łodyga jako gładka krzywa (Catmull-Rom) z parametrem po długości
  function stemP(h) {
    const k = h / FULL_H;
    const cp = STEM_CP.map(([x, y]) => [x * k, y * h]);
    const pts = [];
    for (let i = 0; i < cp.length - 1; i++) {
      const p0 = cp[i - 1] || cp[i], p1 = cp[i], p2 = cp[i + 1], p3 = cp[i + 2] || p2;
      for (let s = i ? 1 : 0; s <= 8; s++) {
        const t = s / 8, t2 = t * t, t3 = t2 * t;
        pts.push([0, 1].map(c => .5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
      }
    }
    const L = [0];
    for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts, L, tot: L[L.length - 1] || 1 };
  }
  function stemRaw(P, t) {
    const d = clamp(t) * P.tot;
    let i = 1;
    while (i < P.L.length - 1 && P.L[i] < d) i++;
    const f = (d - P.L[i - 1]) / ((P.L[i] - P.L[i - 1]) || 1);
    return [lerp(P.pts[i - 1][0], P.pts[i][0], f), lerp(P.pts[i - 1][1], P.pts[i][1], f)];
  }

  // Odnogi dni: im nowszy dzień, tym wyżej. Odstępy, kąty i długości nierówne; niższe (starsze) opadają.
  const DAY_T0 = [.19, .28, .37, .47, .57, .67, .78];
  const SIDES = [1, -1, -1, 1, -1, 1, -1].map(v => v * FLIP);
  const dayTwig = Array.from({ length: 7 }, (_, i) => ({
    t: DAY_T0[i] + srand(-.015, .015), side: SIDES[i],
    spread: srand(.95, 1.35) - i * .03,            // odchylenie od łodygi
    droop: (1 - i / 6) * .32 + srand(0, .14),      // grawitacja: starsze odnogi są cięższe
    lenK: srand(.82, 1.18),
    leafDroop: srand(.12, .4),
    curl: srand(-.6, .6), fold: srand(.1, .45), ph: srand(0, TAU),
    // różnorodność: część liści wąska i długa, część szersza; różna wielkość i odcień
    shape: i === 1 || i === 4 ? 'lance' : 'ovate', wr: i === 1 || i === 4 ? srand(.28, .33) : srand(.36, .46),
    sizeK: srand(.82, 1.15), toneK: srand(-.15, .15),
    serr: rnd() < .5 ? 1 : 0, hue: srand(-.3, .3),
    beads: Array.from({ length: 3 }, () => [srand(.35, .8), srand(-.35, .35), srand(.6, 1)]),
    // drobne listki po drodze (nie oznaczają dni — robią roślinkę gęstszą)
    extra: Array.from({ length: i < 5 ? (rnd() < .6 ? 1 : 2) : 1 }, (_, e) => ({ f: srand(.35, .65), side: e % 2 ? 1 : -1, len: srand(4.5, 7), tone: srand(.4, .8), wr: srand(.34, .42), curl: srand(-.5, .5), ph: srand(0, TAU) })),
  }));
  const dayLeaf = dayTwig;   // (zgodność nazw w rysowaniu)

  // Liście na łodydze: gęsta, nierówna kępa u dołu, pojedyncze wyżej, młode przy czubku
  // (dolne liście łukiem w górę i na boki, za łodygą — nie opadają do ziemi jak „nogi”)
  const STEM_LEAVES = [
    { t: .07, side: -1, len: 15, spread: 1.08, droop: .05, tone: 1, wr: .42, behind: true },
    { t: .09, side: 1, len: 13.5, spread: 1.0, droop: .04, tone: .95, wr: .41, behind: true },
    { t: .135, side: -1, len: 10, spread: .88, droop: .02, tone: .85, wr: .4 },
    { t: .42, side: 1, len: 6, spread: .95, tone: .55, wr: .38 },
    { t: .62, side: -1, len: 5.5, spread: .9, tone: .45, wr: .36 },
    { t: .86, side: 1, len: 7.5, spread: .75, tone: .25, wr: .3, shape: 'lance' },
    { t: .93, side: -1, len: 6.5, spread: .62, tone: .15, wr: .28, shape: 'lance' },
  ].map(l => ({ ...l, side: l.side * FLIP, t: l.t + srand(-.01, .01), len: l.len * srand(.9, 1.1), curl: srand(-.5, .5), fold: srand(.15, .5), ph: srand(0, TAU), serr: l.shape ? 0 : 1, beads: Array.from({ length: 2 }, () => [srand(.35, .8), srand(-.35, .35), srand(.6, 1)]) }));

  // Zapasowy pąk przy czubku (po przeciwnej stronie niż przechył)
  const SPARE_BUD = { t: .9, side: -FLIP, spread: .75, len: 7 };

  // Źdźbła trawy i kamyki przy ziemi
  const GRASS = Array.from({ length: 9 }, (_, i) => ({ x: (i / 8 - .5) * 30 + srand(-2, 2), h: srand(3.5, 7.5), lean: srand(-.5, .5), ph: srand(0, TAU), tone: srand(.2, .9) }));
  const PEBBLES = [{ x: -11, r: 1.6 }, { x: 13, r: 1.2 }, { x: 8.5, r: .8 }];

  // Łodyga prawie sztywna: kołysze się tylko lekko u góry (szeleszczą głównie liście)
  function toScreen(x, y) {
    const hh = clamp(-y / 100, 0, 1.2);
    const calm = Math.sin(clock * .55 + y * .02) * .6 + Math.sin(clock * 1.3 + y * .05) * .18;
    const rustle = Math.sin(clock * 6 + y * .15) * wind * .45;
    const dx = (calm * (1 + wind * .8) + rustle) * hh * hh * motion;
    return [baseX + (x + dx) * S, baseY + y * S];
  }
  const stemPt = (P, t) => { const p = stemRaw(P, t); return toScreen(p[0], p[1]); };
  const stemAng = (P, t) => { const a = stemPt(P, Math.max(0, t - .02)), b = stemPt(P, Math.min(1, t + .02)); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
  // kąt „z opadaniem”: przesunięcie w stronę dołu-na-zewnątrz
  const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; };
  const droopAng = (a, side, k) => a + angDiff(a, side > 0 ? .5 : Math.PI - .5) * k;

  // Fazy wejścia (roślinka sama wyrasta po otwarciu strony) — płynnie, bez sprężynowania
  const introStem = () => easeOutCubic(clamp(st.intro / .5));
  const introLeaf = k => clamp((st.intro - .15 - k * .03) / .35);
  const introBranch = i => clamp((st.intro - .3 - i * .06) / .4);
  const introBloom = () => easeOutCubic(clamp((st.intro - .62) / .38));
  const grown = e => (reduceMotion ? 1 : easeOutCubic(e));
  // długość liścia dnia: zależy od samopoczucia, ale każdy liść ma też swój rozmiar
  const dayLeafLen = tw => (6.5 + 7.5 * tw.mood / 10) * 1.3 * tw.L.sizeK * S * tw.k;

  // ================================================================
  //  Rysowanie liścia: ogonek, blaszka zagięta wzdłuż nerwu, ząbki, gradient, żyłki, kropelki
  // ================================================================
  function leafProfile(shape, u) {
    if (shape === 'lance') return Math.pow(Math.sin(Math.PI * u), 1.15) * .7;
    return Math.pow(Math.sin(Math.PI * Math.pow(u, .72)), .82);
  }
  function drawLeaf(x, y, ang, len, o, alpha = 1) {
    if (len < 1.5 || alpha <= .01) return;
    const col = o.colors;
    const stalkL = len * (o.stalk != null ? o.stalk : .14);
    const bl = len - stalkL, Wd = bl * o.wr;
    const N = len > 40 ? 20 : 14;
    const shape = o.shape || 'ovate';
    const mid = [], up = [], lo = [];
    for (let k = 0; k <= N; k++) {
      const u = k / N;
      mid.push([stalkL + bl * u, (o.curl || 0) * bl * .22 * Math.sin(Math.PI * u) * u]);
    }
    const teeth = o.serr ? 8 + Math.round(len / 12) : 0;
    const fold = o.fold || 0;
    for (let k = 0; k <= N; k++) {
      const u = k / N;
      const a = mid[Math.max(0, k - 1)], b = mid[Math.min(N, k + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], dl = Math.hypot(dx, dy) || 1;
      const nx = -dy / dl, ny = dx / dl;
      let w = Wd * leafProfile(shape, u);
      if (teeth && u > .12 && u < .96) w *= 1 + .035 * (1 - Math.abs(((u * teeth) % 1) * 2 - 1));
      up.push([mid[k][0] - nx * w * (1 - fold * .35), mid[k][1] - ny * w * (1 - fold * .35)]);
      lo.push([mid[k][0] + nx * w * (1 + fold * .06), mid[k][1] + ny * w * (1 + fold * .06)]);
    }
    // gładka krzywa przez punkty brzegu
    const trace = pts => {
      ctx.lineTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length - 1; k++) {
        const mx = (pts[k][0] + pts[k + 1][0]) / 2, my = (pts[k][1] + pts[k + 1][1]) / 2;
        ctx.quadraticCurveTo(pts[k][0], pts[k][1], mx, my);
      }
      ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    };

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    if (o.sy) ctx.scale(1, o.sy);
    else if (o.flip) ctx.scale(1, flipScale(o.flip));
    ctx.globalAlpha = alpha;

    // ogonek
    ctx.lineCap = 'round';
    ctx.strokeStyle = col.dark;
    ctx.lineWidth = Math.max(1, len * .035);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(stalkL * .5, mid[0][1] - len * .01, mid[0][0], mid[0][1]); ctx.stroke();

    // górna połowa (w świetle) — gradient od nasady do czubka
    const g = ctx.createLinearGradient(stalkL, 0, len, 0);
    g.addColorStop(0, col.mid);
    g.addColorStop(1, col.light);
    ctx.beginPath();
    ctx.moveTo(mid[0][0], mid[0][1]);
    trace(up);
    for (let k = N; k >= 0; k--) ctx.lineTo(mid[k][0], mid[k][1]);
    ctx.fillStyle = g;
    ctx.fill();
    // dolna połowa (w cieniu)
    ctx.beginPath();
    ctx.moveTo(mid[0][0], mid[0][1]);
    trace(lo);
    for (let k = N; k >= 0; k--) ctx.lineTo(mid[k][0], mid[k][1]);
    ctx.fillStyle = col.dark;
    ctx.fill();
    // cienki kontur — liść wygląda na płaski i matowy, nie „gumowy”
    ctx.beginPath();
    ctx.moveTo(mid[0][0], mid[0][1]);
    trace(up);
    for (let k = N; k >= 0; k--) ctx.lineTo(lo[k][0], lo[k][1]);
    ctx.strokeStyle = col.edge;
    ctx.lineWidth = Math.max(.5, len * .012);
    ctx.stroke();

    // nerw główny i boczne żyłki
    ctx.strokeStyle = col.vein;
    ctx.lineWidth = Math.max(.7, len * .018);
    ctx.beginPath();
    ctx.moveTo(mid[0][0], mid[0][1]);
    for (let k = 1; k <= N; k++) ctx.lineTo(mid[k][0], mid[k][1]);
    ctx.stroke();
    if (len > 18) {
      ctx.lineWidth = Math.max(.5, len * .009);
      ctx.beginPath();
      const pairs = len > 40 ? 4 : 3;
      for (let j = 1; j <= pairs; j++) {
        const k = Math.round(N * (.1 + j * (.78 / pairs)));
        const m = mid[k], tu = up[Math.min(N, k + 2)], tl = lo[Math.min(N, k + 2)];
        ctx.moveTo(m[0], m[1]); ctx.quadraticCurveTo(lerp(m[0], tu[0], .5), lerp(m[1], tu[1], .3), lerp(m[0], tu[0], .85), lerp(m[1], tu[1], .85));
        ctx.moveTo(m[0], m[1]); ctx.quadraticCurveTo(lerp(m[0], tl[0], .5), lerp(m[1], tl[1], .3), lerp(m[0], tl[0], .85), lerp(m[1], tl[1], .85));
      }
      ctx.stroke();
    }
    // światło na brzegu
    ctx.strokeStyle = 'rgba(255,255,255,.12)';
    ctx.lineWidth = Math.max(.6, len * .012);
    ctx.beginPath();
    ctx.moveTo(up[1][0], up[1][1]);
    for (let k = 2; k < N * .85; k++) ctx.lineTo(up[k][0], up[k][1]);
    ctx.stroke();

    // kropelki po podlaniu
    if (o.wet > 0 && o.beads) {
      for (const [bu, bv, bs] of o.beads) {
        const k = Math.round(bu * N), m = mid[k], u2 = up[k];
        const px = lerp(m[0], u2[0], .5 + bv), py = lerp(m[1], u2[1], .5 + bv);
        const r = Math.max(1.2, len * .045 * bs);
        ctx.globalAlpha = alpha * o.wet;
        ctx.fillStyle = 'rgba(255,255,255,.45)';
        ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.95)';
        ctx.beginPath(); ctx.arc(px - r * .3, py - r * .3, r * .35, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
  }

  // Kwiat: dwie warstwy płatków, pręciki, lekki „oddech”
  function drawFlower(x, y, R, open, flash) {
    if (open <= 0) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(clock * .5) * .03 * motion);
    const gR = R * (2.4 + flash * 1.2);
    const gl = ctx.createRadialGradient(0, 0, 0, 0, 0, gR);
    gl.addColorStop(0, rgba(pal.glow, (.5 + flash * .35) * open));
    gl.addColorStop(1, rgba(pal.glow, 0));
    ctx.fillStyle = gl;
    ctx.beginPath(); ctx.arc(0, 0, gR, 0, TAU); ctx.fill();

    // lekko z profilu, przechylony w stronę, w którą rośnie roślinka
    ctx.rotate(FLIP * .18);
    ctx.scale(open * .9, open * .82);
    const petal = (len, wid, rot, c1, c2) => {
      ctx.save();
      ctx.rotate(rot);
      const g = ctx.createLinearGradient(0, 0, 0, -len);
      g.addColorStop(0, c1);
      g.addColorStop(1, c2);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(wid, -len * .25, wid * .95, -len * .8, 0, -len);
      ctx.bezierCurveTo(-wid * .95, -len * .8, -wid, -len * .25, 0, 0);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.35)';
      ctx.lineWidth = Math.max(.6, R * .03);
      ctx.beginPath(); ctx.moveTo(0, -len * .12); ctx.lineTo(0, -len * .75); ctx.stroke();
      ctx.restore();
    };
    for (let k = 0; k < 6; k++) petal(R * 1.05, R * .5, k * TAU / 6 + .26, rgba(pal.flower), rgba(tint(pal.tip, .1)));
    for (let k = 0; k < 5; k++) petal(R * .72, R * .36, k * TAU / 5, rgba(mixC(pal.flower, pal.core, .15)), rgba(pal.tip));
    ctx.beginPath(); ctx.arc(0, 0, R * .3, 0, TAU); ctx.fillStyle = rgba(pal.core); ctx.fill();
    ctx.fillStyle = rgba(mixC(pal.core, WHITE, .45));
    for (let k = 0; k < 8; k++) {
      const a = k * TAU / 8 + .2;
      ctx.beginPath(); ctx.arc(Math.cos(a) * R * .19, Math.sin(a) * R * .19, R * .045, 0, TAU); ctx.fill();
    }
    ctx.beginPath(); ctx.arc(-R * .08, -R * .08, R * .08, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fill();
    ctx.restore();
  }

  function drawStem(P) {
    const n = 48, pts = [];
    for (let i = 0; i <= n; i++) pts.push(stemPt(P, i / n));
    ctx.lineCap = 'round';
    const col = rgba(pal.stem), hi = rgba(tint(pal.stem, .4), .35);
    ctx.strokeStyle = col;
    for (let i = 1; i <= n; i++) {
      ctx.lineWidth = Math.max(1.2, lerp(2.7, .85, Math.pow(i / n, .8)) * S);
      ctx.beginPath(); ctx.moveTo(pts[i - 1][0], pts[i - 1][1]); ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke();
    }
    ctx.strokeStyle = hi;
    for (let i = 1; i <= n; i++) {
      ctx.lineWidth = Math.max(.6, lerp(2.7, .85, Math.pow(i / n, .8)) * S * .28);
      ctx.beginPath(); ctx.moveTo(pts[i - 1][0] - .8, pts[i - 1][1]); ctx.lineTo(pts[i][0] - .8, pts[i][1]); ctx.stroke();
    }
  }

  function drawGround() {
    ctx.save();
    ctx.translate(baseX, baseY + 1.5 * S);
    ctx.scale(1, .24);
    const R = 40 * S;
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    halo.addColorStop(0, rgba(pal.l2, zywa ? 0 : .35));
    halo.addColorStop(1, rgba(pal.l2, 0));
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
    ctx.restore();
    // cień roślinki
    const sh = ctx.createRadialGradient(baseX + 2 * S, baseY + 1.4 * S, 0, baseX + 2 * S, baseY + 1.4 * S, 16 * S);
    sh.addColorStop(0, rgba(pal.stem, .22));
    sh.addColorStop(1, rgba(pal.stem, 0));
    ctx.save();
    ctx.translate(0, baseY + 1.4 * S);
    ctx.scale(1, .2);
    ctx.translate(0, -(baseY + 1.4 * S));
    ctx.fillStyle = sh;
    ctx.beginPath(); ctx.arc(baseX + 2 * S, baseY + 1.4 * S, 16 * S, 0, TAU); ctx.fill();
    ctx.restore();
    const cy = baseY + 1.3 * S;
    // kamyki
    for (const p of zywa ? [] : PEBBLES) {
      ctx.fillStyle = rgba(mixC(pal.ground, pal.stem, .35));
      ctx.beginPath(); ctx.ellipse(baseX + p.x * S, cy + .4 * S, p.r * S, p.r * .65 * S, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.4)';
      ctx.beginPath(); ctx.ellipse(baseX + (p.x - p.r * .3) * S, cy + .1 * S, p.r * .35 * S, p.r * .2 * S, 0, 0, TAU); ctx.fill();
    }
    // trawa
    ctx.lineCap = 'round';
    for (const g of zywa ? [] : GRASS) {
      const sway = (Math.sin(clock * 1.7 + g.ph) * .25 + Math.sin(clock * 8 + g.ph) * wind * .3) * motion;
      const gx = baseX + g.x * S, gy = cy - .5 * S;
      const tx = gx + (g.lean + sway) * g.h * S, ty = gy - g.h * S * clamp(st.intro * 2);
      ctx.strokeStyle = leafColors(g.tone, .7).mid;
      ctx.lineWidth = Math.max(1, .55 * S);
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.quadraticCurveTo(gx + g.lean * g.h * .3 * S, gy - g.h * .6 * S, tx, ty); ctx.stroke();
    }
  }

  // Kopczyk ziemi u nasady: łodyga z niego wyrasta (z korzonkami i odrobiną mchu)
  function drawSoil(P) {
    const [bx0] = stemPt(P, 0);
    const cy = baseY + .6 * S;
    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba(mixC(pal.stem, pal.ground, .35));
    ctx.lineWidth = Math.max(1, .7 * S);
    for (const [dx, len, bend] of [[-1, 4.5, .6], [1, 5, -.5], [-.3, 3, .2]]) {
      ctx.beginPath();
      ctx.moveTo(bx0 + dx * .4 * S, cy - .3 * S);
      ctx.quadraticCurveTo(bx0 + dx * len * .6 * S, cy + bend * S, bx0 + dx * len * S, cy + .9 * S);
      ctx.stroke();
    }
    const g = ctx.createRadialGradient(bx0, cy - .6 * S, 0, bx0, cy - .6 * S, 6 * S);
    g.addColorStop(0, rgba(mixC(pal.ground, pal.stem, .45)));
    g.addColorStop(1, rgba(mixC(pal.ground, pal.stem, .2)));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(bx0, cy - .2 * S, 5.5 * S, 1.9 * S, 0, Math.PI, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(bx0, cy - .2 * S, 5.5 * S, .9 * S, 0, 0, Math.PI); ctx.fill();
    // mech
    ctx.fillStyle = rgba(mixC(pal.l2, pal.stem, .25), .9);
    for (const [dx, r] of zywa ? [] : [[-4.2, .9], [-3.2, .7], [3.6, .85], [4.6, .6], [2.8, .55]]) {
      ctx.beginPath(); ctx.arc(bx0 + dx * S, cy - .7 * S, r * S, 0, TAU); ctx.fill();
    }
  }

  // ================================================================
  //  Niebo: pełny gradient zależny od pory dnia (z kolorów motywu), słońce idzie po łuku, nocą księżyc i gwiazdy
  // ================================================================
  const NIGHT_TOP = [16, 24, 42], NIGHT_LOW = [34, 48, 74];
  function drawSky() {
    const night = nightSky();
    let top, low, mid = null;
    if (zywa) {
      // Żywa planeta: niebo to główne pole koloru — wyraźna pora dnia, odcień od motywu
      if (night) { top = [13, 21, 46]; low = mixC([40, 56, 98], pal.glow, .1); }
      else if (DAYPART === 'morning') { top = mixC(pal.accent, [249, 205, 178], .6); low = mixC([255, 233, 200], pal.glow, .2); }
      else if (DAYPART === 'evening') { top = mixC([52, 46, 96], pal.primary, .12); mid = mixC([196, 112, 128], pal.flower, .2); low = mixC([246, 178, 138], pal.tip, .25); }
      else { top = mixC(pal.accent, pal.primary, .1); low = tint(mixC(pal.mist, pal.glow, .5), .4); }
    }
    else if (night) { top = NIGHT_TOP; low = mixC(NIGHT_LOW, pal.glow, .12); }
    else if (DAYPART === 'morning') { top = mixC(pal.bg, [255, 214, 178], .5); low = mixC(pal.bg, pal.glow, .25); }
    else if (DAYPART === 'evening') { top = mixC(mixC([232, 168, 150], pal.flower, .3), pal.bg, .3); low = mixC(pal.bg, pal.tip, .5); }
    else { top = mixC(pal.bg, pal.mist, .85); low = mixC(pal.bg, pal.glow, .3); }
    const g = ctx.createLinearGradient(0, 0, 0, stageH);
    g.addColorStop(0, rgba(top));
    if (mid) { g.addColorStop(.3, rgba(mixC(top, mid, .22))); g.addColorStop(.68, rgba(mid)); }
    g.addColorStop(1, rgba(low));
    ctx.fillStyle = g; ctx.fillRect(0, 0, CW, Math.max(stageH, CH));
    if (night) {
      // księżyc w prawym górnym rogu: miękka poświata + tarcza
      const mx = CW * (swiat && wide ? .42 : .8), my = Math.max(84, stageH * .2), r = 14;
      ctx.globalAlpha = 1 - st.band;                             // w zwiniętym pasku księżyc gaśnie, zamiast wystawać zza planety
      const glow = ctx.createRadialGradient(mx, my, 0, mx, my, r * 7);
      glow.addColorStop(0, 'rgba(255,244,214,.26)');
      glow.addColorStop(1, 'rgba(255,244,214,0)');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, CW, stageH);
      ctx.fillStyle = 'rgba(255,246,222,.95)';
      ctx.beginPath(); ctx.arc(mx, my, r, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(214,206,186,.35)';
      ctx.beginPath(); ctx.arc(mx - 4, my - 3, 3.2, 0, TAU); ctx.arc(mx + 5, my + 4, 2.2, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.globalAlpha = 1;
      for (const st0 of zywa ? stars.slice(0, 12) : stars) {
        ctx.globalAlpha = .3 + .5 * (.5 + .5 * Math.sin(clock * st0.sp + st0.ph));
        ctx.beginPath(); ctx.arc(st0.nx * CW, st0.ny * stageH, st0.r, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
      return;
    }
    // słońce: od 6:00 (lewo, nisko) do 20:00 (prawo, nisko), w południe najwyżej
    const p = clamp((hour - 6) / 14);
    const sx = CW * (swiat && wide ? .06 + .36 * p : .4 + .5 * p), sy = Math.max(70, stageH * (.46 - .3 * Math.sin(Math.PI * p)));
    const warm = DAYPART === 'day' ? [255, 246, 220] : [255, 222, 186];
    ctx.globalAlpha = 1 - st.band;                               // w pasku słońce gaśnie jak księżyc
    const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, Math.max(CW, stageH) * .45);
    halo.addColorStop(0, rgba(warm, zywa ? .22 : .5));
    halo.addColorStop(1, rgba(warm, 0));
    ctx.fillStyle = halo; ctx.fillRect(0, 0, CW, stageH);
    if (!zywa) {
      ctx.fillStyle = rgba(tint(warm, .3), .95);
      ctx.beginPath(); ctx.arc(sx, sy, 13, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ================================================================
  //  Planeta i miejsca zakładek
  // ================================================================
  const planetC = () => [baseX, baseY + R];
  function worldTransform() {
    const [cx, cy] = planetC();
    ctx.translate(cx, cy); ctx.rotate(-worldAng); ctx.translate(-cx, -cy);
  }
  function drawPlanet() {
    const [cx, cy] = planetC();
    const night = nightSky();
    const atm = ctx.createRadialGradient(cx, cy, R * .92, cx, cy, R * 1.22);
    atm.addColorStop(0, rgba(night ? tint(pal.glow, .2) : pal.glow, (night ? .28 : .6) * (onPlanet() ? .35 : 1)));
    atm.addColorStop(1, rgba(pal.glow, 0));
    ctx.fillStyle = atm; ctx.beginPath(); ctx.arc(cx, cy, R * 1.22, 0, TAU); ctx.fill();
    let top = tint(pal.ground, .3), mid = mixC(pal.ground, pal.stem, .22), deep = mixC(pal.ground, pal.stem, .5);
    if (night) { top = mixC(top, NIGHT_LOW, .35); mid = mixC(mid, NIGHT_TOP, .4); deep = mixC(deep, NIGHT_TOP, .55); }
    // światło pada z góry świata (od nieba) — gradient liczony po obrocie, więc oświetlona jest zawsze górna strona
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(worldAng); ctx.translate(-cx, -cy);
    let g;
    if (onPlanet()) {
      // łąka na horyzoncie przechodzi w grunt: na dolnej krawędzi sceny to dokładnie kolor tła treści, więc nie ma szwu
      const ug = groundNow();
      const rim = darkMode() ? mixC(ug, pal.ground, .16) : mixC(pal.ground, ug, .5);
      g = ctx.createLinearGradient(0, baseY, 0, Math.max(baseY + 1, stageH));
      g.addColorStop(0, rgba(rim)); g.addColorStop(1, rgba(ug));
    } else {
      g = ctx.createRadialGradient(cx - R * .25, cy - R * .8, R * .08, cx, cy, R * 1.02);
      g.addColorStop(0, rgba(top)); g.addColorStop(.55, rgba(mid)); g.addColorStop(1, rgba(deep));
    }
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba(tint(pal.ground, .65), (night ? .35 : .8) * (onPlanet() ? .4 : 1));
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, R - 1.5, -Math.PI * .86, -Math.PI * .14); ctx.stroke();
    ctx.restore();
    // kępki trawy i drobne kwiatki dookoła
    ctx.lineCap = 'round';
    for (let ti = 0; ti < (onPlanet() ? 0 : TUFTS.length); ti++) {   // na telefonie czysty horyzont
      const t = TUFTS[ti];
      ctx.save();
      ctx.translate(cx, cy); ctx.rotate(t.a); ctx.translate(0, -R + .5);
      const sway = Math.sin(clock * 1.4 + t.a * 5) * .18 * motion;
      ctx.strokeStyle = leafColors(t.tone, .6).mid;
      ctx.lineWidth = Math.max(1, .5 * U);
      for (const dx of [-1.6, 0, 1.4]) {
        ctx.beginPath(); ctx.moveTo(dx * U, 0);
        ctx.quadraticCurveTo((dx + sway * 2) * U, -t.h * .6 * U, (dx * 1.4 + sway * 4) * U, -t.h * U * (dx ? .8 : 1)); ctx.stroke();
      }
      if (t.flower && !onPlanet()) {
        ctx.fillStyle = rgba(pal.tip, .95);
        ctx.beginPath(); ctx.arc(sway * 4 * U, -t.h * U - 1.2 * U, 1.3 * U, 0, TAU); ctx.fill();
        ctx.fillStyle = rgba(pal.core);
        ctx.beginPath(); ctx.arc(sway * 4 * U, -t.h * U - 1.2 * U, .55 * U, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  }

  // Miejsca: rysowane w jednostkach miejsca (y w górę ujemne, ~40 wysokości), stoją na powierzchni planety
  const PLACE_DRAW = {
    // Skrytka: słoik ze świetlikami
    skrytka() {
      ctx.fillStyle = rgba(mixC(pal.stem, pal.ground, .25));
      roundRect(-8, -37, 16, 5, 1.6); ctx.fill();
      ctx.fillStyle = rgba(tint(pal.glow, .4), .55);
      ctx.strokeStyle = rgba(pal.stem, .55); ctx.lineWidth = 1.1;
      roundRect(-11.5, -32, 23, 32, 6); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-7.5, -25); ctx.lineTo(-7.5, -10); ctx.stroke();
      for (const [x, y, ph] of [[-3, -12, 0], [4, -21, 2], [2, -7, 4], [-4, -24, 5.2]]) {
        const fx = x + Math.sin(clock * .9 + ph) * 1.6 * motion, fy = y + Math.cos(clock * .7 + ph) * 1.8 * motion;
        const a = .55 + .45 * Math.sin(clock * 2 + ph);
        const gl = ctx.createRadialGradient(fx, fy, 0, fx, fy, 5);
        gl.addColorStop(0, rgba(tint(pal.core, .5), a)); gl.addColorStop(1, rgba(pal.core, 0));
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(fx, fy, 5, 0, TAU); ctx.fill();
      }
    },
    // Tracker: 7 kamieni — wysokość z nastroju danego dnia (dzień bez wpisu = mały kamyk, nic się nie stało)
    tracker() {
      for (let i = 0; i < 7; i++) {
        const v = i === 6 ? todayMood : days[i];
        const hgt = v == null ? 3.5 : 6 + v * 2.4;
        const x = -21 + i * 7;
        ctx.fillStyle = rgba(mixC(mixC(pal.ground, pal.stem, .3 + (v || 0) * .025), NIGHT_TOP, nightSky() ? .25 : 0));
        roundRect(x - 2.6, -hgt, 5.2, hgt + 1, 2.4); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.35)';
        roundRect(x - 1.8, -hgt + .8, 1.4, Math.max(1, hgt - 3), .7); ctx.fill();
      }
    },
    // Testy: drogowskaz („wkrótce”)
    testy() {
      const wood = mixC(pal.core, pal.stem, .55), board = mixC(pal.core, WHITE, .35);
      ctx.fillStyle = rgba(wood); roundRect(-1.3, -36, 2.6, 37, 1); ctx.fill();
      ctx.fillStyle = rgba(board); ctx.strokeStyle = rgba(wood); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-2, -34); ctx.lineTo(13, -34); ctx.lineTo(17, -30.5); ctx.lineTo(13, -27); ctx.lineTo(-2, -27); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(2, -24); ctx.lineTo(-12, -24); ctx.lineTo(-16, -20.5); ctx.lineTo(-12, -17); ctx.lineTo(2, -17); ctx.closePath(); ctx.fill(); ctx.stroke();
    },
    // Blog: kiełki innych osób w różnych kolorach — społeczność
    blog() {
      const cols = [pal.l1, pal.flower, pal.l3, pal.core];
      [[-15, 11], [-5, 16], [5.5, 12.5], [15, 9]].forEach(([x, hgt], i) => {
        const sw = Math.sin(clock * 1.2 + i * 1.7) * .9 * motion;
        ctx.strokeStyle = rgba(mixC(pal.stem, pal.ground, .2)); ctx.lineWidth = 1.3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.quadraticCurveTo(x, -hgt * .6, x + sw, -hgt); ctx.stroke();
        ctx.fillStyle = rgba(cols[i]);
        ctx.beginPath(); ctx.ellipse(x + sw - 2.6, -hgt + 1, 3, 1.5, -.5, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.ellipse(x + sw + 2.6, -hgt - .4, 3, 1.5, .5, 0, TAU); ctx.fill();
      });
    },
  };
  function drawPlaces() {
    const [cx, cy] = planetC();
    placePos.length = 0;
    PLACES.forEach(id => {
      const a = placeAng(id);
      const sa = a - worldAng;                                   // kąt na ekranie (po obrocie świata)
      if (!PLACE_DRAW[id]) {
        // Dom nie ma własnego miejsca: to sama roślinka; stuknięcie w nią z innej zakładki wraca do Domu
        if (onPlanet()) placePos.push({ id, x: cx + Math.sin(sa) * (R + 40 * S), y: cy - Math.cos(sa) * (R + 40 * S) });
        return;
      }
      // tylko miejsce bieżącej zakładki (przenika się z poprzednim); w zwiniętym pasku zostaje sama roślinka
      // telefon: widoczne jest miejsce, które akurat jest pod roślinką-osią obrotu; mijane miejsca mignięciem pokazują obrót
      const fade = !onPlanet() ? 1 : clamp(1 - Math.abs(SLOT[id] - worldSlot) * 1.15) * (1 - st.band);
      if (fade <= .01) return;
      ctx.save();
      ctx.globalAlpha = fade;
      // bieżące miejsce wyrasta z planety sprężyście
      const pop = onPlanet() && id === curTab ? lerp(.55, 1, easeOutBack(placeT)) : 1;
      ctx.translate(cx, cy); ctx.rotate(a); ctx.translate(0, -R + .5); ctx.scale(U * pop, U * pop);
      PLACE_DRAW[id]();
      ctx.restore();
      placePos.push({ id, x: cx + Math.sin(sa) * (R + 18 * U), y: cy - Math.cos(sa) * (R + 18 * U) });
    });
  }
  // Mgła w trakcie obrotu: miękkie pasma przepływają przez scenę (jak w panoramie), najgęstsze w połowie drogi
  function drawFog() {
    if (fog < .01) return;
    const c = nightSky() ? [150, 168, 196] : tint(pal.bg, .3);
    ctx.fillStyle = rgba(c, fog * .35); ctx.fillRect(0, 0, CW, stageH);
    for (let i = 0; i < 6; i++) {
      const dir = i % 2 ? 1 : -1;
      const x = ((clock * 70 * dir + i * CW * .37) % (CW * 1.6) + CW * 1.6) % (CW * 1.6) - CW * .3;
      const y = stageH * (.18 + i * .13);
      const r = CW * .5;
      ctx.save(); ctx.translate(x, y); ctx.scale(1, .28);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, rgba(c, .8 * fog)); g.addColorStop(1, rgba(c, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }


  // ================================================================
  //  ŚCIEŻKA (<html data-sciezka>): planeta z bliska, tekst na niebie
  //
  //  Dwie warstwy: niebo (canvas #sky, POD treścią) i świat (canvas #plant, NAD treścią, nie łapie dotyku).
  //  Tekst przewija się po niebie i zachodzi za horyzont: tuż nad planetą rozmywa go mgiełka w kolorze nieba.
  //  • Kamera: `hero` 1 = Dom na górze strony (duża roślinka, pod nią na gruncie dni tygodnia i „Podlej roślinkę”),
  //    0 = horyzont (mała roślinka tuż nad paskiem zakładek, reszta ekranu to niebo z treścią). Na komputerze zawsze 1.
  //  • Tydzień to pasmo wzgórz za roślinką: dobry dzień = wyższe wzgórze, odpoczynek = równa łąka z uśpionym pąkiem,
  //    dziś = pąk w kółku; po podlaniu wyrasta wzgórze. Kolumny wzgórz leżą dokładnie nad przyciskami dni (--sc-col).
  //  • Planeta się kręci, więc niebo płynie: przewijanie i zmiana zakładki przesuwają księżyce, gwiazdy i chmury.
  //  • Nocą i wieczorem trzy księżyce (różna wielkość, faza i odcień), w dzień kilka chmur.
  //  • Na innych zakładkach roślinka stoi z lewej, a obok niej wyrasta miejsce zakładki (słoik, kamienie, drogowskaz, kiełki).
  //  W React Native: dwie warstwy <Canvas> Skii (pod i nad <ScrollView>), `hero` z Reanimated (scrollY).
  // ================================================================
  function OK(L, C, h) { return oklchToRgb(L, C, h); }
  function scPaint() {
    const part = skyPart();
    const hLeaf = rgbToOklch(pal.l2)[2], hPrim = rgbToOklch(pal.primary)[2];
    let top, mid, rose = null, low, near, rim, far;
    if (part === 'night') {
      top = OK(.17, .05, 4.62); mid = OK(.205, .055, 4.62); low = mixC(OK(.3, .06, 4.5), pal.primary, .18);
      near = OK(.255, .04, hLeaf); rim = OK(.4, .06, hLeaf); far = mixC(OK(.33, .05, hLeaf), low, .35);
    } else if (part === 'evening') {
      top = OK(.245, .07, 5.5); mid = OK(.3, .085, 5.85);
      rose = mixC([196, 112, 128], pal.flower, .2); low = mixC([246, 178, 138], pal.tip, .25);
      near = mixC(OK(.27, .05, hLeaf), OK(.25, .06, 5.8), .35); rim = mixC(low, near, .5); far = mixC(OK(.38, .07, 5.9), rose, .28);
    } else if (part === 'morning') {
      top = mixC(OK(.94, .035, hPrim), [252, 222, 200], .55); mid = mixC(OK(.95, .03, hPrim), [253, 228, 206], .55); low = mixC([255, 238, 212], pal.glow, .2);
      near = OK(.85, .075, hLeaf); rim = OK(.935, .06, hLeaf); far = mixC(OK(.9, .06, hLeaf), low, .3);
    } else {
      top = OK(.925, .048, hPrim); mid = OK(.95, .034, hPrim); low = mixC(OK(.975, .02, 1.4), pal.glow, .12);
      near = OK(.84, .08, hLeaf); rim = OK(.935, .07, hLeaf); far = mixC(OK(.895, .065, hLeaf), mid, .3);
    }
    SC = { part, dark: part === 'night' || part === 'evening', top, mid, rose, low, near, rim, far };
    // CSS: --ground = niebo pod treścią (reszta arkuszy liczy na „tło treści”), --planet = grunt planety (pasek zakładek, panel dnia)
    const css = c => `rgb(${c.map(v => Math.round(v)).join(',')})`;
    const key = css(mid) + css(near) + css(top);
    if (key === scCss) return;
    scCss = key;
    const rs = document.documentElement.style;
    rs.setProperty('--ground', css(mid)); rs.setProperty('--sky-top', css(top)); rs.setProperty('--sky-low', css(low));
    rs.setProperty('--planet', css(near)); rs.setProperty('--planet-far', css(far));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', css(top));
  }
  // gradient nieba: ten sam na obu warstwach (niebo i mgiełka nad horyzontem), więc tekst rozmywa się dokładnie w kolor tła
  function scSkyGradient(c) {
    const g = c.createLinearGradient(0, 0, 0, H), at = y => clamp(y / H);
    g.addColorStop(0, rgba(SC.top));
    g.addColorStop(at(sc.gy - (SC.rose ? 250 : 330)), rgba(SC.mid));
    // wieczorna łuna zaczyna się dopiero w mgiełce nad horyzontem: wyżej niebo zostaje ciemne, żeby jasny tekst był czytelny
    if (SC.rose) { g.addColorStop(at(sc.gy - 100), rgba(mixC(SC.mid, SC.rose, .5))); g.addColorStop(at(sc.gy - 28), rgba(SC.rose)); }
    g.addColorStop(Math.max(at(sc.gy + 24), at(sc.gy - 29)), rgba(SC.low));
    return g;
  }
  const wrap = (v, span) => ((v % span) + span) % span;
  const arcY = x => { const d = x - baseX; return baseY + R - Math.sqrt(Math.max(0, R * R - d * d)); };
  // wysokość pasma nad łukiem planety w punkcie x (px)
  function scTerrain(x) {
    const u = (x - baseX) / sc.col + 3;
    if (u <= -1 || u >= 7) return 0;
    const i = Math.floor(u), t = u - i;
    const a = i < 0 ? 0 : sc.h[i], b = i + 1 > 6 ? 0 : sc.h[i + 1];
    return (a + (b - a) * t * t * (3 - 2 * t) - Math.min(a, b) * .32 * Math.sin(Math.PI * t)) * sc.hmax;
  }
  const ridgeY = x => arcY(x) - sc.lift - scTerrain(x);
  const hillOf = m => .22 + .78 * m / 10;

  function scUpdate(dt) {
    const sy = Math.max(0, window.scrollY), home = curTab === 'dom';
    const heroT = wide ? 1 : home ? 1 - clamp(sy / 200) : 0;
    const snap = reduceMotion || !sc.init;
    sc.hero = snap ? heroT : approach(sc.hero, heroT, 13, dt);
    sc.side = snap ? (home ? 0 : 1) : approach(sc.side, home ? 0 : 1, 4.5, dt);
    hint.k = reduceMotion ? +hint.on : approach(hint.k, +hint.on, 4, dt);
    hint.t = reduceMotion ? 1 : Math.min(1, hint.t + dt / 1.1);
    const rotT = SLOT[curTab] * .9 + sy / 700;
    sc.skyRot = snap ? rotT : approach(sc.skyRot, rotT, 2.6, dt);
    sc.init = true;
    // wzgórza: wyrastają przy wejściu, dzisiejsze dopiero po podlaniu
    for (let i = 0; i < 7; i++) {
      const today = i === 6, grow = grown(clamp((st.intro - .12 - i * .05) / .45));
      if (today) {
        const w = wateredAt != null && clock >= wateredAt;
        sc.h[i] = w ? hillOf(todayMood || 7) * (reduceMotion ? 1 : easeOutBack(clamp((clock - wateredAt) / 1.3))) : 0;
      } else sc.h[i] = missed[i] || days[i] == null ? 0 : hillOf(days[i]) * grow;
    }
  }

  function frameLayoutSciezka() {
    const f = wide ? 0 : st.full, hero = sc.hero, wk = clamp(CW / 375, 1, 2);
    stageH = H;
    greetEl.style.opacity = ((1 - st.greet) * (1 - f)).toFixed(3);
    const greetBottom = greetEl.offsetTop + greetEl.offsetHeight + 8;
    let drop, sFar;
    if (wide) {
      sc.gy = H - Math.max(196, H * .24);
      // scena ma całą szerokość okna (planeta biegnie też za oknem Asystenta), a roślinka stoi w lewej części STRONY (--page-w)
      sc.pageW = contentEl ? contentEl.getBoundingClientRect().left * 2 : CW;
      baseX = sc.pageW * PLANT_X; drop = 96;
      const px = Math.round(baseX);
      if (px !== sc.dockX) { sc.dockX = px; document.documentElement.style.setProperty('--sc-x', px + 'px'); }
      topReserve = Math.max(greetBottom + 26, H * .14);
      S = clamp(Math.min((sc.gy - topReserve) / (FULL_H + 12), CW * .4 / 78), .9, 7);
      sc.hmax = 54; sc.lift = 11; U = 2; sc.hz = 96;
      if (sc.land) { sc.land = 0; document.documentElement.style.removeProperty('--sc-land'); }   // komputer: wartość z CSS
    } else {
      // przy horyzoncie krajobraz prawie nie rośnie z szerokością ekranu (wkH): na szerokim telefonie zasłaniał treść
      const wkH = Math.min(wk, 1.2);
      const heroGy = H - sc.tabH - sc.dockH - 30, horGy = H - sc.tabH - 30 * wkH;
      sc.gy = lerp(lerp(horGy, heroGy, hero), H - sc.tabH - 64, f);
      drop = lerp(20 * wkH, 24 * wk, hero);
      baseX = CW * lerp(.5, .2, sc.side * (1 - hero));
      topReserve = lerp(greetBottom + 6, 84, f);
      const sHero = clamp(Math.min((sc.gy - topReserve) / (FULL_H + 12), CW * lerp(.92, 1, f) / 78), .4, 7);
      sFar = 62 * wkH / (FULL_H + 12);                            // przy horyzoncie roślinka jest mała: krajobraz nie zabiera treści miejsca
      sc.hz = 46 + 62 * wkH;                                      // wysokość krajobrazu (mgiełki) nad gruntem
      S = lerp(sFar, sHero, easeInOut(hero));
      sc.hmax = lerp(15 * wkH, 44 * Math.min(wk, 1.5), hero); sc.lift = lerp(5, 9, hero); U = lerp(.86 * wkH, 1.02 * wk, hero);
      // CSS: wysokość krajobrazu nad paskiem zakładek (--sc-land). Koniec strony i warstwa łapiąca dotyk (#sc-catch) liczą od niej.
      const land = Math.round(30 * wkH + 5 + sc.hz);
      if (land !== sc.land) { sc.land = land; document.documentElement.style.setProperty('--sc-land', land + 'px'); }
    }
    U *= 1 + .7 * hint.k;
    baseY = sc.gy;
    const reach = Math.max(baseX, CW - baseX);
    R = (drop * drop + reach * reach) / (2 * drop);
    if (motion && clock > bumpAt && clock < bumpAt + 1.1) S *= 1 + .022 * Math.sin((clock - bumpAt) / 1.1 * Math.PI);
    // panel dnia (css/sciezka.css): znika, gdy kamera odjeżdża do horyzontu
    const hk = Math.round(hero * 100);
    // treść schowana za krajobrazem nie może łapać dotyku: przy horyzoncie włącza się warstwa #sc-catch (css/sciezka.css)
    const catchOn = !wide && hero < .5 && f < .01;
    if (catchOn !== sc.catchOn) { sc.catchOn = catchOn; document.documentElement.classList.toggle('sc-horyzont', catchOn); }
    if (hk !== sc.dockHero) {
      const dk = document.getElementById('zy-panel');
      if (dk) { sc.dockHero = hk; dk.style.setProperty('--h', (hk / 100).toFixed(2)); dk.classList.toggle('sc-away', hk < 55); }
    }
  }

  // Niebo pod treścią: gradient pory dnia, poświata słońca, gwiazdy
  function scDrawSky() {
    const c = skyCtx || mainCtx;
    c.clearRect(0, 0, W, H);
    c.fillStyle = scSkyGradient(c); c.fillRect(0, 0, W, H);
    if (SC.dark) {
      const n = SC.part === 'night' ? 24 : 9;
      c.fillStyle = '#fff';
      for (let i = 0; i < n; i++) {
        const s0 = stars[i];
        c.globalAlpha = (SC.part === 'night' ? .3 : .18) + .45 * (.5 + .5 * Math.sin(clock * s0.sp * motion + s0.ph));
        c.beginPath(); c.arc(wrap(s0.nx * CW - sc.skyRot * 34, CW), s0.ny * 1.5 * sc.gy, s0.r, 0, TAU); c.fill();
      }
      c.globalAlpha = 1;
    } else {
      // słońce: tylko miękka poświata, od rana (lewo) do popołudnia (prawo)
      const p = clamp((hour - 6) / 14), span = wide ? sc.pageW * .5 : CW;
      const sx = span * (.2 + .6 * p), sy0 = sc.gy * (.62 - .3 * Math.sin(Math.PI * p));
      const warm = SC.part === 'day' ? [255, 248, 226] : [255, 226, 190];
      const halo = c.createRadialGradient(sx, sy0, 0, sx, sy0, Math.max(CW, H) * .42);
      halo.addColorStop(0, rgba(warm, .5)); halo.addColorStop(1, rgba(warm, 0));
      c.fillStyle = halo; c.fillRect(0, 0, W, H);
    }
  }

  // Księżyce (noc, wieczór) i chmury (dzień): rzeczy na niebie, które płyną, gdy planeta się obraca
  const MOONS = [
    { nx: .8, alt: .8, r: 15, tone: 0, phase: .68, par: 1 },      // główny, kremowy
    { nx: .24, alt: .52, r: 8, tone: 1, phase: .32, par: 1.7, keep: 1 },   // mały sierp w odcieniu roślinki
    { nx: .66, alt: .13, r: 31, tone: 2, phase: 1, par: .5 },     // duży i ciepły, wschodzi zza planety
  ];
  const CLOUDS = [{ nx: .1, alt: .58, w: 74, par: 1.3 }, { nx: .7, alt: .36, w: 96, par: .8, keep: 1 }, { nx: .42, alt: .16, w: 60, par: .55 }];
  function scDrawSkyThings() {
    const hero = wide ? 1 : sc.hero, wk = clamp(CW / 375, 1, 1.6);
    // komputer: tylko lewa część nieba, żeby nic nie wpływało na kolumnę z treścią
    const span = (wide ? sc.pageW * .42 : CW) + 140, k = lerp(.18, 1, hero), skyH = Math.max(140, sc.gy - 70);
    const drift = motion * clock * .9;
    if (SC.dark) {
      const all = SC.part === 'night' ? 1 : .6;
      const tones = [[255, 246, 222], tint(pal.l3, .5), mixC(pal.tip, [255, 232, 196], .5)];
      for (const m of MOONS) {
        const x = wrap(m.nx * span - (sc.skyRot * 64 + drift * .25) * m.par, span) - 70;
        // przy horyzoncie zostaje tylko mały sierp (krajobraz ma być spokojny) i gaśnie przy krawędzi ekranu, zamiast być przez nią ucięty
        const edge = wide ? 1 : lerp(clamp((x - 8) / 28) * clamp((CW - 8 - x) / 28), 1, clamp(hero * 2));
        const vis = (m.keep ? 1 : clamp(hero * 2.5 - .5)) * edge;
        if (vis < .02) continue;
        const y = arcY(x) - m.alt * skyH * k, r = m.r * lerp(.72, 1, hero) * wk, col = tones[m.tone];
        const gl = ctx.createRadialGradient(x, y, r * .6, x, y, r * 4.2);
        gl.addColorStop(0, rgba(col, .2 * all * vis)); gl.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, r * 4.2, 0, TAU); ctx.fill();
        ctx.save();
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
        ctx.globalAlpha = all * vis;
        ctx.fillStyle = rgba(col); ctx.fillRect(x - r, y - r, r * 2, r * 2);
        ctx.fillStyle = rgba(mixC(col, SC.top, .22));
        for (const [cx0, cy0, cr] of [[-.3, -.25, .22], [.32, .28, .16], [.05, .5, .1], [.42, -.34, .09]]) { ctx.beginPath(); ctx.arc(x + cx0 * r, y + cy0 * r, cr * r, 0, TAU); ctx.fill(); }
        if (m.phase < 1) {                                       // cień fazy: ciemna strona prawie w kolorze nieba
          ctx.globalAlpha = vis;
          ctx.fillStyle = rgba(mixC(SC.top, col, .1), .93);
          ctx.beginPath(); ctx.arc(x - r * 2 * m.phase, y - r * .12, r * 1.08, 0, TAU); ctx.fill();
        }
        ctx.restore();
      }
    } else {
      for (const cl of CLOUDS) {
        const vis = cl.keep ? 1 : clamp(hero * 2.5 - .5);
        if (vis < .02) continue;
        const x = wrap(cl.nx * span - (sc.skyRot * 64 + drift) * cl.par, span) - 70;
        const y = arcY(x) - cl.alt * skyH * k, w = cl.w * lerp(.7, 1, hero) * wk;
        ctx.fillStyle = `rgba(255,255,255,${(SC.part === 'day' ? .62 : .5) * vis})`;
        ctx.beginPath();
        ctx.ellipse(x, y, w * .5, w * .13, 0, 0, TAU);
        ctx.ellipse(x - w * .16, y - w * .09, w * .2, w * .14, 0, 0, TAU);
        ctx.ellipse(x + w * .12, y - w * .12, w * .24, w * .17, 0, 0, TAU);
        ctx.fill();
      }
    }
  }

  // Mgiełka nad horyzontem: pierścienie w kolorze nieba, coraz gęstsze przy planecie. Karty „wyjeżdżają” zza horyzontu.
  // Połączenie z designem Bartka: karty są pełne. Krajobraz (wzgórza, księżyce, mała roślinka) całkiem je zasłania,
  // a przejście ma tylko EDGE px: karta nad krajobrazem jest od razu w pełni czytelna, bez półprzezroczystego pasa.
  function scDrawHaze() {
    const k = wide ? 1 : clamp((1 - sc.hero) * 2.2);            // gęstnieje szybko: w połowie odjazdu kamery tekst już nie prześwituje przez roślinkę
    if (k < .02) return;
    // komputer: treść jest obok roślinki, nie za nią, więc mgiełka może być niska
    const hz = sc.hz, EDGE = 40, N = Math.round(hz / 2.5), cx = baseX, cy = baseY + R;   // cienkie pierścienie: bez pasków na dużych literach
    ctx.strokeStyle = scSkyGradient(ctx);
    ctx.lineWidth = hz / N + .4;
    for (let i = 0; i < N; i++) {
      const t = clamp((i + 1) / N * hz / EDGE);                    // pełna mgiełka po EDGE px od góry krajobrazu
      ctx.globalAlpha = k * t * t * (3 - 2 * t);
      ctx.beginPath(); ctx.arc(cx, cy, R + sc.lift + hz * (1 - (i + .5) / N), Math.PI, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Planeta: dalekie pasmo (tydzień) i bliski łuk, na którym stoi roślinka i leży interfejs
  function scDrawPlanet() {
    const cx = baseX, cy = baseY + R;
    // poświata atmosfery
    const atm = ctx.createRadialGradient(cx, cy, R * .98, cx, cy, R + 90);
    atm.addColorStop(0, rgba(SC.dark ? SC.rim : SC.low, SC.dark ? .32 : .7)); atm.addColorStop(1, rgba(SC.low, 0));
    ctx.fillStyle = atm; ctx.beginPath(); ctx.arc(cx, cy, R + 90, Math.PI, TAU); ctx.fill();

    // pasmo wzgórz
    const path = () => {
      ctx.beginPath(); ctx.moveTo(-12, CH + 2);
      for (let x = -12; x <= CW + 12; x += 3) ctx.lineTo(x, ridgeY(x));
      ctx.lineTo(CW + 12, CH + 2); ctx.closePath();
    };
    const top0 = sc.gy - sc.lift - sc.hmax;
    const gr = ctx.createLinearGradient(0, top0, 0, sc.gy + 30);
    gr.addColorStop(0, rgba(mixC(SC.far, SC.rim, .55))); gr.addColorStop(1, rgba(SC.far));
    path(); ctx.fillStyle = gr; ctx.fill();
    // fala po wejściu sekcji „Twój tydzień” i zaznaczony dzień: wzgórze łapie ciepłe światło
    const wave = clock - waveAt, sAge = clock - selAt;
    ctx.save(); path(); ctx.clip();
    for (let i = 0; i < 7; i++) {
      const wv = motion ? Math.exp(-Math.pow((wave - i * .12 - .2) * 5, 2)) : 0;
      const sl = i === sel ? clamp((3.4 - sAge) / .5) : 0;
      const a = Math.max(wv * .7, sl);
      if (a < .02) continue;
      const x = baseX + (i - 3) * sc.col, y = ridgeY(x), rr = sc.col * .95;
      const g = ctx.createRadialGradient(x, y, 0, x, y + rr * .3, rr);
      g.addColorStop(0, rgba(tint(pal.core, .25), .85 * a)); g.addColorStop(1, rgba(pal.core, 0));
      ctx.fillStyle = g; ctx.fillRect(x - rr, y - 4, rr * 2, rr * 1.6);
    }
    ctx.restore();
    // odpoczynek = uśpiony pąk na łące, dziś = pąk w kółku (czeka na podlanie)
    hillPos.length = 0;
    for (let i = 0; i < 7; i++) {
      const x = baseX + (i - 3) * sc.col, y = ridgeY(x), k = grown(clamp((st.intro - .3 - i * .05) / .4));
      hillPos.push({ x, y });
      const today = i === 6, watered = today && wateredAt != null && clock >= wateredAt;
      if (k <= 0 || watered || !(today || missed[i] || days[i] == null)) continue;
      // przy horyzoncie pąki mają kilka pikseli i nic nie mówią: wracają razem z dużą roślinką
      const budVis = wide ? 1 : clamp(sc.hero * 2.5 - .5);
      if (budVis < .02) continue;
      ctx.globalAlpha = budVis;
      const u = Math.max(.7, sc.hmax / 44) * k;
      ctx.strokeStyle = rgba(mixC(pal.stem, SC.far, SC.dark ? .15 : .25)); ctx.lineWidth = Math.max(1.2, 1.6 * u); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y + 1); ctx.lineTo(x, y - 6 * u); ctx.stroke();
      ctx.fillStyle = today ? rgba(pal.l2) : rgba(mixC(pal.l3, SC.far, .45));
      ctx.beginPath(); ctx.ellipse(x, y - 8.5 * u, 2.6 * u, 4 * u, 0, 0, TAU); ctx.fill();
      if (today) {
        ctx.strokeStyle = rgba(SC.dark ? tint(pal.l3, .3) : pal.primary, .75); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(x, y - 8.5 * u, 9 * u, 0, TAU); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // bliski łuk: jednolity grunt (ten sam kolor co --planet w CSS), jaśniejszy przy krawędzi
    // Math.max: w pierwszej klatce ekran może mieć jeszcze szerokość 0, wtedy R ≈ 23 px i ujemny promień wywraca całą scenę
    const g = ctx.createRadialGradient(cx, cy, Math.max(0, R - 46), cx, cy, R);
    g.addColorStop(0, rgba(SC.near)); g.addColorStop(1, rgba(mixC(SC.near, SC.rim, .7)));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
    ctx.fillStyle = rgba(SC.near); ctx.fillRect(0, Math.min(CH, arcY(CW * .5) + 150), CW, CH);
    ctx.strokeStyle = rgba(tint(SC.rim, SC.dark ? .1 : .5), SC.dark ? .55 : .9); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, R - .75, Math.PI, TAU); ctx.stroke();
  }
  const hillPos = [];

  // Miejsce bieżącej zakładki wyrasta obok roślinki; poprzednie chowa się w planecie
  function scDrawPlaces() {
    placePos.length = 0;
    placePos.push({ id: 'dom', x: baseX, y: baseY - 42 * S });
    const dx = wide ? Math.max(sc.pageW * .2, sc.col * 4) : CW * .6, cx = baseX, cy = baseY + R, a = Math.asin(clamp(dx / R, -1, 1));
    for (const [id, k] of [[prevTab, 1 - placeT], [curTab, placeT]]) {
      if (!PLACE_DRAW[id] || k <= .01 || (id === prevTab && prevTab === curTab)) continue;
      const lit = id === curTab ? hint.k : 0;
      const pop = id !== curTab ? lerp(.35, 1, k) : hint.on ? easeOutBack(hint.t) : lerp(.35, 1, easeOutBack(k));
      if (pop <= .01) continue;
      ctx.save();
      ctx.globalAlpha = clamp(k * 1.6) * (wide ? 1 : clamp(1.4 - sc.hero * 2));
      ctx.translate(cx, cy); ctx.rotate(a);
      // ciepłe światło za miejscem, o którym mówi samouczek
      if (lit > .01) {
        const r = 46 * U, g = ctx.createRadialGradient(0, -R - 16 * U, 0, 0, -R - 16 * U, r);
        g.addColorStop(0, rgba(pal.core, .5 * lit)); g.addColorStop(1, rgba(pal.core, 0));
        ctx.save(); ctx.beginPath(); ctx.rect(-r, -R - 16 * U - r, 2 * r, r + 16 * U); ctx.clip();
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -R - 16 * U, r, 0, TAU); ctx.fill(); ctx.restore();
      }
      ctx.translate(0, -R + .5); ctx.scale(U * pop, U * pop);
      PLACE_DRAW[id]();
      ctx.restore();
      if (id === curTab) placePos.push({ id, x: cx + Math.sin(a) * (R + 18 * U), y: cy - Math.cos(a) * (R + 18 * U) });
    }
  }

  // Dotyk: świat leży nad treścią i nie łapie zdarzeń, więc stuknięcia zbieramy z dokumentu (poza przyciskami i polami)
  function scTap(x, y) {
    const home = curTab === 'dom';
    const place = placePos.find(q => Math.hypot(q.x - x, q.y - y) < 34 * Math.max(1, U) && (q.id !== 'dom' || Math.abs(q.x - x) < Math.max(28, 40 * S)));
    if (place && (place.id !== 'dom' || !home)) { location.hash = `#/${place.id}`; return true; }
    if (!home) return false;
    // kamera przy horyzoncie: panel z „Podlej roślinkę” jest poza ekranem, więc mała roślinka prowadzi z powrotem na górę
    if (!wide && sc.hero < .5 && Math.abs(x - baseX) < Math.max(28, 42 * S) && y < baseY + 10 && y > baseY - (FULL_H + 16) * S - 10) {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      wind = Math.min(1.5, wind + .5 * motion);
      return true;
    }
    let best = -1, bd = 42;
    leafPos.forEach((p, i) => { if (!p) return; const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = i; } });
    // wzgórze dnia: kolumna pod palcem
    if (best < 0 && y > sc.gy - sc.lift - sc.hmax - 26 && y < sc.gy + 6) {
      const i = Math.round((x - baseX) / sc.col + 3);
      if (i >= 0 && i <= 6) best = i;
    }
    const onPlant = Math.abs(x - baseX) < 42 * S && y < baseY + 8 && y > baseY - (FULL_H + 16) * S;
    if (best < 0 && !onPlant) return false;
    wind = Math.min(1.5, wind + .5 * motion);
    if (motion && st.intro >= 1) flareAt = clock;
    if (best >= 0) { select(best); window.dispatchEvent(new CustomEvent('dayselect', { detail: { index: best, from: 'plant' } })); }
    return true;
  }
  if (sciezka) {
    const UI = 'a, button, input, textarea, select, summary, label, [role="button"], [role="radio"], [contenteditable], .bsheet, .ci-overlay, .as-panel, .sheet-backdrop, .toast';
    const busy = () => /\b(ci-open|sheet-open|as-open|pk-writing)\b/.test(document.body.className);
    // w strefie czytania (nad krajobrazem, gdy kamera jest przy horyzoncie) stuknięcie należy do tekstu
    const inWorld = y => wide || sc.hero > .5 || y > sc.gy - sc.hz + 30;
    document.addEventListener('click', e => {
      if (busy() || e.target.closest(UI) || !inWorld(e.clientY)) return;
      scTap(e.clientX, e.clientY);
    });
    document.addEventListener('pointermove', e => {
      const x = e.clientX, y = e.clientY;
      if (pointer.active && Math.abs(x - baseX) < 60 * S && y < baseY + 10 && y > baseY - (FULL_H + 20) * S) wind = Math.min(1.5, wind + Math.hypot(x - pointer.x, y - pointer.y) * .003 * motion);
      pointer.x = x; pointer.y = y; pointer.active = true;
    }, { passive: true });
    // gest „przesuń w bok = wczoraj” usunięty przy połączeniu z designem Bartka: nic na ekranie go nie sygnalizowało (dzień wybiera się stuknięciem)
  }

  // Zmiana zakładki: obrót do jej miejsca (najkrótszą drogą) i wysokość sceny
  function goPlace(tab) {
    if (tab !== curTab) { prevTab = curTab; placeT = firstPlace || reduceMotion ? 1 : 0; }
    curTab = tab;
    if (sciezka) { firstPlace = false; wind = Math.min(1.5, wind + .5 * motion); return; }
    if (pokoje && tab !== roomTo) {
      roomFromC = roomTo == null ? null : groundNow();
      roomTo = tab; roomT = firstPlace || reduceMotion ? 1 : 0;
      markGround();
    }
    if (onPlanet()) {
      const to = SLOT[tab] || 0;
      const instant = firstPlace || reduceMotion || to === worldSlot;
      rotFrom = worldSlot; rotTo = to; rotT = instant ? 1 : 0;
      rotDur = .75 + .2 * Math.abs(to - worldSlot);                 // dalej = dłużej, ale bez wleczenia się
      if (instant) worldSlot = to;
    } else {
      const k = Math.max(0, PLACES.indexOf(tab));
      const d = angDiff(worldAng, k * STEP);
      const instant = firstPlace || reduceMotion || Math.abs(d) < 1e-3;
      rotFrom = worldAng; rotTo = worldAng + d; rotT = instant ? 1 : 0;
      if (instant) worldAng = rotTo;
    }
    compactTarget = tab === 'dom' ? 0 : 1;
    if (firstPlace || reduceMotion) compact = compactTarget;
    firstPlace = false;
  }
  window.addEventListener('tabchange', e => goPlace(e.detail.tab));

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  }

  // ================================================================
  //  Rozmiar i układ
  // ================================================================
  function layout() {
    W = window.innerWidth;
    H = window.innerHeight;
    const wasWide = wide;
    wide = W >= 1024;
    if (started && wasWide !== wide) { firstPlace = true; worldAng = 0; worldSlot = 0; goPlace(curTab); }
    if (wide) stageMax = H;
    else {
      // --stage-max jest w clamp()/svh — mierzymy rzeczywistą wysokość elementem testowym
      const probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;visibility:hidden;height:var(--stage-max)';
      document.body.appendChild(probe);
      stageMax = probe.offsetHeight || Math.min(440, H * .47);
      probe.style.height = 'var(--stage-compact)';
      compactH = probe.offsetHeight || 220;
      probe.style.height = 'var(--band-h, 104px)';
      bandH = probe.offsetHeight || 104;
      probe.remove();
    }
    // komputer: szerokość sceny z CSS (połowa strony — mniej, gdy obok jest panel Asystenta)
    CW = wide ? (stage.getBoundingClientRect().width || W / 2) : W;
    CH = closeUp && !wide ? H : stageMax;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(CW * dpr);
    canvas.height = Math.round(CH * dpr);
    canvas.style.width = CW + 'px';
    canvas.style.height = CH + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (sciezka) {
      // wysokości paska zakładek i panelu dnia są w CSS (css/sciezka.css) — mierzymy je, żeby łuk planety trafił dokładnie nad nie
      const probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;visibility:hidden;height:var(--sc-tab, 74px)';
      document.body.appendChild(probe);
      sc.tabH = probe.offsetHeight || 74;
      probe.style.height = 'var(--sc-dock, 150px)';
      sc.dockH = probe.offsetHeight || 150;
      probe.remove();
      sc.col = wide ? 62 : Math.min(CW - 40, 520) / 7;
      const rs = document.documentElement.style;
      rs.setProperty('--sc-col', sc.col.toFixed(2) + 'px');
      if (skyCtx) {
        skyCanvas.width = Math.round(W * dpr); skyCanvas.height = Math.round(H * dpr);
        skyCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    }
  }

  const greetEl = stage.querySelector('.stage-greet');
  // Żywa planeta (telefon, tablet): łuk planety kończy się dokładnie na dolnych rogach sceny, a scena zwija się razem z przewijaniem
  function frameLayoutPlanet() {
    const f = st.full;
    const base = lerp(stageMax, compactH, compact);
    const sy = Math.max(0, window.scrollY);
    st.band = f > .01 ? 0 : clamp(sy / Math.max(1, base - bandH));
    const band = st.band;
    stageH = lerp(Math.max(bandH, base - sy), H, f);
    stage.style.setProperty('--stage-h', stageH.toFixed(1) + 'px');
    if (fadeEl) { fadeEl.style.transform = `translate3d(0, ${stageH.toFixed(1)}px, 0)`; fadeEl.style.opacity = clamp(sy / 40).toFixed(2); }
    const on = band > .92;
    if (on !== bandOn) { bandOn = on; document.body.classList.toggle('is-band', on); }
    greetEl.style.opacity = ((1 - st.greet) * (1 - f)).toFixed(3);
    const greetBottom = greetEl.offsetTop + greetEl.offsetHeight + 8;
    const wk = clamp(CW / 375, 1, 2);                                  // szerszy ekran: wyższy łuk
    const drop = lerp(lerp(46, 42, compact), 22, band) * wk;           // wysokość łuku nad dolną krawędzią sceny
    // na Domu roślinka stoi po prawej, a po lewej zostaje miejsce na powitanie i resztę horyzontu
    baseX = CW * lerp(lerp(lerp(.5, .5, compact), .46, band), .5, f);
    const reach = Math.max(baseX, CW - baseX);                         // łuk schodzi do dolnej krawędzi przy dalszym brzegu ekranu
    R = (drop * drop + reach * reach) / (2 * drop);
    baseY = stageH - lerp(drop, 150, f);
    topReserve = lerp(lerp(lerp(greetBottom + 4, 58, compact), 6, band), 84, f);   // kwiat zaczyna się pod powitaniem, nie obok niego
    S = clamp(Math.min((baseY - topReserve) / (FULL_H + 12), CW * lerp(.9, 1, f) / 78), .4, 7);
    // po podlaniu roślinka lekko się prostuje i wraca (krótki „oddech”)
    if (motion && clock > bumpAt && clock < bumpAt + 1.1) S *= 1 + .022 * Math.sin((clock - bumpAt) / 1.1 * Math.PI);
    U = clamp(lerp(lerp(1.05, 1.3, compact), .95, band) * wk, .8, 2.4);
    arc = clamp(CW * .27, 90, 190);
    worldAng = worldSlot * (1 - band) * arc / R;                       // zwinięty pasek: roślinka wraca na środek
  }

  function frameLayout() {
    if (sciezka) { frameLayoutSciezka(); return; }
    if (onPlanet()) { frameLayoutPlanet(); return; }
    const f = wide ? 0 : st.full;
    stageH = wide ? H : lerp(lerp(lerp(stageMax, stageMax * .86, st.shrink), H, f), compactH, compact);
    if (!wide) stage.style.setProperty('--stage-h', stageH.toFixed(1) + 'px');
    greetEl.style.opacity = ((1 - st.greet) * (1 - f)).toFixed(3);
    const greetBottom = greetEl.offsetTop + greetEl.offsetHeight + 8;
    // na telefonie powitanie znika przy przewijaniu, a roślinka zajmuje zwolnione miejsce
    if (wide) topReserve = Math.max(greetBottom + 30, H * .14);
    else if (closeUp) topReserve = lerp(lerp(Math.min(104, greetBottom), 58, st.greet), 84, f);   // „bliżej”: roślinka sięga nad powitanie (stoi obok niego)
    else topReserve = lerp(greetBottom, 58, st.greet);
    baseX = closeUp && !wide ? CW * lerp(lerp(.57, .5, st.greet), .5, f) : swiat && wide ? CW * PLANT_X : CW / 2;
    // roślinka stoi wyżej niż kiedyś, żeby nad kartą było widać kopułę planety (w pełnym ekranie nad kaflem i paskiem zakładek)
    baseY = stageH - (wide ? H * .2 : lerp(lerp(66, 150, f), 50, compact));
    S = clamp(Math.min((baseY - topReserve) / (FULL_H + 12), CW * lerp(.9, 1, f) / 78), .9, 7);
    // planeta: na telefonie szersza niż połowa ekranu (widać krzywiznę), na komputerze cała kula w lewej połowie
    R = wide ? Math.min(CW * .4, H * .34) : Math.max(CW * .62, 190);
    U = clamp(R / (wide ? 105 : 140), 1, 2.8);
    if (!wide && compact > .01) S = lerp(S, Math.max(S, 2.2), compact);   // roślinka nie maleje, gdy scena się obniża
  }

  // ================================================================
  //  Aktualizacja
  // ================================================================
  function inView(el) {
    const r = el.getBoundingClientRect();
    if (sciezka) return r.top < baseY - 150 && r.bottom > 110;
    const top0 = wide ? 0 : stageH;
    return r.top < H - (H - top0) * .45 && r.bottom > top0 + 40;
  }

  function update(dt) {
    const sy = window.scrollY;
    // wiatr od przewijania: im szybciej, tym mocniej szumi
    const dy = Math.abs(sy - lastScroll);
    lastScroll = sy;
    if (motion && dy > 0) wind = Math.min(1.5, wind + dy * .0028);

    const tShrink = wide || onPlanet() ? 0 : clamp(sy / 260);
    const weekEl = document.getElementById('sec-week');
    // Ścieżka: powitanie zostaje na niebie, dopóki nie dojedzie do niego pierwsza karta (bez niego góra ekranu była pusta)
    const tGreet = wide ? 0 : sciezka ? clamp((greetEl.offsetTop + greetEl.offsetHeight + 36 - weekEl.getBoundingClientRect().top) / 56) : clamp((sy - 20) / 140);
    const weekVis = inView(weekEl);
    const quoteVis = inView(document.getElementById('sec-quote'));
    if ((!zywa || sciezka) && weekVis && !weekIn) waveAt = clock;                 // fala przez liście dni (Ścieżka: także przez wzgórza)
    if (!zywa && quoteVis && !quoteIn && st.intro >= 1) { bloomFlashAt = clock; petalBurst(6); }
    weekIn = weekVis; quoteIn = quoteVis;

    // kwiat: otwarty przy >= 3 podlaniach w ostatnich 7 dniach (dzisiejsze też się liczy)
    const wateredCount = days.filter(v => v != null).length + (wateredAt != null && clock >= wateredAt ? 1 : 0);
    const awake = wateredCount >= 3 ? 1 : 0;
    if (reduceMotion) {
      st.intro = 1; st.shrink = tShrink; st.greet = tGreet; st.labels = weekVis ? 1 : 0; st.awake = awake;
    } else {
      st.intro = Math.min(1, st.intro + dt / 2);
      st.shrink = approach(st.shrink, tShrink, 8, dt);
      st.greet = approach(st.greet, tGreet, 8, dt);
      st.labels = approach(st.labels, weekVis ? 1 : 0, 5, dt);
      st.awake = approach(st.awake, awake, 2, dt);
      st.full = approach(st.full, fullTarget, fullRate, dt);
    }
    if (reduceMotion) st.full = fullTarget;
    if (rotT < 1) {
      rotT = Math.min(1, rotT + dt / (onPlanet() ? rotDur : 1.3));
      if (onPlanet()) worldSlot = lerp(rotFrom, rotTo, easeInOut(rotT));
      else {
        worldAng = lerp(rotFrom, rotTo, easeInOut(rotT));
        if (rotT === 1) worldAng = ((rotTo % TAU) + TAU) % TAU;
      }
    }
    fog = rotT < 1 ? Math.sin(Math.PI * rotT) * (zywa ? .25 : 1) : 0;
    // telefon: miejsce wyrasta sprężyście dopiero, gdy planeta się zatrzyma
    if (!onPlanet() || rotT >= 1) placeT = Math.min(1, placeT + dt / .5);
    if (roomT < 1) { roomT = Math.min(1, roomT + dt / .7); markGround(); }   // --dur-slow
    compact = reduceMotion ? compactTarget : approach(compact, compactTarget, 3.2, dt);
    if (sciezka) scUpdate(dt);
    frameLayout();

    // najstarszy liść odpada chwilę po wejściu (okno 7 dni przesunęło się o dzień)
    if (zywa) fallDone = true;                                           // bez opadającego liścia przy każdym wejściu
    if (!fallDone && motion && st.intro >= 1 && twig0) {
      fallDone = true;
      fallen = { x: twig0.x, y: twig0.y, ang: twig0.ang, len: twig0.len, vx: twig0.side * 14, vy: -6, rot: 0, t0: clock, ph: rand(0, TAU) };
    }
    if (fallen) {
      const age = clock - fallen.t0;
      fallen.vy += 26 * dt;
      fallen.vx += Math.sin(clock * 2.2 + fallen.ph) * 30 * dt;
      fallen.vx *= 1 - .8 * dt; fallen.vy = Math.min(fallen.vy, 38);
      fallen.x += fallen.vx * dt; fallen.y += fallen.vy * dt;
      fallen.rot += Math.sin(clock * 1.8 + fallen.ph) * 1.2 * dt;
      if (age > 6 || fallen.y > baseY + 6) fallen = age > 6 ? null : fallen;
      if (fallen && fallen.y > baseY + 2) { fallen.y = baseY + 2; fallen.vy = 0; fallen.vx *= .9; }
    }

    wind *= Math.exp(-dt * 1.2);
    if (palT < 1) {
      palT = Math.min(1, palT + dt / 1.1);
      pal = lerpPalette(palFrom, palTo, easeInOut(palT));
      markGround();
      paintBokeh();
    }

    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      if (clock < d.t0) continue;
      d.vy += 900 * dt;
      d.y += d.vy * dt;
      if (d.y >= d.floor) {
        rings.push({ x: d.x, y: d.floor, t0: clock, r: 8 + d.s * 2 });
        for (let k = 0; k < 2; k++) sparks.push({ x: d.x, y: d.floor, vx: rand(-50, 50), vy: rand(-90, -40), life: 0, max: rand(.35, .6), s: d.s * .45 });
        drops.splice(i, 1);
      }
    }
    for (let i = rings.length - 1; i >= 0; i--) if (clock - rings[i].t0 > .7) rings.splice(i, 1);
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.life += dt; p.vy += 400 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.life > p.max) sparks.splice(i, 1);
    }

    // płatki: co jakiś czas pojedynczy, przy wietrze częściej
    if (!zywa && motion && st.intro >= 1 && Math.random() < dt * (.18 + wind * .5) && petals.length < 10) petalBurst(1);
    for (let i = petals.length - 1; i >= 0; i--) {
      const p = petals[i];
      p.life += dt; p.vy += 6 * dt; p.vx += Math.sin(clock * 1.2 + p.seed) * 10 * dt + wind * 12 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.phi += p.vphi * dt;
      if (p.life > p.max || p.y > CH + 20) petals.splice(i, 1);
    }
  }

  function petalBurst(n) {
    if (!motion || !baseX) return;
    const [fx, fy] = stemPt(stemP(FULL_H * introStem()), 1);
    for (let k = 0; k < n; k++) {
      petals.push({ x: fx + rand(-8, 8), y: fy + rand(-6, 4), vx: rand(-30, 30), vy: rand(-8, 12), rot: rand(0, TAU), vr: rand(-2, 2), phi: rand(0, TAU), vphi: rand(2, 3.5), s: 10 * S * rand(.2, .28), life: 0, max: rand(4, 6), seed: rand(0, TAU) });
    }
  }

  // ================================================================
  //  Klatka
  // ================================================================
  function draw() {
    ctx.clearRect(0, 0, CW, CH);
    if (sciezka) { scDrawSky(); scDrawHaze(); scDrawSkyThings(); } else drawSky();
    for (const o of zywa ? [] : bokeh) {
      const bx = o.nx * CW + Math.sin(clock * o.f + o.ph) * 30 * motion;
      const by = o.ny * stageH + Math.cos(clock * o.f * 1.3 + o.ph) * 20 * motion;
      ctx.globalAlpha = o.a;
      ctx.drawImage(bokehSprites[o.spr], bx - o.r, by - o.r, o.r * 2, o.r * 2);
    }
    ctx.globalAlpha = 1;
    for (const f of zywa ? [] : floaters) {
      const span = stageH + 60;
      const fy = (f.ny * span + clock * f.fall * motion) % span - 30;
      const fx = f.nx * CW + Math.sin(clock * f.f + f.ph) * 22 * motion;
      drawLeaf(fx, fy, f.rot + clock * f.spin * motion, f.len, { wr: f.wr, curl: f.curl, fold: .3, stalk: .1, colors: leafColors(f.tone, .5), flip: clock * .5 * motion + f.ph }, f.al * (nightSky() ? .55 : 1));   // nocą ciszej — jasny listek na granatowym niebie rzuca się w oczy
    }

    const h = FULL_H * introStem();
    const P = stemP(h);
    const bloom = introBloom() * lerp(.3, 1, st.awake);

    // świat (planeta, miejsca, roślinka) obraca się razem; niebo i mgła zostają na miejscu
    ctx.save();
    worldTransform();
    const gy = baseY - h * .5 * S;
    const glow = ctx.createRadialGradient(baseX, gy, 0, baseX, gy, Math.max(h, 40) * 1.05 * S);
    glow.addColorStop(0, rgba(pal.glow, (.3 + .2 * bloom) * (zywa ? .3 : 1) * (sciezka && !wide ? lerp(.35, 1, sc.hero) : 1)));   // Ścieżka: przy horyzoncie poświata przygasa
    glow.addColorStop(1, rgba(pal.glow, 0));
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(baseX, gy, Math.max(h, 40) * 1.05 * S, 0, TAU); ctx.fill();
    if (sciezka) { scDrawPlanet(); scDrawPlaces(); } else { drawPlanet(); drawPlaces(); }

    drawGround();
    if (h < 1) { ctx.restore(); drawFog(); return; }

    // ---- odnogi dni ----
    leafPos.length = 0;
    const twigs = [];
    for (let i = 0; i < 7; i++) {
      const e = introBranch(i);
      if (e <= 0) { leafPos[i] = null; continue; }
      const k = grown(e);
      const L = dayTwig[i], t = L.t, side = L.side;
      const [sx, sy] = stemPt(P, t);
      // stemAng wskazuje w górę łodygi; odnoga odchyla się na zewnątrz i trochę opada pod własnym ciężarem
      const dir = stemAng(P, t) + side * L.spread;
      const isToday = i === 6;
      const off = !isToday && !!missed[i];                           // dzień bez podlania
      const watered = isToday && wateredAt != null && clock >= wateredAt;
      const m = days[i];
      const mood = off ? 2.5 : m == null ? (watered ? todayMood || 7 : 4) : m;
      const len = (9 + 9 * mood / 10) * L.lenK * k * S;
      const ex = sx + Math.cos(dir) * len, ey = sy + Math.sin(dir) * len + len * L.droop * .55;
      const cx = sx + Math.cos(dir) * len * .5, cy = sy + Math.sin(dir) * len * .5 - len * (.2 - L.droop * .25);
      twigs.push({ i, sx, sy, cx, cy, ex, ey, k, mood, m, isToday, watered, off, side, L });
    }
    if (twigs.length && twigs[0].i === 0 && !fallDone) {
      // liść „sprzed 8 dni” — wisi pod najstarszą odnogą, dopóki nie opadnie
      const t0 = twigs[0], [ox, oy] = stemPt(P, .17);
      twig0 = { x: ox, y: oy, ang: stemAng(P, .17) - t0.side * 1.2, len: 13 * S, side: -t0.side };
    }
    ctx.lineCap = 'round';
    for (const tw of twigs) {
      const g = ctx.createLinearGradient(tw.sx, tw.sy, tw.ex, tw.ey);
      g.addColorStop(0, rgba(pal.stem));
      g.addColorStop(1, rgba(mixC(pal.stem, pal.l1, .35)));
      ctx.strokeStyle = g;
      // dwa pociągnięcia: grubsza nasada, cieńszy koniec
      const qx = (a, b, c, t) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c;
      const mx = qx(tw.sx, tw.cx, tw.ex, .5), my = qx(tw.sy, tw.cy, tw.ey, .5);
      ctx.lineWidth = Math.max(1.4, 1.25 * S);
      ctx.beginPath(); ctx.moveTo(tw.sx, tw.sy); ctx.quadraticCurveTo(lerp(tw.sx, tw.cx, .5), lerp(tw.sy, tw.cy, .5), mx, my); ctx.stroke();
      ctx.lineWidth = Math.max(1, .8 * S);
      ctx.beginPath(); ctx.moveTo(mx, my); ctx.quadraticCurveTo(lerp(tw.cx, tw.ex, .5), lerp(tw.cy, tw.ey, .5), tw.ex, tw.ey); ctx.stroke();
      // drobne listki po drodze
      for (const x of zywa ? [] : tw.L.extra) {
        const px = qx(tw.sx, tw.cx, tw.ex, x.f), py = qx(tw.sy, tw.cy, tw.ey, x.f);
        const tx = qx(tw.sx, tw.cx, tw.ex, x.f + .05) - px, ty = qx(tw.sy, tw.cy, tw.ey, x.f + .05) - py;
        const a0 = Math.atan2(ty, tx) + x.side * .95;
        const sw = (Math.sin(clock * 1.3 + x.ph) * .04 + Math.sin(clock * 7 + x.ph * 2) * .12 * wind) * motion;
        drawLeaf(px, py, droopAng(a0, Math.cos(a0) >= 0 ? 1 : -1, .25) + sw, x.len * 1.1 * S * tw.k, { wr: x.wr, curl: x.curl, fold: .35, serr: 1, colors: leafColors(x.tone, .7) });
      }
    }

    // ---- liście na łodydze (dolne za łodygą, reszta przed) ----
    const wet = clamp(1 - (clock - wetAt) / 7) * (clock >= wetAt ? 1 : 0);
    const stemLeaves = behind => STEM_LEAVES.forEach((l, idx) => {
      if (!!l.behind !== behind) return;
      if (zywa && !l.behind) return;                                     // liście dni mają być czytelne: z dodatkowych zostają tylko dwa dolne
      const e = introLeaf(idx);
      if (e <= 0) return;
      const s = grown(e);
      const [x, y] = stemPt(P, l.t);
      const sway = (Math.sin(clock * 1.2 + l.ph) * .035 + Math.sin(clock * 7.5 + l.ph * 3) * .11 * wind) * motion;
      // rozwija się z pozycji złożonej przy łodydze; duże liście u dołu opadają
      const ang = stemAng(P, l.t) + l.side * l.spread * (.55 + .45 * s);
      drawLeaf(x, y, droopAng(ang, l.side, l.droop != null ? l.droop : .08) + sway, l.len * 1.2 * S * s, { wr: l.wr, curl: l.curl * l.side, fold: l.fold, serr: l.serr, shape: l.shape, colors: leafColors(l.tone, .85), wet, beads: l.beads });
    });
    stemLeaves(true);
    drawStem(P);
    drawSoil(P);
    // węzły przy odnogach
    ctx.fillStyle = rgba(pal.stem);
    for (const tw of twigs) { ctx.beginPath(); ctx.arc(tw.sx, tw.sy, Math.max(1.2, 1.2 * S), 0, TAU); ctx.fill(); }
    stemLeaves(false);
    // zapasowy pąk przy czubku
    (zywa ? [] : [SPARE_BUD]).forEach(b => {
      const e = introBranch(3);
      if (e <= 0) return;
      const [x, y] = stemPt(P, b.t);
      const a = stemAng(P, b.t) + b.side * b.spread + Math.sin(clock * 1.1) * .03 * motion;
      const len = b.len * S * grown(e);
      ctx.strokeStyle = rgba(pal.stem);
      ctx.lineWidth = Math.max(1, .6 * S);
      const bx = x + Math.cos(a) * len * .7, by = y + Math.sin(a) * len * .7;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(a) * len * .3, y + Math.sin(a) * len * .3 - len * .15, bx, by); ctx.stroke();
      drawLeaf(bx, by, a - b.side * .25, len * .7, { wr: .32, curl: .3, fold: .6, stalk: .1, shape: 'lance', colors: leafColors(.3, .8) });
      ctx.fillStyle = rgba(mixC(pal.flower, pal.l2, .35));
      ctx.beginPath(); ctx.ellipse(bx + Math.cos(a) * len * .5, by + Math.sin(a) * len * .5, len * .12, len * .18, a + Math.PI / 2, 0, TAU); ctx.fill();
    });

    // ---- najstarszy liść: wisi, a chwilę po wejściu odpada ----
    if (!fallDone && twig0 && motion && st.intro > .55) {
      const s = easeOutCubic(clamp((st.intro - .55) / .3));
      drawLeaf(twig0.x, twig0.y, twig0.ang, twig0.len * s, { wr: .42, curl: .3, fold: .3, serr: 1, colors: leafColors(.8, .35) });
    }
    if (fallen) {
      const a = 1 - clamp((clock - fallen.t0 - 4.5) / 1.5);
      drawLeaf(fallen.x, fallen.y, fallen.ang + fallen.rot, fallen.len, { wr: .42, curl: .3, fold: .3, serr: 1, colors: leafColors(.8, .35), flip: (clock - fallen.t0) * 2.2 + .01 }, a);
    }

    // ---- liście dni ----
    const wave = clock - waveAt;
    const tags = [];
    for (const tw of twigs) {
      const L = tw.L;
      const sway = (Math.sin(clock * 1.2 + L.ph) * .04 + Math.sin(clock * 7 + L.ph * 3) * .12 * wind) * motion;
      // liść na końcu odnogi zwisa trochę pod własnym ciężarem
      const angTip = droopAng(Math.atan2(tw.ey - tw.cy, tw.ex - tw.cx), tw.side, L.leafDroop) + sway;
      const waveK = motion ? Math.exp(-Math.pow((wave - tw.i * .12 - .2) * 5, 2)) : 0;
      const selK = tw.i === sel ? 1 : 0;
      // zaznaczenie / fala: łagodne powiększenie, bez sprężynowania
      const bump = 1 + .05 * waveK + (selK ? .07 * (1 - Math.exp(-(clock - selAt) * 6)) : 0);

      if (tw.isToday && !tw.watered) {
        // pąk na dziś: zwinięty listek w przerywanym kółku
        const pr = 1 + (zywa ? 0 : .03 * Math.sin(clock * 2) * motion);
        drawLeaf(tw.ex, tw.ey, angTip - .3, 7 * S * tw.k * pr, { wr: .28, curl: .4, fold: .6, stalk: .2, shape: 'lance', colors: leafColors(.1, .9) });
        const bx = tw.ex + Math.cos(angTip - .3) * 3.5 * S, by = tw.ey + Math.sin(angTip - .3) * 3.5 * S;
        ctx.beginPath();
        ctx.arc(bx, by, (6.5 + (zywa ? 0 : 1 * Math.sin(clock * 2) * motion)) * S * .9, 0, TAU);
        if (!zywa) ctx.setLineDash([3, 3]);
        ctx.strokeStyle = rgba(pal.primary, (zywa ? .32 : .6) * tw.k);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.setLineDash([]);
        leafPos[tw.i] = { x: bx, y: by };
      } else if (tw.off) {
        // dzień bez podlania: mały, blady, zwinięty pąk — „śpi”, nie więdnie
        const a = angTip - .25;
        drawLeaf(tw.ex, tw.ey, a, 6.5 * S * tw.k * (selK ? 1.15 : 1), { wr: .3, curl: .5, fold: .65, stalk: .25, shape: 'lance', colors: leafColors(.15, 0) });
        if (motion && !zywa) {
          // trzy malutkie kropki unoszące się nad pąkiem (sen)
          for (let z = 0; z < 3; z++) {
            const ph = (clock * .45 + z / 3 + tw.i * .17) % 1;
            const zx = tw.ex + Math.cos(a) * 5 * S + ph * 6 * S * tw.side, zy = tw.ey + Math.sin(a) * 5 * S - ph * 10 * S;
            ctx.globalAlpha = Math.sin(Math.PI * ph) * .55 * tw.k;
            ctx.fillStyle = rgba(pal.muted);
            ctx.beginPath(); ctx.arc(zx, zy, (.6 + ph * .5) * S * .9, 0, TAU); ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
        leafPos[tw.i] = { x: tw.ex + Math.cos(a) * 4 * S, y: tw.ey + Math.sin(a) * 4 * S };
      } else {
        const grow = tw.isToday ? grown(clamp((clock - wateredAt) / 1.2)) : 1;
        const len = dayLeafLen(tw) * grow * bump;
        const vivid = tw.isToday ? .95 : clamp((tw.mood - 3) / 6);
        const tone = clamp(.35 + .5 * (1 - tw.i / 6) + L.toneK);
        // liść bardzo powoli obraca się w świetle
        const sy = 1 - .08 * (.5 + .5 * Math.sin(clock * .3 + L.ph)) * motion;
        if (selK || waveK > .05) {
          const hx = tw.ex + Math.cos(angTip) * len * .55, hy = tw.ey + Math.sin(angTip) * len * .55;
          const gr = ctx.createRadialGradient(hx, hy, 0, hx, hy, len * .95);
          gr.addColorStop(0, rgba(pal.glow, .85 * Math.max(selK, waveK)));
          gr.addColorStop(1, rgba(pal.glow, 0));
          ctx.fillStyle = gr;
          ctx.beginPath(); ctx.arc(hx, hy, len * .95, 0, TAU); ctx.fill();
        }
        drawLeaf(tw.ex, tw.ey, angTip, len, { wr: L.wr, curl: L.curl * tw.side, fold: L.fold, serr: L.serr, shape: L.shape, colors: leafColors(tone, vivid, L.hue), sy, wet, beads: L.beads });
        leafPos[tw.i] = { x: tw.ex + Math.cos(angTip) * len * .55, y: tw.ey + Math.sin(angTip) * len * .55 };
      }

      // podpis dnia (zaznaczony: dzień i wynik w dymku) — rysowany po wszystkich liściach
      // Żywa planeta: podpis dnia znika sam po chwili i pokazuje się tylko na Domu (na innych zakładkach roślinka stoi z boku)
      const selLab = zywa ? clamp((3.2 - (clock - selAt)) / .4) * (1 - st.band) * (1 - compact) : 1;
      const lab = tw.i === sel ? selLab : zywa ? 0 : st.labels;
      if (lab > .02) {
        const selected = tw.i === sel;
        const reach = (tw.isToday && !tw.watered) || tw.off ? 12 * S : dayLeafLen(tw) + 10;
        const text = !selected ? labels[tw.i]
          : tw.off ? `${labels[tw.i]} · odpoczynek`
          : tw.m == null ? `${labels[tw.i]} · ${tw.watered ? 'podlane' : 'czeka'}` : `${labels[tw.i]} · ${tw.m}/10`;
        // Ścieżka: podpis stoi nad wzgórzem dnia (liść na roślince tylko się podświetla)
        const hp = sciezka && selected ? hillPos[tw.i] : null;
        tags.push(hp ? { x: hp.x, y: hp.y - 32, text, selected, lab } : { x: tw.ex + Math.cos(angTip) * reach, y: tw.ey + Math.sin(angTip) * reach, text, selected, lab });
      }
    }

    // podpisy: bez nachodzenia na siebie (zaznaczony zawsze na wierzchu)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const placed = [];
    tags.sort((a, b) => a.selected - b.selected || a.y - b.y);
    for (const t of tags) {
      ctx.font = `${t.selected ? (zywa ? 600 : 800) : 700} ${t.selected ? 12 : 10.5}px ${zywa ? '"Figtree"' : '"Plus Jakarta Sans"'}, system-ui, sans-serif`;
      const bw = ctx.measureText(t.text).width + (t.selected ? 16 : 10), bh = t.selected ? 22 : 16;
      let px = clamp(t.x, bw / 2 + 4, CW - bw / 2 - 4), py = clamp(t.y, 12, stageH - 12);
      for (let guard = 0; guard < 6; guard++) {
        const hit = placed.find(p => Math.abs(p.x - px) < (p.w + bw) / 2 + 2 && Math.abs(p.y - py) < (p.h + bh) / 2 + 2);
        if (!hit) break;
        py = hit.y + (py >= hit.y ? 1 : -1) * ((hit.h + bh) / 2 + 3);
      }
      placed.push({ x: px, y: py, w: bw, h: bh });
      ctx.globalAlpha = t.lab;
      if (t.selected) {
        ctx.fillStyle = rgba(pal.primary);
        roundRect(px - bw / 2, py - 11, bw, 22, 11);
        ctx.fill();
        ctx.fillStyle = '#fff';
      } else {
        ctx.fillStyle = 'rgba(255,255,255,.8)';
        roundRect(px - bw / 2, py - 8, bw, 16, 8);
        ctx.fill();
        ctx.fillStyle = rgba(pal.muted);
      }
      ctx.fillText(t.text, px, py + .5);
    }
    ctx.globalAlpha = 1;

    // ---- światło w górę łodygi po podlaniu ----
    if (pulseAt != null && clock > pulseAt) {
      const age = clock - pulseAt, pos = age / 1.1, fade = 1 - clamp((age - .8) / .6);
      if (fade > 0) {
        for (let k = 0; k <= 22; k++) {
          const t = k / 22, d = Math.abs(t - pos);
          if (d > .16) continue;
          const [x, y] = stemPt(P, t);
          const r = (1 - d / .16) * 6 * S * .6;
          const gr = ctx.createRadialGradient(x, y, 0, x, y, r * 2);
          gr.addColorStop(0, `rgba(255,255,255,${(.85 * fade * (1 - d / .16)).toFixed(3)})`);
          gr.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = gr;
          ctx.beginPath(); ctx.arc(x, y, r * 2, 0, TAU); ctx.fill();
        }
      } else pulseAt = null;
    }

    // ---- kwiat ----
    const [fx, fy] = stemPt(P, 1);
    const flash = motion ? clamp(1 - (clock - bloomFlashAt) / 1.4) : 0;
    drawFlower(fx, fy - 2 * S, 10 * S, bloom, flash);

    for (const p of petals) {
      const a = Math.min(1, p.life * 2) * (1 - clamp((p.life - p.max + 1.2) / 1.2));
      if (a <= 0) continue;
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, flipScale(p.phi));
      ctx.globalAlpha = a;
      ctx.fillStyle = rgba(mixC(pal.flower, pal.tip, .35));
      ctx.beginPath(); ctx.ellipse(0, 0, p.s * .5, p.s, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // ---- deszcz ----
    for (const d of drops) {
      if (clock < d.t0) continue;
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.fillStyle = rgba(pal.water);
      ctx.beginPath();
      ctx.moveTo(0, -d.s * 2);
      ctx.bezierCurveTo(d.s * .9, -d.s * .4, d.s, d.s * .5, 0, d.s);
      ctx.bezierCurveTo(-d.s, d.s * .5, -d.s * .9, -d.s * .4, 0, -d.s * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      ctx.beginPath(); ctx.arc(-d.s * .3, 0, d.s * .25, 0, TAU); ctx.fill();
      ctx.restore();
    }
    for (const r of rings) {
      const e = (clock - r.t0) / .7;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, lerp(2, r.r, easeOutCubic(e)), lerp(1, r.r * .4, easeOutCubic(e)), 0, 0, TAU);
      ctx.strokeStyle = rgba(pal.water, .9 * (1 - e));
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.fillStyle = rgba(pal.water);
    for (const p of sparks) {
      ctx.globalAlpha = 1 - p.life / p.max;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // ---- świetliki ----
    const flare = clamp(1 - (clock - flareAt) / 1.8);
    const fireflyN = zywa ? (flare > .01 ? 3 : nightSky() ? 2 : 0) : fireflies.length;   // w dzień świetliki tylko po dotyku
    for (let fi = 0; fi < fireflyN; fi++) {
      const f = fireflies[fi];
      const th = clock * f.sp * motion + f.ph;
      const ox = lerp(f.cx, f.cx * .5, bloom * .5), oy = lerp(f.cy, -h - 4 + f.cy * .2, bloom * .3);
      let x = baseX + (ox + Math.cos(th) * f.rx) * S, y = baseY + (oy + Math.sin(th * 1.3) * f.ry) * S;
      if (pointer.active && motion) {
        const dx = pointer.x - x, dy = pointer.y - y, dd = Math.hypot(dx, dy);
        if (dd < 150) { const kk = (1 - dd / 150) * .35; x += dx * kk; y += dy * kk; }
      }
      const blink = .35 + .65 * Math.pow(.5 + .5 * Math.sin(clock * f.bs + f.bp), 2);
      const size = f.size * (1 + flare * .6) * lerp(1, .42, st.band);
      ctx.globalAlpha = st.intro * Math.min(1, blink + flare * .6);
      ctx.drawImage(fireflySprite, x - size / 2, y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    drawFog();
  }

  function frame(ms) {
    const dt = Math.min(.05, Math.max(0, (ms - lastMs) / 1000));
    lastMs = ms;
    clock += dt;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  // ================================================================
  //  Wejście: stukanie w liście, szelest pod kursorem
  // ================================================================
  const local = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointermove', e => {
    const [x, y] = local(e);
    if (pointer.active && Math.abs(x - baseX) < 60 * S && y < baseY + 10 && y > baseY - (FULL_H + 20) * S) {
      wind = Math.min(1.5, wind + Math.hypot(x - pointer.x, y - pointer.y) * .003 * motion);
    }
    pointer.x = x; pointer.y = y; pointer.active = true;
  });
  canvas.addEventListener('pointerleave', () => { pointer.active = false; });
  canvas.addEventListener('click', e => {
    const [x, y] = local(e);
    // zwinięty pasek: stuknięcie w małą roślinkę wraca na górę, do dużej
    if (onPlanet() && st.band > .6) { window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); return; }
    // stuknięcie w miejsce na planecie (np. słoik obok roślinki na komputerze) przełącza zakładkę
    const place = placePos.find(q => Math.hypot(q.x - x, q.y - y) < 30 * U && q.y < stageH);
    const atHome = Math.abs(angDiff(worldAng, 0)) < .05;
    if (place && (place.id !== 'dom' || !atHome)) { location.hash = `#/${place.id}`; return; }
    if (!atHome) return;
    let best = -1, bd = 42;
    leafPos.forEach((p, i) => { if (!p) return; const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = i; } });
    wind = Math.min(1.5, wind + .5 * motion);
    if (zywa && motion && st.intro >= 1) flareAt = clock;
    if (best >= 0) {
      select(best);
      window.dispatchEvent(new CustomEvent('dayselect', { detail: { index: best, from: 'plant' } }));
    }
  });

  // ================================================================
  //  API
  // ================================================================
  function select(i) {
    sel = i;
    selAt = clock;
    wind = Math.min(1.5, wind + .3 * motion);
  }

  function water(mood) {
    if (Number.isInteger(mood) && mood >= 1 && mood <= 10) todayMood = mood;
    for (let k = 0; k < 28; k++) {
      const x = baseX + rand(-38, 38) * S;
      const floor = baseY - rand(0, FULL_H * .9) * S;
      drops.push({ x, y: rand(-30, 10), vy: rand(260, 420), s: rand(2.6, 4.4), floor, t0: clock + rand(0, .5) });
    }
    wind = Math.min(1.5, wind + 1 * motion);
    flareAt = clock + .5;
    pulseAt = clock + .6;
    bumpAt = clock + .5;
    wetAt = clock + .6;
    if (wateredAt == null) wateredAt = clock + 1;
    if (reduceMotion) { drops.length = 0; wateredAt = clock; wetAt = clock; }
  }

  window.addEventListener('themechange', () => {
    markPora();
    palFrom = pal;
    palTo = readPalette();
    palT = 0;
    if (reduceMotion) { pal = palTo; palT = 1; markGround(); paintBokeh(); }
    wind = Math.min(1.5, wind + .6 * motion);
  });
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(layout, 80); });
  // komputer: scena płynnie zwęża się, gdy obok otwiera się panel Asystenta — przeliczamy rozmiar w każdej klatce zmiany.
  // ResizeObserver działa już po narysowaniu klatki, a zmiana rozmiaru czyści canvas — rysujemy od razu, inaczej
  // roślinka znika na czas całego otwierania i zamykania panelu.
  if (window.ResizeObserver) new ResizeObserver(() => {
    if (!wide || Math.abs(stage.getBoundingClientRect().width - CW) <= .5) return;
    layout();
    if (started) { frameLayout(); draw(); }
  }).observe(stage);

  paintBokeh();

  // Pełny ekran: t 0–1 (fast — w trakcie przeciągania palcem scena idzie za palcem bez opóźnienia)
  function full(t, fast) {
    const was = fullTarget;
    fullTarget = clamp(t);
    fullRate = fast ? 30 : 5;
    if (!fast && fullTarget === 1 && was < 1) { wind = Math.min(1.5, wind + .9 * motion); if (motion) petalBurst(5); }
  }

  // Reakcja na dotyk (np. „Podlej roślinkę”): liście szumią, świetliki rozbłyskują
  function nudge() { wind = Math.min(1.5, wind + .7 * motion); flareAt = clock; }

  window.Home2Scene = {
    full,
    nudge,
    // Gdzie jest dzisiejszy pąk albo liść (współrzędne ekranu): tam leci kropla z wybranej liczby
    budPos() { const p = leafPos[6], r = canvas.getBoundingClientRect(); return p ? { x: p.x + r.left, y: p.y + r.top } : null; },
    start(opts) {
      days = opts.days;
      labels = opts.labels;
      missed = opts.missed || [];
      if (started) return;
      started = true;
      layout();
      if (reduceMotion) st.intro = 1;
      requestAnimationFrame(frame);
    },
    water,
    select,
    isWatered: () => wateredAt != null,
    // Samouczek: hint(true) wyrasta miejsce bieżącej zakładki,
    // placeTop() mówi, gdzie na ekranie jest czubek wyrośniętego miejsca (tam celuje dymek)
    hint(on) { hint.on = on; if (on) hint.t = 0; },
    placeTop() {
      const wkH = Math.min(clamp(CW / 375, 1, 2), 1.2), x = baseX + (wide ? Math.max(sc.pageW * .2, sc.col * 4) : CW * .6);
      return { x, y: arcY(x) - 42 * (wide ? 2 : .86 * wkH) * 1.7 };
    },
    // Tylko do testów (np. gdy karta przeglądarki jest w tle i nie dostaje klatek): przewija czas sceny
    debugAdvance(sec) {
      for (let t = 0; t < sec; t += 1 / 60) { clock += 1 / 60; update(1 / 60); }
      draw();
    },
  };
})();
