
/* SabiLinka final frontend polish — no backend/API changes. */
(() => {
  "use strict";
  if (window.__SABILINKA_FINAL_UI__) return;
  window.__SABILINKA_FINAL_UI__ = true;

  const ready = fn => document.readyState === "loading"
    ? document.addEventListener("DOMContentLoaded", fn, {once:true})
    : fn();

  ready(() => {
    /* Active navigation */
    const path = (location.pathname || "/").replace(/\/+$/, "") || "/";
    document.querySelectorAll(".links a, .mobile a").forEach(link => {
      const raw = link.getAttribute("href") || "";
      if (!raw || raw.startsWith("#") || raw.startsWith("http") || raw.startsWith("mailto:") || raw.startsWith("tel:")) return;
      try {
        const u = new URL(raw, location.origin);
        const target = u.pathname.replace(/\/+$/, "") || "/";
        if (target === path || (path === "/" && target === "/home")) {
          link.classList.add("active");
          link.setAttribute("aria-current", "page");
        }
      } catch {}
    });

    /* Close the mobile panel after navigation and keep Escape reliable. */
    document.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      const panel = document.querySelector(".mobile.open,.mobilePanel.open");
      const button = document.querySelector(".menu[aria-expanded='true'],.menuBtn[aria-expanded='true'],.hamburger[aria-expanded='true']");
      if (panel && window.SabiLinkaMenu?.close) window.SabiLinkaMenu.close();
      else if (panel) panel.classList.remove("open");
      button?.focus?.();
    });

    /* Prevent accidental dead anchor jumps. */
    document.querySelectorAll("a[href='#']").forEach(a => {
      a.addEventListener("click", e => e.preventDefault());
    });

    /* Add a small scroll-progress indicator and back-to-top control. */
    const progress = document.createElement("div");
    progress.className = "sabi-page-progress";
    progress.setAttribute("aria-hidden", "true");
    document.body.appendChild(progress);

    const top = document.createElement("button");
    top.className = "sabi-back-top";
    top.type = "button";
    top.setAttribute("aria-label", "Back to top");
    top.innerHTML = "↑";
    document.body.appendChild(top);
    top.addEventListener("click", () => window.scrollTo({top:0, behavior:"smooth"}));

    let ticking = false;
    const updateScrollUI = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      progress.style.width = `${ratio * 100}%`;
      top.classList.toggle("is-visible", window.scrollY > 520);
      ticking = false;
    };
    window.addEventListener("scroll", () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateScrollUI);
      }
    }, {passive:true});
    updateScrollUI();

    /* Give keyboard users a clear loading state without changing existing handlers. */
    document.querySelectorAll("form").forEach(form => {
      form.addEventListener("submit", () => {
        const submit = form.querySelector("button[type='submit'],input[type='submit']");
        if (submit && !submit.disabled) {
          submit.dataset.originalText = submit.textContent;
          if (submit.tagName === "BUTTON") {
            submit.classList.add("is-busy");
            submit.setAttribute("aria-busy", "true");
          }
        }
      });
    });

    /* External/unsafe image failures should never leave a broken icon in a card. */
    document.querySelectorAll("img").forEach(img => {
      img.addEventListener("error", () => {
        if (img.dataset.fallbackApplied) return;
        img.dataset.fallbackApplied = "1";
        img.style.visibility = "hidden";
      }, {once:true});
    });
  });
})();
