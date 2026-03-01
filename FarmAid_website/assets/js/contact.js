/* File: assets/js/contact.js
   Contact form: AJAX submit to send.php + modal popup (success/failure).
   Works best on a PHP-enabled server. Static servers will fail (and you'll see the failure popup). */

(() => {
  "use strict";

  const form = document.getElementById("contactForm") || document.querySelector('#contact form[action="send.php"]');
  if (!form) return;

  const submitBtn = document.getElementById("contactSubmit") || form.querySelector('button[type="submit"], .submit');

  function ensureModal() {
    let modal = document.getElementById("faModal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "faModal";
    modal.className = "fa-modal";
    modal.setAttribute("aria-hidden", "true");
    modal.innerHTML = `
      <div class="backdrop"></div>
      <div class="panel" role="dialog" aria-modal="true" aria-labelledby="faModalTitle">
        <div class="head">
          <div class="title" id="faModalTitle">Status</div>
          <button class="x" type="button" aria-label="Close">✕</button>
        </div>
        <div class="body">
          <div class="icon" aria-hidden="true">✅</div>
          <div class="text">
            <div class="h" id="faModalH">U dërgua me sukses</div>
            <div class="p" id="faModalP">Faleminderit!</div>
          </div>
        </div>
        <div class="foot">
          <button class="button primary" type="button" id="faModalOk">OK</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const close = () => closeModal();
    modal.querySelector(".backdrop").addEventListener("click", close);
    modal.querySelector(".x").addEventListener("click", close);
    modal.querySelector("#faModalOk").addEventListener("click", close);

    window.addEventListener("keydown", (e) => {
      if (!modal.classList.contains("open")) return;
      if (e.key === "Escape") closeModal();
    });

    return modal;
  }

  let autoCloseTimer = null;

  function openModal(kind, title, detail) {
    const modal = ensureModal();
    modal.classList.remove("ok", "err");
    modal.classList.add(kind === "ok" ? "ok" : "err");

    modal.querySelector("#faModalTitle").textContent = kind === "ok" ? "U dërgua" : "Gabim";
    modal.querySelector("#faModalH").textContent = title;
    modal.querySelector("#faModalP").textContent = detail || "";
    modal.querySelector(".icon").textContent = kind === "ok" ? "✅" : "❌";

    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");

    if (autoCloseTimer) window.clearTimeout(autoCloseTimer);
    autoCloseTimer = window.setTimeout(() => closeModal(), 4200);
  }

  function closeModal() {
    const modal = ensureModal();
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    if (autoCloseTimer) window.clearTimeout(autoCloseTimer);
    autoCloseTimer = null;
  }

  function clearQueryParam(param) {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(param)) return;
    url.searchParams.delete(param);
    window.history.replaceState({}, "", url.toString());
  }

  // Support legacy redirect flow (?sent=1/0)
  const params = new URLSearchParams(window.location.search);
  const sent = params.get("sent");
  if (sent === "1") {
    openModal("ok", "U dërgua me sukses ✅", "Faleminderit! Do të kthehemi sa më shpejt.");
    clearQueryParam("sent");
  } else if (sent === "0") {
    openModal("err", "Nuk u dërgua dot ❌", "Kontrollo të dhënat ose provo më vonë.");
    clearQueryParam("sent");
  }

  async function submitAjax(e) {
    e.preventDefault();

    const fd = new FormData(form);

    const originalText = submitBtn ? submitBtn.textContent : "";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Duke dërguar…";
    }

    try {
      const res = await fetch(form.getAttribute("action") || "send.php", {
        method: "POST",
        body: fd,
        headers: {
          "Accept": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
      });

      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }

      if (res.ok && data && data.ok) {
        openModal("ok", "U dërgua me sukses ✅", "Faleminderit! Mesazhi u dërgua.");
        form.reset();
        return;
      }

      const looksLikePhp = text.includes("<?php") || text.includes("declare(strict_types");
      const looksLikeHtml = /^\s*</.test(text) && !data;

      const msg =
        (data && data.message) ||
        (looksLikePhp || looksLikeHtml
          ? "Serveri nuk po ekzekuton PHP. Hap faqen në hosting me PHP ose me: php -S localhost:8000"
          : "Nuk u dërgua dot. Konfiguro SMTP te smtp_config.php (ose env vars) për dërgim të sigurt.");

      openModal("err", "Nuk u dërgua dot ❌", msg);
    } catch {
      openModal("err", "Nuk u dërgua dot ❌", "Probleme me lidhjen ose serverin. Provo përsëri.");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalText || "Dërgo";
      }
    }
  }

  form.addEventListener("submit", submitAjax);
})();
