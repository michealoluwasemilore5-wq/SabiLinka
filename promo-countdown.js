/* SabiLinka launch-promo countdown. Kept in an external file so it works with production CSP and all static/public copies. */
(function () {
  'use strict';

  var START = '2026-09-04T00:00:00+01:00';
  var END = '2026-11-04T00:00:00+01:00';
  var startMs = Date.parse(START);
  var endMs = Date.parse(END);

  function byId(id) { return document.getElementById(id); }
  function pad(n) { return String(Math.max(0, n)).padStart(2, '0'); }

  function tick() {
    var box = byId('promoCountdown');
    if (!box) return false;

    var daysEl = byId('promoDays');
    var hoursEl = byId('promoHours');
    var minutesEl = byId('promoMinutes');
    var secondsEl = byId('promoSeconds');
    var messageEl = byId('promoMessage');
    if (!daysEl || !hoursEl || !minutesEl || !secondsEl) return false;

    var now = Date.now();
    var active = now >= startMs && now < endMs;
    var target = now < startMs ? startMs : endMs;
    var remaining = Math.max(0, target - now);

    var days = Math.floor(remaining / 86400000);
    remaining %= 86400000;
    var hours = Math.floor(remaining / 3600000);
    remaining %= 3600000;
    var minutes = Math.floor(remaining / 60000);
    var seconds = Math.floor((remaining % 60000) / 1000);

    daysEl.textContent = String(days).padStart(2, '0');
    hoursEl.textContent = pad(hours);
    minutesEl.textContent = pad(minutes);
    secondsEl.textContent = pad(seconds);

    if (messageEl) {
      messageEl.textContent = active
        ? 'Free listing promo is LIVE — no payment required.'
        : (now < startMs
          ? 'The free listing promo starts September 4, 2026.'
          : 'The free listing promo has ended.');
    }

    if (now >= endMs) {
      box.hidden = true;
      return true;
    }

    box.hidden = false;
    return true;
  }

  function init() {
    if (!tick()) return;
    window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) tick();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
