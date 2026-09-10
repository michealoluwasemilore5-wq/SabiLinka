# SabiLinka Free Launch Promo Fix

- Promo start: September 4, 2026 at 12:00 AM (Africa/Lagos, UTC+1)
- Promo end: November 4, 2026 at 12:00 AM (Africa/Lagos, UTC+1)
- Business listing payment is disabled during this promotion.
- Paystack is no longer required in Render environment variables.
- Listing submission goes directly through the free launch endpoint.
- The homepage, home page, and listing page show a live countdown.
- The backend enforces the promo dates so the free endpoint cannot be used outside the promo window.
- Payment/Paystack configuration checks and customer-facing payment errors were removed from the launch flow.
- Admin payment tab/status was removed from the dashboard UI for this temporary promo mode.
- Existing database payment columns are retained only for database compatibility; they are not used to charge users during this promo.
- All website files are at the ZIP root; there is no wrapper/subfolder.
