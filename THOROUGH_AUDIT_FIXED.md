# SabiLinka Thorough Audit + Fixes — 23 Aug 2026

Inspected the complete SabiLinka booking-system ZIP and fixed the issues found in the current codebase.

## Account creation
- Fixed account registration to store the signup phone number.
- Added backward-compatible `users.phone` migration.
- Prevented duplicate submit clicks on the Create Account button.
- Registration now returns useful API errors instead of hiding failures behind a generic client message.
- Existing unverified accounts can be updated/retried.
- If email verification is unavailable because Brevo is not configured or temporarily rejects delivery, the account is completed rather than being left unusable. The response records that email verification was unavailable.
- Increased registration attempt allowance from 5 to 10 per hour to reduce false lockouts during normal testing.

## Database/schema
- Added `tracking_sessions` to `postgresql.sql`.
- Added `push_subscriptions` to `postgresql.sql`.
- Added `users.phone` to `postgresql.sql` and migration section.
- Existing runtime migrations remain backward-compatible.

## Other broken items found
- Fixed notification "Mark read" URL that was missing the `/read` path separator.
- Removed duplicate service-request submission handler. The form previously had both `features.js` and an inline submit handler, which could submit the same request twice.
- Refreshed the `app.js` cache-busting version on pages using the main application script so deployed phones do not keep the older broken JavaScript.

## Verification performed
- `node --check server.js`
- `node --check public/app.js`
- `node --check public/features.js`
- `node --check public/bookings.js`
- `npm run test:production`

Production static checks passed: 37 HTML pages, 22 popular states, dynamic worker categories, logo and JavaScript syntax.
