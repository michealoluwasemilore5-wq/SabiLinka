# SabiLinka Free Listing Deployment Fix

The first business listing is configured as a free launch listing for 2 months.

## Important
- `PAYSTACK_SECRET_KEY` is no longer required for the production server to start.
- Paystack remains available for paid renewals and future paid listings when a key is configured.
- Render does not need a Paystack secret for the free launch listing.
- Required Render variables still include DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, BREVO_API_KEY, BREVO_FROM_EMAIL, SITE_URL, and CONTACT_TO_EMAIL.

## Render
Deploy this project with `npm install` as the build command and `npm start` as the start command.
