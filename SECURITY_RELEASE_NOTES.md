# SabiLinka security/professional release

This release keeps the existing marketplace, services, bookings, chat, tracking, notifications, referrals, favourites, reports, analytics, admin and payment flows and adds:

- Continue with Google on Login and Sign Up.
- Server-side Google ID-token validation.
- Google-account linking by verified email.
- Database fields/index for Google identity.
- Safe nullable password storage for accounts created through Google.
- Public Safety & Security Center.
- Production environment documentation for Google sign-in.
- Updated production/security checks to require and validate the Google integration.
- Existing Helmet, CORS allow-listing, rate limiting, JWT authorization, OTP controls, upload validation and Paystack signature verification remain enabled.

Important: no software can be guaranteed 100% safe. Before launch, configure all production secrets and services, deploy over HTTPS, enable database backups, and test the live deployment.
