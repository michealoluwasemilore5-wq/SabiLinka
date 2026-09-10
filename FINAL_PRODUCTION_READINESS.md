# SabiLinka Final Production Readiness Pass

## Completed
- Added 22 Nigerian states to the public state selectors (20+ additional states beyond Lagos/FCT coverage).
- Added `/api/states` so frontend state filters use one authoritative list.
- Listing creation/payment metadata now preserves `state`.
- Customer-facing service categories remain dynamic: only approved, paid/free-referral worker listings create visible categories.
- Removed hardcoded demo workers/businesses/products from customer-facing directory pages.
- Directory pages load live listings from the backend and show honest empty/error states.
- Preserved the supplied SabiLinka logo.
- Mobile hamburger remains on the far right.
- Added production static QA script: `npm run test:production`.
- Google OAuth has been removed; login uses email and password only.
- JavaScript and Node syntax checks pass.

## Production checks
Run:

```bash
npm install
npm run test:production
npm run db:setup
npm start
```

Then verify `/api/health` returns `database: connected` and test registration, OTP, login, worker listing payment/referral, dynamic categories, chat, Paystack webhook, and contact email on the deployed domain.

## Required Render secrets
Set real values for DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, PAYSTACK_SECRET_KEY, BREVO_API_KEY, BREVO_FROM_EMAIL, SITE_URL, EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY, EMAILJS_PRIVATE_KEY and CONTACT_TO_EMAIL.



## Business listing renewal
Business listings are active for 2 months from verified payment. Expired listings are hidden from public search and their share pages, while owners continue to see them as expired in the dashboard with a Renew ₦5,000 action. Renewal is verified server-side through Paystack and extends the listing by another 2 months.
