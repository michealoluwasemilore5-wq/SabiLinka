# SabiLinka AI — Professional Route Display Fix (2026-09-05)

- AI answers no longer expose technical `.html` filenames or raw route paths such as `/services.html`.
- Server-side sanitization converts known routes into customer-facing names such as “Services page” and “Service Request page”.
- Client-side sanitization provides a second protection layer for cached/older API responses.
- AI action buttons use clean public routes (`/services`, `/service-request`, `/list-business`, `/dashboard`, `/security-center`, `/contact`).
- AI page navigation uses clean public routes.
- AI assistant asset version was bumped to force browsers to load the corrected script.
- Service-worker cache is versioned and includes the corrected AI assistant assets.
