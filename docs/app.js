/* Atalaia — animações da página pública.
   Todo o motion é opcional: se o usuário pedir movimento reduzido ou o JS falhar,
   o conteúdo continua legível (o CSS já esconde/revela com base na classe .js). */
'use strict';

(function () {
  var root = document.documentElement;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(pointer: fine)').matches;

  /* ---------- texto do hero palavra por palavra ---------- */
  document.querySelectorAll('.split').forEach(function (el) {
    var words = el.textContent.trim().split(/\s+/);
    el.textContent = '';
    words.forEach(function (word, index) {
      var outer = document.createElement('span');
      outer.className = 'word';
      var inner = document.createElement('span');
      inner.style.setProperty('--i', String(index));
      inner.textContent = word;
      outer.appendChild(inner);
      el.appendChild(outer);
      if (index < words.length - 1) el.appendChild(document.createTextNode(' '));
    });
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { el.classList.add('in'); });
    });
  });

  /* ---------- reveals com stagger ---------- */
  var revealables = document.querySelectorAll('[data-reveal]');
  if (reduced || !('IntersectionObserver' in window)) {
    revealables.forEach(function (el) { el.classList.add('in'); });
  } else {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.18, rootMargin: '0px 0px -8% 0px' });
    revealables.forEach(function (el) { observer.observe(el); });
  }

  /* ---------- contador dos números ---------- */
  function animateCount(el) {
    var target = Number(el.dataset.count || 0);
    var suffix = el.dataset.suffix || '';
    if (!target) { el.textContent = '0' + suffix; return; }
    var duration = 1500;
    var start = performance.now();
    function tick(now) {
      var progress = Math.min((now - start) / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = Math.round(target * eased) + suffix;
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  var counters = document.querySelectorAll('[data-count]');
  if (reduced || !('IntersectionObserver' in window)) {
    counters.forEach(function (el) {
      el.textContent = el.dataset.count + (el.dataset.suffix || '');
    });
  } else {
    var countObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          animateCount(entry.target);
          countObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.6 });
    counters.forEach(function (el) { countObserver.observe(el); });
  }

  /* ---------- barra de progresso + cabeçalho ---------- */
  var progressBar = document.getElementById('progressBar');
  var header = document.querySelector('.site-header');
  var ticking = false;

  /* ---------- tutorial: passo ativo, contador e timeline no scroll ---------- */
  var steps = Array.prototype.slice.call(document.querySelectorAll('.step'));
  var timelineFill = document.querySelector('.timeline-fill');
  var timelineEl = document.querySelector('.timeline');
  var stepCounter = document.getElementById('stepCounter');
  var stepNow = document.getElementById('stepNow');

  function twoDigits(value) { return value < 10 ? '0' + value : String(value); }

  function updateTutorial() {
    if (!steps.length) return;
    var vh = window.innerHeight;

    // a trilha da timeline acompanha a rolagem (desligada em movimento reduzido)
    if (timelineFill && !reduced) {
      var rail = timelineFill.parentElement.getBoundingClientRect();
      var ratio = rail.height > 0 ? (vh * 0.62 - rail.top) / rail.height : 0;
      timelineFill.style.setProperty('--p', (Math.max(0, Math.min(1, ratio)) * 100).toFixed(1) + '%');
    }

    // HUD do contador: entra e sai conforme o tutorial passa pela tela
    if (stepCounter && timelineEl) {
      var bounds = timelineEl.getBoundingClientRect();
      stepCounter.classList.toggle('on', bounds.top < vh * 0.7 && bounds.bottom > vh * 0.5);
    }

    var active = 0;
    steps.forEach(function (step, index) {
      var rect = step.getBoundingClientRect();
      if (rect.top < vh * 0.55) active = index;
      // parallax do número fantasma
      if (!reduced) {
        var ghost = step.querySelector('.ghost');
        if (ghost) {
          var offset = ((rect.top + rect.height / 2 - vh / 2) / vh) * -80;
          ghost.style.setProperty('--gy', offset.toFixed(1) + 'px');
        }
      }
    });

    steps.forEach(function (step, index) {
      step.classList.toggle('active', index === active);
    });

    if (stepNow) {
      var label = twoDigits(active + 1);
      if (stepNow.textContent !== label) {
        stepNow.textContent = label;
        if (stepCounter) {
          stepCounter.classList.remove('bump');
          void stepCounter.offsetWidth; // reinicia a animação do contador
          stepCounter.classList.add('bump');
        }
      }
    }
  }

  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      var scrollable = document.documentElement.scrollHeight - window.innerHeight;
      var progress = scrollable > 0 ? window.scrollY / scrollable : 0;
      if (progressBar) progressBar.style.transform = 'scaleX(' + progress + ')';
      if (header) header.classList.toggle('scrolled', window.scrollY > 12);
      updateTutorial();
      ticking = false;
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  onScroll();

  if (reduced) return;

  /* ---------- cartões 3D + brilho que segue o mouse ---------- */
  document.querySelectorAll('[data-tilt]').forEach(function (card) {
    var base = card.classList.contains('device') ? 'rotateY(calc(-10deg + var(--rx))) rotateX(calc(6deg + var(--ry)))' : '';
    card.addEventListener('pointermove', function (event) {
      var rect = card.getBoundingClientRect();
      var px = (event.clientX - rect.left) / rect.width;
      var py = (event.clientY - rect.top) / rect.height;
      card.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
      card.style.setProperty('--my', (py * 100).toFixed(1) + '%');
      if (card.classList.contains('device')) {
        card.style.setProperty('--rx', ((px - 0.5) * 14).toFixed(2) + 'deg');
        card.style.setProperty('--ry', ((0.5 - py) * 10).toFixed(2) + 'deg');
      } else {
        card.style.transform = 'perspective(900px) rotateX(' + ((0.5 - py) * 7).toFixed(2) +
          'deg) rotateY(' + ((px - 0.5) * 7).toFixed(2) + 'deg) translateY(-4px)';
      }
    });
    card.addEventListener('pointerleave', function () {
      card.style.transform = '';
      card.style.setProperty('--mx', '50%');
      card.style.setProperty('--my', '0%');
      if (card.classList.contains('device')) {
        card.style.setProperty('--rx', '0deg');
        card.style.setProperty('--ry', '0deg');
      }
    });
    if (base) card.style.transform = base;
  });

  /* ---------- botões magnéticos ---------- */
  document.querySelectorAll('[data-magnet]').forEach(function (btn) {
    btn.addEventListener('pointermove', function (event) {
      var rect = btn.getBoundingClientRect();
      var dx = event.clientX - (rect.left + rect.width / 2);
      var dy = event.clientY - (rect.top + rect.height / 2);
      btn.style.transform = 'translate(' + (dx * 0.16).toFixed(1) + 'px,' + (dy * 0.24).toFixed(1) + 'px)';
    });
    btn.addEventListener('pointerleave', function () { btn.style.transform = ''; });
  });

  /* ---------- parallax do hero ---------- */
  var stage = document.querySelector('.stage');
  var heroCopy = document.querySelector('.hero > div');
  if (stage && finePointer) {
    var zone = stage.closest('.hero');
    zone.addEventListener('pointermove', function (event) {
      var rect = zone.getBoundingClientRect();
      var px = (event.clientX - rect.left) / rect.width - 0.5;
      var py = (event.clientY - rect.top) / rect.height - 0.5;
      stage.style.transform = 'translate(' + (px * 14).toFixed(1) + 'px,' + (py * 12).toFixed(1) + 'px)';
      if (heroCopy) heroCopy.style.transform = 'translate(' + (px * -7).toFixed(1) + 'px,' + (py * -5).toFixed(1) + 'px)';
    });
    zone.addEventListener('pointerleave', function () {
      stage.style.transform = '';
      if (heroCopy) heroCopy.style.transform = '';
    });
  }

  /* ---------- cursor customizado ---------- */
  var cursor = document.getElementById('cursor');
  if (cursor && finePointer) {
    var ring = cursor.querySelector('.cursor-ring');
    var dot = cursor.querySelector('.cursor-dot');
    var mouseX = -100, mouseY = -100;
    var ringX = -100, ringY = -100;
    var seen = false;

    document.addEventListener('pointermove', function (event) {
      mouseX = event.clientX;
      mouseY = event.clientY;
      if (!seen) {
        seen = true;
        ringX = mouseX;
        ringY = mouseY;
        cursor.classList.add('on');
      }
      if (dot) dot.style.transform = 'translate(' + (mouseX - 3) + 'px,' + (mouseY - 3) + 'px)';
    }, { passive: true });

    document.addEventListener('pointerleave', function () { cursor.classList.remove('on'); });
    document.addEventListener('pointerenter', function () { if (seen) cursor.classList.add('on'); });

    (function loop() {
      ringX += (mouseX - ringX) * 0.16;
      ringY += (mouseY - ringY) * 0.16;
      if (ring) ring.style.transform = 'translate(' + (ringX - ring.offsetWidth / 2) + 'px,' + (ringY - ring.offsetHeight / 2) + 'px)';
      requestAnimationFrame(loop);
    })();

    document.addEventListener('pointerover', function (event) {
      var hot = event.target.closest('a, button, .card, .dl-card, .step');
      cursor.classList.toggle('hot', Boolean(hot));
    });
  }
})();
