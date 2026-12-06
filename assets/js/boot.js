/* ==========================================================================
   CardGram — Loading screen de bienvenida
   Precarga imágenes, presenta un carrusel y activa audio con Press Start.
   ========================================================================== */
'use strict';

(function () {
  const overlay = document.getElementById('boot-screen');
  if (!overlay) return;

  const tr = (key, fallbackText) => (typeof t === 'function' ? t(key) : fallbackText);

  const start = document.getElementById('boot-start');
  const hint = document.getElementById('boot-hint');
  const progress = document.getElementById('boot-progress');
  const bar = document.getElementById('boot-bar');
  const bgA = document.getElementById('boot-bg-a');
  const bgB = document.getElementById('boot-bg-b');
  const realityTag = document.getElementById('boot-reality-tag');
  const fallback = [
    'assets/data/cards/database/Mew Tarot/00 - The Fool.webp',
    'assets/data/cards/database/Champion-Verse/S01_GOKU.webp',
    'assets/data/cards/database/Dungeons and History/DH_00_AZURA.webp',
    'assets/data/cards/database/YGO/FRONT_YGO_01.webp'
  ];
  const extra = [
    'assets/data/cards/database/_shared/BACK_CARDGRAM.webp',
    'assets/data/cards/database/templates/thumbs/E1.webp',
    'assets/data/cards/database/templates/thumbs/E2.webp',
    'assets/data/cards/database/templates/thumbs/E3.webp'
  ];

  let images = [];
  let carousel = [];
  let loaded = 0;
  let index = 0;
  let ready = false;
  let active = bgA;
  let carouselTimer = 0;

  function shopBackgroundForNow() {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 9) return 'assets/data/loading/desktop/DAWN.webp';
    if (hour >= 9 && hour < 17) return 'assets/data/loading/desktop/DAY.webp';
    if (hour >= 17 && hour < 20) return 'assets/data/loading/desktop/AFTERNOON.webp';
    return 'assets/data/loading/desktop/NIGHT.webp';
  }

  function shuffled(list) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function setProgress() {
    const total = Math.max(1, images.length);
    const value = Math.min(100, Math.round((loaded / total) * 100));
    if (bar) bar.style.width = `${value}%`;
  }

  function updateRealityTag() {
    if (!realityTag) return;
    const total = Math.max(carousel.length, 1);
    const current = (index % total) + 1;
    realityTag.textContent = `REALITY ${String(current).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
  }

  function showImage(src) {
    if (!src) return;
    const next = active === bgA ? bgB : bgA;
    /* Misma perspectiva, misma habitación: un empuje lento y constante. */
    next.style.backgroundImage = `url("${src}")`;
    next.style.setProperty('--kb-x', '0.9%');
    next.style.setProperty('--kb-y', '-0.9%');
    next.classList.remove('is-on');
    void next.offsetWidth;
    next.classList.add('is-on');
    active.classList.remove('is-on');
    active = next;
    updateRealityTag();

    overlay.classList.add('is-shifting');
    window.clearTimeout(showImage.shiftTimer);
    showImage.shiftTimer = window.setTimeout(() => {
      overlay.classList.remove('is-shifting');
    }, 1300);
  }

  function playCarousel() {
    if (carousel.length < 2) return;
    index = (index + 1) % carousel.length;
    showImage(carousel[index]);
  }

  function finish() {
    if (ready) return;
    ready = true;
    loaded = images.length;
    setProgress();
    if (progress) progress.hidden = true;
    if (hint) hint.textContent = tr('boot_ready', 'Todo listo para comenzar');
    if (start) {
      start.hidden = false;
      start.focus({ preventScroll: true });
    }
  }

  function loadImage(src) {
    return new Promise((resolve) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => {
        loaded += 1;
        setProgress();
        resolve(src);
      };
      image.onerror = () => {
        loaded += 1;
        setProgress();
        resolve(null);
      };
      image.src = src;
    });
  }

  function begin() {
    if (ready) return;
    finish();
    if (progress) progress.hidden = true;
    hint.textContent = tr('boot_ready', 'Todo listo para comenzar');
  }

  function wait(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  /* El lobby tiene que estar montado (y sus fuentes listas) antes de dejar
     entrar: así nada aparece a medio dibujar detrás del logo. */
  function waitForHub(timeout) {
    return new Promise((resolve) => {
      if (window.CardGramHubReady) {
        resolve();
        return;
      }
      let done = false;
      const end = () => {
        if (done) return;
        done = true;
        window.clearTimeout(waitForHub.timer);
        resolve();
      };
      document.addEventListener('cardgram:hubready', end, { once: true });
      waitForHub.timer = window.setTimeout(end, timeout || 9000);
    });
  }

  function waitForFonts() {
    return document.fonts && document.fonts.ready ? document.fonts.ready.catch(() => {}) : Promise.resolve();
  }

  const bootStartedAt = Date.now();

  async function boot() {
    try {
      /* Fondos propios definidos desde el modo developer (si existen). */
      let devCustom = [];
      try {
        const stored = JSON.parse(localStorage.getItem('cardgram.devmode.backgrounds.v1') || 'null');
        if (stored && Array.isArray(stored.boot)) {
          devCustom = stored.boot.filter((src) => typeof src === 'string');
        }
      } catch (error) {
        devCustom = [];
      }

      const response = await fetch('assets/data/loading/manifest.json', { cache: 'no-store' });
      const data = response.ok ? await response.json() : null;
      /* Mismo arte en desktop y responsivo: siempre las imágenes de escritorio. */
      const selected = data
        ? data.desktop || data.images || data.mobile || null
        : null;
      const custom = devCustom.length
        ? devCustom
        : selected
          ? selected.filter((src) => typeof src === 'string')
          : [];
      const nowBg = shopBackgroundForNow();
      const ordered = custom.length
        ? [nowBg, ...custom.filter((src) => src !== nowBg)]
        : [nowBg, ...fallback];
      carousel.push(...ordered);
      images = carousel.concat(extra);
    } catch (error) {
      carousel = [shopBackgroundForNow(), ...fallback];
      images = carousel.concat(extra);
    }

    const firstSrc = carousel[0];
    const firstLoaded = firstSrc ? await loadImage(firstSrc) : null;
    const restCarousel = carousel.slice(1);
    carousel = firstLoaded ? [firstLoaded] : [];
    images = [...carousel];

    if (carousel.length) {
      bgA.style.backgroundImage = `url("${carousel[0]}")`;
      bgA.style.setProperty('--kb-x', '0.9%');
      bgA.style.setProperty('--kb-y', '-0.9%');
      bgA.classList.add('is-on');
      active = bgA;
      index = 0;
      updateRealityTag();
    }

    const scheduleIdle = window.requestIdleCallback || ((fn) => window.setTimeout(fn, 120));
    if (restCarousel.length || extra.length) {
      scheduleIdle(() => {
        Promise.all(restCarousel.map(loadImage)).then((loaded) => {
          const valid = loaded.filter(Boolean);
          if (valid.length) {
            carousel.push(...valid);
            images.push(...valid);
            if (!carouselTimer && carousel.length > 1) {
              carouselTimer = window.setInterval(playCarousel, 7200);
            }
          }
        });
        extra.forEach((src) => loadImage(src));
      });
    }
    if (hint) hint.textContent = tr('boot_preparing', 'Preparando tu estudio…');
    await Promise.all([waitForHub(9000), waitForFonts()]);
    /* Un respiro mínimo para que el logo se disfrute: nunca menos de 1.2 s. */
    await wait(Math.max(0, 1200 - (Date.now() - bootStartedAt)));
    if (hint) hint.textContent = tr('boot_ready', 'Todo listo para comenzar');
    finish();
  }

  start?.addEventListener('click', () => {
    start.disabled = true;
    overlay.classList.add('is-leaving');
    document.body.classList.remove('booting');
    if (window.Music && typeof window.Music.start === 'function') window.Music.start();
    if (window.Sound) window.Sound.play('success');
    /* La primera pantalla del lobby entra en cascada mientras se desvela. */
    window.setTimeout(() => document.dispatchEvent(new CustomEvent('cardgram:hubenter')), 120);
    window.setTimeout(() => {
      overlay.hidden = true;
      window.clearInterval(carouselTimer);
    }, 900);
  });

  document.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && !start.hidden && !start.disabled) {
      event.preventDefault();
      start.click();
    }
  });

  window.setTimeout(begin, 12000);
  boot().catch(begin);
})();
