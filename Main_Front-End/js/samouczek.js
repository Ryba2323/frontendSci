/*
 * Samouczek „Pierwszy dzień”, style: css/samouczek.css.
 *
 * Samouczkiem jest pierwsze prawdziwe podlanie. Po deszczu jedna karta („Pokaż” / „Nie teraz”), potem zdanie o SOS,
 * a przy pierwszym wejściu na zakładkę jej miejsce wyrasta z ziemi i ma obok jedno zdanie i jedną akcję.
 * Podpowiedź znika po stuknięciu gdziekolwiek i nie wraca. Startuje po rejestracji (sci.samouczek = 'nowy');
 * powtórka: wiersz „Jak działa ReLeaf?” na końcu Domu.
 *
 * Podgląd bez zapisywania: ?samouczek=a, potem podlej roślinkę.
 * Zasady: jedno zdanie na krok, „Pomiń” zawsze widoczne, SOS nigdy niezasłonięty, bez liczników i odznak.
 * Przy nastroju 1–3 karta się nie pokazuje (ekran ma wtedy tylko wsparcie); samouczek poczeka na następne podlanie.
 *
 * Pamięć (localStorage sci.samouczek): 'nowy' → lista obejrzanych zakładek (JSON) → 'koniec'.
 * W React Native: komponent <Podpowiedz>, stan w AsyncStorage.
 */
