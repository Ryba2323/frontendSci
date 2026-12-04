/*
 * Żywa roślinka na górze strony releafapp.pl (canvas 2D).
 *
 * To KOPIA sceny z ekranów logowania i rejestracji aplikacji (Main_Front-End/js/plant-scene.js): ta sama roślina
 * (nasionko → kiełek → łodyga, liście zlatują się wirem → pąki → rozkwit), te same świetliki, chmury, niebo pory dnia
 * i łuk planety. Przy zmianie rysunku rośliny tam trzeba poprawić też tutaj. Różnice względem aplikacji:
 *  • układ: horyzont stoi tuż nad panelem podlewania (.grunt), roślina w polu .scena (telefon: środek, komputer: prawa strona),
 *    a chmury i luźne listki trzymają się tej części nieba, w której nie ma tekstu (skyX),
 *  • podlewanie: PlantScene.water() puszcza deszcz i podmuch,
 *  • oszczędność: scena NIE rysuje, gdy nie widać żadnej części canvasu (przewinięta poza ekran albo karta w tle);
 *    po zmianie rozmiaru albo koloru rysuje wtedy jedną klatkę, żeby canvas nigdy nie został pusty,
 *    a przy bardzo dużym canvasie zmniejsza gęstość pikseli,
 *  • niebo jest zawsze dzienne (rano albo dzień), bo strona pod spodem jest jasna.
 *
 * API (window.PlantScene):
 *   setGrowth(g, { instant })  0 = nasionko · 1 = pełna łodyga · ~1.8 = pąki · 3 = rozkwit
 *   rustle(amount)             poruszenie liśćmi (suwak, pisanie)
 *   water()                    deszcz nad rośliną i podmuch
 *
 * Kolory rośliny bierze z motywu (css/strona.css, zmienne --plant-*); po zdarzeniu 'themechange' płynnie się przebarwia.
 * Zapisuje do <html> kolory nieba i gruntu (--ground, --sky-top, --sky-low, --planet), żeby CSS pod canvasem się z nim zgadzał.
 */
