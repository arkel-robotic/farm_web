/* File: assets/js/enhance.js
   UI extras: back-to-top, extra scroll reveals, section pulse on navigation. */

(() => {
  "use strict";

  const backToTop = document.getElementById("backToTop");

  function throttle(fn, wait) {
    let last = 0;
    let timer = null;
    return (...args) => {
      const now = Date.now();
      const remaining = wait - (now - last);
      if (remaining <= 0) {
        last = now;
        fn(...args);
      } else if (!timer) {
        timer = window.setTimeout(() => {
          timer = null;
          last = Date.now();
          fn(...args);
        }, remaining);
      }
    };
  }

  function toggleBackToTop() {
    if (!backToTop) return;
    if (window.scrollY > 120) backToTop.classList.add("show");
    else backToTop.classList.remove("show");
  }

  function pulseSection(hash) {
    if (!hash || !hash.startsWith("#")) return;
    const section = document.querySelector(hash);
    if (!section) return;

    section.classList.remove("fa-section-pulse");
    // Force reflow to restart animation.
    void section.offsetWidth;
    section.classList.add("fa-section-pulse");

    window.setTimeout(() => section.classList.remove("fa-section-pulse"), 800);
  }

  function initNavPulse() {
    document.querySelectorAll('a.scrolly[href^="#"]').forEach((a) => {
      a.addEventListener("click", () => pulseSection(a.getAttribute("href")));
    });
  }

  function initReveals() {
    const candidates = [
      ...document.querySelectorAll(".fa-card"),
      ...document.querySelectorAll(".team-card"),
      ...document.querySelectorAll(".media-card"),
      ...document.querySelectorAll(".album-item button"),
      ...document.querySelectorAll(".features > section"),
    ];

    const uniq = Array.from(new Set(candidates)).filter((el) => el instanceof HTMLElement);

    uniq.forEach((el) => el.classList.add("fa-reveal"));

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("is-inview");
          io.unobserve(e.target);
        }
      },
      { threshold: 0.18, rootMargin: "0px 0px -10% 0px" }
    );

    uniq.forEach((el) => io.observe(el));
  }

  function init() {
    initNavPulse();
    initReveals();

    toggleBackToTop();
    window.addEventListener("scroll", throttle(toggleBackToTop, 60), { passive: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
