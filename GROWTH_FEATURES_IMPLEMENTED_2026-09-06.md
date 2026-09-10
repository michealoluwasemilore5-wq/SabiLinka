# SabiLinka Growth Marketplace Upgrade — 2026-09-06

Implemented and wired into the existing PostgreSQL/Express application:

- Search upgrades: near-me distance sorting, urgent-job filter, available-now filter, promoted/verified/Pro badges and starting prices.
- Professional profiles: availability display, starting price, service area, completed jobs, response rate, favourites, reviews, reporting and profile-view analytics.
- Worker growth centre: professional settings, urgent availability, weekly availability editor, verification request, free 7-day launch boost and 30-day Pro trial.
- Service requests: service address, preferred date/time and urgent priority; existing quote comparison and quote-to-booking flow retained and improved so accepted quotes can retain the worker's listing for reviews.
- Booking payments: optional Paystack flow for accepted bookings with an agreed amount. It is intentionally separate from the free listing launch promotion and appears only when PAYSTACK_SECRET_KEY is configured.
- Discover: new working community/work portfolio feed with image upload/cropping, optional listing attachment and public feed.
- Analytics: public profile views plus booking events are recorded and surfaced to listing owners.
- Trust & safety: public profile report action wired to the existing reports table.
- Admin compatibility: verification status and Pro dates can be managed through the existing admin listing API.

Database migrations are appended to `postgresql.sql`. The server runs the schema/migrations before listening, so the new columns/tables are created automatically on startup.
