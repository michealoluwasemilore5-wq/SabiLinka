const CACHE_NAME = 'sabilinka-v18-20260910-final-audit';
const STATIC_ASSETS = [
  '/',
  '/styles.css',
  '/modern-earnit.css',
  '/features.css',
  '/app.js',
  '/boot.js',
  '/menu.js',
  '/install-app.js',
  '/form-validation.js',
  '/cropper.js',
  '/features.js',
  '/chat.js',
  '/bookings.js',
  '/sabilinka-logo.png',
  '/manifest.webmanifest',
  '/promo-countdown.js',
  '/ai-assistant.js',
  '/ai-assistant.css',
  '/assets/services/makeup.svg',
  '/assets/services/electrician.svg',
  '/assets/services/carpentry.svg',
  '/assets/services/plumber.svg'
];

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (_) { payload = { body: event.data ? event.data.text() : '' }; }
  const data = payload.data || {};
  event.waitUntil(self.registration.showNotification(payload.title || 'SabiLinka', {
    body: payload.body || 'You have a new SabiLinka update.',
    icon: '/icons/icon-192.png', badge: '/icons/icon-192.png',
    tag: data.type ? `sabilinka-${data.type}` : 'sabilinka-notification', renotify: true,
    data: { url: data.url || '/notifications.html', ...data }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = event.notification.data?.url || '/notifications.html';
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for (const client of clients) {
      try { await client.focus(); await client.navigate(new URL(target,self.location.origin).href); return; } catch (_) {}
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (response && response.ok && response.type === 'basic') {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (_) {
    // Offline fallback is ONLY the exact page requested. Never return /home,
    // because doing so makes dashboard/settings/chat/etc. appear to redirect home.
    const exact = await caches.match(request, { ignoreSearch: false });
    if (exact) return exact;
    return new Response('SabiLinka is offline. Please reconnect and try again.', {
      status: 503,
      headers: {'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store'}
    });
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  // Assets: network first so deployed fixes arrive promptly, with a cached
  // asset fallback when the device is offline.
  event.respondWith(
    fetch(request, { cache: 'no-store' })
      .then(response => {
        if (response && response.ok && response.type === 'basic') {
          caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone())).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
