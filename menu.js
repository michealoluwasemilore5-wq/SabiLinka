(() => {
  "use strict";

  const SELECTOR = ".menu, .menuBtn, .hamburger, .menu-toggle, .mobile-menu-toggle";

  function getPanel(button) {
    const targetId = button.getAttribute("aria-controls");
    if (targetId) {
      const target = document.getElementById(targetId);
      if (target) return target;
    }
    return document.querySelector(".mobile, .mobilePanel");
  }

  function setOpen(button, panel, open) {
    if (!panel) return;
    panel.classList.toggle("open", open);
    document.body.classList.toggle("menuOpen", open);
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", open ? "Close navigation menu" : "Open navigation menu");
    if (button.classList.contains("menu") || button.classList.contains("menuBtn")) {
      button.textContent = open ? "×" : "☰";
    }
  }

  function closeMenu(button) {
    const panel = getPanel(button);
    setOpen(button, panel, false);
  }

  function initButton(button) {
    if (!(button instanceof HTMLElement)) return;
    button.type = "button";
    if (!button.hasAttribute("aria-expanded")) button.setAttribute("aria-expanded", "false");
    if (!button.hasAttribute("aria-label")) button.setAttribute("aria-label", "Open navigation menu");
    const panel = getPanel(button);
    if (panel && !panel.id) panel.id = "sabilinka-mobile-menu";
    if (panel && !button.hasAttribute("aria-controls")) button.setAttribute("aria-controls", panel.id);
    if (button.dataset.sabiMenuBound === "1") return;
    button.dataset.sabiMenuBound = "1";
  }

  function init() {
    document.querySelectorAll(SELECTOR).forEach(initButton);
  }

  // One delegated click handler is deliberately used for every page. This avoids
  // the old double-binding bug where menu.js opened the menu and app.js immediately
  // toggled it closed again.
  document.addEventListener("click", (event) => {
    const button = event.target.closest?.(SELECTOR);
    if (button) {
      event.preventDefault();
      event.stopPropagation();
      initButton(button);
      const panel = getPanel(button);
      setOpen(button, panel, !panel?.classList.contains("open"));
      return;
    }

    const link = event.target.closest?.(".mobile a, .mobilePanel a, .mobile button[data-install-app]");
    if (link) {
      const button = document.querySelector(SELECTOR);
      if (button) closeMenu(button);
      return;
    }

    const buttonOpen = document.querySelector(`${SELECTOR}[aria-expanded="true"]`);
    const panel = buttonOpen && getPanel(buttonOpen);
    if (buttonOpen && panel && !panel.contains(event.target)) closeMenu(buttonOpen);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const button = document.querySelector(`${SELECTOR}[aria-expanded="true"]`);
    if (button) {
      closeMenu(button);
      button.focus();
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }

  window.addEventListener("pageshow", init);
  window.SabiLinkaMenu = { init, close: () => {
    const button = document.querySelector(SELECTOR);
    if (button) closeMenu(button);
  }};
})();
