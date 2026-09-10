# SabiLinka — production-ready marketplace

SabiLinka is a Node.js/Express + PostgreSQL marketplace for Nigerian service businesses.

## Included

- Email OTP verification after account registration
- OTP expiry, one-time use, maximum attempts and resend cooldown
- Forgot-password and reset-password flow
- Scrypt password hashing with random salts
- Login, registration, OTP and payment rate limits
- Expiring JWT sessions
- Protected user dashboard
- Protected listing editing/hiding
- PostgreSQL transactions for listing payments and referral rewards
- Paystack server-side payment verification plus signed webhook handling
- Fixed ₦5,000 listing fee (500,000 kobo)
- Referral tracking, 5 qualifying referrals = 1 free listing credit
- Self-referral protection
- Private admin gateway separated from the public site
- Admin listing approval/rejection, verification and featured controls
- Business search and profile pages
- Mobile responsive UI
- Inline JavaScript validation and red validation messages
- Success/error notifications
- Helmet security headers and rate limiting
- `.env.example` with no real secrets
- `/api/health` health check
- PostgreSQL setup script
- Render deployment configuration

## Local setup

1. Copy `.env.example` to `.env`.
2. Fill in PostgreSQL, Brevo, Paystack and admin credentials. Never commit `.env`.
3. Install dependencies:
   `npm install`
4. Create/update the database:
   `npm run db:setup`
5. Start:
   `npm start`
6. Open the configured `SITE_URL` (locally, usually `http://localhost:10000`).

In development, if Brevo is not configured, OTP messages are printed to the server console. In production, Brevo is required. The app uses Brevo's transactional email API (`/v3/smtp/email`) with the API key kept in `BREVO_API_KEY`.

## Brevo transactional email

SabiLinka sends registration verification OTPs, password-reset OTPs and resend codes through Brevo. Brevo requires a verified sender before transactional email can be sent.

Set these environment variables in production:

- `BREVO_API_KEY` — your private Brevo API key
- `BREVO_FROM_EMAIL` — a sender address verified in Brevo
- `BREVO_FROM_NAME` — sender name shown to users

The API key is never stored in the repository or frontend. Brevo's API uses the `api-key` request header for authentication.

## Paystack

Set `PAYSTACK_SECRET_KEY` and `SITE_URL`. Configure the Paystack webhook URL as:

`https://YOUR-DOMAIN/api/paystack/webhook`

Paystack must be allowed to redirect to:

`https://YOUR-DOMAIN/payment/callback`

The server verifies the transaction amount is exactly ₦5,000 before creating the listing or awarding referral credit.

## Admin

The admin page is `/admin`. The admin application requires the configured admin login (`ADMIN_EMAIL` / `ADMIN_PASSWORD`) and receives a short-lived admin JWT. Admin API routes reject requests without a valid admin JWT.

Use strong, unique values for all four admin secrets.

## Security notes

- Do not hard-code API keys, Brevo credentials, database passwords or JWT secrets.
- Use HTTPS in production.
- Keep `FRONTEND_URL` restricted to your real origin(s).
- Rotate credentials if they have ever been exposed.
- Paystack webhook signing is verified with `PAYSTACK_SECRET_KEY`.
- Auth OTPs are stored as hashes, not plaintext.


## Quick local Termux setup
See `TERMUX_SETUP.md`. Run `npm run db:termux`, then `npm run setup:local`, `npm run db:setup`, and `npm start`.


## SEO setup
The production build now exposes `/robots.txt` and a dynamic `/sitemap.xml`, adds homepage Organization/WebSite structured data, canonical/Open Graph metadata, and marks private dashboard/admin pages `noindex`. After the custom domain is live, submit `https://sabilinka.shop/sitemap.xml` in Google Search Console.

## Dynamic categories
Customer-facing service categories are not hardcoded. They come from approved/paid active worker listings. If no worker is active in a category, customers do not see that category. When a worker's listing becomes active, the category appears automatically.

## Contact email
The Contact page sends messages to `sabilinka12@gmail.com` through EmailJS. Put the EmailJS service/template/public/private keys in the server environment variables; do not put the private key in browser JavaScript.


## Customer-friendly locations
Customer-facing location filters use popular city names (e.g. Lagos, Abuja, Port Harcourt, Ibadan, Benin City, Onitsha) while mapping them to the existing Nigerian state values in the backend for compatibility.


## Customer locations
The customer-facing location filters use major Nigerian cities only (Lagos, Abuja, Port Harcourt, Ibadan, Kano, Benin City, Enugu, Kaduna, Warri, Onitsha, Aba, Uyo, Calabar, Owerri, Ilorin, Akure, Abeokuta, Jos, Asaba, Ado-Ekiti, Makurdi, Minna, Osogbo, Bauchi, Gombe and Sokoto). These labels map to the underlying Nigerian states for database filtering.