(function () {
  'use strict';

  const canvas = document.getElementById('scena');
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');
  const card = document.querySelector('.grunt');             // panel podlewania: horyzont stoi tuż nad nim
  const box = document.querySelector('.scena');              // pole na roślinę w układzie strony
  const copy = document.querySelector('.hero-tekst');        // tekst nad rośliną: na telefonie wyznacza górę nieba
  if (!card || !box) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motion = reduceMotion ? .3 : 1;
  const TAU = Math.PI * 2;
  // Tempo całej sceny: 1 = pierwotna prędkość, mniej = spokojniej
  const TEMPO = .8;

  // ================================================================
  //  Pomocnicze
  // ================================================================
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const easeInOut = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
  const easeOutBack = t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
  const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; };
  const shuffle = arr => {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  };
  // Obrót liścia wokół własnej osi (efekt 3D): skala w pionie = cos(fazy), nigdy całkiem płaska
  const flipScale = phi => { const c = Math.cos(phi); return (c < 0 ? -1 : 1) * Math.max(.14, Math.abs(c)); };

  // ================================================================
  //  Kolory — z motywu (css/tokens.css), z płynnym przejściem przy zmianie
  // ================================================================
  const hex = h => {
    h = (h || '').trim().replace('#', '');
    if (h.length === 3) h = h.replace(/./g, c => c + c);
    const n = parseInt(h, 16) || 0x888888;
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  };
  const mixC = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const WHITE = [255, 255, 255], INK = [20, 34, 40];
  const tint = (c, t) => mixC(c, WHITE, t);
  const shade = (c, t) => mixC(c, INK, t);
  const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

  // OKLCH (te same wzory co w js/home2-scene.js): jasność i nasycenie nieba ustawiamy niezależnie od odcienia motywu
  const toLin = v => { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  const fromLin = v => 255 * clamp(v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - .055);
  function rgbToOklch(c) {
    const [r, g, b] = c.map(toLin);
    const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
    const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
    const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s;
    const B = .0259040371 * l + .7827717662 * m - .808675766 * s;
    return [.2104542553 * l + .793617785 * m - .0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
  }
  function OK(L, C, h) {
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

  // Pora dnia: liczona tak samo jak w aplikacji (js/home2-scene.js) i w js/theme.js
  const PORY = { rano: 'morning', dzien: 'day', wieczor: 'evening', noc: 'night' };
  const poraParam = PORY[new URLSearchParams(location.search).get('pora')] || null;
  const now0 = new Date();
  const hour = poraParam ? { morning: 8, day: 13, evening: 19, night: 23 }[poraParam] : now0.getHours() + now0.getMinutes() / 60;
  const DAYPART = poraParam || (hour >= 5 && hour < 11 ? 'morning' : hour >= 11 && hour < 17 ? 'day' : hour >= 17 && hour < 21 ? 'evening' : 'night');
  const darkMode = () => false;   // strona pod sceną jest jasna, więc niebo jest zawsze dzienne
  // Tryb ciemny w dzień daje noc, tryb „Dzienny” wieczorem daje dzień: tekst zawsze leży na pasującym niebie
  const skyPart = () => (darkMode() ? (DAYPART === 'evening' ? 'evening' : 'night') : DAYPART === 'morning' ? 'morning' : 'day');

  // Z kilku kolorów motywu wyprowadzamy całą paletę sceny
  function readPalette() {
    const cs = getComputedStyle(document.documentElement);
    const v = name => hex(cs.getPropertyValue(name));
    const stem = v('--plant-stem'), l1 = v('--plant-leaf-1'), l2 = v('--plant-leaf-2'), l3 = v('--plant-leaf-3');
    const flower = v('--plant-flower'), tip = v('--plant-flower-tip');
    const deep = (c, t) => mixC(c, stem, t); // ciemniejsza strona liścia — w stronę łodygi, żeby nie szarzała
    return {
      stems: [stem, mixC(stem, l1, .28), mixC(stem, l2, .45)],
      leaves: [
        [l1, deep(l1, .35)], [l2, deep(l2, .3)], [l3, deep(l3, .35)],
        [tint(l2, .22), deep(l2, .12)], [deep(l1, .18), deep(l1, .5)], [tint(l1, .35), tint(l1, .08)],
      ],
      sprout: [tint(l2, .15), shade(l2, .12)],
      calyx: shade(l2, .18),
      flower, tip, petal: mixC(flower, tip, .35), core: v('--plant-core'),
      seed: v('--primary'),
      halo: l2, glow: v('--plant-glow'),
      // do nieba i planety
      primary: v('--primary'), l2, l3,
    };
  }
  const lerpDeep = (a, b, t) => typeof a[0] === 'number' ? mixC(a, b, t) : a.map((x, i) => lerpDeep(x, b[i], t));
  function lerpPalette(a, b, t) {
    const out = {};
    for (const k in a) out[k] = lerpDeep(a[k], b[k], t);
    return out;
  }

  let pal = readPalette();     // bieżące kolory (tablice RGB)
  let palFrom = pal, palTo = pal, palT = 1;
  let C = {};                  // te same kolory jako napisy dla canvasu
  function bakeColors() {
    C = {
      stems: pal.stems.map(c => rgba(c)),
      leaves: pal.leaves.map(([a, b]) => [rgba(a), rgba(b)]),
      sprout: pal.sprout.map(c => rgba(c)),
      calyx: rgba(pal.calyx), flower: rgba(pal.flower), tip: rgba(pal.tip), petal: rgba(pal.petal), core: rgba(pal.core),
      seed: rgba(pal.seed),
    };
  }

  // ================================================================
  //  Niebo i planeta: kolory (jak scPaint w js/home2-scene.js), zapisywane też do CSS
  // ================================================================
  let SC = null, scCss = '';
  function paintWorld() {
    const part = skyPart();
    const hLeaf = rgbToOklch(pal.l2)[2], hPrim = rgbToOklch(pal.primary)[2];
    let top, mid, rose = null, low, near, rim;
    if (part === 'night') {
      top = OK(.17, .05, 4.62); mid = OK(.205, .055, 4.62); low = mixC(OK(.3, .06, 4.5), pal.primary, .18);
      near = OK(.255, .04, hLeaf); rim = OK(.4, .06, hLeaf);
    } else if (part === 'evening') {
      top = OK(.245, .07, 5.5); mid = OK(.3, .085, 5.85);
      rose = mixC([196, 112, 128], pal.flower, .2); low = mixC([246, 178, 138], pal.tip, .25);
      near = mixC(OK(.27, .05, hLeaf), OK(.25, .06, 5.8), .35); rim = mixC(low, near, .5);
    } else if (part === 'morning') {
      top = mixC(OK(.94, .035, hPrim), [252, 222, 200], .55); mid = mixC(OK(.95, .03, hPrim), [253, 228, 206], .55); low = mixC([255, 238, 212], pal.glow, .2);
      near = OK(.85, .075, hLeaf); rim = OK(.935, .06, hLeaf);
    } else {
      top = OK(.925, .048, hPrim); mid = OK(.95, .034, hPrim); low = mixC(OK(.975, .02, 1.4), pal.glow, .12);
      near = OK(.84, .08, hLeaf); rim = OK(.935, .07, hLeaf);
    }
    SC = { part, dark: part === 'night' || part === 'evening', top, mid, rose, low, near, rim };
    const css = c => `rgb(${c.map(v => Math.round(v)).join(',')})`;
    const key = part + css(mid) + css(near) + css(top);
    if (key === scCss) return;
    scCss = key;
    const root = document.documentElement, rs = root.style;
    root.dataset.pora = { morning: 'rano', day: 'dzien', evening: 'wieczor', night: 'noc' }[part];
    rs.setProperty('--ground', css(mid)); rs.setProperty('--sky-top', css(top)); rs.setProperty('--sky-low', css(low));
    rs.setProperty('--planet', css(near));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', css(top));
  }

  // ================================================================
  //  Etapy
  // ================================================================
  // Wzrost g: 0 = nasionko · 1 = pełna łodyga · ~1.8 = pąki · 2–3 = rozkwit.
  // Każdy etap ma swój przedział — roślina przechodzi go pole po polu:
  //   1: kiełek → młoda roślinka z pierwszymi liśćmi i gałązkami
  //   2: dorasta łodyga, nowe gałązki i dużo liści
  //   3: korona, pąki, pierwszy kwiat zaczyna się otwierać
  //   4: pełny rozkwit
  const STAGES = { 1: [0, .78], 2: [.78, 1.5], 3: [1.5, 2.12], 4: [3, 3] };
  // Od jakiego wzrostu pojawiają się kolejne grupy świetlików
  const FIREFLY_AT = { 1: 0, 2: .78, 3: 1.5, 4: 2.5 };
  // Sztywność sprężyny wzrostu (większa = szybciej)
  const SPRING = { forward: 1.55, back: 2.3, micro: 1.9 };

  // ================================================================
  //  Geometria rośliny
  //  Jednostki: finalna wysokość ≈ 100. c = punkty kontrolne krzywej Béziera względem początku
  //  gałęzi, w = grubość [nasada, koniec], g = przedział wzrostu, w którym gałąź się wydłuża.
  // ================================================================
  const BRANCHES = [
    { id: 'm1',  parent: null, t: 0,   c: [[-5, -17], [6, -35], [0, -52]],     w: [1.75, 1.15], g: [0, 1],       ci: 0 },
    { id: 'l1',  parent: 'm1', t: .45, c: [[-7, -3], [-15, -10], [-25, -21]],  w: [.85, .35],   g: [.5, .98],    ci: 1 },
    { id: 'r1',  parent: 'm1', t: .62, c: [[7, -3], [15, -9], [24, -19]],      w: [.8, .33],    g: [.66, 1],     ci: 1 },
    { id: 'm2',  parent: 'm1', t: 1,   c: [[-5, -15], [7, -30], [2, -46]],     w: [1.15, .45],  g: [1, 1.84],    ci: 0, flower: 5.4 },
    { id: 'l1b', parent: 'l1', t: .62, c: [[-1, -6], [-4, -11], [-2, -17]],    w: [.45, .22],   g: [1.08, 1.6],  ci: 2, flower: 3.8 },
    { id: 'r1b', parent: 'r1', t: .66, c: [[2, -6], [5, -11], [3, -16]],       w: [.42, .22],   g: [1.18, 1.68], ci: 2, flower: 3.8 },
    { id: 'r2',  parent: 'm2', t: .3,  c: [[8, -2], [17, -9], [27, -21]],      w: [.75, .3],    g: [1.28, 1.84], ci: 1, flower: 4.8 },
    { id: 'l2',  parent: 'm2', t: .56, c: [[-8, -2], [-17, -8], [-26, -17]],   w: [.7, .3],     g: [1.5, 1.93],  ci: 1, flower: 4.8 },
  ];
  const byId = {};

  function bez(P, t) {
    const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return [a * P[0][0] + b * P[1][0] + c * P[2][0] + d * P[3][0],
            a * P[0][1] + b * P[1][1] + c * P[2][1] + d * P[3][1]];
  }
  BRANCHES.forEach(b => {
    byId[b.id] = b;
    const s = b.parent ? bez(byId[b.parent].P, b.t) : [0, 0];
    b.P = [s, ...b.c.map(([x, y]) => [s[0] + x, s[1] + y])];
  });
  const FLOWERS = BRANCHES.filter(b => b.flower);

  // Miejsca na liście. Bez "at" liść pojawia się, gdy łodyga dorośnie do jego miejsca.
  const SLOTS = [
    // etap 2
    { b: 'm1', t: .2,  side: -1, size: 8.5 },
    { b: 'm1', t: .34, side: 1,  size: 9 },
    { b: 'l1', t: .5,  side: 1,  size: 8 },
    { b: 'm1', t: .78, side: -1, size: 9.5 },
    { b: 'r1', t: .45, side: -1, size: 8 },
    { b: 'l1', t: 1,   side: 0,  size: 9.5 },
    { b: 'm1', t: .9,  side: 1,  size: 8.5 },
    { b: 'r1', t: 1,   side: 0,  size: 9.5 },
    { b: 'm1', t: 1,   side: -1, size: 7 },
    { b: 'm1', t: 1,   side: 1,  size: 7 },
    // etap 3
    { b: 'm1', t: .1,  side: 1,  size: 7, at: 1.08 },
    { b: 'l1', t: .22, side: -1, size: 7, at: 1.16 },
    { b: 'm2', t: .18, side: 1,  size: 10 },
    { b: 'm2', t: .42, side: -1, size: 10 },
    { b: 'r2', t: .5,  side: -1, size: 9 },
    { b: 'l1b', t: .55, side: -1, size: 6.5 },
    { b: 'r1b', t: .5, side: 1,  size: 6.5 },
    { b: 'm2', t: .72, side: 1,  size: 9 },
    { b: 'r2', t: .82, side: 1,  size: 9.5 },
    { b: 'l2', t: .45, side: 1,  size: 9 },
    { b: 'm2', t: .9,  side: -1, size: 8 },
    { b: 'l2', t: .8,  side: -1, size: 9.5 },
  ];
  SLOTS.forEach(s => {
    const b = byId[s.b];
    if (s.at == null) s.at = b.g[0] + s.t * (b.g[1] - b.g[0]);
    s.ph = rand(0, TAU);
    s.leaf = null;
  });
  const LEAF_SCALE = 1.5;

  const plantH = g => 12 + 42 * clamp(g) + 46 * clamp(g - 1);
  const plantW = g => 20 + 28 * clamp(g / 2);

  // ================================================================
  //  Stan
  // ================================================================
  let W = 0, H = 0, baseX = 0, baseY = 0, S = 6;
  let R = 800;                   // promień łuku planety (px); baseY = najwyższy punkt łuku, tam stoi roślinka
  let skyX = 0;                  // lewa krawędź nieba na chmury i listki (komputer: od pola rośliny w prawo, żeby nie wchodziły pod tekst)
  let skyTop = 0, skySpan = 0;   // niebo na chmury i księżyce: od dołu podpisu do horyzontu, na komputerze tylko z lewej od formularza
  let wide = false, pinned = true;   // komputer · canvas przyklejony do okna (na telefonie przewija się ze stroną)
  let fieldY = 0, fieldH = 0;    // pas, w którym unoszą się luźne listki (nad horyzontem)
  let fieldW = 0;                // szerokość tego pasa: na komputerze tylko niebo z lewej, żeby listki nie latały pod tekstem formularza
  let floatScale = 1;            // rozmiar luźnych listków (na telefonie mniejsze)
  let clock = 0;                 // zegar sceny (stoi, gdy karta jest w tle)
  let lastMs = performance.now();
  let stage = 1, progress = 0;
  let wind = 0;                  // 0–1.5: szelest liści (kursor, pisanie, podmuch)
  let gather = 0, gatherTarget = 0;

  // Wzrost jako sprężyna krytycznie tłumiona — płynnie reaguje na zmiany celu w trakcie ruchu
  const growth = { g: 0, v: 0, target: 0, omega: SPRING.forward };

  const pointer = { x: 0, y: 0, active: false, overCard: false };

  // ================================================================
  //  Przeliczenia na ekran
  // ================================================================
  function toScreen(x, y) {
    const h = clamp(-y / 100, 0, 1.2);
    const calm = Math.sin(clock * .8 + y * .035) * 2 + Math.sin(clock * 1.9 + y * .09) * .45;
    const rustle = Math.sin(clock * 7 + y * .22) * wind * 1.1;
    const dx = (calm * (1 + wind * .6) + rustle) * Math.pow(h, 1.5) * motion;
    return [baseX + (x + dx) * S, baseY + y * S];
  }
  function branchPt(b, tt) { const p = bez(b.P, tt); return toScreen(p[0], p[1]); }
  function branchAng(b, tt) {
    const p1 = branchPt(b, Math.max(0, tt - .02)), p2 = branchPt(b, Math.min(1, tt + .02));
    return Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
  }
  const reveal = (b, g) => clamp((g - b.g[0]) / (b.g[1] - b.g[0]));
  const bloomOf = (i, g) => easeOutCubic(clamp((g - 2 - i * .1) / .45));

  // ================================================================
  //  Liście
  // ================================================================
  const leaves = [];
  const COLS = 7, ROWS = 4;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      leaves.push({
        nx: (c + rand(.15, .85)) / COLS, ny: .03 + (r + rand(.1, .9)) / ROWS * .9,
        ax: rand(10, 26) * motion, ay: rand(8, 18) * motion,
        f1: rand(.12, .3), f2: rand(.15, .35), f3: rand(.25, .55), ph: rand(0, TAU),
        rot: rand(0, TAU), fs: rand(13, 24), fal: rand(.45, .72), wr: rand(.3, .37),
        ft: rand(.25, .6) * (Math.random() < .5 ? -1 : 1), fp: rand(0, TAU),
        ox: 0, oy: 0, vx: 0, vy: 0,
        ci: Math.floor(Math.random() * 6), // odcień z palety motywu
        state: 'float', slot: null, fl: null, pending: false, minStart: 0, fdur: 2, attachedAt: -10,
      });
    }
  }

  function floatPose(L) {
    return {
      x: skyX + L.nx * fieldW + Math.sin(clock * L.f1 + L.ph) * L.ax + L.ox,
      y: fieldY + L.ny * fieldH + Math.cos(clock * L.f2 + L.ph * 1.3) * L.ay + L.oy,
      a: L.rot + Math.sin(clock * L.f3 + L.ph) * .6 * motion,
      s: L.fs * floatScale, al: L.fal,
      phi: clock * L.ft * motion + L.fp,
    };
  }
  function slotPose(sl, g) {
    const b = byId[sl.b];
    const [x, y] = branchPt(b, sl.t);
    const flutter = Math.sin(clock * 1.6 + sl.ph) * .07 + Math.sin(clock * 9 + sl.ph * 3) * .14 * wind;
    const growF = .72 + .28 * clamp((g - sl.at) / 1.1);
    return { x, y, a: branchAng(b, sl.t) + sl.side * .95 + flutter, s: sl.size * LEAF_SCALE * S * growF, al: 1, phi: 0 };
  }
  function flightPose(L, g) {
    const f = L.fl;
    const e = easeInOut(clamp((clock - f.t0) / f.dur));
    const to = f.toSlot ? slotPose(f.toSlot, g) : floatPose(L);
    const k = 1 - e, b0 = k * k * k, b1 = 3 * k * k * e, b2 = 3 * k * e * e, b3 = e * e * e;
    return {
      x: b0 * f.from.x + b1 * f.c1x + b2 * f.c2x + b3 * to.x,
      y: b0 * f.from.y + b1 * f.c1y + b2 * f.c2y + b3 * to.y,
      a: f.from.a + (f.da0 + f.spin + (to.a - f.toA0)) * e,
      s: lerp(f.from.s, to.s, e),
      al: lerp(f.from.al, to.al, e),
      phi: lerp(f.phi0, f.phi1, e),
    };
  }
  function poseOf(L, g) {
    if (L.state === 'fly') return flightPose(L, g);
    if (L.state === 'attached') {
      const p = slotPose(L.slot, g);
      const dt = clock - L.attachedAt;
      p.s *= 1 + .16 * Math.exp(-dt * 5) * Math.sin(dt * 15);
      return p;
    }
    return floatPose(L);
  }

  // Środek i promień wiru, którym listki zlatują się do rośliny
  const vortexCenter = () => ({ x: baseX, y: baseY - plantH(growth.target) * .5 * S });
  const vortexRadius = () => Math.max(plantW(growth.target) * S * 1.15, 70);

  function fly(L, toSlot, g, dur) {
    const from = poseOf(L, g);
    const f = { t0: clock, dur, from, toSlot, phi0: from.phi };

    if (toSlot) {
      L.slot = toSlot;
      const to0 = slotPose(toSlot, g);
      // Wir: wszystkie liście krążą w tę samą stronę wokół rośliny, zanim usiądą na gałęzi
      const C = vortexCenter(), R = vortexRadius();
      const th = Math.atan2(from.y - C.y, from.x - C.x);
      const r1 = lerp(Math.hypot(from.x - C.x, from.y - C.y), R, .55);
      f.c1x = C.x + Math.cos(th - 1) * r1;   f.c1y = C.y + Math.sin(th - 1) * r1 * .75;
      f.c2x = C.x + Math.cos(th - 2.1) * R;  f.c2y = C.y + Math.sin(th - 2.1) * R * .75;
      f.da0 = angDiff(from.a, to0.a); f.toA0 = to0.a;
      f.spin = 0;
      f.phi1 = Math.ceil(from.phi / TAU) * TAU + TAU; // jedno przewrócenie w locie, ląduje prosto
    } else {
      // Powrót do tła (cofanie): łagodny łuk w losowe miejsce
      L.slot = null;
      L.nx = rand(.04, .96); L.ny = rand(.05, .88);
      const to0 = floatPose(L);
      const dx = to0.x - from.x, dy = to0.y - from.y;
      const bend = rand(.18, .42) * (Math.random() < .5 ? -1 : 1);
      const cx = (from.x + to0.x) / 2 - dy * bend, cy = (from.y + to0.y) / 2 + dx * bend - Math.hypot(dx, dy) * .12;
      f.c1x = f.c2x = cx; f.c1y = f.c2y = cy;
      f.da0 = angDiff(from.a, to0.a); f.toA0 = to0.a;
      f.spin = reduceMotion ? 0 : pick([-TAU, 0, TAU]);
      f.phi1 = from.phi + TAU * 2 * Math.sign(L.ft);
      L.fp = f.phi1 - (clock + dur) * L.ft * motion; // po wylądowaniu faza obrotu płynnie przechodzi dalej
    }
    L.state = 'fly';
    L.fl = f;
  }

  function land(L, g) {
    if (L.fl.toSlot) {
      L.state = 'attached';
      L.attachedAt = clock;
      wind = Math.min(1.5, wind + .04);
      if (!reduceMotion) { const p = slotPose(L.slot, g); rings.push({ x: p.x, y: p.y, t0: clock }); }
    } else {
      L.state = 'float';
    }
    L.fl = null;
  }

  // Trajektoria wzrostu na najbliższe 8 s — do planowania, kiedy liść ma wystartować
  function trajectory() {
    const out = [], h = 1 / 30, w = growth.omega, T = growth.target;
    let g = growth.g, v = growth.v;
    for (let i = 0; i < 240; i++) { out.push(g); const a = w * w * (T - g) - 2 * w * v; v += a * h; g += v * h; }
    return out;
  }
  function reachTime(traj, val) {
    for (let i = 0; i < traj.length; i++) if (traj[i] >= val - .012) return i / 30;
    return Infinity;
  }

  function setTarget(target, omega) {
    growth.target = target;
    growth.omega = omega;
    if (reduceMotion) { growth.g = target; growth.v = 0; }
    const g = growth.g;

    // Liście, których miejsca "znikają" (cofanie), odlatują z powrotem w tło
    leaves.filter(L => L.slot && L.slot.at > target + 1e-6)
      .forEach(L => {
        L.slot.leaf = null;
        if (L.pending) { L.pending = false; L.slot = null; }
        else fly(L, null, g, reduceMotion ? .001 : rand(1.2, 1.7));
      });

    // Wolne liście dostają nowe miejsca na roślinie
    const free = shuffle(leaves.filter(L => !L.slot));
    for (const sl of SLOTS) {
      if (sl.at > target + 1e-6 || sl.leaf) continue;
      const L = free.pop();
      if (!L) break;
      sl.leaf = L; L.slot = sl; L.pending = true;
      L.fdur = reduceMotion ? .001 : rand(1.9, 2.5);
      L.minStart = clock + (reduceMotion ? 0 : rand(0, .7)); // rozłożone w czasie, nie wszystkie naraz
    }
  }

  // Podmuch przy przejściu dalej: luźne listki dostają pchnięcie w kierunku wiru
  function gust() {
    if (reduceMotion) return;
    wind = Math.min(1.5, wind + .45);
    const C = vortexCenter();
    for (const L of leaves) {
      if (L.slot || L.state !== 'float') continue;
      const p = floatPose(L);
      const dx = p.x - C.x, dy = p.y - C.y, d = Math.hypot(dx, dy) || 1;
      const s = rand(90, 170);
      L.vx += (dy / d) * s;
      L.vy += (-dx / d) * s;
    }
  }

  // ================================================================
  //  Świetliki, gwiazdy i księżyce, płatki, kręgi
  // ================================================================
  const fireflySprite = document.createElement('canvas');
  fireflySprite.width = fireflySprite.height = 64;
  {
    const sg = fireflySprite.getContext('2d');
    const gr = sg.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,250,230,1)');
    gr.addColorStop(.1, 'rgba(255,216,135,1)');
    gr.addColorStop(.24, 'rgba(246,184,106,.6)');
    gr.addColorStop(.55, 'rgba(246,184,106,.16)');
    gr.addColorStop(1, 'rgba(246,184,106,0)');
    sg.fillStyle = gr;
    sg.fillRect(0, 0, 64, 64);
  }
  // Etap, od którego świetlik się pojawia — z każdym etapem jest ich trochę więcej
  const FIREFLY_STAGES = [1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 4];
  const fireflies = FIREFLY_STAGES.map((st, i) => {
    const orb = i % 2 === 0; // co drugi krąży wokół rośliny, reszta po całym ekranie
    return {
      st, orb,
      nx: rand(.05, .95), ny: rand(.08, .85),
      cxf: rand(-.6, .6), cyf: rand(.25, .95),
      rx: orb ? rand(7, 18) : rand(30, 90), ry: orb ? rand(4, 12) : rand(20, 60),
      sp: rand(.25, .55) * (Math.random() < .5 ? -1 : 1) * motion,
      ph: rand(0, TAU), k: Math.random() < .3 ? 2 : 1,
      size: rand(18, 30), bs: rand(.9, 1.9), bp: rand(0, TAU),
      vis: 0, ox: 0, oy: 0, x: 0, y: 0,
    };
  });

  // Gwiazdy (wieczór, noc), księżyce i chmury: jak w aplikacji, tylko bez obracania planety
  const stars = Array.from({ length: 26 }, () => ({ nx: rand(0, 1), ny: rand(0, .82), r: rand(.6, 1.5), ph: rand(0, TAU), sp: rand(.6, 1.6) }));
  const MOONS = [
    { nx: .8, alt: .78, r: 15, tone: 0, phase: .68, par: 1 },      // główny, kremowy
    { nx: .22, alt: .5, r: 8, tone: 1, phase: .32, par: 1.7 },     // mały sierp w odcieniu roślinki
    { nx: .66, alt: .1, r: 30, tone: 2, phase: 1, par: .5 },       // duży i ciepły, wschodzi zza planety
  ];
  const CLOUDS = [{ nx: .08, alt: .56, w: 74, par: 1.3 }, { nx: .72, alt: .34, w: 96, par: .8 }, { nx: .4, alt: .12, w: 60, par: .55 }];

  const petals = [];
  const emittedFor = new Set();
  let petalTimer = 0;
  function emitPetal(b) {
    if (petals.length > 26) return;
    const [x, y] = branchPt(b, 1);
    petals.push({
      x, y, vx: rand(-20, 30), vy: rand(-30, -5),
      rot: rand(0, TAU), vr: rand(-2, 2), phi: rand(0, TAU), vphi: rand(2, 4),
      s: b.flower * S * rand(.26, .36), life: 0, max: rand(4.5, 6.5), seed: rand(0, TAU),
    });
  }

  const rings = [];

  // ================================================================
  //  Aktualizacja
  // ================================================================
  function stepGrowth(dt) {
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n, w = growth.omega;
    for (let i = 0; i < n; i++) {
      const a = w * w * (growth.target - growth.g) - 2 * w * growth.v;
      growth.v += a * h;
      growth.g += growth.v * h;
    }
  }

  function updateLeaves(dt, g) {
    let traj = null;
    const repel = pointer.active && !pointer.overCard && !reduceMotion;
    for (const L of leaves) {
      if (L.pending && clock >= L.minStart) {
        traj = traj || trajectory();
        // Start tak, żeby liść dotarł mniej więcej wtedy, gdy łodyga dorośnie do jego miejsca
        if (reachTime(traj, L.slot.at) <= L.fdur * .8) { L.pending = false; fly(L, L.slot, g, L.fdur); }
      }
      if (L.state === 'fly' && clock >= L.fl.t0 + L.fl.dur) land(L, g);
      if (L.state === 'attached') continue;

      // Przesunięcie od kursora / podmuchu — sprężyna wraca listek na miejsce
      let fx = -18 * L.ox - 4.5 * L.vx;
      let fy = -18 * L.oy - 4.5 * L.vy;
      if (repel) {
        const p = floatPose(L);
        const dx = p.x - pointer.x, dy = p.y - pointer.y, d = Math.hypot(dx, dy);
        if (d < 120 && d > .1) {
          const push = Math.pow(1 - d / 120, 2) * 2600;
          fx += dx / d * push; fy += dy / d * push;
        }
      }
      L.vx += fx * dt; L.vy += fy * dt;
      L.ox += L.vx * dt; L.oy += L.vy * dt;
    }
  }

  function updateFireflies(dt, g) {
    const crownY = baseY - plantH(g) * .55 * S;
    const attract = pointer.active && !pointer.overCard && !reduceMotion;
    for (const f of fireflies) {
      f.vis += ((growth.target >= FIREFLY_AT[f.st] - 1e-6 ? 1 : 0) - f.vis) * Math.min(1, dt * 1.2);
      const th = clock * f.sp + f.ph;
      let cx, cy, rx, ry;
      if (f.orb) {
        cx = baseX + f.cxf * plantW(g) * S;
        cy = baseY - f.cyf * plantH(g) * S;
        rx = f.rx * S; ry = f.ry * S;
      } else {
        // Po rejestracji świetliki z całego ekranu zlatują się wokół kwitnącej rośliny
        cx = lerp(skyX + f.nx * fieldW, baseX + f.cxf * 45 * S, gather * .65);
        cy = lerp(fieldY + f.ny * fieldH, crownY + (f.cyf - .6) * 60 * S, gather * .65);
        rx = f.rx; ry = f.ry;
      }
      const x = cx + Math.cos(th) * rx + Math.sin(clock * 1.3 + f.ph) * 5 * motion;
      const y = cy + Math.sin(th * f.k) * ry + Math.cos(clock * 1.1 + f.ph) * 4 * motion;
      // Ciekawskie świetliki: lekko podlatują do kursora
      let tx = 0, ty = 0;
      if (attract) {
        const dx = pointer.x - x, dy = pointer.y - y, d = Math.hypot(dx, dy);
        if (d < 180) { const k = (1 - d / 180) * .6; tx = dx * k; ty = dy * k; }
      }
      f.ox += (tx - f.ox) * Math.min(1, dt * 2);
      f.oy += (ty - f.oy) * Math.min(1, dt * 2);
      f.x = x + f.ox; f.y = y + f.oy;
    }
  }

  function updatePetals(dt, g) {
    FLOWERS.forEach((b, i) => {
      const bl = bloomOf(i, g);
      if (bl > .95 && !emittedFor.has(i)) { emittedFor.add(i); emitPetal(b); }
      if (bl < .5) emittedFor.delete(i);
    });
    if (!reduceMotion && g > 2.8) {
      petalTimer -= dt;
      if (petalTimer <= 0) { petalTimer = rand(2.6, 4.4); emitPetal(pick(FLOWERS)); }
    }
    for (let i = petals.length - 1; i >= 0; i--) {
      const p = petals[i];
      p.life += dt;
      p.vy += 16 * dt;
      p.vx += Math.sin(clock * 1.2 + p.seed) * 14 * dt;
      p.vx *= 1 - .5 * dt; p.vy *= 1 - .6 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt; p.phi += p.vphi * dt;
      if (p.life > p.max || p.y > H + 20) petals.splice(i, 1);
    }
  }

  // ================================================================
  //  Rysowanie
  // ================================================================
  function drawLeaf(x, y, a, len, wr, [col, dark], alpha, phi) {
    if (len < .5 || alpha <= .01) return;
    const w = len * wr;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    if (phi) ctx.scale(1, flipScale(phi));
    ctx.globalAlpha = alpha;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * .28, -w * 1.05, len * .7, -w * .8, len, 0);
    ctx.bezierCurveTo(len * .7, w * .8, len * .28, w * 1.05, 0, 0);
    ctx.fillStyle = col;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(len, 0);
    ctx.bezierCurveTo(len * .7, w * .8, len * .28, w * 1.05, 0, 0);
    ctx.fillStyle = dark;
    ctx.fill();

    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,.4)';
    ctx.lineWidth = Math.max(.8, len * .024);
    ctx.beginPath();
    ctx.moveTo(len * .04, 0);
    ctx.quadraticCurveTo(len * .5, -w * .08, len * .9, 0);
    ctx.stroke();

    if (len > 28) {
      ctx.strokeStyle = 'rgba(255,255,255,.22)';
      ctx.lineWidth = Math.max(.6, len * .012);
      ctx.beginPath();
      for (const [f, reach] of [[.28, .5], [.48, .46], [.66, .32]]) {
        const vx = len * f, ex = vx + len * .14, vy = w * reach;
        ctx.moveTo(vx, 0); ctx.quadraticCurveTo(vx + len * .07, -vy * .45, ex, -vy);
        ctx.moveTo(vx, 0); ctx.quadraticCurveTo(vx + len * .07, vy * .45, ex, vy);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawStem(b, r, g) {
    const n = Math.max(2, Math.ceil(30 * r));
    const wm = (.55 + .45 * clamp(g / 2) + .1 * clamp(g - 2)) * S;
    const pts = [], ws = [];
    for (let i = 0; i <= n; i++) {
      const tt = r * i / n;
      pts.push(branchPt(b, tt));
      let w = lerp(b.w[0], b.w[1], tt) * wm;
      if (r < 1) w *= clamp(.35 + (r - tt) / .18 * .65, .35, 1); // cieńszy, rosnący czubek
      ws.push(Math.max(1, w));
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = C.stems[b.ci];
    for (let i = 1; i <= n; i++) {
      ctx.lineWidth = ws[i];
      ctx.beginPath(); ctx.moveTo(pts[i - 1][0], pts[i - 1][1]); ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,.16)';
    for (let i = 1; i <= n; i++) {
      ctx.lineWidth = ws[i] * .32;
      ctx.beginPath(); ctx.moveTo(pts[i - 1][0], pts[i - 1][1]); ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke();
    }
  }

  // Dwa liścienie na czubku kiełka — widoczne na początku, znikają, gdy przylatują prawdziwe liście
  function drawSprout(g) {
    const b = byId.m1, r = reveal(b, g);
    const k = clamp(g / .05) * (1 - clamp((g - .45) / .35));
    if (k <= 0 || r <= 0) return;
    const [x, y] = branchPt(b, r);
    const ang = branchAng(b, Math.max(.02, r));
    const len = 4.4 * S * easeOutBack(clamp(g / .1)) * k;
    const flutter = Math.sin(clock * 2.1) * .06 * motion;
    drawLeaf(x, y, ang - .95 + flutter, len, .44, C.sprout, 1, 0);
    drawLeaf(x, y, ang + .95 - flutter, len, .44, C.sprout, 1, 0);
  }

  function drawFlower(b, idx, g) {
    const budStart = Math.min(b.g[1] - .04, 1.86);
    const appear = clamp((g - budStart) / .12);
    if (appear <= 0) return;
    const bloom = bloomOf(idx, g);
    const [x, y] = branchPt(b, 1);
    const tang = branchAng(b, 1);
    const R = b.flower * S;
    const sc = easeOutBack(appear);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(lerp(tang, -Math.PI / 2, .5 * bloom) + Math.sin(clock * .7 + idx) * .05 + Math.PI / 2);
    ctx.scale(sc, sc);
    // działki kielicha
    ctx.fillStyle = C.calyx;
    for (const sd of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(sd * R * .16, -R * .16, R * .13, R * .34, sd * (.45 + .5 * bloom), 0, TAU);
      ctx.fill();
    }
    // płatki: zamknięty pąk → otwarty kwiat
    const n = 5, spread = lerp(.16, 1, bloom);
    const pl = R * lerp(.62, 1, bloom), pw = R * lerp(.26, .42, bloom);
    // Gradient w lokalnych współrzędnych — jeden na kwiat, obraca się razem z płatkiem
    const grd = ctx.createLinearGradient(0, 0, 0, -pl);
    grd.addColorStop(0, C.flower);
    grd.addColorStop(1, C.tip);
    ctx.fillStyle = grd;
    for (let k = 0; k < n; k++) {
      ctx.save();
      ctx.rotate((k - (n - 1) / 2) * (TAU / n) * spread);
      ctx.beginPath();
      ctx.ellipse(0, -pl * .52, pw, pl * .52, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    if (bloom > .02) {
      ctx.beginPath(); ctx.arc(0, 0, R * .27 * bloom, 0, TAU); ctx.fillStyle = C.core; ctx.fill();
      ctx.beginPath(); ctx.arc(-R * .07, -R * .07, R * .09 * bloom, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fill();
    }
    ctx.restore();
  }

  function drawSeed(g) {
    const a = 1 - clamp((g - .3) / .3);
    if (a <= 0) return;
    const p = 1 + .07 * Math.sin(clock * 2.2) * motion;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(baseX, baseY - 3 * S);
    ctx.rotate(-.35);
    ctx.scale(p, p);
    ctx.fillStyle = C.seed;
    ctx.beginPath(); ctx.ellipse(0, 0, 2.3 * S, 1.6 * S, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    ctx.beginPath(); ctx.ellipse(-.7 * S, -.5 * S, .7 * S, .4 * S, -.3, 0, TAU); ctx.fill();
    ctx.restore();
  }

  const wrap = (v, span) => ((v % span) + span) % span;
  const arcY = x => { const d = x - baseX; return baseY + R - Math.sqrt(Math.max(0, R * R - d * d)); };

  // Niebo: gradient pory dnia, gwiazdy albo miękka poświata słońca
  function drawSky() {
    const gy = baseY, at = y => clamp(y / H);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgba(SC.top));
    g.addColorStop(at(gy - Math.min(SC.rose ? 250 : 330, gy * .6)), rgba(SC.mid));
    // wieczorna łuna dopiero nad samym horyzontem: wyżej niebo zostaje ciemne, żeby jasny tekst był czytelny
    if (SC.rose) { g.addColorStop(at(gy - Math.min(100, gy * .3)), rgba(mixC(SC.mid, SC.rose, .5))); g.addColorStop(at(gy - 28), rgba(SC.rose)); }
    g.addColorStop(Math.max(at(gy + 24), at(gy - 27)), rgba(SC.low));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    if (SC.dark) {
      const n = SC.part === 'night' ? stars.length : 9;
      ctx.fillStyle = '#fff';
      for (let i = 0; i < n; i++) {
        const s0 = stars[i];
        ctx.globalAlpha = (SC.part === 'night' ? .3 : .18) + .45 * (.5 + .5 * Math.sin(clock * s0.sp * motion + s0.ph));
        ctx.beginPath(); ctx.arc(s0.nx * W, s0.ny * gy, s0.r, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else {
      // słońce: tylko poświata, od rana (lewo) do popołudnia (prawo)
      const p = clamp((hour - 6) / 14);
      const sx = skyX + skySpan * (.2 + .6 * p), sy = gy * (.62 - .3 * Math.sin(Math.PI * p));
      const warm = SC.part === 'day' ? [255, 248, 226] : [255, 226, 190];
      const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, Math.max(W, H) * .42);
      halo.addColorStop(0, rgba(warm, .5)); halo.addColorStop(1, rgba(warm, 0));
      ctx.fillStyle = halo; ctx.fillRect(0, 0, W, H);
    }
  }

  // Księżyce (wieczór, noc) i chmury (dzień). Żyją w pasie między podpisem a horyzontem: nigdy pod tekstem.
  function drawSkyThings() {
    const span = skySpan + 140, skyH = Math.max(90, baseY - skyTop), wk = clamp(W / 375, 1, 1.5);
    // niskie niebo (długi ekran formularza, mała roślina): księżyce maleją razem z nim, żeby nie były większe od rośliny
    const mk = clamp(skyH / 240, .5, 1);
    const drift = reduceMotion ? 0 : clock * .9;
    if (SC.dark) {
      const all = SC.part === 'night' ? 1 : .6;
      const tones = [[255, 246, 222], tint(pal.l3, .5), mixC(pal.tip, [255, 232, 196], .5)];
      for (const m of MOONS) {
        const x = skyX + wrap(m.nx * span - drift * .25 * m.par, span) - 70;
        const r = m.r * wk * mk, y = arcY(x) - m.alt * skyH, col = tones[m.tone];
        const gl = ctx.createRadialGradient(x, y, r * .6, x, y, r * 4.2);
        gl.addColorStop(0, rgba(col, .2 * all)); gl.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, r * 4.2, 0, TAU); ctx.fill();
        ctx.save();
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
        ctx.globalAlpha = all;
        ctx.fillStyle = rgba(col); ctx.fillRect(x - r, y - r, r * 2, r * 2);
        ctx.fillStyle = rgba(mixC(col, SC.top, .22));
        for (const [cx0, cy0, cr] of [[-.3, -.25, .22], [.32, .28, .16], [.05, .5, .1], [.42, -.34, .09]]) { ctx.beginPath(); ctx.arc(x + cx0 * r, y + cy0 * r, cr * r, 0, TAU); ctx.fill(); }
        if (m.phase < 1) {                                       // cień fazy: ciemna strona prawie w kolorze nieba
          ctx.globalAlpha = 1;
          ctx.fillStyle = rgba(mixC(SC.top, col, .1), .93);
          ctx.beginPath(); ctx.arc(x - r * 2 * m.phase, y - r * .12, r * 1.08, 0, TAU); ctx.fill();
        }
        ctx.restore();
      }
    } else {
      ctx.fillStyle = `rgba(255,255,255,${SC.part === 'day' ? .62 : .5})`;
      for (const cl of CLOUDS) {
        const x = skyX + wrap(cl.nx * span - drift * cl.par, span) - 70;
        const y = arcY(x) - cl.alt * skyH, w = cl.w * wk;
        ctx.beginPath();
        ctx.ellipse(x, y, w * .5, w * .13, 0, 0, TAU);
        ctx.ellipse(x - w * .16, y - w * .09, w * .2, w * .14, 0, 0, TAU);
        ctx.ellipse(x + w * .12, y - w * .12, w * .24, w * .17, 0, 0, TAU);
        ctx.fill();
      }
    }
  }

  // Planeta: łuk, na którym stoi roślinka. Grunt ma ten sam kolor co --planet w CSS, przy krawędzi jest jaśniejszy.
  function drawPlanet() {
    const cx = baseX, cy = baseY + R;
    const atm = ctx.createRadialGradient(cx, cy, R * .98, cx, cy, R + 90);
    atm.addColorStop(0, rgba(SC.dark ? SC.rim : SC.low, SC.dark ? .32 : .7)); atm.addColorStop(1, rgba(SC.low, 0));
    ctx.fillStyle = atm; ctx.beginPath(); ctx.arc(cx, cy, R + 90, Math.PI, TAU); ctx.fill();

    const g = ctx.createRadialGradient(cx, cy, R - 46, cx, cy, R);
    g.addColorStop(0, rgba(SC.near)); g.addColorStop(1, rgba(mixC(SC.near, SC.rim, .7)));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
    ctx.fillStyle = rgba(SC.near); ctx.fillRect(0, Math.min(H, arcY(W * .5) + 150), W, H);
    ctx.strokeStyle = rgba(tint(SC.rim, SC.dark ? .1 : .5), SC.dark ? .55 : .9); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, R - .75, Math.PI, TAU); ctx.stroke();
  }

  // Życie na planecie: grunt pod formularzem nie jest pustą plamą koloru.
  //  • warstwy gruntu: kilka jasnych pasów biegnących łukiem planety (im głębiej, tym rzadziej),
  //  • opadłe liście leżące na gruncie (blade, w kolorze krawędzi planety),
  //  • kiełki-sąsiedzi na horyzoncie: pojawiają się razem ze wzrostem rośliny, kołyszą się na wietrze,
  //    a po rozkwicie każdy dostaje mały kwiatek.
  // Wszystko jest jaśniejsze od --planet tylko o kilka procent, więc tekst na gruncie zachowuje kontrast.
  const BANDS = [[64, 22], [136, 30], [226, 38], [336, 46], [468, 54], [624, 62]];   // [głębokość pod łukiem, szerokość pasa] w px
  const LITTER = [
    [-.44, 96, 26, .5], [-.2, 182, 34, 2.4], [.3, 120, 22, -.7], [.43, 236, 30, 1.2], [-.36, 318, 28, -1.9], [.1, 286, 20, .3],
    [.38, 404, 36, 2.9], [-.12, 438, 24, -1.1], [-.42, 520, 30, .9], [.22, 560, 26, -2.5], [0, 640, 22, 1.7], [.44, 664, 28, -.3],
  ];                                                                                 // [x jako część szerokości, głębokość, długość, obrót]
  const TUFTS = [
    { f: -.4, h: 15, at: .1, ci: 1 }, { f: -.27, h: 9, at: .7, ci: 3 }, { f: -.15, h: 12, at: 1.3, ci: 0 },
    { f: .17, h: 10, at: .4, ci: 2 }, { f: .29, h: 16, at: 1, ci: 5 }, { f: .42, h: 11, at: 1.7, ci: 1 },
  ];
  function drawGroundLife(g) {
    const cx = baseX, cy = baseY + R, span = W, wk = clamp(W / 375, 1, 1.6);
    const light = rgba(tint(SC.rim, SC.dark ? 0 : .35), SC.dark ? .09 : .2);
    // warstwy
    ctx.strokeStyle = light;
    for (const [d, w] of BANDS) {
      if (R - d <= 0) continue;
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.arc(cx, cy, R - d, Math.PI, TAU); ctx.stroke();
    }
    // opadłe liście
    const leafCol = [rgba(tint(SC.rim, SC.dark ? 0 : .4), SC.dark ? .14 : .34), rgba(tint(SC.rim, SC.dark ? 0 : .2), SC.dark ? .1 : .22)];
    for (const [f, d, len, rot] of LITTER) {
      const x = cx + f * span, y = arcY(x) + d;
      if (y > H + 30) continue;
      const a = rot + Math.sin(clock * .5 + d) * .05 * motion + wind * .08 * Math.sin(clock * 5 + d);
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      for (const [side, col] of [[-1, leafCol[0]], [1, leafCol[1]]]) {
        ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.bezierCurveTo(len * .28, side * len * .4, len * .7, side * len * .3, len, 0);
        ctx.closePath(); ctx.fillStyle = col; ctx.fill();
      }
      ctx.restore();
    }
    // kiełki na horyzoncie
    TUFTS.forEach((t, i) => {
      const k = easeOutBack(clamp((g - t.at) / .35));
      if (k <= 0) return;
      const x = cx + t.f * span, y = arcY(x) + 1, h = t.h * wk * k;
      const sway = (Math.sin(clock * 1.1 + i * 1.7) * .1 + Math.sin(clock * 7 + i) * .22 * wind) * motion;
      const tx = x + Math.sin(sway) * h, ty = y - Math.cos(sway) * h;
      ctx.strokeStyle = C.stems[1]; ctx.lineWidth = Math.max(1.4, h * .12); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x, y - h * .6, tx, ty); ctx.stroke();
      const up = -Math.PI / 2 + sway;
      drawLeaf(tx, ty, up - .85, h * .8, .42, C.leaves[t.ci], 1, 0);
      drawLeaf(tx, ty, up + .85, h * .7, .42, C.leaves[(t.ci + 1) % 6], 1, 0);
      const bl = clamp((g - 2.3 - i * .08) / .4);
      if (bl > 0) {
        const r = h * .2 * easeOutBack(bl);
        ctx.fillStyle = C.flower;
        for (let p = 0; p < 5; p++) { const a = up + p * TAU / 5; ctx.beginPath(); ctx.arc(tx + Math.cos(a) * r, ty - h * .12 + Math.sin(a) * r, r * .72, 0, TAU); ctx.fill(); }
        ctx.fillStyle = C.core; ctx.beginPath(); ctx.arc(tx, ty - h * .12, r * .55, 0, TAU); ctx.fill();
      }
    });
  }

  // Kopczyk u nasady łodygi: roślinka wyrasta z gruntu planety, a nie stoi na osobnej wysepce
  function drawMound() {
    ctx.fillStyle = rgba(mixC(SC.near, pal.stems[0], SC.dark ? .3 : .2));
    ctx.beginPath(); ctx.ellipse(baseX, baseY + .4 * S, 8 * S, 1.5 * S, 0, 0, TAU); ctx.fill();
  }

  function drawPetals() {
    for (const p of petals) {
      const a = Math.min(1, p.life * 3) * (1 - clamp((p.life - p.max + 1.2) / 1.2));
      if (a <= 0) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, flipScale(p.phi));
      ctx.globalAlpha = a;
      ctx.fillStyle = C.petal;
      ctx.beginPath(); ctx.ellipse(0, 0, p.s * .5, p.s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.beginPath(); ctx.ellipse(-p.s * .12, -p.s * .3, p.s * .16, p.s * .4, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  function drawRings() {
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i], e = (clock - r.t0) / .6;
      if (e >= 1) { rings.splice(i, 1); continue; }
      ctx.beginPath();
      ctx.arc(r.x, r.y, lerp(3, 20, easeOutCubic(e)), 0, TAU);
      ctx.strokeStyle = rgba(pal.halo, .55 * (1 - e));
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  function drawFireflies() {
    for (const f of fireflies) {
      if (f.vis < .01) continue;
      const blink = .35 + .65 * Math.pow(.5 + .5 * Math.sin(clock * f.bs + f.bp), 2);
      ctx.globalAlpha = f.vis * blink;
      ctx.drawImage(fireflySprite, f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
    }
    ctx.globalAlpha = 1;
  }

  function draw(g) {
    ctx.clearRect(0, 0, W, H);
    drawSky();
    drawSkyThings();
    drawPlanet();
    drawGroundLife(g);

    // poświata za rośliną — mocniejsza, im roślina większa; na ciemnym niebie spokojniejsza
    const ph = plantH(g);
    const gy = baseY - ph * .45 * S;
    const glow = ctx.createRadialGradient(baseX, gy, 0, baseX, gy, Math.max(ph, 40) * .95 * S);
    glow.addColorStop(0, rgba(pal.glow, (.32 + .2 * clamp(g / 3)) * (SC.dark ? .3 : 1)));
    glow.addColorStop(1, rgba(pal.glow, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // luźne listki w tle
    for (const L of leaves) {
      if (L.state === 'float' || (L.state === 'fly' && !L.fl.toSlot)) {
        const p = poseOf(L, g);
        drawLeaf(p.x, p.y, p.a, p.s, L.wr, C.leaves[L.ci], p.al, p.phi);
      }
    }

    drawSeed(g);
    for (const b of BRANCHES) {
      const r = reveal(b, g);
      if (r > 0) drawStem(b, r, g);
    }
    drawSprout(g);
    drawMound();

    for (const L of leaves) {
      if (L.state === 'attached') {
        const p = poseOf(L, g);
        drawLeaf(p.x, p.y, p.a, p.s, L.wr, C.leaves[L.ci], 1, 0);
      }
    }
    FLOWERS.forEach((b, i) => drawFlower(b, i, g));
    drawPetals();

    // liście w locie do rośliny — na wierzchu
    for (const L of leaves) {
      if (L.state === 'fly' && L.fl.toSlot) {
        const p = poseOf(L, g);
        drawLeaf(p.x, p.y, p.a, p.s, L.wr, C.leaves[L.ci], p.al, p.phi);
      }
    }
    drawRings();
    drawFireflies();
  }

  function frame(ms) {
    const dt = Math.min(.05, Math.max(0, (ms - lastMs) / 1000)) * TEMPO;
    lastMs = ms;
    clock += dt;
    place(dt / TEMPO, false);

    stepGrowth(dt);
    const g = growth.g;
    if (palT < 1) {
      palT = Math.min(1, palT + dt / 1.1);
      pal = lerpPalette(palFrom, palTo, easeInOut(palT));
      bakeColors();
      paintWorld();
    }
    wind *= Math.exp(-dt * 1.4);
    gather += (gatherTarget - gather) * Math.min(1, dt * .8);

    updateLeaves(dt, g);
    updateFireflies(dt, g);
    updatePetals(dt, g);
    updateRain(dt);
    draw(g);
    drawRain();
    running = onScreen && !document.hidden;
    if (running) requestAnimationFrame(frame);
  }
  // Scena rysuje tylko wtedy, gdy ją widać: po przewinięciu niżej i w karcie w tle pętla stoi
  let running = true, onScreen = true;
  function wake() {
    if (running || !onScreen || document.hidden) return;
    running = true;
    lastMs = performance.now();
    requestAnimationFrame(frame);
  }
  if ('IntersectionObserver' in window) {
    // obserwujemy cały canvas (niebo i grunt), nie samo pole rośliny: grunt pod panelem podlewania to też ta scena
    new IntersectionObserver(e => { onScreen = e[e.length - 1].isIntersecting; wake(); }, { rootMargin: '80px' }).observe(canvas);
  }
  // Jedna klatka poza pętlą. Zmiana rozmiaru czyści canvas, więc gdy pętla stoi, trzeba go od razu narysować od nowa:
  // inaczej zostaje pusty i spod spodu wychodzi tło strony (tak znikał kolor gruntu na iPhonie, gdy Safari chowało pasek adresu).
  function renderStill() {
    if (running) return;
    place(0, true);
    draw(growth.g);
    drawRain();
  }
  document.addEventListener('visibilitychange', wake);

  // ================================================================
  //  Deszcz po podlaniu: krople spadają raz nad rośliną i znikają
  // ================================================================
  const rain = [];
  function water() {
    wind = Math.min(1.5, wind + .7 * motion);
    if (reduceMotion) return;
    const ph = Math.max(plantH(growth.g), 46) * S, pw = Math.max(plantW(growth.g) * S, 70);
    for (let i = 0; i < 42; i++) {
      rain.push({
        x: baseX + (Math.random() - .5) * pw * 2.1, y: baseY - ph - 70 - Math.random() * 150,
        v: 520 + Math.random() * 260, len: 12 + Math.random() * 12, wait: Math.random() * .9, a: .28 + Math.random() * .34,
      });
    }
  }
  function updateRain(dt) {
    for (let i = rain.length - 1; i >= 0; i--) {
      const d = rain[i];
      if (d.wait > 0) { d.wait -= dt; continue; }
      d.y += d.v * dt;
      if (d.y > arcY(d.x)) rain.splice(i, 1);
    }
  }
  function drawRain() {
    if (!rain.length) return;
    ctx.lineCap = 'round'; ctx.lineWidth = 2.4;
    for (const d of rain) {
      if (d.wait > 0) continue;
      ctx.strokeStyle = rgba(pal.primary, d.a);
      ctx.beginPath(); ctx.moveTo(d.x, d.y - d.len); ctx.lineTo(d.x - 1.5, d.y); ctx.stroke();
    }
  }

  // ================================================================
  //  Rozmiar i układ
  // ================================================================
  function resize() {
    // canvas leży na górze strony i przewija się razem z nią
    pinned = false;
    W = canvas.clientWidth || window.innerWidth;
    H = canvas.clientHeight || window.innerHeight;
    // przy dużym ekranie mniej pikseli na punkt: scena to miękkie kształty, a rysuje się w każdej klatce
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, Math.sqrt((W < 600 ? 2.2e6 : 3.4e6) / (W * H))));   // telefon: do 2,2 mln pikseli, większe ekrany: do 3,4 mln
    const cw = Math.round(W * dpr), ch = Math.round(H * dpr);
    // Telefon zgłasza zmianę rozmiaru okna przy każdym schowaniu paska adresu, choć canvas ma dalej ten sam rozmiar.
    // Wtedy nie ruszamy canvasu: przypisanie width / height wyczyściłoby go bez potrzeby.
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    place(0, true);
    renderStill();
  }

  // Ustawienie sceny, liczone w każdej klatce. Na telefonie formularz leży przy dole ekranu, a horyzont stoi tuż nad nim:
  // krótkie pytanie = nisko położony grunt i wielka roślina, dłuższy ekran = grunt podnosi się, roślina maleje.
  // Horyzont i skala dochodzą do celu płynnie (jak kamera w aplikacji), więc zmiana pytania nie szarpie sceną.
  function place(dt, snap) {
    const sy = window.scrollY;
    const copyBottom = copy && copy.offsetHeight ? copy.getBoundingClientRect().bottom + sy : 0;
    const cardBox = card.getBoundingClientRect(), pole = box.getBoundingClientRect();
    wide = W >= 900;
    const wk = clamp(W / 375, 1, 2);
    // drop: o ile łuk planety opada przy dalszej krawędzi ekranu (px). Panel podlewania zaczyna się tuż pod najniższym punktem łuku.
    const drop = wide ? 84 : 22 * wk;
    const tx = pole.left + pole.width / 2;
    skyTop = wide ? pole.top + sy : (copyBottom ? copyBottom + 10 : 16);
    const ty = clamp(cardBox.top + sy - drop - 8, skyTop + 80, H - 30);
    const ts = clamp(Math.min((ty - skyTop) / 104, (wide ? pole.width : W) / 84), .6, 6);
    skyX = wide ? Math.max(0, pole.left - 60) : 0;
    skySpan = W - skyX;
    floatScale = wide ? 1 : .8 + .25 * clamp((ts - 1.6) / 2);
    const k = snap || reduceMotion ? 1 : 1 - Math.exp(-7 * dt);
    baseX += (tx - baseX) * k; baseY += (ty - baseY) * k; S += (ts - S) * k;
    const reach = Math.max(baseX, W - baseX);
    R = (drop * drop + reach * reach) / (2 * drop);
    fieldY = skyTop; fieldH = Math.max(60, baseY - fieldY - 14);   // pod podpisem: listki nie latają pod tekstem
    fieldW = skySpan;
  }

  // ================================================================
  //  Wejście: kursor
  // ================================================================
  function overPlant(x, y) {
    const g = growth.g;
    return Math.abs(x - baseX) < Math.max(plantW(g) * S * 1.1, 40)
      && y < baseY + 10 && y > baseY - plantH(g) * S * 1.1;
  }
  window.addEventListener('pointermove', e => {
    const px = e.clientX, py = e.clientY + (pinned ? 0 : window.scrollY);   // współrzędne canvasu
    if (pointer.active && overPlant(px, py)) {
      const d = Math.hypot(px - pointer.x, py - pointer.y);
      wind = Math.min(1.5, wind + d * .0025 * motion);
    }
    pointer.x = px;
    pointer.y = py;
    pointer.active = true;
    pointer.overCard = e.target instanceof Element && !!e.target.closest('.card');
  }, { passive: true });
  const deactivate = () => { pointer.active = false; };
  window.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') deactivate(); });
  window.addEventListener('pointerout', e => { if (!e.relatedTarget) deactivate(); });
  window.addEventListener('blur', deactivate);

  // ================================================================
  //  API
  // ================================================================
  function retarget(omega) {
    const [a, b] = STAGES[stage];
    const eased = 1 - Math.pow(1 - progress, 1.6); // pierwsze pole daje wyraźny efekt
    grow(lerp(a, b, eased), omega);
  }
  function grow(target, omega) {
    setTarget(target, omega);
    gatherTarget = target >= 3 ? 1 : 0;
  }

  // Natychmiast do danego wzrostu (np. po odświeżeniu logowania) — liście od razu na gałęziach
  function snap(target) {
    growth.g = growth.target = target;
    growth.v = 0;
    grow(target, growth.omega);
    gather = gatherTarget;
    for (const L of leaves) {
      if (L.pending) { L.pending = false; L.state = 'attached'; L.attachedAt = -10; L.fl = null; }
      else if (L.state === 'fly') { L.state = L.fl.toSlot ? 'attached' : 'float'; L.fl = null; }
    }
  }

  window.PlantScene = {
    setStage(n, p = 0) {
      const back = n < stage;
      stage = n;
      progress = clamp(p);
      retarget(back ? SPRING.back : SPRING.forward);
      if (!back) gust();
    },
    setProgress(p) {
      p = clamp(p);
      if (Math.abs(p - progress) < 1e-3) return;
      progress = p;
      retarget(SPRING.micro);
    },
    setGrowth(g, opts = {}) {
      g = clamp(g, 0, 3);
      if (opts.instant) { snap(g); return; }
      const d = g - growth.target;
      grow(g, d > .3 ? SPRING.forward : d >= 0 ? SPRING.micro : SPRING.back);
      if (d > .3) gust();
    },
    water,
    rustle(amount) {
      wind = Math.min(1.5, wind + amount * motion);
    },
  };

  // Zmiana motywu: roślina płynnie się przebarwia i lekko szeleści
  window.addEventListener('themechange', () => {
    palFrom = pal;
    palTo = readPalette();
    palT = 0;
    // bez ruchu albo gdy pętla stoi (sceny nie widać): kolory zmieniają się od razu
    if (reduceMotion || !running) { pal = palTo; palT = 1; bakeColors(); }
    paintWorld();                // tryb dzienny / nocny zmienia porę nieba od razu, kolory motywu dochodzą płynnie
    wind = Math.min(1.5, wind + .5 * motion);
    renderStill();
  });

  bakeColors();
  paintWorld();
  window.addEventListener('resize', resize);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(resize);
  // sekcja zmienia wysokość (np. pokazuje się wsparcie przy niskim nastroju): canvas musi urosnąć razem z nią
  if ('ResizeObserver' in window) new ResizeObserver(() => { if (canvas.clientHeight !== H || canvas.clientWidth !== W) { resize(); wake(); } }).observe(canvas);
  // powrót do karty albo z pamięci podręcznej przeglądarki: narysuj od razu, nie czekaj na pętlę
  window.addEventListener('pageshow', () => { wake(); renderStill(); });
  resize();
  requestAnimationFrame(frame);
})();
