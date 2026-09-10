# SabiLinka — branded loading shell for Render cold starts

The SabiLinka app now uses a service-worker cached branded shell. On repeat visits/PWA launches, the cached SabiLinka page and splash render immediately while the browser revalidates the Render service in the background. This prevents the Render "APPLICATION LOADING / SERVICE WAKING UP" screen from being shown to users who already have the app shell cached.

## Important limitation
A browser cannot install or run a service worker before the very first successful page load. Therefore, on a completely new device/browser, Render Free may still show its own wake-up screen once. To guarantee no Render wake screen for first-time visitors, keep the Render web service always-on (for example, a paid Starter plan) or host the frontend separately on an always-on static host.

## What changed
- `public/sw.js`: cache-first navigation with background revalidation.
- `public/boot.js`: branded SabiLinka splash remains visible briefly and never blocks the app.
- `public/index.html`: registers the service worker early.
