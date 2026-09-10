/* SabiLinka navigation safety patch.
 * Normal links are intentionally left to the browser/server. This avoids
 * duplicate click handlers and prevents route changes from being cancelled.
 * The patch only closes mobile menus and removes stale overlay interception.
 */
(function () {
  'use strict';

  function closeMenus() {
    document.querySelectorAll(
      '.mobile-menu.open, .mobile-menu.active, .nav-menu.open, .nav-menu.active, ' +
      '.menu-overlay.open, .menu-overlay.active, [data-mobile-menu].open, [data-mobile-menu].active'
    ).forEach(el => {
      el.classList.remove('open', 'active');
      if (el.getAttribute('aria-hidden') === 'false') el.setAttribute('aria-hidden', 'true');
    });
    document.body.classList.remove('menu-open', 'mobile-menu-open', 'no-scroll');
    document.documentElement.classList.remove('menu-open', 'mobile-menu-open', 'no-scroll');
  }

  document.addEventListener('click', function (event) {
    const link = event.target.closest?.('a[href]');
    if (link && link.target !== '_blank' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      closeMenus();
    }
  }, false);

  function cleanOverlays() {
    document.querySelectorAll('.menu-overlay, .mobile-menu-overlay, [data-menu-overlay]').forEach(el => {
      const visible = el.classList.contains('open') || el.classList.contains('active');
      el.style.pointerEvents = visible ? 'auto' : 'none';
      el.setAttribute('aria-hidden', visible ? 'false' : 'true');
    });
  }

  window.addEventListener('pageshow', closeMenus);
  const observer = new MutationObserver(cleanOverlays);
  observer.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  cleanOverlays();
})();
