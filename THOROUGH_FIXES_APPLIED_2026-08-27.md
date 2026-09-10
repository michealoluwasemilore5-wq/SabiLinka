# SabiLinka — Thorough Functional Fixes

- Paystack webhook raw-body handling is before JSON parsing.
- Contact Us uses Brevo server delivery with validation and truthful errors.
- Admin CSS/JS are served correctly and use relative asset paths.
- Service-request bookings are supported by the canonical database schema.
- Database schema initialization completes before HTTP startup.
- CORS includes PUT.
- Root/static-preview and public frontend assets are kept aligned.
- Local JS page/logo paths use ./ paths.
- EmailJS is optional; Brevo is the primary contact/transactional provider.
- Production credentials are excluded.