(function () {
  'use strict';
  const Scene = window.Home2Scene;
  if (!document.documentElement.hasAttribute('data-sciezka') || !Scene || !window.Podlewanie) return;

  const $ = s => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const preview = params.get('samouczek');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches || params.has('widok');
  const KEY = 'sci.samouczek';

  const STEPS = {
    skrytka: { text: 'Tu chowasz myśli. Widzisz je tylko Ty.', label: 'Zapisz pierwszą myśl', go: () => window.Skrytka.focus() },
    tracker: { text: 'Tu zobaczysz swój tydzień. Pierwsze wnioski pojawią się po około trzech tygodniach.', label: 'Zobacz tydzień', go: () => window.scrollTo(0, 0) },
    testy: { text: 'Dwa krótkie testy. Wynik to podpowiedź, nigdy diagnoza.', label: 'Zacznij krótszy test', go: () => $('#testy-root [data-test]').click() },
    blog: { text: 'Tu piszą inni, anonimowo. Każdy wpis jest sprawdzany.', label: 'Przeczytaj wpis', go: () => $('#blog-root .post-open').click() },
  };

  let state = preview ? (preview === 'a' ? 'nowy' : 'koniec') : null;
  if (!preview) try { state = localStorage.getItem(KEY); } catch (_) { /* tryb prywatny */ }
  const save = s => { state = s; if (!preview) try { localStorage.setItem(KEY, s); } catch (_) { /* tryb prywatny */ } };
  const seen = () => { try { const s = JSON.parse(state); return Array.isArray(s) ? s : null; } catch (_) { return null; } };   // null = podpowiedzi wyłączone

  const box = document.createElement('section');
  box.className = 'sam';
  box.hidden = true;
  box.setAttribute('aria-label', 'Samouczek');
  box.innerHTML = '<p class="sam-text" aria-live="polite"></p><div class="sam-btns"><button type="button" class="sam-skip"></button><button type="button" class="sam-go"></button></div>';
  $('#tabbar').before(box);
  const [text, skip, go] = ['.sam-text', '.sam-skip', '.sam-go'].map(s => box.querySelector(s));

  let timer = 0, onGo = null, kind = null;
  const tab = () => document.body.dataset.tab;
  const later = (fn, ms) => { clearTimeout(timer); timer = setTimeout(fn, reduceMotion ? 0 : ms); };

  // kind: 'dol' = karta na ziemi (miejsce panelu dnia) · 'miejsce' = dymek nad miejscem zakładki · 'sos' = dymek pod SOS
  function show(k, o) {
    kind = k; onGo = o.go;
    text.textContent = o.text; go.textContent = o.label; skip.textContent = o.skipLabel || 'Pomiń';
    box.dataset.kind = k;
    box.hidden = false;
    document.body.classList.toggle('sam-dol', k === 'dol');
    document.body.classList.toggle('sam-sos', k === 'sos');
    place();
    box.classList.remove('is-in'); void box.offsetWidth; box.classList.add('is-in');
  }
  function hide() {
    clearTimeout(timer);
    box.hidden = true; kind = null;
    document.body.classList.remove('sam-dol', 'sam-sos');
    Scene.hint(false);
  }
  function place() {
    if (kind !== 'miejsce' && kind !== 'sos') { box.style.left = box.style.top = ''; return; }
    const w = box.offsetWidth, sos = $('#sos-open').getBoundingClientRect();
    const p = kind === 'sos' ? { x: sos.left + sos.width / 2, y: sos.bottom + 14 } : Scene.placeTop();
    const left = Math.max(16, Math.min(p.x - w * .75, document.documentElement.clientWidth - w - 16));
    box.style.left = `${left}px`;
    box.style.top = `${kind === 'sos' ? p.y : p.y - box.offsetHeight - 14}px`;
    box.style.setProperty('--tip', `${p.x - left}px`);
  }
  window.addEventListener('resize', () => setTimeout(place, 140));   // po przeliczeniu sceny
  function finish() { hide(); save('koniec'); }

  go.addEventListener('click', e => { e.stopPropagation(); hide(); onGo(); });
  skip.addEventListener('click', e => { e.stopPropagation(); finish(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && kind && !window.Sheets.current) finish(); });

  window.addEventListener('watered', e => {
    if (state !== 'nowy' || !e.detail || !e.detail.mood || e.detail.mood <= window.Checkin.DATA.LOW) return;
    later(() => {
      if (tab() !== 'dom') return;
      Scene.select(6);
      show('dol', { text: 'To Twój pierwszy liść. Pokazać Ci resztę planety? Zajmie minutę.', label: 'Pokaż', skipLabel: 'Nie teraz', go: start });
    }, 1600);
  });
  function start() {
    save('[]');
    show('sos', { text: 'SOS jest zawsze tutaj: stuknij, gdy potrzebujesz pomocy od razu.', label: 'Chodźmy do Skrytki', go: () => { location.hash = '#/skrytka'; } });
  }
  function visit(t) {
    const s = seen();
    if (!s || !STEPS[t] || s.includes(t)) return;
    window.scrollTo(0, 0);
    Scene.hint(true);
    // najpierw miejsce wyrasta, potem pojawia się zdanie
    later(() => {
      s.push(t); save(s.length === 4 ? 'koniec' : JSON.stringify(s));
      show('miejsce', STEPS[t]);
    }, 1000);
  }
  // stuknięcie gdziekolwiek (także zrobienie rzeczy samemu) chowa dymek; karta po pierwszym podlaniu czeka na odpowiedź
  document.addEventListener('click', () => { if (kind === 'miejsce' || kind === 'sos') hide(); });

  window.addEventListener('tabchange', e => { hide(); visit(e.detail.tab); });

  // Powtórka na końcu Domu
  $('.plant-foot .zy-konto').insertAdjacentHTML('beforebegin', `
    <button type="button" class="zy-konto" id="sam-open">
      <span class="zy-konto-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21v-9"/><path d="M12 12c0-4.2 3-6.5 7.5-6.5 0 4.2-3 6.5-7.5 6.5z"/><path d="M12 15c0-3-2.3-5-6-5 0 3 2.3 5 6 5z"/></svg></span>
      <span><b>Jak działa ReLeaf?</b><small>Pokaż podpowiedzi jeszcze raz</small></span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
    </button>`);
  $('#sam-open').addEventListener('click', e => { e.stopPropagation(); window.scrollTo(0, 0); start(); });

  visit(tab());
})();
