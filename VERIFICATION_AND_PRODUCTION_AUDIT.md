# SabiLinka Verification + Production Audit — 26 August 2026

## Fixed in this build

1. **Email verification 404**
   - `public/verify-email.js` previously used `const API="api"`.
   - From `/verify-email.html`, that can resolve incorrectly depending on the deployed URL/path.
   - It now uses the absolute same-origin base `/api/`, so verification calls always target `/api/auth/verify-email` and `/api/auth/resend-otp`.
   - The server already contains both POST routes in `server.js`.

2. **Service worker was caching non-existent files**
   - The old cache list referenced `/css/style.css` and `/js/app.js`, but this build actually ships `/styles.css` and `/app.js`.
   - That could make service-worker installation fail and leave an older worker/cache active.
   - Cache name is now `sabilinka-v3-20260826` and the correct shell assets are cached.

3. **Service-worker update was not reliably forced**
   - Registration now uses `/sw.js?v=3-20260826` so deployed phones request the updated worker.

4. **Stale frontend JavaScript risk**
   - Public HTML pages now use the latest `app.js?v=20260826-final-auth-notifications`.
   - Verification page uses `verify-email.js?v=20260826-verify-404-fix`.

## Important deployment requirement

The uploaded ZIP contains the correct verification route, so a live 404 from `/api/auth/verify-email` indicates the live server was running an older deployment or a different build. Redeploy this ZIP to Render and wait for the deployment to become healthy.

Required production environment variables include `DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `PAYSTACK_SECRET_KEY`, `BREVO_API_KEY`, `BREVO_FROM_EMAIL`, `SITE_URL`, `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`, `EMAILJS_PUBLIC_KEY`, and `CONTACT_TO_EMAIL`.

## Static checks

- Node syntax checks passed for `server.js` and `public/app.js`.
- All required public pages remain present.
- Relative HTML assets were checked.
- Server contains `/api/auth/verify-email` and `/api/auth/resend-otp`.
