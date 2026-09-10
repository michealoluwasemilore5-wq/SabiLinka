(() => {
  "use strict";
  const loader = document.getElementById("sabiBootLoader");
  if (!loader) return;
  let hidden = false;
  const hide = () => {
    if (hidden) return;
    hidden = true;
    loader.dataset.hidden = "1";
    loader.classList.add("is-hidden");
    window.setTimeout(() => loader.remove(), 320);
  };
  // The branded SabiLinka shell appears immediately. Network/API work is
  // allowed to continue in the background; it must never replace this screen.
  const ready = () => window.setTimeout(hide, 450);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", ready, { once: true });
  } else {
    ready();
  }
  // Never leave the user stuck on the boot screen.
  window.setTimeout(hide, 7000);
})();
