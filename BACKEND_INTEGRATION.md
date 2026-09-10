# SabiLinka — New UI + Existing Backend

The existing `server.js`, PostgreSQL schema, authentication, OTP/reset flows, Paystack integration, Brevo integration, chat, referrals and admin routes are preserved.

The new responsive UI is served from `public/`.

Frontend authentication is connected to the existing:
- POST /api/auth/register
- POST /api/auth/login

JWT is stored in the browser and sent as an Authorization Bearer token.

No backend business logic was replaced.

## Customer-visible service categories

`GET /api/categories` now returns only categories that have at least one active worker listing owned by a user with `role='worker'`, with listing `status='approved'` and `payment_status` of `paid` or `free_referral`. Empty worker categories are not shown to customers.

The Services page and homepage populate categories from this endpoint at runtime, so a newly active worker makes their category appear automatically.

## Contact form / EmailJS

The public Contact page posts to `POST /api/contact`. The backend sends through the EmailJS REST API, keeping the EmailJS private key server-side.

Set these environment variables:

- `EMAILJS_SERVICE_ID`
- `EMAILJS_TEMPLATE_ID`
- `EMAILJS_PUBLIC_KEY`
- `EMAILJS_PRIVATE_KEY`
- `CONTACT_TO_EMAIL=sabilinka12@gmail.com`
- `CONTACT_PHONE=09159083859`

Configure the EmailJS template to use `to_email`, `name`, `email`, `phone`, `subject`, `message`, and `reply_to`. Set the template's recipient to `{{to_email}}` and Reply-To to `{{reply_to}}`.
