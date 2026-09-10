# SabiLinka Production Render Deployment

## Render Web Service
- Service: Web Service
- Runtime: Node
- Branch: main
- Root Directory: blank
- Build Command: `npm install && npm run db:setup`
- Start Command: `npm start`
- Health Check Path: `/api/health`
- Plan: Free (for initial testing/launch)

## Environment Variables
Set these in Render. Do not commit real secrets.

- DATABASE_URL = full Neon PostgreSQL connection string
- JWT_SECRET = new long random secret
- ADMIN_EMAIL = sabilinka12@gmail.com
- ADMIN_PASSWORD = your strong SabiLinka admin password
- PAYSTACK_SECRET_KEY = your Paystack test/live secret key
- BREVO_API_KEY = your Brevo API key
- BREVO_FROM_EMAIL = sabilinka12@gmail.com
- BREVO_FROM_NAME = SabiLinka
- SITE_URL = https://sabilinka.shop
- FRONTEND_URL = https://sabilinka.shop
- NODE_ENV = production
- JWT_EXPIRES_IN = 2h
- OTP_TTL_MINUTES = 10
- OTP_RESEND_SECONDS = 60
- RESET_TTL_MINUTES = 15
- DB_POOL_MAX = 10

Render supplies PORT automatically; the app falls back to 10000 locally.

## Paystack
Payment initialization and verification use `PAYSTACK_SECRET_KEY` server-side.
The current redirect-based integration does not require `PAYSTACK_PUBLIC_KEY`.

Callback:
`https://sabilinka.shop/payment/callback`

Webhook:
`https://sabilinka.shop/api/paystack/webhook`

## Brevo
The verified sender is:
SabiLinka <sabilinka12@gmail.com>

## Domain
Add `sabilinka.shop` in Render -> Settings -> Custom Domains, then set Hostinger DNS to the records Render displays.

## Database
Use the same Neon PostgreSQL database for the deployment. The build command runs `npm run db:setup`, which applies `postgresql.sql`.

## Important
Do not upload or commit real API keys, passwords, JWT secrets, or DATABASE_URL.


## SEO setup
The production build now exposes `/robots.txt` and a dynamic `/sitemap.xml`, adds homepage Organization/WebSite structured data, canonical/Open Graph metadata, and marks private dashboard/admin pages `noindex`. After the custom domain is live, submit `https://sabilinka.shop/sitemap.xml` in Google Search Console.
