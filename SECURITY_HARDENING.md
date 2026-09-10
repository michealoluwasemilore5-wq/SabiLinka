# SabiLinka Security Hardening

This build adds defense-in-depth controls intended for production deployment. It does **not** make any website mathematically or absolutely safe; the deployment provider, database, DNS, payment account and operational practices still matter.

## Included controls

- Helmet security headers and reduced browser permissions.
- `X-Powered-By` disabled.
- Production requires a 32+ character JWT secret.
- Production requires explicit HTTPS `SITE_URL` and HTTPS `FRONTEND_URL` origins; wildcard CORS is rejected.
- API responses are marked `no-store`.
- Authentication, registration, OTP and payment endpoints are rate limited.
- Passwords use Node.js `scrypt` hashing and timing-safe comparisons.
- OTPs are hashed, expire and have attempt limits.
- Paystack webhook signatures are checked against the exact raw request body.
- Profile and portfolio image uploads validate both declared MIME type and file magic bytes.
- Chat uploads have a 10 MB size limit and validate common binary signatures.
- SQL uses parameterized queries throughout the backend paths audited in this build.
- User and admin API routes require JWT authorization and server-side role checks.
- Owner checks prevent users from editing/deleting another user's listing.
- Chat attachments are only downloadable by conversation participants.
- Private admin endpoints do not expose secrets.
- `.env` files are excluded from the project repository by `.gitignore`.

## Required production settings

Set real secrets in the hosting provider's secret/environment-variable store. Never put Paystack secret keys, Brevo API keys, database passwords or JWT secrets in frontend JavaScript.

At minimum configure:

- `DATABASE_URL`
- `JWT_SECRET` (32+ random characters; preferably 48+ bytes of randomness)
- `ADMIN_EMAIL`
- `ADMIN_PASSWORD`
- `PAYSTACK_SECRET_KEY`
- `BREVO_API_KEY`
- `BREVO_FROM_EMAIL`
- `SITE_URL=https://sabilinka.shop`
- `FRONTEND_URL=https://sabilinka.shop`
- `CONTACT_TO_EMAIL`

If the frontend is served from another origin, list that exact HTTPS origin in `FRONTEND_URL`.

## Before calling the site production-ready

1. Run `npm run test:production`.
2. Run `npm run test:security`.
3. Confirm the deployed `/api/health` returns HTTP 200.
4. Confirm the browser address bar shows HTTPS with no certificate warning.
5. Test registration, email verification, login, password reset, listing payment, Paystack webhook, chat, uploads, bookings and admin login.
6. Confirm database backups and restore procedures work.
7. Rotate any secret that may previously have been exposed in a public repository, screenshot, log or frontend bundle.
8. Keep dependencies updated and review security advisories before major releases.
