/* File: assets/js/ux.js
   Small UX helpers: animated counters + tilt micro-interaction. */

(() => {
  "use strict";

  function animateCounter(el) {
    const target = Number(el.getAttribute("data-target") || "0");
    const suffix = el.getAttribute("data-suffix") || "";
    const duration = Number(el.getAttribute("data-duration") || "1200");

    const start = performance.now();
    const from = 0;

    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const v = Math.round(from + (target - from) * eased);
      el.textContent = `${v}${suffix}`;
      if (t < 1) requestAnimationFrame(tick);
    }

    requestAnimationFrame(tick);
  }

  function initCounters() {
    const counters = Array.from(document.querySelectorAll("[data-counter]"));
    if (!counters.length) return;

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const el = e.target;
          io.unobserve(el);
          animateCounter(el);
        }
      },
      { threshold: 0.6 }
    );

    counters.forEach((el) => io.observe(el));
  }

  function initTilt() {
    const cards = Array.from(document.querySelectorAll("[data-tilt]"));
    if (!cards.length) return;

    const max = 6;

    cards.forEach((card) => {
      let rect = null;

      function onMove(e) {
        rect = rect || card.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width;
        const y = (e.clientY - rect.top) / rect.height;

        const rx = (0.5 - y) * max;
        const ry = (x - 0.5) * max;

        card.style.transform = `perspective(800px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-1px)`;
      }

      function onLeave() {
        rect = null;
        card.style.transform = "";
      }

      card.addEventListener("mousemove", onMove);
      card.addEventListener("mouseleave", onLeave);
    });
  }

  function init() {
    initCounters();
    initTilt();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
